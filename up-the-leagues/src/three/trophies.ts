// A toon-shaded shelf of trophies for the career-over screen.
import * as THREE from 'three';
import { addLights, makeRenderer, reducedMotion } from './stage';
import { inked, toon } from './toon';

export type TrophyKind = 'league' | 'cup' | 'playoff';

function cupProfile(scale: number): THREE.Vector2[] {
  const pts: [number, number][] = [[0, 0], [0.16, 0], [0.16, 0.05], [0.07, 0.07], [0.045, 0.12], [0.04, 0.28], [0.06, 0.3], [0.18, 0.38], [0.22, 0.55], [0.23, 0.66], [0.21, 0.66], [0.19, 0.56], [0.15, 0.42], [0, 0.4]];
  return pts.map(([x, y]) => new THREE.Vector2(x * scale, y * scale));
}

function makeTrophy(kind: TrophyKind): THREE.Group {
  const g = new THREE.Group();
  const gold = toon(kind === 'playoff' ? '#cfd6dc' : '#f2c94c');
  const s = kind === 'league' ? 1.15 : 1;
  const cup = inked(new THREE.LatheGeometry(cupProfile(s), 28), gold, 0.012);
  g.add(cup);
  if (kind !== 'league') {
    for (const side of [-1, 1]) {
      const h = inked(new THREE.TorusGeometry(0.08 * s, 0.018 * s, 8, 16, Math.PI * 1.2), gold, 0.008);
      h.position.set(side * 0.22 * s, 0.5 * s, 0);
      h.rotation.z = side < 0 ? Math.PI * 0.4 : -Math.PI * 0.4 + Math.PI;
      g.add(h);
    }
  } else {
    const ball = inked(new THREE.SphereGeometry(0.07, 16, 12), gold, 0.01);
    ball.position.y = 0.74 * s;
    g.add(ball);
  }
  const base = inked(new THREE.BoxGeometry(0.34 * s, 0.1, 0.34 * s), toon('#3b2a1e'), 0.01);
  base.position.y = -0.05;
  g.add(base);
  return g;
}

export class TrophyShelf {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  trophies: THREE.Group[] = [];
  private raf = 0;
  private t0 = performance.now();

  constructor(private canvas: HTMLCanvasElement, kinds: TrophyKind[]) {
    this.renderer = makeRenderer(canvas);
    addLights(this.scene);
    const shown = kinds.slice(0, 8);
    const width = Math.max(2.2, shown.length * 0.62 + 0.6);
    const shelf = inked(new THREE.BoxGeometry(width, 0.08, 0.6), toon('#6b4a2f'), 0.012);
    shelf.position.y = -0.14;
    this.scene.add(shelf);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(width + 1, 3), toon('#123c25'));
    back.position.set(0, 0.8, -0.5);
    this.scene.add(back);
    shown.forEach((k, i) => {
      const t = makeTrophy(k);
      t.position.x = (i - (shown.length - 1) / 2) * 0.62;
      t.position.y = 2.5 + i * 0.4; // drops in
      this.scene.add(t);
      this.trophies.push(t);
    });
    this.camera.position.set(0, 0.75, Math.max(3.2, width * 1.25));
    this.camera.lookAt(0, 0.3, 0);
    this.resize();
    this.loop();
  }

  resize() {
    const w = this.canvas.clientWidth || 300, h = this.canvas.clientHeight || 200;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private loop = () => {
    const t = (performance.now() - this.t0) / 1000;
    const still = reducedMotion();
    this.trophies.forEach((tr, i) => {
      const land = Math.max(0, t - i * 0.25);
      const y = still ? 0 : Math.max(0, 2.5 - land * land * 6);
      tr.position.y = y + (y === 0 && !still ? Math.abs(Math.sin(Math.min(1, land - 0.65) * 6)) * 0.03 * Math.max(0, 1 - (land - 0.65)) : 0);
      tr.rotation.y = still ? 0.4 : t * 0.6 + i;
    });
    this.renderer.render(this.scene, this.camera);
    this.raf = requestAnimationFrame(this.loop);
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    this.renderer.dispose();
  }
}
