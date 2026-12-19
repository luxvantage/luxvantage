import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { managerAppearance } from '../game/appearance';
import {
  CORNERS, CORNER_SIDES, MAIN_SIDE, PART_INFO, SIDES, buildFor, isCorner, isSide, levelInfo, stadiumEffects,
  type CornerId, type PartId, type SideId, type Stadium,
} from '../game/stadium';
import { Character } from './character';
import { toon } from './toon';

// Cel-shaded 3D ground, built entirely from boxes and cylinders. Geometry is merged per
// colour so a full stadium stays at a few dozen draw calls. Outlines come from a
// screen-space ink pass (depth + normal edges) so every shape gets the same thick line.

export type Weather = 'sunny' | 'drizzle' | 'evening';

export interface StadiumViewOptions {
  primary: string;
  secondary: string;
  badgeUrl?: string;
  /** training ground and academy facility levels (1-10): buildings appear next to the ground */
  training: number;
  academy: number;
  trophies: number;
}

/** layer 0: outlined by the ink pass. layer 1: drawn without outlines. layer 3: pick boxes */
const L_INK = 0;
const L_PLAIN = 1;
const L_PICK = 3;

// pitch geometry (metres)
const HALF_L = 50;
const HALF_W = 32;
const RAIL_X = 54;
const RAIL_Z = 35;
const SIDE_LEN: Record<SideId, number> = { north: 104, south: 104, east: 66, west: 66 };

const luminance = (hex: string) => {
  const c = new THREE.Color(hex);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
};

// ---------------------------------------------------------------------------
// geometry batching

const unitBox = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
const cylCache = new Map<string, THREE.BufferGeometry>();
function unitCyl(seg: number, top = 1, open = false, theta = Math.PI * 2) {
  const k = `${seg}|${top}|${open}|${theta}`;
  let g = cylCache.get(k);
  if (!g) { g = new THREE.CylinderGeometry(top, 1, 1, seg, 1, open, 0, theta).toNonIndexed(); cylCache.set(k, g); }
  return g;
}
const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpP = new THREE.Vector3();
const tmpS = new THREE.Vector3();

class Batch {
  private map = new Map<string, THREE.BufferGeometry[]>();
  constructor(private view: StadiumView) {}
  add(geo: THREE.BufferGeometry, key: string, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    tmpE.set(rx, ry, rz);
    tmpQ.setFromEuler(tmpE);
    tmpM.compose(tmpP.set(x, y, z), tmpQ, tmpS.set(sx, sy, sz));
    const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(tmpM);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    let list = this.map.get(key);
    if (!list) { list = []; this.map.set(key, list); }
    list.push(g);
  }
  box(w: number, h: number, d: number, key: string, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0) {
    this.add(unitBox, key, x, y, z, rx, ry, rz, w, h, d);
  }
  /** box spanning from (y0) to (y1) vertically */
  post(w: number, d: number, y0: number, y1: number, key: string, x: number, z: number) {
    this.box(w, y1 - y0, d, key, x, (y0 + y1) / 2, z);
  }
  cyl(r: number, h: number, key: string, x: number, y: number, z: number, seg = 8, top = 1, rx = 0, ry = 0, rz = 0) {
    this.add(unitCyl(seg, top), key, x, y, z, rx, ry, rz, r, h, r);
  }
  /** slab from (z0,y0) to (z1,y1) in the local zy-plane, `len` long along x */
  slab(len: number, z0: number, y0: number, z1: number, y1: number, thick: number, key: string, x = 0) {
    const h = Math.hypot(z1 - z0, y1 - y0);
    this.box(len, thick, h, key, x, (y0 + y1) / 2, (z0 + z1) / 2, 0, -Math.atan2(y1 - y0, z1 - z0));
  }
  build(layer = L_INK, shadows = true): THREE.Group {
    const g = new THREE.Group();
    for (const [key, list] of this.map) {
      const merged = mergeGeometries(list, false);
      list.forEach((x) => x.dispose());
      if (!merged) continue;
      this.view.track(merged);
      const mesh = new THREE.Mesh(merged, this.view.material(key));
      mesh.castShadow = shadows && key !== 'glass';
      mesh.receiveShadow = true;
      mesh.layers.set(key === 'glass' ? L_PLAIN : layer);
      g.add(mesh);
    }
    this.map.clear();
    return g;
  }
}

// ---------------------------------------------------------------------------
// screen-space ink lines

class InkPass {
  readonly rt: THREE.WebGLRenderTarget;
  private normalMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly mat: THREE.ShaderMaterial;
  private clear = new THREE.Color(0.5, 0.5, 1);

  constructor() {
    const depth = new THREE.DepthTexture(1, 1);
    depth.type = THREE.FloatType;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { depthTexture: depth });
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        tNormal: { value: this.rt.texture }, tDepth: { value: depth }, res: { value: new THREE.Vector2(1, 1) },
        cNear: { value: 1 }, cFar: { value: 1000 }, px: { value: 1.5 }, color: { value: new THREE.Color('#1a1410') },
        fadeNear: { value: 260 }, fadeFar: { value: 520 }, strength: { value: 0.92 },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        #include <packing>
        uniform sampler2D tNormal; uniform sampler2D tDepth; uniform vec2 res;
        uniform float cNear; uniform float cFar; uniform float px; uniform vec3 color;
        uniform float fadeNear; uniform float fadeFar; uniform float strength;
        varying vec2 vUv;
        float invz(vec2 uv) {
          float d = texture2D(tDepth, uv).x;
          return 1.0 / max(0.001, -perspectiveDepthToViewZ(d, cNear, cFar));
        }
        vec3 nrm(vec2 uv) { return texture2D(tNormal, uv).xyz * 2.0 - 1.0; }
        void main() {
          vec2 ox = vec2(px / res.x, 0.0);
          vec2 oy = vec2(0.0, px / res.y);
          float c = invz(vUv);
          float lap = abs(invz(vUv - ox) + invz(vUv + ox) - 2.0 * c) + abs(invz(vUv - oy) + invz(vUv + oy) - 2.0 * c);
          float de = lap / c;
          vec3 n = nrm(vUv);
          float ne = max(max(1.0 - dot(n, nrm(vUv - ox)), 1.0 - dot(n, nrm(vUv + ox))),
                         max(1.0 - dot(n, nrm(vUv - oy)), 1.0 - dot(n, nrm(vUv + oy))));
          float edge = max(smoothstep(0.06, 0.14, de), smoothstep(0.22, 0.42, ne));
          edge *= 1.0 - smoothstep(fadeNear, fadeFar, 1.0 / c);
          gl_FragColor = vec4(color, edge * strength);
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  setSize(w: number, h: number, dpr: number) {
    this.rt.setSize(w, h);
    this.mat.uniforms.res.value.set(w, h);
    this.mat.uniforms.px.value = Math.max(1, 1.25 * dpr);
  }

  render(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera) {
    const mask = cam.layers.mask;
    const bg = scene.background;
    const prevClear = r.getClearColor(new THREE.Color());
    const prevAlpha = r.getClearAlpha();
    cam.layers.set(L_INK);
    scene.background = null;
    scene.overrideMaterial = this.normalMat;
    r.setClearColor(this.clear, 1);
    r.setRenderTarget(this.rt);
    r.clear();
    r.render(scene, cam);
    scene.overrideMaterial = null;
    scene.background = bg;
    r.setRenderTarget(null);
    r.setClearColor(prevClear, prevAlpha);
    cam.layers.mask = mask;
    r.render(scene, cam);
    this.mat.uniforms.cNear.value = cam.near;
    this.mat.uniforms.cFar.value = cam.far;
    const auto = r.autoClear;
    r.autoClear = false;
    r.render(this.scene, this.cam);
    r.autoClear = auto;
  }

  dispose() {
    this.rt.dispose();
    this.rt.depthTexture?.dispose();
    this.mat.dispose();
    this.normalMat.dispose();
  }
}

// ---------------------------------------------------------------------------
// textures

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function textTex(text: string, bg: string, fg: string, w = 1024, h = 128, font = 'bold 76px system-ui, sans-serif') {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
    let size = parseInt(font.match(/(\d+)px/)?.[1] ?? '76', 10);
    while (g.measureText(text).width > w * 0.92 && size > 20) { size -= 4; g.font = font.replace(/\d+px/, `${size}px`); }
    g.fillText(text, w / 2, h / 2 + 4);
  });
}

/** Mulberry-ish deterministic random for scenery */
function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pitchTexture(level: number, seed = 1): THREE.CanvasTexture {
  const W = 1024, H = 704;
  const ppm = W / 112; // pixels per metre (pitch plane is 112 x 77)
  return canvasTex(W, H, (g) => {
    const r = rand(seed);
    const base = ['#6a9a40', '#4f8f38', '#45973e', '#3e9a44', '#3a9d47'][level];
    const stripe = ['#679640', '#57983f', '#4fa646', '#47aa4c', '#43ad50'][level];
    g.fillStyle = base; g.fillRect(0, 0, W, H);
    // mowing stripes
    const n = level === 0 ? 0 : 18;
    for (let i = 0; i < n; i += 2) { g.fillStyle = stripe; g.fillRect((W / n) * i, 0, W / n, H); }
    // worn areas: goalmouths, the centre circle and down the middle; muddier on a poor pitch
    const wear = level === 0 ? 1 : level === 1 ? 0.35 : 0;
    if (wear) {
      const blot = (cx: number, cy: number, rx: number, ry: number, n: number, color: string) => {
        g.fillStyle = color;
        for (let i = 0; i < n; i++) {
          const a = r() * Math.PI * 2, d = Math.sqrt(r());
          const x = cx + Math.cos(a) * d * rx, y = cy + Math.sin(a) * d * ry;
          const s = (3 + r() * 9) * (1 - d * 0.6);
          g.beginPath(); g.ellipse(x, y, s * (1 + r()), s, r() * 3, 0, Math.PI * 2); g.fill();
        }
      };
      const mud = 'rgba(112, 84, 50, 0.32)';
      const dry = 'rgba(150, 150, 80, 0.25)';
      const m = Math.round(260 * wear);
      blot(W * 0.075, H / 2, 70, 120, m, mud); // goalmouths
      blot(W * 0.925, H / 2, 70, 120, m, mud);
      blot(W * 0.075, H / 2, 40, 60, m, 'rgba(98, 70, 40, 0.38)');
      blot(W * 0.925, H / 2, 40, 60, m, 'rgba(98, 70, 40, 0.38)');
      blot(W / 2, H / 2, 90, 80, m, mud); // centre circle
      blot(W / 2, H / 2, 420, 60, Math.round(m * 0.8), dry); // down the middle
      if (level === 0) {
        blot(W * 0.3, H * 0.15, 120, 30, 60, dry); // touchline wear
        blot(W * 0.7, H * 0.85, 120, 30, 60, dry);
      }
    }
    if (level === 0) {
      for (let i = 0; i < 400; i++) {
        g.fillStyle = r() < 0.5 ? 'rgba(80, 104, 46, 0.55)' : 'rgba(140, 160, 80, 0.4)';
        g.fillRect(r() * W, r() * H, 3 + r() * 8, 2 + r() * 5);
      }
    }
    // markings
    const faded = level === 0;
    g.strokeStyle = faded ? 'rgba(240, 240, 225, 0.5)' : level === 1 ? 'rgba(250, 250, 245, 0.8)' : '#fbfbf6';
    g.lineWidth = faded ? 3.5 : 4.5;
    if (faded) g.setLineDash([22, 6, 40, 9, 14, 12]);
    const X = (m: number) => W / 2 + m * ppm;
    const Y = (m: number) => H / 2 + m * ppm;
    g.strokeRect(X(-HALF_L), Y(-HALF_W), 100 * ppm, 64 * ppm);
    g.beginPath(); g.moveTo(X(0), Y(-HALF_W)); g.lineTo(X(0), Y(HALF_W)); g.stroke();
    g.beginPath(); g.arc(X(0), Y(0), 9.15 * ppm, 0, Math.PI * 2); g.stroke();
    for (const s of [-1, 1]) {
      const gx = s * HALF_L;
      g.strokeRect(Math.min(X(gx), X(gx - s * 16.5)), Y(-20.16), 16.5 * ppm, 40.32 * ppm);
      g.strokeRect(Math.min(X(gx), X(gx - s * 5.5)), Y(-9.16), 5.5 * ppm, 18.32 * ppm);
      g.beginPath();
      const a = Math.acos(5.5 / 9.15);
      if (s < 0) g.arc(X(gx + 11), Y(0), 9.15 * ppm, -a, a); else g.arc(X(gx - 11), Y(0), 9.15 * ppm, Math.PI - a, Math.PI + a);
      g.stroke();
      g.fillStyle = g.strokeStyle as string;
      g.beginPath(); g.arc(X(gx - s * 11), Y(0), 3, 0, Math.PI * 2); g.fill();
    }
    g.beginPath(); g.arc(X(0), Y(0), 3, 0, Math.PI * 2); g.fill();
  });
}

