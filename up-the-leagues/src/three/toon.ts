import * as THREE from 'three';

// Shared cel-shading resources: a 3-step gradient map, cached toon materials and an
// inverted-hull outline material (pushes vertices along normals, draws back faces dark).

let gradient: THREE.DataTexture | null = null;
export function toonGradient(): THREE.DataTexture {
  if (gradient) return gradient;
  // two-tone cel shading: most of a face stays in the lit tone
  const data = new Uint8Array([150, 150, 150, 255, 255, 255, 255, 255]);
  gradient = new THREE.DataTexture(data, 2, 1, THREE.RGBAFormat);
  gradient.minFilter = THREE.NearestFilter;
  gradient.magFilter = THREE.NearestFilter;
  gradient.generateMipmaps = false;
  gradient.needsUpdate = true;
  return gradient;
}

const toonCache = new Map<string, THREE.MeshToonMaterial>();
export function toon(color: string, opts: { transparent?: boolean; opacity?: number; side?: THREE.Side } = {}): THREE.MeshToonMaterial {
  const key = `${color}|${opts.opacity ?? 1}|${opts.side ?? 0}`;
  let m = toonCache.get(key);
  if (!m) {
    m = new THREE.MeshToonMaterial({
      color: new THREE.Color(color),
      gradientMap: toonGradient(),
      transparent: opts.transparent ?? (opts.opacity !== undefined && opts.opacity < 1),
      opacity: opts.opacity ?? 1,
      side: opts.side ?? THREE.FrontSide,
    });
    toonCache.set(key, m);
  }
  return m;
}

const basicCache = new Map<string, THREE.MeshBasicMaterial>();
export function flat(color: string): THREE.MeshBasicMaterial {
  let m = basicCache.get(color);
  if (!m) { m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color) }); basicCache.set(color, m); }
  return m;
}

export const OUTLINE_COLOR = '#1a1410';
const outlineCache = new Map<number, THREE.ShaderMaterial>();
export function outlineMaterial(thickness: number): THREE.ShaderMaterial {
  const key = Math.round(thickness * 10000);
  let m = outlineCache.get(key);
  if (!m) {
    m = new THREE.ShaderMaterial({
      uniforms: { thickness: { value: thickness }, color: { value: new THREE.Color(OUTLINE_COLOR) } },
      vertexShader: `
        uniform float thickness;
        void main() {
          vec3 p = position + normal * thickness;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 color;
        void main() { gl_FragColor = vec4(color, 1.0); }`,
      side: THREE.BackSide,
    });
    outlineCache.set(key, m);
  }
  return m;
}

/** A toon mesh with a dark outline shell. */
export function inked(geo: THREE.BufferGeometry, mat: THREE.Material, thickness = 0.014): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  if (thickness > 0) {
    const line = new THREE.Mesh(geo, outlineMaterial(thickness));
    line.name = 'outline';
    mesh.add(line);
  }
  return mesh;
}

// ---- shared geometry cache -------------------------------------------------
const geoCache = new Map<string, THREE.BufferGeometry>();
export function cachedGeo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) { g = make(); geoCache.set(key, g); }
  return g;
}

export const sphere = (r = 1, w = 24, h = 16) => cachedGeo(`s${r}|${w}|${h}`, () => new THREE.SphereGeometry(r, w, h));
export const capsule = (r: number, len: number) => cachedGeo(`c${r}|${len}`, () => new THREE.CapsuleGeometry(r, len, 6, 14));

/** Soft round blob shadow texture for the ground. */
let shadowTex: THREE.CanvasTexture | null = null;
export function blobShadow(radius = 0.42, opacity = 0.35): THREE.Mesh {
  if (!shadowTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    grd.addColorStop(0, 'rgba(0,0,0,1)');
    grd.addColorStop(0.55, 'rgba(0,0,0,0.55)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    shadowTex = new THREE.CanvasTexture(c);
  }
  const m = new THREE.Mesh(
    cachedGeo('shadowPlane', () => new THREE.PlaneGeometry(1, 1)),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity, depthWrite: false }),
  );
  m.rotation.x = -Math.PI / 2;
  m.scale.set(radius * 2, radius * 1.4, 1);
  m.position.y = 0.002;
  m.renderOrder = -1;
  return m;
}

export function shade(hex: string, amount: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  // work in sRGB so "darker" means visibly darker, not clamped-to-black linear values
  c.getHSL(hsl, THREE.SRGBColorSpace);
  c.setHSL(hsl.h, hsl.s, Math.max(0.03, Math.min(1, hsl.l + amount)), THREE.SRGBColorSpace);
  return `#${c.getHexString()}`;
}
