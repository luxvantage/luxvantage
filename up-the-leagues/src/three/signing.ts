import * as THREE from 'three';
import type { Appearance } from '../game/appearance';
import { Character, makeShirtProp } from './character';
import { addLights, makeRenderer } from './stage';
import { toon } from './toon';

export interface SigningSceneOptions {
  canvas: HTMLCanvasElement;
  badgeUrl: string;
  clubColors: { primary: string; secondary: string };
  player: Appearance;
  manager: Appearance;
  shirtName: string;
  number: number;
  big: boolean;
  /** called for each camera flash so the DOM can flash too */
  onFlash?: () => void;
}

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Timeline (seconds). Big signings hold longer. */
export function signingTimeline(big: boolean) {
  return big
    ? { badge: 0.2, walkStart: 1.4, walkEnd: 3.2, shakeEnd: 4.5, shirt: 4.8, banner: 5.6, card: 6.6, end: 10.5 }
    : { badge: 0.2, walkStart: 1.2, walkEnd: 2.8, shakeEnd: 3.8, shirt: 4.0, banner: 4.6, card: 5.4, end: 7.6 };
}

/**
 * Press-room signing scene: badge spins in, the player walks in, shakes hands with
 * the manager, then holds up the shirt while the camera pushes in through flashes and
 * confetti.
 */
