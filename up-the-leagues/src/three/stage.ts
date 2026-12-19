import * as THREE from 'three';
import type { Appearance, Mood } from '../game/appearance';
import { Character, type Outfit, type Pose } from './character';

export function makeRenderer(canvas?: HTMLCanvasElement, opts: { alpha?: boolean; preserve?: boolean } = {}) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: opts.alpha ?? true, preserveDrawingBuffer: opts.preserve ?? false });
  r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.setClearColor(0x000000, 0);
  return r;
}

export function addLights(scene: THREE.Scene) {
  scene.add(new THREE.HemisphereLight(0xfff6e8, 0x8a9a8a, 1.5));
  const key = new THREE.DirectionalLight(0xffffff, 1.7);
  key.position.set(2, 4, 5);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xbfe6ff, 0.5);
  rim.position.set(-3, 2, -3);
  scene.add(rim);
}

export type Framing = 'head' | 'bust' | 'full';

export function frameCamera(cam: THREE.PerspectiveCamera, framing: Framing, height = 1) {
  if (framing === 'head') { cam.position.set(0, 1.12 * height, 2.0); cam.lookAt(0, 1.1 * height, 0); cam.fov = 22; }
  else if (framing === 'bust') { cam.position.set(0, 1.08 * height, 2.5); cam.lookAt(0, 1.0 * height, 0); cam.fov = 24; }
  else { cam.position.set(0, 0.85, 4.4); cam.lookAt(0, 0.72, 0); cam.fov = 26; }
  cam.updateProjectionMatrix();
}

export interface CharacterSpec {
  appearance: Appearance;
  outfit: Outfit;
  mood?: Mood;
  pose?: Pose;
}

const specKey = (s: CharacterSpec, framing: Framing, size: number) =>
  JSON.stringify([s.appearance.seed, s.appearance.hair, s.appearance.casual, s.appearance.casualColor, s.outfit, s.mood, s.pose, framing, size]);

/**
 * Renders characters once into small images and caches them, so long lists (squad,
 * transfers) use plain <img> tags instead of many live WebGL scenes.
 */
class PortraitCache {
  private renderer: THREE.WebGLRenderer | null = null;
  private cache = new Map<string, Promise<string>>();
  private queue: Promise<unknown> = Promise.resolve();
  rendered = 0;
  totalMs = 0;

  private ensure() {
    if (!this.renderer) {
      const canvas = document.createElement('canvas');
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.setClearColor(0x000000, 0);
    }
    return this.renderer;
  }

  get(spec: CharacterSpec, framing: Framing = 'bust', size = 160): Promise<string> {
    const key = specKey(spec, framing, size);
    let p = this.cache.get(key);
    if (!p) {
      p = this.queue.then(() => this.render(spec, framing, size));
      this.queue = p.catch(() => undefined);
      this.cache.set(key, p);
    }
    return p;
  }

  private async render(spec: CharacterSpec, framing: Framing, size: number): Promise<string> {
    // yield so a long queue doesn't block the main thread
    await new Promise((r) => setTimeout(r, 0));
    const t0 = performance.now();
    const r = this.ensure();
    const scale = Math.min(2, window.devicePixelRatio || 1);
    r.setPixelRatio(1);
    r.setSize(size * scale, size * scale, false);
    const scene = new THREE.Scene();
    addLights(scene);
    const ch = new Character({ appearance: spec.appearance, outfit: spec.outfit, mood: spec.mood, shadow: framing === 'full' });
    ch.pose = spec.pose ?? 'idle';
    ch.settle();
    ch.headGroup.rotation.y = 0.18; // a slight three-quarter view looks friendlier
    scene.add(ch.root);
    const cam = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
    frameCamera(cam, framing, spec.appearance.height);
    r.render(scene, cam);
    const blob: Blob = await new Promise((res) => r.domElement.toBlob((b) => res(b!), 'image/png'));
    this.rendered++;
    this.totalMs += performance.now() - t0;
    return URL.createObjectURL(blob);
  }
}

export const portraits = new PortraitCache();

/** A live, animated scene with one or more characters, attached to a canvas. */
export class LiveScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
  readonly renderer: THREE.WebGLRenderer;
  readonly characters: Character[] = [];
  private clock = new THREE.Timer();
  private raf = 0;
  private visible = true;
  private ro: ResizeObserver;
  private io: IntersectionObserver;
  onFrame?: (dt: number, t: number) => void;

  constructor(private canvas: HTMLCanvasElement, framing: Framing = 'bust') {
    this.renderer = makeRenderer(canvas);
    addLights(this.scene);
    frameCamera(this.camera, framing);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    // pause rendering while scrolled out of view (saves battery on phones)
    this.io = new IntersectionObserver((e) => { this.visible = e[0]?.isIntersecting ?? true; });
    this.io.observe(canvas);
    this.resize();
    this.loop();
  }

  add(spec: CharacterSpec, x = 0): Character {
    const ch = new Character({ appearance: spec.appearance, outfit: spec.outfit, mood: spec.mood });
    ch.pose = spec.pose ?? 'idle';
    ch.root.position.x = x;
    this.scene.add(ch.root);
    this.characters.push(ch);
    return ch;
  }

  clear() {
    for (const c of this.characters) this.scene.remove(c.root);
    this.characters.length = 0;
  }

  private resize() {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    this.clock.update();
    const dt = Math.min(0.05, this.clock.getDelta());
    if (!this.visible) return;
    for (const c of this.characters) c.update(dt);
    this.onFrame?.(dt, this.clock.getElapsed());
    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.io.disconnect();
    this.renderer.dispose();
  }
}

export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}