function netTexture(): THREE.CanvasTexture {
  const t = canvasTex(128, 128, (g) => {
    g.clearRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 3;
    for (let i = 0; i <= 128; i += 16) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.stroke();
      g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function groundTexture(kind: 'gravel' | 'tarmac' | 'grass'): THREE.CanvasTexture {
  const t = canvasTex(256, 256, (g) => {
    const r = rand(kind.length * 31);
    g.fillStyle = kind === 'gravel' ? '#a49a88' : kind === 'tarmac' ? '#50545a' : '#6f9346';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 700; i++) {
      g.fillStyle = kind === 'gravel' ? (r() < 0.5 ? '#8f8573' : '#b9b09d') : kind === 'tarmac' ? (r() < 0.5 ? '#474a50' : '#5b5f66') : (r() < 0.5 ? '#668a40' : '#7a9e51');
      const s = kind === 'grass' ? 2 + r() * 5 : 1.5 + r() * 2.5;
      g.fillRect(r() * 256, r() * 256, s, s);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------------------
// layout of the parts

interface Plot {
  center: THREE.Vector3;
  size: THREE.Vector3;
  /** rotation around y */
  ry: number;
  /** where a camera / the manager should stand to look at it */
  front: THREE.Vector3;
}

interface Row { y: number; z: number; x0: number; x1: number; seated: boolean }
interface SideShape { depth: number; height: number; roofFront?: { y: number; z: number }; rows: Row[]; len: number }

/** world transform of a side: local x along the side, local +z away from the pitch */
function sideFrame(side: SideId): { pos: THREE.Vector3; ry: number } {
  switch (side) {
    case 'north': return { pos: new THREE.Vector3(0, 0, -RAIL_Z), ry: Math.PI };
    case 'south': return { pos: new THREE.Vector3(0, 0, RAIL_Z), ry: 0 };
    case 'east': return { pos: new THREE.Vector3(RAIL_X, 0, 0), ry: Math.PI / 2 };
    case 'west': return { pos: new THREE.Vector3(-RAIL_X, 0, 0), ry: -Math.PI / 2 };
  }
}

const CORNER_POS: Record<CornerId, [number, number]> = {
  corner_ne: [1, -1], corner_nw: [-1, -1], corner_se: [1, 1], corner_sw: [-1, 1],
};

/** where the off-pitch buildings go (outside the biggest possible stands) */
const EXTRA_SPOTS: Partial<Record<PartId, [number, number, number, number]>> = {
  // x, z, width, depth
  changing: [-58, -84, 22, 13],
  offices: [-30, -84, 20, 12],
  trophyRoom: [-6, -84, 16, 11],
  ticketOffice: [14, -82, 7, 6],
  turnstiles: [34, -82, 22, 5],
  shop: [62, -84, 24, 15],
  food: [102, 36, 14, 26],
  carPark: [-122, 0, 34, 84],
};

// ---------------------------------------------------------------------------

export class StadiumView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 1, 1600);
  readonly renderer: THREE.WebGLRenderer;
  readonly controls: OrbitControls;
  private ink = new InkPass();
  private timer = new THREE.Timer();
  private raf = 0;
  private visible = true;
  private ro: ResizeObserver;
  private io: IntersectionObserver;
  private disposables: { dispose(): void }[] = [];
  private matCache = new Map<string, THREE.Material>();
  private lampMat = new THREE.MeshBasicMaterial({ color: '#d9d9cf' });
  private world = new THREE.Group();
  private pickGroup = new THREE.Group();
  private pins = new THREE.Group();
  private crowd = new THREE.Group();
  private fx = new THREE.Group();
  private highlight: THREE.LineSegments | null = null;
  private plots = new Map<PartId, Plot>();
  private fanSlots = new Map<string, { pos: THREE.Vector3[]; capacity: number }>();
  private spinners: { obj: THREE.Object3D; speed: number }[] = [];
  private stadium: Stadium | null = null;
  private weather: Weather = 'sunny';
  private attendance: number | null = null;
  private editMode = false;
  private selected: PartId | null = null;
  private hemi = new THREE.HemisphereLight(0xffffff, 0x6d7a5a, 1.2);
  private sun = new THREE.DirectionalLight(0xfff2dd, 2.2);
  private spots: THREE.SpotLight[] = [];
  private sky: THREE.Mesh;
  private rain: THREE.LineSegments;
  private badgeTex: THREE.Texture | null = null;
  private anim: ((t: number, dt: number) => boolean) | null = null;
  private animStart = 0;
  private elapsed = 0;
  private downAt: { x: number; y: number; t: number } | null = null;
  onPick?: (part: PartId | null) => void;
  /** called when the flyover or ceremony ends (by itself or skipped) */
  onAnimEnd?: () => void;

  constructor(private canvas: HTMLCanvasElement, private opts: StadiumViewOptions) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;

    this.camera.layers.enable(L_PLAIN);
    this.camera.position.set(58, 40, 76);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 2, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 18;
    this.controls.maxDistance = 330;
    this.controls.maxPolarAngle = 1.45;
    this.controls.screenSpacePanning = false;
    this.controls.addEventListener('change', () => this.clampTarget());

    this.scene.add(this.hemi);
    this.sun.position.set(80, 140, 60);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -170; sc.right = 170; sc.top = 170; sc.bottom = -170; sc.near = 10; sc.far = 400;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.4;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun);

    // sky dome
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(900, 24, 12),
      new THREE.ShaderMaterial({
        uniforms: { top: { value: new THREE.Color() }, bottom: { value: new THREE.Color() } },
        vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying float h; void main(){ gl_FragColor = vec4(mix(bottom, top, smoothstep(-0.05, 0.5, h)), 1.0); }',
        side: THREE.BackSide, depthWrite: false, fog: false,
      }),
    );
    this.sky.layers.set(L_PLAIN);
    this.scene.add(this.sky);

    // rain
    const N = 2400;
    const pos = new Float32Array(N * 6);
    const r = rand(9);
    for (let i = 0; i < N; i++) {
      const x = (r() - 0.5) * 260, y = r() * 90, z = (r() - 0.5) * 200;
      pos.set([x, y, z, x - 0.25, y - 2.2, z], i * 6);
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: '#e4ebef', transparent: true, opacity: 0.45 }));
    this.rain.layers.set(L_PLAIN);
    this.rain.frustumCulled = false;
    this.scene.add(this.rain);

    this.pickGroup.layers.set(L_PICK);
    this.scene.add(this.world, this.pickGroup, this.pins, this.crowd, this.fx);

    if (opts.badgeUrl) {
      new THREE.TextureLoader().load(opts.badgeUrl, (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        this.badgeTex = t;
        if (this.stadium) this.setStadium(this.stadium);
      });
    }

    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointerup', this.onUp);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.io = new IntersectionObserver((e) => { this.visible = e[0]?.isIntersecting ?? true; });
    this.io.observe(canvas);
    this.resize();
    this.setWeather('sunny');
    this.loop();
  }

  // ---- public API ---------------------------------------------------------

  track<T extends { dispose(): void }>(x: T): T { this.disposables.push(x); return x; }

  material(key: string): THREE.Material {
    if (key === 'lamp') return this.lampMat;
    let m = this.matCache.get(key);
    if (!m) {
      if (key === 'glass') m = toon('#9fd6ea', { opacity: 0.55 });
      else if (key === 'tunnel') m = toon(this.opts.primary, { side: THREE.DoubleSide });
      else m = toon(key);
      this.matCache.set(key, m);
    }
    return m;
  }

  setStadium(s: Stadium) {
    this.stadium = s;
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    for (const g of [this.world, this.pickGroup, this.pins, this.crowd]) g.clear();
    this.plots.clear();
    this.fanSlots.clear();
    this.spinners = [];
    if (this.highlight) { this.scene.remove(this.highlight); this.highlight = null; }
    this.buildGround(s);
    this.buildPitch(s);
    const shapes = {} as Record<SideId, SideShape>;
    for (const side of SIDES) shapes[side] = this.buildSide(s, side);
    for (const c of CORNERS) this.buildCorner(s, c, shapes);
    this.buildRailing(s);
    this.buildDugouts(s);
    this.buildFloodlights(s, shapes);
    this.buildExtras(s, shapes);
    this.buildTrainingAndAcademy();
    this.buildTrees();
    for (const b of s.builds) this.buildConstruction(b.part);
    this.buildPins(s);
    this.applyCrowd();
    this.select(this.selected);
    this.applyLamps();
    this.renderer.shadowMap.needsUpdate = true;
  }

  setWeather(w: Weather) {
    this.weather = w;
    const sky = this.sky.material as THREE.ShaderMaterial;
    const night = w === 'evening';
    if (w === 'sunny') {
      sky.uniforms.top.value.set('#4f9fe6'); sky.uniforms.bottom.value.set('#d8eef7');
      this.hemi.intensity = 1.25; this.hemi.color.set('#ffffff'); this.hemi.groundColor.set('#6d7a5a');
      this.sun.intensity = 2.3; this.sun.color.set('#fff1d8'); this.sun.position.set(80, 140, 60);
      this.scene.fog = null;
    } else if (w === 'drizzle') {
      sky.uniforms.top.value.set('#7d878e'); sky.uniforms.bottom.value.set('#b9c0c4');
      this.hemi.intensity = 1.7; this.hemi.color.set('#e8eef2'); this.hemi.groundColor.set('#5d665a');
      this.sun.intensity = 0.55; this.sun.color.set('#ffffff'); this.sun.position.set(40, 160, 30);
      this.scene.fog = new THREE.Fog('#aab3b8', 140, 520);
    } else {
      sky.uniforms.top.value.set('#060b22'); sky.uniforms.bottom.value.set('#24305a');
      this.hemi.intensity = 0.38; this.hemi.color.set('#8ea3ff'); this.hemi.groundColor.set('#1a2118');
      this.sun.intensity = 0.25; this.sun.color.set('#9fb3ff'); this.sun.position.set(-60, 120, -80);
      this.scene.fog = new THREE.Fog('#1a2240', 260, 700);
    }
    this.rain.visible = w === 'drizzle';
    this.ink.mat.uniforms.fadeFar.value = w === 'drizzle' ? 380 : 520;
    this.ink.mat.uniforms.strength.value = night ? 0.7 : 0.92;
    this.applyLamps();
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** null = no match today (empty ground) */
  setCrowd(attendance: number | null) {
    this.attendance = attendance;
    this.applyCrowd();
  }

  setEditMode(on: boolean) {
    this.editMode = on;
    this.pins.visible = on;
    if (!on) this.select(null);
  }

  select(part: PartId | null) {
    this.selected = part;
    if (this.highlight) { this.scene.remove(this.highlight); this.highlight = null; }
    const plot = part && this.plots.get(part);
    if (!plot) return;
    const geo = this.track(new THREE.EdgesGeometry(new THREE.BoxGeometry(plot.size.x + 1, plot.size.y + 1, plot.size.z + 1)));
    const line = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: '#c6f432', depthTest: false, transparent: true }));
    line.position.copy(plot.center);
    line.position.y += plot.size.y / 2;
    line.rotation.y = plot.ry;
    line.layers.set(L_PLAIN);
    line.renderOrder = 10;
    this.highlight = line;
    this.scene.add(line);
  }

  /** move the camera to look at a part */
  focus(part: PartId) {
    const plot = this.plots.get(part);
    if (!plot) return;
    const from = this.camera.position.clone();
    const fromT = this.controls.target.clone();
    const target = plot.center.clone().setY(plot.size.y * 0.4);
    const dist = Math.max(30, Math.max(plot.size.x, plot.size.z) * 0.9 + plot.size.y);
    const to = target.clone().add(plot.front.clone().multiplyScalar(dist)).setY(target.y + dist * 0.55);
    this.play((t) => {
      const k = Math.min(1, t / 1.2);
      const e = k * k * (3 - 2 * k);
      this.camera.position.lerpVectors(from, to, e);
      this.controls.target.lerpVectors(fromT, target, e);
      return k < 1;
    }, false);
  }

  flyover() {
    const T = 26;
    const startAngle = Math.atan2(this.camera.position.x, this.camera.position.z);
    this.play((t) => {
      const k = t / T;
      const a = startAngle + k * Math.PI * 2.1;
      // a low swoop over the pitch in the middle of the tour
      const low = Math.exp(-((k - 0.55) ** 2) / 0.012);
      const radius = THREE.MathUtils.lerp(150 + 30 * Math.sin(k * 7), 58, low);
      const height = THREE.MathUtils.lerp(48 + 22 * Math.sin(k * 5 + 1), 9, low);
      this.camera.position.set(Math.sin(a) * radius, height, Math.cos(a) * radius);
      this.controls.target.set(Math.sin(a + 0.6) * 20 * low, 3, Math.cos(a + 0.6) * 12 * low);
      return k < 1;
    }, true);
  }

  /** ribbon cutting + fireworks + camera sweep for a finished upgrade (~8.5 s) */
  ceremony(part: PartId) {
    const plot = this.plots.get(part);
    if (!plot) return;
    this.fx.clear();
    const front = plot.front.clone();
    const side = new THREE.Vector3(front.z, 0, -front.x); // along the building
    // the manager stands in front of the new part, ribbon between two posts
    const spot = isSide(part) || isCorner(part)
      ? plot.center.clone().add(front.clone().multiplyScalar(plot.size.z / 2 + 2.5)).setY(0)
      : plot.center.clone().add(front.clone().multiplyScalar(plot.size.z / 2 + 4)).setY(0);
    const man = new Character({ appearance: managerAppearance(), outfit: { kind: 'casual' }, mood: 'happy' });
    man.root.scale.setScalar(1.55);
    man.root.position.copy(spot).add(front.clone().multiplyScalar(1.6));
    man.root.lookAt(man.root.position.clone().add(front));
    man.root.traverse((o) => { o.layers.set(L_INK); if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    this.fx.add(man.root);
    const b = new Batch(this);
    for (const s of [-1, 1]) {
      const p = spot.clone().add(side.clone().multiplyScalar(s * 2.2));
      b.post(0.18, 0.18, 0, 1.6, '#c9a227', p.x, p.z);
    }
    const posts = b.build();
    this.fx.add(posts);
    const ribbonMat = toon(this.opts.primary);
    const halves: THREE.Mesh[] = [];
    for (const s of [-1, 1]) {
      const g = this.track(new THREE.BoxGeometry(2.2, 0.32, 0.05));
      g.translate(-1.1 * s, 0, 0); // pivot at the post
      const m = new THREE.Mesh(g, ribbonMat);
      const p = spot.clone().add(side.clone().multiplyScalar(s * 2.2));
      m.position.set(p.x, 1.35, p.z);
      m.lookAt(m.position.clone().add(front));
      halves.push(m);
      this.fx.add(m);
    }
    // fireworks
    const fw = this.fireworks(plot);
    const camA = spot.clone().add(front.clone().multiplyScalar(9)).add(side.clone().multiplyScalar(3)).setY(3.2);
    const lookA = spot.clone().setY(1.7);
    const sweepY = Math.max(10, plot.size.y * 0.7);
    const sweepDist = Math.max(32, plot.size.y * 1.6 + 18);
    const lookB = plot.center.clone().setY(plot.size.y * 0.5);
    const half = Math.max(12, plot.size.x / 2);
    const camB = lookB.clone().add(front.clone().multiplyScalar(sweepDist)).add(side.clone().multiplyScalar(-half)).setY(sweepY);
    const camC = lookB.clone().add(front.clone().multiplyScalar(sweepDist * 0.8)).add(side.clone().multiplyScalar(half)).setY(sweepY * 1.3);
    let cut = false;
    const ease = (k: number) => k * k * (3 - 2 * k);
    this.play((t, dt) => {
      man.update(dt);
      if (t < 1.6) {
        man.pose = 'wave';
      } else if (t < 2.4) {
        man.pose = 'handshake';
      } else if (!cut) {
        cut = true;
        man.pose = 'celebrate';
      }
      if (cut) {
        // ribbon halves fall away
        const k = Math.min(1, (t - 2.4) / 0.8);
        halves.forEach((h, i) => { h.rotation.z = (i ? -1 : 1) * k * 1.3; });
      }
      fw(t - 2.4, dt);
      if (t < 2.6) {
        this.camera.position.copy(camA);
        this.controls.target.copy(lookA);
      } else if (t < 4.2) {
        const k = ease((t - 2.6) / 1.6);
        this.camera.position.lerpVectors(camA, camB, k);
        this.controls.target.lerpVectors(lookA, lookB, k);
      } else {
        const k = ease(Math.min(1, (t - 4.2) / 4.3));
        this.camera.position.lerpVectors(camB, camC, k);
        this.controls.target.copy(lookB);
      }
      this.renderer.shadowMap.needsUpdate = true;
      return t < 8.6;
    }, true, () => this.fx.clear());
  }

  stopAnimation() {
    if (!this.anim) return;
    this.anim = null;
    this.controls.enabled = true;
    this.endCb?.();
    this.endCb = null;
    this.onAnimEnd?.();
  }

  get animating() { return this.anim !== null; }

  /** a still image of the ground from the classic three-quarter angle */
  snapshot(type = 'image/jpeg'): string {
    const p = this.camera.position.clone();
    const t = this.controls.target.clone();
    const pinsVisible = this.pins.visible;
    const hl = this.highlight?.visible;
    this.pins.visible = false;
    if (this.highlight) this.highlight.visible = false;
    this.camera.position.set(122, 84, 142);
    this.camera.lookAt(0, 2, 0);
    this.renderer.shadowMap.needsUpdate = true;
    this.ink.render(this.renderer, this.scene, this.camera);
    const url = this.canvas.toDataURL(type, 0.85);
    this.camera.position.copy(p);
    this.controls.target.copy(t);
    this.camera.lookAt(t);
    this.pins.visible = pinsVisible;
    if (this.highlight && hl !== undefined) this.highlight.visible = hl;
    return url;
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.io.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointerup', this.onUp);
    this.controls.dispose();
    for (const d of this.disposables) d.dispose();
    this.ink.dispose();
    this.renderer.dispose();
  }

  // ---- loop / input -------------------------------------------------------

  private endCb: (() => void) | null = null;

  private play(fn: (t: number, dt: number) => boolean, lock: boolean, onEnd?: () => void) {
    if (this.anim) this.stopAnimation();
    this.anim = fn;
    this.animStart = this.elapsed;
    this.controls.enabled = !lock;
    this.endCb = onEnd ?? null;
  }

  private clampTarget() {
    const t = this.controls.target;
    t.x = THREE.MathUtils.clamp(t.x, -140, 140);
    t.z = THREE.MathUtils.clamp(t.z, -140, 140);
    t.y = THREE.MathUtils.clamp(t.y, 0, 30);
  }

  private resize() {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    const v = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.ink.setSize(v.x, v.y, this.renderer.getPixelRatio());
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.8 ? 52 : 40;
    this.camera.updateProjectionMatrix();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    this.timer.update();
    const dt = Math.min(0.05, this.timer.getDelta());
    this.elapsed += dt;
    if (!this.visible) return;
    if (this.anim) {
      const keep = this.anim(this.elapsed - this.animStart, dt);
      this.camera.lookAt(this.controls.target);
      if (!keep) this.stopAnimation();
    } else {
      this.controls.update();
    }
    for (const s of this.spinners) s.obj.rotation.y += s.speed * dt;
    if (this.rain.visible) {
      const a = this.rain.geometry.attributes.position as THREE.BufferAttribute;
      const arr = a.array as Float32Array;
      for (let i = 0; i < arr.length; i += 6) {
        let y = arr[i + 1] - 55 * dt;
        if (y < 0) y += 90;
        arr[i + 1] = y; arr[i + 4] = y - 2.2;
      }
      a.needsUpdate = true;
      this.rain.position.set(this.controls.target.x, 0, this.controls.target.z);
    }
    if (this.highlight) (this.highlight.material as THREE.LineBasicMaterial).opacity = 0.6 + 0.4 * Math.sin(this.elapsed * 5);
    if (this.pins.visible) this.pins.children.forEach((p, i) => { p.position.y = (p.userData.baseY as number) + Math.sin(this.elapsed * 2.4 + i) * 0.5; });
    this.ink.render(this.renderer, this.scene, this.camera);
  };

  private onDown = (e: PointerEvent) => {
    this.downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (this.anim && !this.controls.enabled) this.stopAnimation();
  };

  private onUp = (e: PointerEvent) => {
    const d = this.downAt;
    this.downAt = null;
    if (!d || !this.editMode || this.anim) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8 || performance.now() - d.t > 600) return; // that was a drag
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.layers.set(L_PICK);
    ray.setFromCamera(ndc, this.camera);
    const hits = ray.intersectObjects(this.pickGroup.children, false);
    // small things sit inside big things (tunnel in the main stand): prefer the smallest box hit
    let best: PartId | null = null;
    let bestVol = Infinity;
    for (const h of hits) {
      const vol = h.object.userData.vol as number;
      if (vol < bestVol) { bestVol = vol; best = h.object.userData.part as PartId; }
    }
    this.onPick?.(best);
  };

  // ---- builders -----------------------------------------------------------

  private addPlot(part: PartId, plot: Plot) {
    this.plots.set(part, plot);
    const geo = this.track(new THREE.BoxGeometry(plot.size.x + 2, Math.max(2, plot.size.y + 1), plot.size.z + 2));
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ visible: false }));
    m.position.copy(plot.center);
    m.position.y += Math.max(2, plot.size.y + 1) / 2;
    m.rotation.y = plot.ry;
    m.layers.set(L_PICK);
    m.userData = { part, vol: plot.size.x * Math.max(1, plot.size.y) * plot.size.z };
    m.updateMatrixWorld();
    this.pickGroup.add(m);
  }

  private plotFor(x: number, z: number, w: number, h: number, d: number, ry = 0): Plot {
    const center = new THREE.Vector3(x, 0, z);
    const front = new THREE.Vector3(-x, 0, -z).normalize();
    return { center, size: new THREE.Vector3(w, h, d), ry, front };
  }

  private buildGround(s: Stadium) {
    const tex = this.track(groundTexture('grass'));
    tex.repeat.set(60, 60);
    const ground = new THREE.Mesh(this.track(new THREE.PlaneGeometry(1400, 1400)), new THREE.MeshToonMaterial({ color: '#ffffff', map: tex }));
    this.track(ground.material as THREE.Material);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.05;
    ground.receiveShadow = true;
    ground.layers.set(L_PLAIN);
    this.world.add(ground);
    // paths from the car park and to the main stand
    const b = new Batch(this);
    b.box(130, 0.06, 5, '#c9bfa8', -40, 0.0, -72);
    b.box(5, 0.06, 140, '#c9bfa8', -96, 0.0, 0);
    this.world.add(b.build(L_PLAIN, false));
    void s;
  }

  private buildPitch(s: Stadium) {
    const tex = this.track(pitchTexture(s.levels.pitch, 3));
    const mat = this.track(new THREE.MeshToonMaterial({ color: '#ffffff', map: tex }));
    const pitch = new THREE.Mesh(this.track(new THREE.PlaneGeometry(112, 112 * (704 / 1024))), mat);
    pitch.rotation.x = -Math.PI / 2;
    pitch.position.y = 0.02;
    pitch.receiveShadow = true;
    pitch.layers.set(L_PLAIN);
    this.world.add(pitch);
    // goals
    const b = new Batch(this);
    const netTex = this.track(netTexture());
    netTex.repeat.set(8, 4);
    const netMat = this.track(new THREE.MeshBasicMaterial({ map: netTex, transparent: true, side: THREE.DoubleSide, depthWrite: false, color: '#ffffff' }));
    const saggy = s.levels.pitch === 0;
    for (const sx of [-1, 1]) {
      const gx = sx * HALF_L;
      for (const sz of [-1, 1]) b.post(0.16, 0.16, 0, 2.44, '#f6f6f0', gx, sz * 3.66);
      b.box(0.16, 0.16, 7.48, '#f6f6f0', gx, 2.44, 0);
      // stanchions at the back
      const back = gx + sx * 2;
      for (const sz of [-1, 1]) b.post(0.08, 0.08, 0, saggy ? 1.6 : 2.2, '#d8d8d0', back, sz * 3.66);
      // net: roof, back and sides with some sag on the muddy pitch
      const netGeo = this.track(new THREE.PlaneGeometry(1, 1, 8, 6));
      const pos = netGeo.attributes.position as THREE.BufferAttribute;
      // build a box-shaped net from one plane per face
      const faces: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [
        // origin, u, v
        [new THREE.Vector3(gx, 2.44, -3.66), new THREE.Vector3(0, 0, 7.32), new THREE.Vector3(sx * 2, (saggy ? 1.6 : 2.2) - 2.44, 0)],
        [new THREE.Vector3(back, saggy ? 1.6 : 2.2, -3.66), new THREE.Vector3(0, 0, 7.32), new THREE.Vector3(0, -(saggy ? 1.6 : 2.2), 0)],
        [new THREE.Vector3(gx, 2.44, -3.66), new THREE.Vector3(sx * 2, (saggy ? 1.6 : 2.2) - 2.44, 0), new THREE.Vector3(0, -2.44, 0)],
        [new THREE.Vector3(gx, 2.44, 3.66), new THREE.Vector3(sx * 2, (saggy ? 1.6 : 2.2) - 2.44, 0), new THREE.Vector3(0, -2.44, 0)],
      ];
      for (const [o, u, v] of faces) {
        const g = netGeo.clone();
        const p = g.attributes.position as THREE.BufferAttribute;
        const uv = g.attributes.uv as THREE.BufferAttribute;
        for (let i = 0; i < p.count; i++) {
          const a = uv.getX(i), c = 1 - uv.getY(i);
          const sag = (saggy ? 0.45 : 0.12) * Math.sin(Math.PI * a) * Math.sin(Math.PI * c);
          const q = o.clone().addScaledVector(u, a).addScaledVector(v, c);
          q.y -= sag;
          q.x += sx * sag * 0.6;
          p.setXYZ(i, q.x, q.y, q.z);
        }
        this.track(g);
        const m = new THREE.Mesh(g, netMat);
        m.layers.set(L_PLAIN);
        this.world.add(m);
      }
      void pos;
    }
    // corner flags
    for (const fx of [-1, 1]) for (const fz of [-1, 1]) {
      b.post(0.06, 0.06, 0, 1.5, '#f0f0e8', fx * HALF_L, fz * HALF_W);
      b.box(0.04, 0.4, 0.5, s.levels.pitch === 0 ? '#e8d24a' : this.opts.primary, fx * HALF_L, 1.3, fz * HALF_W + 0.25);
    }
    this.world.add(b.build());
    this.addPlot('pitch', { center: new THREE.Vector3(0, 0, 0), size: new THREE.Vector3(100, 0.3, 64), ry: 0, front: new THREE.Vector3(0.6, 0, 0.8).normalize() });
  }

  /** Builds one side at its level in local space. Returns its shape. */
  private sideGeometry(b: Batch, level: number, len: number, name: string, main: boolean, s?: Stadium): { shape: SideShape; texts: THREE.Mesh[] } {
    const P = this.opts.primary;
    const S2 = this.opts.secondary;
    const concrete = '#bdb8ac';
    const clad = '#d9dcd8';
    const rows: Row[] = [];
    const texts: THREE.Mesh[] = [];
    let depth = 3, height = 0;
    let roofFront: { y: number; z: number } | undefined;
    const tierRows = (n: number, y0: number, z0: number, d: number, rise: number, l: number, seats: string | null, base = 0) => {
      for (let i = 0; i < n; i++) {
        const top = y0 + (i + 1) * rise;
        const z = z0 + i * d + d / 2;
        b.box(l, top - base, d, concrete, 0, (top + base) / 2, z);
        if (seats) {
          const blocks = Math.max(3, Math.round(l / 22));
          const gap = 1.3;
          const bl = (l - gap * (blocks + 1)) / blocks;
          for (let k = 0; k < blocks; k++) {
            const x = -l / 2 + gap + bl / 2 + k * (bl + gap);
            b.box(bl, 0.42, 0.4, (i % 9 === 4 && k % 2 === 0) ? S2 : seats, x, top + 0.21, z + 0.12);
          }
        }
        rows.push({ y: top, z, x0: -l / 2 + 1, x1: l / 2 - 1, seated: !!seats });
      }
      return { top: y0 + n * rise, back: z0 + n * d };
    };
    const fascia = (l: number, y: number, z: number, h = 1.6) => {
      const fg = luminance(P) > 0.55 ? '#1a1a1a' : '#ffffff';
      const tex = this.track(textTex(name.toUpperCase(), P, fg));
      const m = new THREE.Mesh(this.track(new THREE.PlaneGeometry(l, h)), this.track(new THREE.MeshToonMaterial({ map: tex })));
      m.position.set(0, y, z - 0.02);
      m.rotation.y = Math.PI; // face the pitch (local -z)
      m.layers.set(L_PLAIN);
      texts.push(m);
      b.box(l, h + 0.3, 0.3, P, 0, y, z + 0.16);
    };
    const roof = (l: number, zBack: number, yBack: number, zFront: number, yFront: number, posts: boolean) => {
      b.slab(l + 1, zBack, yBack, zFront, yFront, 0.35, clad);
      b.slab(l + 1, zBack, yBack + 0.3, zFront, yFront + 0.3, 0.1, P);
      if (posts) for (let x = -l / 2 + 2; x <= l / 2 - 1; x += 13) b.post(0.35, 0.35, 0, yFront, '#8a8f92', x, zFront + 0.4);
      roofFront = { y: yFront, z: zFront };
      fascia(l * 0.98, yFront - 0.6, zFront - 0.05);
    };
    const endWalls = (l: number, zFront: number, zBack: number, top: number) => {
      for (const sx of [-1, 1]) b.box(0.5, top, zBack - zFront, clad, sx * (l / 2 + 0.25), top / 2, (zFront + zBack) / 2);
    };

    if (level === 0) {
      for (let k = 0; k < 2; k++) rows.push({ y: 0, z: 0.9 + k * 0.9, x0: -len * 0.42, x1: len * 0.42, seated: false });
    } else if (level === 1) {
      const l = len * 0.84;
      const shape = new THREE.Shape([new THREE.Vector2(0.6, 0), new THREE.Vector2(8, 2.6), new THREE.Vector2(9.6, 2.6), new THREE.Vector2(11.5, 0)]);
      const g = new THREE.ExtrudeGeometry(shape, { depth: l, bevelEnabled: false });
      g.rotateY(-Math.PI / 2);
      g.translate(l / 2, 0, 0);
      b.add(g, '#8dbb55');
      g.dispose();
      for (let k = 0; k < 5; k++) { const z = 1.4 + k * 1.5; rows.push({ y: (z - 0.6) * 2.6 / 7.4, z, x0: -l / 2 + 2, x1: l / 2 - 2, seated: false }); }
      depth = 11.5; height = 2.6;
    } else if (level === 2) {
      const l = len * 0.6;
      const t = tierRows(7, 0, 1.2, 0.75, 0.38, l, null);
      for (let i = 1; i < 7; i += 2) {
        const r = rows[i];
        b.box(l - 2, 0.08, 0.08, '#6d7276', 0, r.y + 1.0, r.z - 0.3);
        for (let x = -l / 2 + 2; x < l / 2 - 1; x += 6) b.post(0.08, 0.08, r.y, r.y + 1.0, '#6d7276', x, r.z - 0.3);
      }
      b.box(l, 1.2, 0.2, '#8d8a80', 0, t.top + 0.6, t.back + 0.1);
      depth = t.back + 0.3; height = t.top + 1.2;
    } else if (level === 3) {
      const l = len * 0.75;
      const t = tierRows(10, 0, 1.2, 0.75, 0.36, l, null);
      const wallTop = t.top + 4;
      b.box(l, wallTop, 0.4, clad, 0, wallTop / 2, t.back + 0.2);
      endWalls(l, 1.2, t.back + 0.4, wallTop - 0.5);
      roof(l, t.back + 0.6, wallTop, 0.6, t.top + 2.6, true);
      depth = t.back + 0.6; height = wallTop;
    } else if (level === 4) {
      const l = len * 0.8;
      b.box(l, 1.3, 0.35, clad, 0, 0.65, 1.3);
      const t = tierRows(12, 1.2, 1.5, 0.8, 0.42, l, P);
      const wallTop = t.top + 4.5;
      b.box(l, wallTop, 0.5, clad, 0, wallTop / 2, t.back + 0.25);
      b.box(l, 1.2, 0.55, P, 0, wallTop - 2.2, t.back + 0.3);
      endWalls(l, 1.3, t.back + 0.5, wallTop - 0.4);
      roof(l, t.back + 0.8, wallTop, 0.3, t.top + 3.4, false);
      depth = t.back + 0.8; height = wallTop;
    } else {
      const big = level === 6;
      const l = big ? len + 4 : len * 0.94;
      b.box(l, 1.3, 0.35, clad, 0, 0.65, 1.3);
      const lower = tierRows(big ? 14 : 11, 1.2, 1.5, 0.8, 0.42, l, P);
      const bandH = big ? 3.6 : 2.8;
      const upperZ = lower.back - (big ? 1 : 2);
      // concourse / boxes band
      if (big) {
        b.box(l * 0.96, bandH - 0.6, 2.2, 'glass', 0, lower.top + bandH / 2, upperZ + 1.1);
        for (let x = -l * 0.48; x <= l * 0.48; x += 4.5) b.post(0.18, 0.25, lower.top + 0.3, lower.top + bandH - 0.3, '#2c3236', x, upperZ + 0.05);
        b.box(l, 0.35, 2.6, '#2c3236', 0, lower.top + 0.15, upperZ + 1.2);
      } else {
        b.box(l, bandH, 1.2, P, 0, lower.top + bandH / 2, upperZ + 0.4);
      }
      const upper = tierRows(big ? 20 : 14, lower.top + bandH, upperZ + 1.2, 0.85, big ? 0.6 : 0.55, l, P, lower.top);
      const wallTop = upper.top + 4.5;
      b.box(l, wallTop, 0.6, clad, 0, wallTop / 2, upper.back + 0.3);
      for (let y = 4; y < wallTop - 2; y += 5) b.box(l + 0.3, 1, 1.0, y % 10 === 4 ? P : '#bfc3c0', 0, y, upper.back + 0.3);
      endWalls(l, 1.3, upper.back + 0.6, wallTop - 0.5);
      roof(l, upper.back + 1, wallTop + 0.5, 0.2, upper.top + 3.8, false);
      if (big) {
        // roof truss
        b.add(unitCyl(10), '#e9ece8', 0, upper.top + 7.4, 6, 0, 0, Math.PI / 2, 0.7, l + 2, 0.7);
        for (let x = -l / 2; x <= l / 2; x += 8) b.slab(0.3, 6, upper.top + 7.4, 1, upper.top + 4, 0.3, '#e9ece8', x);
      }
      depth = upper.back + 1; height = wallTop + (big ? 4 : 0.5);
    }

    // main stand extras
    if (main && s && level >= 4) {
      if (s.levels.tunnel) {
        b.box(4, 2.6, 1, '#22262a', 0, 1.3, 1.1);
        // half-tube canopy running out towards the pitch (local -z)
        b.add(unitCyl(12, 1, true, Math.PI), 'tunnel', 0, 0.05, -1.5, -Math.PI / 2, -Math.PI / 2, 0, 1.7, 5.5, 1.7);
      }
      if (s.levels.directorsBox) {
        const r = rows[Math.min(rows.length - 1, 8)];
        b.box(11, 2.4, 2.2, 'glass', 0, r.y + 1.4, r.z - 0.4);
        b.box(11.4, 0.3, 2.6, S2, 0, r.y + 2.75, r.z - 0.4);
        b.box(11.4, 0.3, 2.6, S2, 0, r.y + 0.15, r.z - 0.4);
      }
    }
    if (main && s?.levels.roofBadge && roofFront && this.badgeTex) {
      const rf = roofFront as { y: number; z: number };
      const m = new THREE.Mesh(this.track(new THREE.PlaneGeometry(7, 7)), this.track(new THREE.MeshBasicMaterial({ map: this.badgeTex, transparent: true, side: THREE.DoubleSide, alphaTest: 0.1 })));
      m.position.set(0, rf.y + 4.3, rf.z + 1.5);
      m.rotation.y = Math.PI;
      m.layers.set(L_PLAIN);
      texts.push(m);
      b.post(0.3, 0.3, rf.y, rf.y + 1, '#8a8f92', -2, rf.z + 1.6);
      b.post(0.3, 0.3, rf.y, rf.y + 1, '#8a8f92', 2, rf.z + 1.6);
    }
    return { shape: { depth, height, roofFront, rows, len }, texts };
  }

  private buildSide(s: Stadium, side: SideId): SideShape {
    const { pos, ry } = sideFrame(side);
    const level = s.levels[side];
    const len = SIDE_LEN[side];
    const b = new Batch(this);
    const { shape, texts } = this.sideGeometry(b, level, len, s.standNames[side], side === MAIN_SIDE, s);
    const g = b.build();
    for (const t of texts) g.add(t);
    g.position.copy(pos);
    g.rotation.y = ry;
    g.updateMatrixWorld(true);
    this.world.add(g);
    // fan slots in world space
    const slots: THREE.Vector3[] = [];
    const rr = rand(side.length * 97 + level);
    for (const row of shape.rows) {
      const step = row.seated ? (level >= 5 ? 0.8 : 0.62) : 0.75;
      for (let x = row.x0; x <= row.x1; x += step) {
        const jitter = row.seated ? 0 : (rr() - 0.5) * 0.4;
        const v = new THREE.Vector3(x + jitter, row.y + (row.seated ? -0.25 : 0), row.z + (row.seated ? 0.05 : (rr() - 0.5) * 0.3));
        slots.push(v.applyMatrix4(g.matrixWorld));
      }
    }
    const cap = levelInfo(s, side, level)?.capacity ?? 0;
    const open = buildFor(s, side) ? 0.4 : 1;
    this.fanSlots.set(side, { pos: slots, capacity: cap * open });
    // plot (centre of footprint)
    const out = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
    const center = pos.clone().addScaledVector(out, Math.max(3, shape.depth) / 2);
    this.addPlot(side, { center: shape.depth < 8 ? pos.clone().addScaledVector(out, 3) : center, size: new THREE.Vector3(Math.min(len, Math.max(shape.len, len * 0.85)), Math.max(3, shape.height), Math.max(8, shape.depth)), ry, front: out.clone().negate() });
    return shape;
  }

  private buildCorner(s: Stadium, c: CornerId, shapes: Record<SideId, SideShape>) {
    const [sx, sz] = CORNER_POS[c];
    const [a, bSide] = CORNER_SIDES[c];
    const diag = new THREE.Vector3(sx, 0, sz).normalize();
    const ry = Math.atan2(sx, sz);
    const level = Math.min(s.levels[a], s.levels[bSide], 5);
    const reach = Math.min(shapes[a].depth, shapes[bSide].depth);
    const base = new THREE.Vector3(sx * (RAIL_X - 4), 0, sz * (RAIL_Z - 4));
    const plotCenter = base.clone().addScaledVector(diag, 10 + reach / 2);
    if (s.levels[c] > 0) {
      const b = new Batch(this);
      const { shape } = this.sideGeometry(b, Math.min(level, 4), 30, '', false);
      const g = b.build();
      g.position.copy(base).addScaledVector(diag, 9);
      g.rotation.y = ry;
      g.updateMatrixWorld(true);
      this.world.add(g);
      const slots = shape.rows.flatMap((row) => {
        const out: THREE.Vector3[] = [];
        for (let x = row.x0; x <= row.x1; x += 0.7) out.push(new THREE.Vector3(x, row.y - (row.seated ? 0.25 : 0), row.z).applyMatrix4(g.matrixWorld));
        return out;
      });
      this.fanSlots.set(c, { pos: slots, capacity: buildFor(s, c) ? 0 : levelInfo(s, c, 1)?.capacity ?? 0 });
    }
    this.addPlot(c, { center: plotCenter, size: new THREE.Vector3(24, Math.max(4, Math.min(shapes[a].height, shapes[bSide].height)), Math.max(8, reach)), ry, front: diag.clone().negate() });
  }

  private buildRailing(s: Stadium) {
    const b = new Batch(this);
    const metal = s.levels.pitch >= 2;
    const railKey = metal ? '#dfe3e5' : '#e7e1cf';
    const segs: { side: SideId; a: THREE.Vector3; c: THREE.Vector3 }[] = [
      { side: 'north', a: new THREE.Vector3(-RAIL_X, 0, -RAIL_Z), c: new THREE.Vector3(RAIL_X, 0, -RAIL_Z) },
      { side: 'south', a: new THREE.Vector3(-RAIL_X, 0, RAIL_Z), c: new THREE.Vector3(RAIL_X, 0, RAIL_Z) },
      { side: 'east', a: new THREE.Vector3(RAIL_X, 0, -RAIL_Z), c: new THREE.Vector3(RAIL_X, 0, RAIL_Z) },
      { side: 'west', a: new THREE.Vector3(-RAIL_X, 0, -RAIL_Z), c: new THREE.Vector3(-RAIL_X, 0, RAIL_Z) },
    ];
    const adColors = [this.opts.primary, '#f4f1e6', this.opts.secondary, '#2b6cb0', '#f4f1e6', '#e0a526'];
    for (const seg of segs) {
      const len = seg.a.distanceTo(seg.c);
      const dir = seg.c.clone().sub(seg.a).normalize();
      const alongX = Math.abs(dir.x) > 0.5;
      const mid = seg.a.clone().add(seg.c).multiplyScalar(0.5);
      if (s.levels[seg.side] >= 4) {
        // advertising boards a little nearer the pitch
        const inward = alongX ? new THREE.Vector3(0, 0, -Math.sign(mid.z)) : new THREE.Vector3(-Math.sign(mid.x), 0, 0);
        const n = Math.floor(len / 6);
        for (let i = 0; i < n; i++) {
          const p = seg.a.clone().addScaledVector(dir, (i + 0.5) * (len / n)).addScaledVector(inward, 1.2);
          b.box(alongX ? len / n - 0.15 : 0.25, 0.9, alongX ? 0.25 : len / n - 0.15, adColors[i % adColors.length], p.x, 0.45, p.z);
        }
        continue;
      }
      for (let d = 0; d <= len; d += 3) {
        const p = seg.a.clone().addScaledVector(dir, d);
        b.post(0.12, 0.12, 0, 1.05, railKey, p.x, p.z);
      }
      for (const y of metal ? [1.0, 0.55] : [0.95]) {
        b.box(alongX ? len : 0.12, 0.12, alongX ? 0.12 : len, railKey, mid.x, y, mid.z);
      }
    }
    this.world.add(b.build());
  }

  private buildDugouts(s: Stadium) {
    const b = new Batch(this);
    const lv = s.levels.dugouts;
    for (const sx of [-1, 1]) {
      const x = sx * 8;
      const z = -RAIL_Z + 1.4; // pitch side of the rail
      if (lv === 0) {
        b.box(5, 2.2, 0.15, '#8a5a32', x, 1.1, z - 0.9);
        for (const e of [-1, 1]) b.box(0.15, 2.2, 1.8, '#7a4e2a', x + e * 2.45, 1.1, z);
        b.slab(5.4, z - 1, 2.35, z + 1, 2.05, 0.15, '#6e4524', x);
        b.box(4.6, 0.45, 0.5, '#9b6a3e', x, 0.25, z - 0.5);
      } else if (lv === 1) {
        b.box(6, 1.7, 2.2, '#a3553c', x, 0.85, z - 0.2);
        b.box(6.4, 0.25, 2.6, '#6b6f72', x, 1.8, z - 0.2);
        b.box(5.4, 1.0, 1.6, '#2a2a2a', x, 0.7, z + 0.3);
      } else {
        b.slab(7, z - 1.2, 0.2, z + 1.4, 2.2, 0.1, 'glass', x);
        for (let k = -2; k <= 2; k++) b.box(0.9, 0.9, 0.9, this.opts.primary, x + k * 1.1, 0.45, z - 0.5);
        b.box(7, 0.2, 2.6, '#3a3f44', x, 0.1, z);
      }
    }
    this.world.add(b.build());
    this.addPlot('dugouts', { center: new THREE.Vector3(0, 0, -RAIL_Z + 1.4), size: new THREE.Vector3(24, 2.5, 3), ry: 0, front: new THREE.Vector3(0, 0, 1) });
    // tunnel / directors' box / roof badge plots on the main stand
    const main = s.levels[MAIN_SIDE];
    this.addPlot('tunnel', { center: new THREE.Vector3(0, 0, -RAIL_Z - 1), size: new THREE.Vector3(5, 3, 5), ry: 0, front: new THREE.Vector3(0, 0, 1) });
    if (main >= 4) this.addPlot('directorsBox', { center: new THREE.Vector3(0, 4, -RAIL_Z - 8), size: new THREE.Vector3(11, 3, 3), ry: 0, front: new THREE.Vector3(0, 0, 1) });
    if (main >= 3) this.addPlot('roofBadge', { center: new THREE.Vector3(0, 10, -RAIL_Z - 2), size: new THREE.Vector3(8, 6, 3), ry: 0, front: new THREE.Vector3(0, 0, 1) });
  }

  private lampPositions: THREE.Vector3[] = [];

  private buildFloodlights(s: Stadium, shapes: Record<SideId, SideShape>) {
    const lv = s.levels.floodlights;
    const b = new Batch(this);
    this.lampPositions = [];
    if (lv === 1) {
      for (const sz of [-1, 1]) {
        const side: SideId = sz < 0 ? 'north' : 'south';
        const z = sz * (RAIL_Z + Math.max(2.5, shapes[side].depth + 2));
        const h = Math.max(16, shapes[side].height + 8);
        for (const x of [-42, -14, 14, 42]) {
          b.cyl(0.25, h, '#9aa0a4', x, h / 2, z, 8, 0.6);
          b.box(2.6, 1.4, 0.4, '#3a3f44', x, h + 0.4, z - sz * 0.3);
          b.box(2.3, 1.1, 0.12, 'lamp', x, h + 0.4, z - sz * 0.53);
          this.lampPositions.push(new THREE.Vector3(x, h, z));
        }
      }
    } else if (lv === 2) {
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const x = sx * (RAIL_X + 22), z = sz * (RAIL_Z + 18);
        const h = Math.max(40, Math.max(...SIDES.map((x2) => shapes[x2].height)) + 16);
        b.add(unitCyl(4, 0.45), '#c7ccce', x, h / 2, z, 0, Math.PI / 4, 0, 2.2, h, 2.2);
        const head = new THREE.Group();
        const hb = new Batch(this);
        hb.box(9, 6, 0.8, '#3a3f44', 0, 0, 0);
        for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) hb.box(1.7, 1.5, 0.2, 'lamp', -3.3 + i * 2.2, -1.8 + j * 1.8, -0.45);
        head.add(hb.build());
        head.position.set(x, h + 2, z);
        head.lookAt(0, 0, 0);
        head.rotateY(Math.PI);
        this.world.add(head);
        this.lampPositions.push(new THREE.Vector3(x, h + 2, z));
      }
    } else if (lv === 3) {
      for (const side of SIDES) {
        const sh = shapes[side];
        if (!sh.roofFront) continue;
        const { pos, ry } = sideFrame(side);
        const g = new THREE.Group();
        const lb = new Batch(this);
        lb.box(sh.len * 0.85, 0.5, 0.5, 'lamp', 0, sh.roofFront.y - 1.7, sh.roofFront.z + 0.2);
        g.add(lb.build(L_PLAIN));
        g.position.copy(pos);
        g.rotation.y = ry;
        this.world.add(g);
        const out = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
        this.lampPositions.push(pos.clone().addScaledVector(out, sh.roofFront.z).setY(sh.roofFront.y));
      }
    }
    this.world.add(b.build());
    const fx = RAIL_X + 22, fz = RAIL_Z + 18;
    this.addPlot('floodlights', { center: new THREE.Vector3(fx, 0, fz), size: new THREE.Vector3(6, lv ? 40 : 6, 6), ry: 0, front: new THREE.Vector3(-1, 0, -0.4).normalize() });
    // evening spotlights
    for (const sp of this.spots) { this.scene.remove(sp); this.scene.remove(sp.target); sp.dispose(); }
    this.spots = [];
    if (lv > 0) {
      const pts = this.lampPositions.length > 4
        ? [this.lampPositions[0], this.lampPositions[3], this.lampPositions[4], this.lampPositions[7]]
        : this.lampPositions;
      for (const p of pts) {
        const sp = new THREE.SpotLight(0xfff6dd, 0, 0, 0.75, 0.7, 0);
        sp.position.copy(p);
        sp.target.position.set(p.x * 0.15, 0, p.z * 0.15);
        this.scene.add(sp, sp.target);
        this.spots.push(sp);
      }
    }
  }

  private applyLamps() {
    const on = this.weather === 'evening' && (this.stadium?.levels.floodlights ?? 0) > 0;
    this.lampMat.color.set(on ? '#fffbe6' : '#cfd2cc');
    const n = this.spots.length || 1;
    for (const sp of this.spots) sp.intensity = on ? 7.5 / n : 0;
  }

  private buildExtras(s: Stadium, shapes: Record<SideId, SideShape>) {
    const L = s.levels;
    const P = this.opts.primary;
    const S2 = this.opts.secondary;
    const b = new Batch(this);
    const texts: THREE.Mesh[] = [];
    const sign = (text: string, x: number, y: number, z: number, w: number, h: number, ry: number, bg = P) => {
      const fg = luminance(bg) > 0.55 ? '#1a1a1a' : '#ffffff';
      const m = new THREE.Mesh(this.track(new THREE.PlaneGeometry(w, h)), this.track(new THREE.MeshToonMaterial({ map: this.track(textTex(text, bg, fg, 512, 128, 'bold 64px system-ui, sans-serif')) })));
      m.position.set(x, y, z);
      m.rotation.y = ry;
      m.layers.set(L_PLAIN);
      texts.push(m);
    };
    const windows = (x: number, z: number, w: number, floors: number, faceZ: number) => {
      for (let f = 0; f < floors; f++) for (let k = 0; k < Math.floor(w / 3); k++) {
        b.box(1.4, 1.3, 0.12, '#33414a', x - w / 2 + 1.6 + k * 3, 1.6 + f * 3.2, faceZ);
      }
      void z;
    };
    const plot = (part: PartId, h: number) => {
      const [x, z, w, d] = EXTRA_SPOTS[part]!;
      this.addPlot(part, this.plotFor(x, z, w, h, d));
    };
    // ---- welcome sign at the entrance
    {
      const x = -84, z = -66;
      const fancy = L[MAIN_SIDE] >= 4;
      b.post(0.4, 0.4, 0, fancy ? 5 : 3.2, fancy ? '#5e646a' : '#7a4e2a', x - 4.6, z);
      b.post(0.4, 0.4, 0, fancy ? 5 : 3.2, fancy ? '#5e646a' : '#7a4e2a', x + 4.6, z);
      b.box(10, 2.2, 0.25, fancy ? '#2c3236' : '#8a5a32', x, fancy ? 4 : 2.3, z);
      sign(`WELCOME TO ${s.name.toUpperCase()}`, x, fancy ? 4 : 2.3, z + 0.14, 9.4, 1.7, 0, fancy ? P : '#f4f1e6');
    }
    // ---- changing rooms
    {
      const [x, z] = EXTRA_SPOTS.changing!;
      if (L.changing === 0) {
        b.box(10, 3, 3.6, '#e9e4d6', x, 1.7, z);
        b.box(10.3, 0.25, 3.9, '#9aa4a8', x, 3.3, z);
        for (const k of [-3, 0, 3]) b.box(1.4, 1, 0.1, '#33414a', x + k, 2.1, z + 1.82);
        b.box(1, 2, 0.1, '#5b7fa3', x + 4.2, 1.2, z + 1.82);
        b.box(1.4, 0.3, 1, '#8a8f92', x + 4.2, 0.15, z + 2.4);
        for (const k of [-4.5, -1.5, 1.5, 4.5]) b.box(0.4, 0.3, 3.2, '#6b6f72', x + k, 0.15, z);
      } else if (L.changing === 1) {
        b.box(18, 4.5, 10, '#b5634a', x, 2.25, z);
        b.add(unitCyl(3, 1), '#5e646a', x, 5.6, z, Math.PI / 2, 0, Math.PI / 2, 5.6, 18.6, 2.4);
        windows(x, z, 18, 1, z + 5.05);
        sign('CHANGING ROOMS', x, 3.6, z + 5.1, 8, 1, 0);
      } else {
        b.box(22, 7, 13, '#eceeea', x, 3.5, z);
        b.box(22.4, 2.2, 13.4, P, x, 6, z);
        b.box(20, 3, 0.2, 'glass', x, 2.4, z + 6.55);
        sign('PLAYERS', x, 6, z + 6.75, 9, 1.4, 0);
      }
      plot('changing', [3, 5, 7][L.changing]);
    }
    // ---- offices + trophy room
    {
      const [x, z] = EXTRA_SPOTS.offices!;
      if (L.offices) {
        b.box(18, 7, 10, '#e2ddd0', x, 3.5, z);
        b.box(18.4, 0.5, 10.4, P, x, 7.1, z);
        windows(x, z, 18, 2, z + 5.05);
        sign('CLUB OFFICES', x, 5.9, z + 5.15, 7, 1, 0);
      }
      plot('offices', L.offices ? 7 : 2);
      const [tx, tz] = EXTRA_SPOTS.trophyRoom!;
      if (L.trophyRoom) {
        b.box(14, 5, 9, '#efe9da', tx, 2.5, tz);
        b.box(14.4, 0.6, 9.4, '#c9a227', tx, 5.2, tz);
        b.box(11, 3, 0.2, 'glass', tx, 2.2, tz + 4.55);
        // one cup per real trophy (up to 8 on show)
        const n = Math.min(8, this.opts.trophies);
        for (let i = 0; i < n; i++) {
          const cx = tx - (n - 1) * 0.65 + i * 1.3;
          b.box(0.9, 0.9, 0.9, '#6b4a2f', cx, 0.45, tz + 3.8);
          b.cyl(0.35, 0.7, '#e3b53b', cx, 1.4, tz + 3.8, 10, 1.3);
          b.cyl(0.12, 0.3, '#e3b53b', cx, 0.95, tz + 3.8, 8);
        }
        sign('TROPHY ROOM', tx, 4.2, tz + 4.65, 6, 0.9, 0, '#c9a227');
      }
      plot('trophyRoom', L.trophyRoom ? 5 : 2);
    }
    // ---- ticket office + turnstiles
    {
      const [x, z] = EXTRA_SPOTS.ticketOffice!;
      if (L.ticketOffice) {
        b.box(5, 3.2, 4, '#e7e2d3', x, 1.6, z);
        b.box(5.4, 0.3, 4.6, P, x, 3.35, z);
        b.box(2.6, 1, 0.1, '#33414a', x, 1.8, z + 2.02);
        sign('TICKETS', x, 2.8, z + 2.1, 3.2, 0.6, 0);
      }
      plot('ticketOffice', L.ticketOffice ? 3.3 : 2);
      const [tx, tz] = EXTRA_SPOTS.turnstiles!;
      if (L.turnstiles) {
        b.box(22, 3, 0.6, '#a9603f', tx, 1.5, tz);
        for (let k = 0; k < 4; k++) {
          b.box(2.2, 2.6, 2.2, '#5e646a', tx - 7.5 + k * 5, 1.3, tz + 1);
          b.box(1.2, 1.8, 0.1, '#2a2a2a', tx - 7.5 + k * 5, 1, tz + 2.12);
        }
      } else {
        b.post(0.4, 0.4, 0, 2, '#7a4e2a', tx - 2, tz);
        b.post(0.4, 0.4, 0, 2, '#7a4e2a', tx + 2, tz);
        b.box(3.4, 0.15, 0.1, '#9b6a3e', tx + 0.3, 1.4, tz + 1.4, 1.1);
        b.box(3.4, 0.15, 0.1, '#9b6a3e', tx + 0.3, 0.7, tz + 1.4, 1.1);
      }
      plot('turnstiles', 3);
    }
    // ---- shop
    {
      const [x, z] = EXTRA_SPOTS.shop!;
      if (L.shop === 1) {
        b.box(10, 4, 8, P, x, 2, z);
        b.box(10.4, 0.4, 8.4, '#f4f1e6', x, 4.2, z);
        b.box(6, 2.4, 0.1, 'glass', x, 1.5, z + 4.05);
        sign('CLUB SHOP', x, 3.4, z + 4.1, 6, 0.9, 0, S2);
      } else if (L.shop === 2) {
        b.box(24, 8, 14, '#eceeea', x, 4, z);
        b.box(24.4, 2.4, 14.4, P, x, 7, z);
        b.box(22, 4.6, 0.2, 'glass', x, 2.6, z + 7.05);
        sign('MEGASTORE', x, 7, z + 7.25, 12, 1.8, 0);
      }
      plot('shop', [2, 4.4, 8][L.shop]);
    }
    // ---- food
    {
      const [x, z] = EXTRA_SPOTS.food!;
      const face = -Math.PI / 2; // facing the ground (west)
      if (L.food >= 1) {
        for (let k = 0; k < 3; k++) {
          const kz = z - 8 + k * 8;
          b.box(3.5, 2.6, 3.2, '#f4f1e6', x, 1.3, kz);
          for (let st = 0; st < 5; st++) b.box(1.4, 0.15, 0.72, st % 2 ? '#f4f1e6' : P, x - 2.3, 2.45 - st * 0.0, kz - 1.44 + st * 0.72, 0, 0, -0.35);
        }
        sign('PIES · TEA', x - 1.8, 3.3, z, 6, 0.9, face);
      }
      if (L.food >= 2) {
        b.box(10, 5, 14, '#8e4a33', x + 10, 2.5, z);
        b.box(10.6, 0.5, 14.6, '#3b3f44', x + 10, 5.2, z);
        b.box(0.2, 2, 10, 'glass', x + 4.9, 2.2, z);
        sign('THE CLUB BAR', x + 4.75, 4.2, z, 8, 1.1, face);
      }
      plot('food', [2, 3, 5][L.food]);
    }
    // ---- scoreboard / big screen behind the east end
    {
      const east = shapes.east;
      const x = RAIL_X + Math.max(4, east.depth + 3);
      const h = Math.max(4, east.height + 2);
      if (L.screen === 1) {
        b.post(0.4, 0.4, 0, h, '#5e646a', x, -4);
        b.post(0.4, 0.4, 0, h, '#5e646a', x, 4);
        b.box(0.5, 3, 9, '#1d2126', x, h + 1.2, 0);
        sign('HOME 0 - 0 AWAY', x - 0.3, h + 1.2, 0, 8, 2.2, -Math.PI / 2, '#1d2126');
      } else if (L.screen === 2) {
        b.post(0.8, 0.8, 0, h + 2, '#5e646a', x, -7);
        b.post(0.8, 0.8, 0, h + 2, '#5e646a', x, 7);
        b.box(1, 9.5, 17, '#1d2126', x, h + 6, 0);
        const scr = new THREE.Mesh(this.track(new THREE.PlaneGeometry(15.5, 8.4)), this.badgeTex
          ? this.track(new THREE.MeshBasicMaterial({ map: this.badgeTex, color: '#ffffff' }))
          : this.track(new THREE.MeshBasicMaterial({ color: P })));
        scr.position.set(x - 0.52, h + 6, 0);
        scr.rotation.y = -Math.PI / 2;
        if (this.badgeTex) scr.scale.set(8.4 / 15.5, 1, 1);
        scr.layers.set(L_PLAIN);
        texts.push(scr);
      }
      this.addPlot('screen', { center: new THREE.Vector3(x, 0, 0), size: new THREE.Vector3(2, L.screen ? h + 8 : 3, 16), ry: 0, front: new THREE.Vector3(-1, 0, 0.2).normalize() });
    }
    // ---- car park
    {
      const [x, z, w, d] = EXTRA_SPOTS.carPark!;
      const lv = L.carPark;
      if (lv < 2) {
        const tex = this.track(groundTexture(lv === 0 ? 'gravel' : 'tarmac'));
        tex.repeat.set(w / 8, d / 8);
        const m = new THREE.Mesh(this.track(new THREE.PlaneGeometry(w, d)), this.track(new THREE.MeshToonMaterial({ map: tex })));
        m.rotation.x = -Math.PI / 2;
        m.position.set(x, 0.03, z);
        m.receiveShadow = true;
        m.layers.set(L_PLAIN);
        this.world.add(m);
        if (lv === 1) for (let k = -8; k <= 8; k++) for (const sx of [-1, 1]) b.box(5, 0.04, 0.18, '#f4f1e6', x + sx * 9, 0.06, z + k * 4.6);
      } else {
        for (let f = 0; f < 4; f++) {
          b.box(w, 0.6, d, '#b6b3aa', x, f * 3.4 + 0.3, z);
          for (const cx of [-w / 2 + 1, w / 2 - 1]) for (let k = -d / 2 + 2; k <= d / 2 - 2; k += 8) b.post(0.6, 0.6, f * 3.4, f * 3.4 + 3.4, '#9d9a92', x + cx, z + k);
        }
        b.box(w, 1.1, 0.3, P, x, 13.9, z + d / 2);
        b.box(w, 1.1, 0.3, P, x, 13.9, z - d / 2);
      }
      // cars
      const r = rand(77 + lv);
      const n = [9, 26, 48][lv];
      const colors = ['#c0392b', '#2e86de', '#f4f1e6', '#2d3436', '#f6b93b', '#27ae60', '#8e44ad', '#95a5a6'];
      for (let i = 0; i < n; i++) {
        const deck = lv === 2 ? Math.floor(r() * 4) : 0;
        const y = lv === 2 ? deck * 3.4 + 0.6 : 0;
        const cx = x + (r() < 0.5 ? -9 : 9) + (lv === 0 ? (r() - 0.5) * 10 : 0);
        const cz = z + (Math.floor(r() * 17) - 8) * 4.6 + (lv === 0 ? (r() - 0.5) * 3 : 0);
        const col = colors[Math.floor(r() * colors.length)];
        const rot = lv === 0 ? (r() - 0.5) * 0.8 : 0;
        b.box(4.2, 1, 1.9, col, cx, y + 0.75, cz, rot);
        b.box(2.2, 0.8, 1.7, col, cx + 0.2, y + 1.6, cz, rot);
        b.box(2.0, 0.6, 1.75, '#33414a', cx + 0.2, y + 1.6, cz, rot);
      }
      this.addPlot('carPark', this.plotFor(x, z, w, lv === 2 ? 14 : 2, d));
    }
    const g = b.build();
    for (const t of texts) g.add(t);
    this.world.add(g);
  }

  private buildTrainingAndAcademy() {
    const b = new Batch(this);
    const tl = Math.max(1, Math.min(10, this.opts.training));
    const al = Math.max(1, Math.min(10, this.opts.academy));
    const tex = this.track(pitchTexture(Math.min(4, 1 + Math.floor(tl / 3)), 5));
    const mat = this.track(new THREE.MeshToonMaterial({ map: tex }));
    const pitchGeo = this.track(new THREE.PlaneGeometry(56, 38));
    const pitches = 1 + Math.floor(tl / 4);
    for (let i = 0; i < pitches; i++) {
      const m = new THREE.Mesh(pitchGeo, mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(20 + i * 62, 0.03, 128);
      m.receiveShadow = true;
      m.layers.set(L_PLAIN);
      this.world.add(m);
    }
    // training building grows with the level
    const bw = 10 + tl * 2;
    b.box(bw, 3 + tl * 0.4, 10, '#e7e2d3', -20, (3 + tl * 0.4) / 2, 128);
    b.box(bw + 0.4, 0.5, 10.4, this.opts.primary, -20, 3 + tl * 0.4, 128);
    if (tl >= 6) b.box(bw - 2, 2, 0.2, 'glass', -20, 2, 133.1);
    // academy: building + small pitch
    const ax = -78, az = 120;
    b.box(8 + al * 1.6, 2.6 + al * 0.35, 9, '#d8d2c2', ax, (2.6 + al * 0.35) / 2, az);
    b.box(8.4 + al * 1.6, 0.4, 9.4, this.opts.secondary, ax, 2.6 + al * 0.35, az);
    if (al >= 3) {
      const m = new THREE.Mesh(this.track(new THREE.PlaneGeometry(36, 24)), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(ax, 0.03, az + 26);
      m.layers.set(L_PLAIN);
      this.world.add(m);
    }
    this.world.add(b.build());
  }

  private buildTrees() {
    const b = new Batch(this);
    const r = rand(1234);
    let placed = 0;
    while (placed < 46) {
      const a = r() * Math.PI * 2;
      const d = 175 + r() * 120;
      const x = Math.cos(a) * d * 1.15, z = Math.sin(a) * d;
      const s = 0.8 + r() * 0.7;
      b.cyl(0.7 * s, 4 * s, '#7a5434', x, 2 * s, z, 6);
      if (r() < 0.5) b.cyl(4 * s, 9 * s, r() < 0.5 ? '#3f7d3a' : '#4d8c3c', x, 8 * s, z, 7, 0);
      else b.add(unitCyl(7, 1), '#4f9442', x, 7 * s, z, 0, 0, 0, 4.2 * s, 6 * s, 4.2 * s);
      placed++;
    }
    this.world.add(b.build());
  }

  /** scaffolding + a tower crane (or a site fence for small jobs) */
  private buildConstruction(part: PartId) {
    const plot = this.plots.get(part);
    if (!plot) return;
    const g = new THREE.Group();
    const b = new Batch(this);
    const big = isSide(part) || isCorner(part) || part === 'carPark' || part === 'floodlights';
    const w = Math.max(8, plot.size.x * 0.9), d = Math.max(4, plot.size.z);
    const h = Math.max(6, plot.size.y + 3);
    if (part === 'pitch') {
      // diggers and piles of earth on the pitch
      for (const [x, z] of [[-20, 8], [18, -10]]) {
        b.cyl(5, 2.5, '#8a6a45', x, 1.25, z, 9, 0.3);
        b.box(5, 2, 3, '#f2c230', x + 8, 1.6, z);
        b.box(2, 1.6, 2.6, '#33414a', x + 9, 3.4, z);
        b.slab(0.6, -1, 2, -4, 3.5, 0.6, '#f2c230', x + 6);
      }
      for (let k = -4; k <= 4; k++) b.box(3, 1, 0.3, k % 2 ? '#e8732c' : '#f4f1e6', k * 3.2, 0.5, 26);
    } else if (big) {
      for (let x = -w / 2; x <= w / 2 + 0.01; x += 4) for (const z of [-d / 2, 0, d / 2]) b.post(0.18, 0.18, 0, h, '#c9c2b0', x, z);
      for (let y = 2; y <= h; y += 2.5) {
        b.box(w, 0.15, 0.15, '#c9c2b0', 0, y, -d / 2);
        b.box(w, 0.15, 0.15, '#c9c2b0', 0, y, d / 2);
        b.box(w, 0.12, 1.2, '#d9a441', 0, y - 0.1, -d / 2 - 0.4);
      }
      // tower crane
      const mastH = h + 22;
      const cx = w / 2 + 6, cz = d / 2 + 4;
      b.post(1.8, 1.8, 0, mastH, '#f2c230', cx, cz);
      for (let y = 2; y < mastH; y += 3) b.box(1.9, 0.2, 1.9, '#d1a21c', cx, y, cz);
      const jib = new THREE.Group();
      const jb = new Batch(this);
      jb.box(42, 1.3, 1.3, '#f2c230', -14, 0, 0);
      jb.box(3, 3, 3, '#e9ece8', 0, -1.6, 0);
      jb.box(4, 3, 2.6, '#9aa0a4', 10, -1.2, 0);
      jb.box(0.12, 14, 0.12, '#33414a', -26, -7.5, 0);
      jb.box(1.2, 1, 1.2, '#e8732c', -26, -15, 0);
      jb.post(0.3, 0.3, 0.6, 6, '#f2c230', 0, 0);
      jib.add(jb.build());
      jib.position.set(cx, mastH + 0.6, cz);
      jib.rotation.y = 0.8;
      g.add(jib);
      this.spinners.push({ obj: jib, speed: 0.12 });
    } else {
      // site fence and a little scaffold
      const fw = Math.max(6, plot.size.x + 4), fd = Math.max(6, plot.size.z + 4);
      for (let x = -fw / 2; x < fw / 2; x += 2) for (const z of [-fd / 2, fd / 2]) b.box(1.9, 1, 0.12, Math.round(x / 2) % 2 ? '#e8732c' : '#f4f1e6', x + 1, 0.5, z);
      for (let z = -fd / 2; z < fd / 2; z += 2) for (const x of [-fw / 2, fw / 2]) b.box(0.12, 1, 1.9, Math.round(z / 2) % 2 ? '#e8732c' : '#f4f1e6', x, 0.5, z + 1);
      for (const x of [-fw / 3, fw / 3]) b.post(0.15, 0.15, 0, Math.max(4, plot.size.y + 1), '#c9c2b0', x, 0);
      b.box(fw * 0.7, 0.12, 1, '#d9a441', 0, Math.max(3, plot.size.y), 0);
    }
    g.add(b.build());
    g.position.copy(plot.center);
    g.rotation.y = plot.ry;
    this.world.add(g);
  }

  private buildPins(s: Stadium) {
    this.pins.visible = this.editMode;
    const mk = (built: boolean) => this.track(canvasTex(96, 96, (g) => {
      g.fillStyle = built ? 'rgba(11, 61, 36, 0.9)' : '#c6f432';
      g.strokeStyle = built ? '#c6f432' : '#0b3d24';
      g.lineWidth = 7;
      g.beginPath(); g.arc(48, 48, 40, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = built ? '#c6f432' : '#0b3d24';
      g.font = 'bold 58px system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(built ? '\u2191' : '+', 48, 52);
    }));
    const texAdd = mk(false);
    const texUp = mk(true);
    const matAdd = this.track(new THREE.SpriteMaterial({ map: texAdd, depthTest: false, sizeAttenuation: false }));
    const matUp = this.track(new THREE.SpriteMaterial({ map: texUp, depthTest: false, sizeAttenuation: false }));
    for (const part of Object.keys(PART_INFO) as PartId[]) {
      const plot = this.plots.get(part);
      if (!plot) continue;
      const lv = s.levels[part];
      // only mark things you can do something with
      const canUp = lv < (isCorner(part) ? 1 : PART_INFO[part].levels.length - 1);
      if (!canUp || buildFor(s, part)) continue;
      const built = lv > 0 || isSide(part) || part === 'pitch' || part === 'changing' || part === 'carPark' || part === 'dugouts' || part === 'turnstiles';
      const sp = new THREE.Sprite(built ? matUp : matAdd);
      sp.scale.set(0.055, 0.055, 1);
      const baseY = Math.max(plot.size.y, 1) + 3;
      sp.position.set(plot.center.x, baseY, plot.center.z);
      if (part === 'pitch') sp.position.set(0, 3, 0);
      sp.userData.baseY = sp.position.y;
      sp.layers.set(L_PLAIN);
      sp.renderOrder = 20;
      this.pins.add(sp);
    }
  }

  private applyCrowd() {
    this.crowd.clear();
    const s = this.stadium;
    if (!s || this.attendance === null) return;
    const total = stadiumEffects(s).capacity || 1;
    const fill = Math.min(1, this.attendance / total);
    const all: THREE.Vector3[] = [];
    const r = rand(42);
    for (const [, slot] of this.fanSlots) {
      const want = Math.round(fill * slot.capacity);
      const n = Math.min(slot.pos.length, Math.round(slot.pos.length * Math.min(1, want / Math.max(1, slot.capacity)) * (slot.capacity ? 1 : 0)));
      // fill evenly-ish from the front rows with a bit of randomness
      const idx = slot.pos.map((_, i) => i).sort(() => r() - 0.5).slice(0, Math.min(n, 9000));
      for (const i of idx) all.push(slot.pos[i]);
    }
    if (!all.length) return;
    const bodyGeo = this.track(new THREE.CylinderGeometry(0.26, 0.32, 1.0, 6));
    bodyGeo.translate(0, 0.5, 0);
    const headGeo = this.track(new THREE.IcosahedronGeometry(0.24, 0));
    headGeo.translate(0, 1.25, 0);
    const bodies = new THREE.InstancedMesh(bodyGeo, this.track(new THREE.MeshToonMaterial({ color: '#ffffff' })), all.length);
    const heads = new THREE.InstancedMesh(headGeo, this.track(new THREE.MeshToonMaterial({ color: '#ffffff' })), all.length);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    const kit = [this.opts.primary, this.opts.primary, this.opts.secondary, this.opts.primary, '#f4f1e6', '#2d3436', this.opts.primary];
    const skins = ['#f1c9a8', '#e0ac85', '#c98e62', '#8a5634', '#f6d7c3', '#6b3f25'];
    all.forEach((p, i) => {
      const sc = 0.9 + r() * 0.25;
      m.makeScale(sc, sc, sc).setPosition(p.x, p.y, p.z);
      bodies.setMatrixAt(i, m);
      heads.setMatrixAt(i, m);
      bodies.setColorAt(i, c.set(kit[Math.floor(r() * kit.length)]));
      heads.setColorAt(i, c.set(skins[Math.floor(r() * skins.length)]));
    });
    for (const im of [bodies, heads]) {
      im.layers.set(L_PLAIN);
      im.castShadow = false;
      im.receiveShadow = false;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      this.crowd.add(im);
    }
  }

  private fireworks(plot: Plot) {
    const N = 900;
    const geo = this.track(new THREE.BufferGeometry());
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const vel = new Float32Array(N * 3);
    const born = new Float32Array(N);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const spark = this.track(canvasTex(64, 64, (g) => {
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.35, 'rgba(255,255,255,0.85)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    }));
    const mat = this.track(new THREE.PointsMaterial({ size: 1.6, map: spark, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    const pts = new THREE.Points(geo, mat);
    pts.layers.set(L_PLAIN);
    pts.frustumCulled = false;
    this.fx.add(pts);
    const r = rand(5);
    const palette = [this.opts.primary, this.opts.secondary, '#ffd54a', '#ffffff'].map((h) => new THREE.Color(h));
    const bursts = 7;
    const per = Math.floor(N / bursts);
    const side = new THREE.Vector3(plot.front.z, 0, -plot.front.x);
    for (let bI = 0; bI < bursts; bI++) {
      const center = plot.center.clone()
        .addScaledVector(side, (r() - 0.5) * Math.max(20, plot.size.x))
        .setY(Math.max(14, plot.size.y + 10) + r() * 10);
      const c = palette[bI % palette.length];
      for (let k = 0; k < per; k++) {
        const i = bI * per + k;
        const dir = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(9 + r() * 5);
        pos.set([center.x, center.y, center.z], i * 3);
        vel.set([dir.x, dir.y, dir.z], i * 3);
        col.set([c.r, c.g, c.b], i * 3);
        born[i] = bI * 0.55;
      }
    }
    const start = pos.slice();
    return (t: number, _dt: number) => {
      if (t < 0) { pts.visible = false; return; }
      pts.visible = true;
      for (let i = 0; i < N; i++) {
        const age = t - born[i];
        if (age < 0) { pos[i * 3 + 1] = -100; continue; }
        const drag = 1 - Math.exp(-age * 1.8);
        pos[i * 3] = start[i * 3] + (vel[i * 3] / 1.8) * drag;
        pos[i * 3 + 1] = start[i * 3 + 1] + (vel[i * 3 + 1] / 1.8) * drag - 2.5 * age * age;
        pos[i * 3 + 2] = start[i * 3 + 2] + (vel[i * 3 + 2] / 1.8) * drag;
      }
      mat.opacity = Math.max(0, 1 - Math.max(0, t - 4.2) / 1.6);
      geo.attributes.position.needsUpdate = true;
    };
  }
}