export class SigningScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  private player: Character;
  private manager: Character;
  private badge: THREE.Mesh;
  private shirt: THREE.Mesh;
  private flashLight: THREE.PointLight;
  private confetti: THREE.InstancedMesh;
  private confettiState: { x: number; y: number; z: number; vy: number; vx: number; rx: number; ry: number; spin: number }[] = [];
  private t = 0;
  private raf = 0;
  private last = 0;
  private start = 0;
  private nextFlash: number;
  private tl: ReturnType<typeof signingTimeline>;
  private ro: ResizeObserver;
  private dummy = new THREE.Object3D();

  constructor(private o: SigningSceneOptions) {
    this.tl = signingTimeline(o.big);
    this.nextFlash = this.tl.walkStart + 0.6;
    this.renderer = makeRenderer(o.canvas, { alpha: true });
    addLights(this.scene);

    // backdrop "sponsor wall" in the club colours
    this.scene.add(this.makeBackdrop());
    const floor = new THREE.Mesh(new THREE.CircleGeometry(4, 48), toon('#20262b'));
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);

    this.manager = new Character({ appearance: o.manager, outfit: { kind: 'casual' }, mood: 'happy' });
    this.manager.root.position.set(-0.55, 0, 0);
    this.manager.root.rotation.y = 0.6;
    this.scene.add(this.manager.root);

    this.player = new Character({ appearance: o.player, outfit: { kind: 'casual' }, mood: 'happy' });
    this.player.root.position.set(3.4, 0, 0.1);
    this.player.root.rotation.y = -Math.PI / 2;
    this.player.pose = 'walk';
    this.scene.add(this.player.root);

    const tex = new THREE.TextureLoader().load(o.badgeUrl);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.badge = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, alphaTest: 0.05 }));
    this.badge.position.set(0, 2.15, -0.6);
    this.badge.scale.setScalar(0.001);
    this.scene.add(this.badge);

    this.shirt = makeShirtProp(o.clubColors.primary, o.clubColors.secondary, o.shirtName, o.number);
    this.shirt.visible = false;
    this.scene.add(this.shirt);

    const front = new THREE.DirectionalLight(0xffffff, 0.9);
    front.position.set(0, 1.5, 6);
    this.scene.add(front);
    this.flashLight = new THREE.PointLight(0xffffff, 0, 8);
    this.flashLight.position.set(0, 1.6, 2.5);
    this.scene.add(this.flashLight);

    // confetti
    const n = o.big ? 420 : 220;
    this.confetti = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.05, 0.08), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), n);
    const palette = o.big ? ['#ffd447', '#f5b301', '#fff1a8', '#e0a100', '#ffffff'] : [o.clubColors.primary, o.clubColors.secondary, '#ffffff'];
    const col = new THREE.Color();
    for (let i = 0; i < n; i++) {
      col.set(palette[i % palette.length]);
      this.confetti.setColorAt(i, col);
      this.confettiState.push({
        x: (Math.random() - 0.5) * 5, y: 3 + Math.random() * 3.5, z: -0.8 + Math.random() * 2.6,
        vy: -(0.5 + Math.random() * 0.7), vx: (Math.random() - 0.5) * 0.3,
        rx: Math.random() * 6, ry: Math.random() * 6, spin: 2 + Math.random() * 6,
      });
    }
    this.confetti.visible = false;
    this.scene.add(this.confetti);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(o.canvas);
    this.resize();
    this.last = this.start = performance.now();
    this.loop();
  }

  private makeBackdrop() {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 512;
    const g = c.getContext('2d')!;
    const grd = g.createLinearGradient(0, 0, 0, 512);
    grd.addColorStop(0, shadeHex(this.o.clubColors.primary, -0.25));
    grd.addColorStop(1, shadeHex(this.o.clubColors.primary, -0.55));
    g.fillStyle = grd;
    g.fillRect(0, 0, 1024, 512);
    g.globalAlpha = 0.16;
    g.fillStyle = this.o.clubColors.secondary;
    g.font = '900 26px system-ui, sans-serif';
    const label = '★ HERE WE GO';
    const step = g.measureText(label).width + 40;
    for (let row = 0, y = 40; y < 512; y += 64, row++) for (let x = row % 2 ? -step / 2 : 0; x < 1024; x += step) g.fillText(label, x, y);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(9, 4.5), new THREE.MeshBasicMaterial({ map: tex }));
    m.position.set(0, 2, -1.6);
    return m;
  }

  private resize() {
    const w = this.o.canvas.clientWidth || 1, h = this.o.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // keep both characters in frame on tall phone screens
    this.camera.fov = w / h < 0.8 ? 48 : 32;
    this.camera.updateProjectionMatrix();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    // wall-clock timeline so the 3D stays in sync with the DOM banner/card on slow devices
    this.t = (now - this.start) / 1000;
    this.step(dt);
    this.renderer.render(this.scene, this.camera);
  };

  private step(dt: number) {
    const { t, tl } = this;
    // badge spin-in
    const b = ease((t - tl.badge) / 1.1);
    this.badge.scale.setScalar(Math.max(0.001, b * (this.o.big ? 1.15 : 1)));
    this.badge.rotation.y = (1 - b) * Math.PI * 4 + Math.sin(t * 0.8) * 0.15 * b;

    // player walk-in, handshake, shirt
    const p = this.player;
    if (t < tl.walkEnd) {
      const w = ease((t - tl.walkStart) / (tl.walkEnd - tl.walkStart));
      p.root.position.x = lerp(3.4, 0.5, w);
      p.pose = t > tl.walkStart ? 'walk' : 'idle';
    } else if (t < tl.shakeEnd) {
      p.pose = 'handshake';
      this.manager.pose = 'handshake';
      p.root.rotation.y = lerp(p.root.rotation.y, -1.1, Math.min(1, dt * 8));
      this.manager.root.rotation.y = lerp(this.manager.root.rotation.y, 1.1, Math.min(1, dt * 8));
    } else {
      this.manager.pose = 'idle';
      this.manager.root.rotation.y = lerp(this.manager.root.rotation.y, 0.35, Math.min(1, dt * 4));
      p.root.rotation.y = lerp(p.root.rotation.y, 0, Math.min(1, dt * 5));
      if (t > tl.shirt) {
        p.pose = 'holdShirt';
        this.shirt.visible = true;
        const s = ease((t - tl.shirt) / 0.5);
        this.shirt.position.set(p.root.position.x, lerp(1.0, 2.0, s) * (this.o.player.height ?? 1), 0.25);
        this.shirt.scale.setScalar(lerp(0.3, 1, s));
        this.shirt.rotation.z = Math.sin(t * 3) * 0.03;
      }
    }
    p.update(dt);
    this.manager.update(dt);

    // slow push-in
    const k = ease(t / tl.end);
    this.camera.position.set(lerp(0.4, 0.1, k), lerp(1.35, 1.25, k), lerp(6.6, 4.4, k));
    this.camera.lookAt(0, lerp(1.25, 1.15, k), 0);

    // camera flashes
    this.flashLight.intensity = Math.max(0, this.flashLight.intensity - dt * 60);
    if (t > this.nextFlash && t < tl.end - 0.3) {
      this.flashLight.intensity = 12;
      this.flashLight.position.set((Math.random() - 0.5) * 4, 1 + Math.random() * 1.5, 2.5);
      this.o.onFlash?.();
      const gap = this.o.big ? 0.12 + Math.random() * 0.3 : 0.35 + Math.random() * 0.6;
      this.nextFlash = t + gap;
    }

    // confetti
    if (t > tl.shirt - 0.3) {
      this.confetti.visible = true;
      this.confettiState.forEach((c, i) => {
        c.y += c.vy * dt;
        c.x += c.vx * dt + Math.sin(t * 2 + i) * 0.003;
        c.rx += c.spin * dt; c.ry += c.spin * 0.7 * dt;
        if (c.y < -0.1) c.y = 3.5;
        this.dummy.position.set(c.x, c.y, c.z);
        this.dummy.rotation.set(c.rx, c.ry, 0);
        this.dummy.updateMatrix();
        this.confetti.setMatrixAt(i, this.dummy.matrix);
      });
      this.confetti.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.renderer.dispose();
  }
}

function shadeHex(hex: string, amount: number) {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl, THREE.SRGBColorSpace);
  c.setHSL(hsl.h, hsl.s, Math.max(0.04, Math.min(1, hsl.l + amount)), THREE.SRGBColorSpace);
  return `#${c.getHexString()}`;
}
