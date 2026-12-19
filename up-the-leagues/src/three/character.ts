import * as THREE from 'three';
import type { Appearance, HeadShape, Mood } from '../game/appearance';
import { blobShadow, cachedGeo, capsule, inked, outlineMaterial, shade, sphere, toon, flat } from './toon';

export type Outfit =
  | { kind: 'casual' }
  | { kind: 'kit'; primary: string; secondary: string; shorts?: string; socks?: string; number?: number; name?: string };

export type Pose = 'idle' | 'walk' | 'handshake' | 'holdShirt' | 'celebrate' | 'wave';

export interface CharacterOptions {
  appearance: Appearance;
  outfit: Outfit;
  mood?: Mood;
  /** include a blob shadow under the feet */
  shadow?: boolean;
}

const HEAD_R = 0.36;
const SHAPE_SCALE: Record<HeadShape, [number, number, number]> = {
  round: [1, 1, 1],
  tall: [0.92, 1.1, 0.95],
  wide: [1.12, 0.93, 1.0],
  egg: [0.96, 1.05, 0.98],
  square: [1, 0.98, 0.98],
};

/** Head geometry per shape; "square" and "egg" are reshaped spheres. */
function headGeometry(shape: HeadShape): THREE.BufferGeometry {
  return cachedGeo(`head-${shape}`, () => {
    const g = new THREE.SphereGeometry(HEAD_R, 36, 26);
    if (shape === 'square' || shape === 'egg') {
      const pos = g.attributes.position;
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).normalize();
        if (shape === 'square') {
          const n = 3.2;
          const k = Math.pow(Math.abs(v.x) ** n + Math.abs(v.y) ** n + Math.abs(v.z) ** n, 1 / n);
          v.divideScalar(k).multiplyScalar(HEAD_R * 0.9);
        } else {
          // wider jaw, narrower crown
          const w = v.y < 0 ? 1.08 : 1 - v.y * 0.06;
          v.set(v.x * w, v.y, v.z * w).multiplyScalar(HEAD_R);
        }
        pos.setXYZ(i, v.x, v.y, v.z);
      }
      g.computeVertexNormals();
    }
    return g;
  });
}

/** Part of a sphere shell (for hair caps, beards, beanies). */
const shell = (r: number, phiStart: number, phiLen: number, thetaStart: number, thetaLen: number) =>
  cachedGeo(`sh${r}|${phiStart}|${phiLen}|${thetaStart}|${thetaLen}`, () => new THREE.SphereGeometry(r, 32, 18, phiStart, phiLen, thetaStart, thetaLen));

/** smooth approach of a value towards a target */
const approach = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * Math.min(1, rate * dt);

export class Character {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly torso = new THREE.Group();
  readonly headGroup = new THREE.Group();
  readonly armL = new THREE.Group();
  readonly armR = new THREE.Group();
  readonly legL = new THREE.Group();
  readonly legR = new THREE.Group();
  private lids: THREE.Group[] = [];
  private eyes: THREE.Group[] = [];
  private mouth = new THREE.Group();
  private ap: Appearance;
  private mood: Mood;
  pose: Pose = 'idle';
  private blinkAt: number;
  private blinkInterval: number;
  private phase: number;
  private time = 0;

  constructor(opts: CharacterOptions) {
    this.ap = opts.appearance;
    this.mood = opts.mood ?? 'neutral';
    const seed = this.ap.seed;
    this.phase = (seed % 1000) / 159;
    this.blinkInterval = 2.6 + (seed % 7) * 0.45;
    this.blinkAt = 1 + (seed % 5) * 0.5;

    this.root.add(this.body);
    this.body.scale.setScalar(this.ap.height);
    this.buildLegs(opts.outfit);
    this.body.add(this.torso);
    this.torso.position.y = 0.34;
    this.buildTorso(opts.outfit);
    this.buildArms(opts.outfit);
    this.headGroup.position.y = 0.5;
    this.torso.add(this.headGroup);
    this.buildHead();
    this.setMood(this.mood);
    if (opts.shadow !== false) this.root.add(blobShadow(0.36));
  }

  // ------------------------------------------------------------------ build
  private buildLegs(outfit: Outfit) {
    const ap = this.ap;
    for (const [leg, x] of [[this.legL, -0.095], [this.legR, 0.095]] as const) {
      leg.position.set(x, 0.34, 0);
      this.body.add(leg);
      if (outfit.kind === 'kit') {
        const shorts = inked(capsule(0.085, 0.06), toon(outfit.shorts ?? '#f3f1e7'));
        shorts.position.y = -0.06;
        shorts.scale.set(1.1, 1, 1.1);
        const knee = inked(capsule(0.055, 0.05), toon(ap.skin), 0.01);
        knee.position.y = -0.15;
        const sock = inked(capsule(0.06, 0.08), toon(outfit.socks ?? outfit.primary), 0.012);
        sock.position.y = -0.23;
        leg.add(shorts, knee, sock);
      } else {
        const trouser = inked(capsule(0.072, 0.2), toon(ap.trousers));
        trouser.position.y = -0.15;
        leg.add(trouser);
      }
      const shoe = inked(sphere(1, 16, 12), toon(outfit.kind === 'kit' ? '#151515' : ap.shoes), 0.012);
      shoe.scale.set(0.075, 0.05, 0.11);
      shoe.position.set(0, -0.31, 0.03);
      leg.add(shoe);
    }
  }

  private buildTorso(outfit: Outfit) {
    const ap = this.ap;
    const isKit = outfit.kind === 'kit';
    const top = isKit ? outfit.primary : ap.casualColor;
    const torsoMesh = inked(capsule(0.19, 0.2), toon(top));
    torsoMesh.position.y = 0.23;
    torsoMesh.scale.set(1.12, 1, 0.82);
    this.torso.add(torsoMesh);
    const neck = new THREE.Mesh(capsule(0.06, 0.06), toon(ap.skin));
    neck.position.y = 0.46;
    this.torso.add(neck);

    if (isKit) {
      const collar = inked(cachedGeo('collar', () => new THREE.TorusGeometry(0.085, 0.022, 8, 20)), toon(outfit.secondary), 0.008);
      collar.rotation.x = Math.PI / 2;
      collar.position.y = 0.43;
      this.torso.add(collar);
      if (outfit.number !== undefined) this.torso.add(backNumber(outfit.number, outfit.secondary, outfit.name));
      // chest stripe/sash for some variety in the club colours
      const badge = new THREE.Mesh(sphere(1, 12, 8), toon(outfit.secondary));
      badge.scale.set(0.028, 0.034, 0.01);
      badge.position.set(-0.08, 0.32, 0.165);
      this.torso.add(badge);
      return;
    }
    switch (ap.casual) {
      case 'hoodie': {
        const hood = inked(cachedGeo('hood', () => new THREE.TorusGeometry(0.15, 0.07, 10, 24)), toon(shade(top, -0.04)));
        hood.rotation.x = Math.PI / 2.4;
        hood.position.set(0, 0.42, -0.06);
        this.torso.add(hood);
        const pocket = inked(sphere(1, 16, 10), toon(shade(top, 0.07)), 0.008);
        pocket.scale.set(0.13, 0.06, 0.03);
        pocket.position.set(0, 0.12, 0.15);
        this.torso.add(pocket);
        for (const x of [-0.022, 0.022]) {
          const s = new THREE.Mesh(capsule(0.006, 0.045), toon('#e9e4d4'));
          s.position.set(x, 0.36, 0.168);
          s.rotation.z = x * 6;
          this.torso.add(s);
        }
        break;
      }
      case 'coat': {
        const skirt = inked(cachedGeo('coatSkirt', () => new THREE.CylinderGeometry(0.2, 0.24, 0.2, 20, 1, true)), toon(top, { side: THREE.DoubleSide }));
        skirt.position.y = 0.02;
        skirt.scale.z = 0.82;
        this.torso.add(skirt);
        const collar = inked(cachedGeo('coatCollar', () => new THREE.TorusGeometry(0.1, 0.035, 8, 20)), toon(shade(top, -0.08)));
        collar.rotation.x = Math.PI / 2;
        collar.position.y = 0.43;
        this.torso.add(collar);
        for (let i = 0; i < 3; i++) {
          const b = new THREE.Mesh(sphere(0.016, 8, 6), flat('#d4b483'));
          b.position.set(0.02, 0.3 - i * 0.08, 0.17);
          this.torso.add(b);
        }
        break;
      }
      case 'training': {
        const zip = new THREE.Mesh(cachedGeo('zip', () => new THREE.BoxGeometry(0.012, 0.36, 0.01)), flat(ap.casualAccent));
        zip.position.set(0, 0.24, 0.163);
        this.torso.add(zip);
        const collar = inked(cachedGeo('collar', () => new THREE.TorusGeometry(0.085, 0.022, 8, 20)), toon(ap.casualAccent), 0.008);
        collar.rotation.x = Math.PI / 2;
        collar.position.y = 0.43;
        this.torso.add(collar);
        break;
      }
      default: {
        const collar = new THREE.Mesh(cachedGeo('teeCollar', () => new THREE.TorusGeometry(0.075, 0.012, 6, 20)), toon(shade(top, -0.12)));
        collar.rotation.x = Math.PI / 2;
        collar.position.y = 0.44;
        this.torso.add(collar);
      }
    }
  }

  private buildArms(outfit: Outfit) {
    const ap = this.ap;
    const isKit = outfit.kind === 'kit';
    const shortSleeve = isKit || ap.casual === 'tee';
    const sleeve = isKit ? outfit.primary : ap.casualColor;
    for (const [arm, side] of [[this.armL, -1], [this.armR, 1]] as const) {
      arm.position.set(side * 0.235, 0.4, 0);
      arm.rotation.z = side * 0.12;
      this.torso.add(arm);
      const upper = inked(capsule(0.058, shortSleeve ? 0.06 : 0.16), toon(sleeve));
      upper.position.y = shortSleeve ? -0.06 : -0.12;
      arm.add(upper);
      if (shortSleeve) {
        const fore = inked(capsule(0.045, 0.1), toon(ap.skin), 0.011);
        fore.position.y = -0.18;
        arm.add(fore);
        if (isKit) {
          const trim = new THREE.Mesh(cachedGeo('trim', () => new THREE.TorusGeometry(0.058, 0.012, 6, 16)), toon(outfit.secondary));
          trim.rotation.x = Math.PI / 2;
          trim.position.y = -0.11;
          arm.add(trim);
        }
      } else if (ap.casual === 'training') {
        const stripe = new THREE.Mesh(cachedGeo('trim', () => new THREE.TorusGeometry(0.058, 0.012, 6, 16)), toon(ap.casualAccent));
        stripe.rotation.x = Math.PI / 2;
        stripe.position.y = -0.08;
        arm.add(stripe);
      }
      const hand = inked(sphere(0.062, 14, 10), toon(ap.skin), 0.011);
      hand.position.y = -0.27;
      arm.add(hand);
    }
  }

  private buildHead() {
    const ap = this.ap;
    const [sx, sy, sz] = SHAPE_SCALE[ap.headShape];
    const h = this.headGroup;
    const headCenter = new THREE.Group();
    headCenter.position.y = 0.3;
    h.add(headCenter);
    const scaled = new THREE.Group();
    scaled.scale.set(sx, sy, sz);
    headCenter.add(scaled);
    scaled.add(inked(headGeometry(ap.headShape), toon(ap.skin), 0.016));

    // ears
    for (const side of [-1, 1]) {
      const ear = inked(sphere(0.07 * ap.earSize, 14, 10), toon(shade(ap.skin, -0.02)), 0.012);
      ear.scale.set(0.45, 1, 0.75);
      ear.position.set(side * HEAD_R * 0.98, -0.02, 0);
      scaled.add(ear);
    }

    // a point on the (unscaled) head surface, used to place features; facial features
    // live in the scaled group so they follow the head shape.
    const surf = (yaw: number, pitch: number, out = 0) => new THREE.Vector3(
      (HEAD_R + out) * Math.cos(pitch) * Math.sin(yaw),
      (HEAD_R + out) * Math.sin(pitch),
      (HEAD_R + out) * Math.cos(pitch) * Math.cos(yaw),
    );

    // eyes: small dots under heavy half-closed lids
    const spread = 0.3 + ap.eyeSpread * 0.04;
    for (const side of [-1, 1]) {
      const g = new THREE.Group();
      g.position.copy(surf(side * spread, 0.06, -0.01));
      g.rotation.set(-0.06, side * spread, 0, 'YXZ');
      const dot = new THREE.Mesh(sphere(0.036, 12, 10), flat('#14100c'));
      dot.scale.set(1, 1.1, 0.55);
      dot.position.z = 0.012;
      g.add(dot);
      const shine = new THREE.Mesh(sphere(0.009, 6, 6), flat('#ffffff'));
      shine.position.set(0.012, -0.004, 0.032);
      g.add(shine);
      const lid = new THREE.Group();
      const lidMesh = inked(shell(0.052, 0, Math.PI * 2, 0, Math.PI / 2), toon(shade(ap.skin, -0.03)), 0.007);
      lid.add(lidMesh);
      g.add(lid);
      this.lids.push(lid);
      this.eyes.push(g);
      scaled.add(g);
    }

    // nose
    const nose = inked(sphere(0.042 * ap.noseSize, 12, 10), toon(shade(ap.skin, -0.04)), 0.01);
    nose.scale.set(1, 0.85, 1.1);
    nose.position.copy(surf(0, -0.12, 0.01));
    scaled.add(nose);

    // facial hair
    const beardColor = ap.hairColor;
    if (ap.facialHair === 'stubble' || ap.facialHair === 'beard') {
      const beard = ap.facialHair === 'beard';
      const geo = shell(HEAD_R * (beard ? 1.05 : 1.012), Math.PI / 2 - 1.35, 2.7, Math.PI * (beard ? 0.56 : 0.58), Math.PI * 0.32);
      const mesh = beard ? inked(geo, toon(beardColor), 0.012) : new THREE.Mesh(geo, toon(beardColor, { opacity: 0.32 }));
      scaled.add(mesh);
    } else if (ap.facialHair === 'goatee') {
      const g = inked(sphere(0.06, 12, 10), toon(beardColor), 0.01);
      g.scale.set(1, 1.2, 0.7);
      g.position.copy(surf(0, -0.62, 0.0));
      scaled.add(g);
    } else if (ap.facialHair === 'moustache') {
      const m = inked(capsule(0.018, 0.07), toon(beardColor), 0.008);
      m.rotation.z = Math.PI / 2;
      m.position.copy(surf(0, -0.25, 0.012));
      scaled.add(m);
    }

    // mouth
    this.mouth.position.copy(surf(0, -0.36, ap.facialHair === 'beard' ? 0.04 : 0.006));
    this.mouth.rotation.x = 0.36;
    scaled.add(this.mouth);

    this.buildHair(scaled);
  }

  private buildHair(scaled: THREE.Group) {
    const ap = this.ap;
    const hair = toon(ap.hairColor);
    const covered = ap.headwear === 'beanie';
    if (!covered) {
      switch (ap.hair) {
        case 'buzz':
          scaled.add(new THREE.Mesh(shell(HEAD_R * 1.012, 0, Math.PI * 2, 0, Math.PI * 0.42), toon(ap.hairColor, { opacity: 0.85 })));
          break;
        case 'short':
        case 'sidepart': {
          const cap = inked(shell(HEAD_R * 1.045, 0, Math.PI * 2, 0, Math.PI * 0.37), hair, 0.012);
          cap.rotation.x = -0.32;
          scaled.add(cap);
          if (ap.hair === 'sidepart') {
            const swoop = inked(sphere(0.12, 14, 10), hair, 0.012);
            swoop.scale.set(1.4, 0.55, 0.9);
            swoop.position.set(0.1, HEAD_R * 0.82, 0.14);
            swoop.rotation.z = -0.3;
            scaled.add(swoop);
          }
          break;
        }
        case 'curly': {
          for (let i = 0; i < 16; i++) {
            const yaw = (i / 16) * Math.PI * 2 * 2.3;
            const pitch = 0.55 + ((i * 37) % 10) / 22;
            const c = inked(sphere(0.085, 10, 8), hair, 0.01);
            c.position.set(HEAD_R * Math.cos(pitch) * Math.sin(yaw), HEAD_R * Math.sin(pitch), HEAD_R * Math.cos(pitch) * Math.cos(yaw) - 0.03);
            scaled.add(c);
          }
          break;
        }
        case 'mohawk': {
          for (let i = 0; i < 6; i++) {
            const a = 0.4 + i * 0.32;
            const cone = inked(cachedGeo('spike', () => new THREE.ConeGeometry(0.05, 0.14, 8)), hair, 0.01);
            cone.position.set(0, HEAD_R * Math.sin(a) + 0.03, HEAD_R * Math.cos(a));
            cone.rotation.x = Math.PI / 2 - a;
            scaled.add(cone);
          }
          break;
        }
        case 'afro': {
          const fro = inked(sphere(HEAD_R * 1.12, 24, 18), hair, 0.016);
          fro.position.set(0, 0.17, -0.13);
          scaled.add(fro);
          break;
        }
        case 'tuft': {
          for (let i = -1; i <= 1; i++) {
            const cone = inked(cachedGeo('tuft', () => new THREE.ConeGeometry(0.045, 0.12, 8)), hair, 0.01);
            cone.position.set(i * 0.05, HEAD_R * 0.95, 0.08);
            cone.rotation.set(0.5, 0, -i * 0.35);
            scaled.add(cone);
          }
          break;
        }
        default:
          break; // bald
      }
    }
    if (ap.headwear === 'beanie') {
      const col = toon(ap.headwearColor);
      const cap = inked(shell(HEAD_R * 1.07, 0, Math.PI * 2, 0, Math.PI * 0.43), col, 0.014);
      cap.rotation.x = -0.12;
      scaled.add(cap);
      const band = inked(cachedGeo('beanieBand', () => new THREE.TorusGeometry(HEAD_R * 0.98, 0.05, 10, 36)), toon(shade(ap.headwearColor, -0.08)), 0.012);
      band.rotation.x = Math.PI / 2 - 0.12;
      band.position.y = HEAD_R * 0.24;
      scaled.add(band);
      const pom = inked(sphere(0.075, 12, 10), toon(ap.casualAccent), 0.012);
      pom.position.set(0, HEAD_R * 1.1, -0.05);
      scaled.add(pom);
    } else if (ap.headwear === 'headband') {
      const band = inked(cachedGeo('headband', () => new THREE.TorusGeometry(HEAD_R * 0.95, 0.032, 8, 36)), toon(ap.headwearColor), 0.01);
      band.rotation.x = Math.PI / 2 - 0.2;
      band.position.y = HEAD_R * 0.34;
      scaled.add(band);
    }
  }

  // ------------------------------------------------------------------ expression
  setMood(mood: Mood) {
    this.mood = mood;
    this.mouth.clear();
    const ink = flat('#2a1a14');
    if (mood === 'neutral') {
      const line = new THREE.Mesh(capsule(0.011, 0.075), ink);
      line.rotation.z = Math.PI / 2;
      this.mouth.add(line);
    } else {
      const arc = Math.PI * 0.62;
      const geo = cachedGeo(`mouthArc`, () => new THREE.TorusGeometry(0.06, 0.012, 6, 18, arc));
      const m = new THREE.Mesh(geo, ink);
      if (mood === 'happy') {
        m.rotation.z = -Math.PI / 2 - arc / 2;
        m.position.y = 0.045;
      } else {
        m.rotation.z = Math.PI / 2 - arc / 2;
        m.position.y = -0.05;
      }
      this.mouth.add(m);
    }
    // grumpy brows: tilt the lids so the inner corners drop
    this.eyes.forEach((g, i) => {
      const side = i === 0 ? -1 : 1;
      g.rotation.z = mood === 'unhappy' ? side * 0.32 : mood === 'happy' ? -side * 0.1 : 0;
    });
  }

  /** How closed the eyelids are: 0 = top half covered (deadpan), 1 = shut */
  private lidAngle(open: number) {
    const droop = this.ap.lidDroop + (this.mood === 'happy' ? -0.12 : this.mood === 'unhappy' ? 0.08 : 0);
    // 0 rad = top half of the eye covered; positive rotates the lid down over the eye
    return droop + (1 - open) * (Math.PI / 2 - droop);
  }

  // ------------------------------------------------------------------ animation
  update(dt: number) {
    this.time += dt;
    const t = this.time + this.phase;
    const pose = this.pose;

    // blinking
    let open = 1;
    if (this.time > this.blinkAt) {
      const k = (this.time - this.blinkAt) / 0.16;
      if (k >= 1) this.blinkAt = this.time + this.blinkInterval * (0.6 + ((this.blinkAt * 13.7) % 1) * 0.8);
      else open = Math.abs(1 - 2 * k);
    }
    for (const lid of this.lids) lid.rotation.x = this.lidAngle(open);

    // breathing + idle head turn
    const breath = Math.sin(t * 2.1);
    this.torso.scale.set(1 + breath * 0.012, 1 + breath * 0.02, 1 + breath * 0.012);
    let headYaw = Math.sin(t * 0.45) * 0.22 + Math.sin(t * 1.3) * 0.04;
    let headPitch = Math.sin(t * 0.7) * 0.04;
    let headRoll = Math.sin(t * 0.33) * 0.05;

    let armLx = 0, armRx = 0, armLz = -0.12, armRz = 0.12, legL = 0, legR = 0, bodyY = 0, bodyLean = 0;
    if (pose === 'walk') {
      const s = Math.sin(this.time * 9);
      legL = s * 0.55; legR = -s * 0.55;
      armLx = -s * 0.5; armRx = s * 0.5;
      bodyY = Math.abs(Math.cos(this.time * 9)) * 0.03;
      headYaw *= 0.3;
    } else if (pose === 'handshake') {
      armRx = -1.25 + Math.sin(this.time * 10) * 0.12;
      armRz = 0.05;
      headYaw = 0;
    } else if (pose === 'holdShirt') {
      armLx = -2.75; armRx = -2.75; armLz = -0.35; armRz = 0.35;
      headYaw *= 0.2; headPitch = -0.08;
    } else if (pose === 'celebrate') {
      armLx = -2.9; armRx = -2.9; armLz = -0.6 + Math.sin(this.time * 12) * 0.15; armRz = 0.6 - Math.sin(this.time * 12) * 0.15;
      bodyY = Math.abs(Math.sin(this.time * 6)) * 0.14;
      headPitch = -0.15;
    } else if (pose === 'wave') {
      armRx = -2.6; armRz = 0.4 + Math.sin(this.time * 9) * 0.35;
    }
    const r = 12;
    this.armL.rotation.x = approach(this.armL.rotation.x, armLx, r, dt);
    this.armR.rotation.x = approach(this.armR.rotation.x, armRx, r, dt);
    this.armL.rotation.z = approach(this.armL.rotation.z, armLz, r, dt);
    this.armR.rotation.z = approach(this.armR.rotation.z, armRz, r, dt);
    this.legL.rotation.x = approach(this.legL.rotation.x, legL, r, dt);
    this.legR.rotation.x = approach(this.legR.rotation.x, legR, r, dt);
    this.body.position.y = approach(this.body.position.y, bodyY, 20, dt);
    this.body.rotation.x = approach(this.body.rotation.x, bodyLean, r, dt);
    this.headGroup.rotation.y = approach(this.headGroup.rotation.y, headYaw, 6, dt);
    this.headGroup.rotation.x = approach(this.headGroup.rotation.x, headPitch, 6, dt);
    this.headGroup.rotation.z = approach(this.headGroup.rotation.z, headRoll, 6, dt);
  }

  /** Jump straight to the pose with no blending (for still renders). */
  settle() {
    for (let i = 0; i < 30; i++) this.update(1 / 30);
  }

  /** world-space position of the right hand (for prop attachment) */
  handPosition(side: 'L' | 'R', target = new THREE.Vector3()) {
    const arm = side === 'L' ? this.armL : this.armR;
    return arm.localToWorld(target.set(0, -0.27, 0));
  }

  get height() {
    return 1.45 * this.ap.height;
  }
}

/** Back-of-shirt name and number, drawn on a canvas texture. */
function backNumber(number: number, color: string, name?: string): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  g.textAlign = 'center';
  g.fillStyle = color;
  g.font = 'bold 72px system-ui, sans-serif';
  g.fillText(String(number), 64, 110);
  if (name) { g.font = 'bold 20px system-ui, sans-serif'; g.fillText(name.toUpperCase().slice(0, 10), 64, 30); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(cachedGeo('backPlane', () => new THREE.PlaneGeometry(0.26, 0.26)), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
  m.position.set(0, 0.26, -0.163);
  m.rotation.y = Math.PI;
  return m;
}

/** A shirt prop (seen from the back: name + number) for the signing scene. */
export function makeShirtProp(primary: string, secondary: string, name: string, number: number): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d')!;
  const path = new Path2D('M150 40 L210 20 Q256 50 302 20 L362 40 L470 120 L420 200 L370 165 L370 480 L142 480 L142 165 L92 200 L42 120 Z');
  g.fillStyle = primary;
  g.fill(path);
  g.save();
  g.clip(path);
  g.fillStyle = secondary;
  g.fillRect(0, 0, 512, 34);
  g.fillRect(42, 110, 70, 18);
  g.fillRect(400, 110, 70, 18);
  g.restore();
  g.lineWidth = 12;
  g.strokeStyle = '#1a1410';
  g.lineJoin = 'round';
  g.stroke(path);
  g.fillStyle = secondary;
  g.strokeStyle = '#1a1410';
  g.lineWidth = 5;
  g.textAlign = 'center';
  g.font = '900 52px system-ui, sans-serif';
  g.strokeText(name.toUpperCase().slice(0, 12), 256, 150);
  g.fillText(name.toUpperCase().slice(0, 12), 256, 150);
  g.font = '900 210px system-ui, sans-serif';
  g.lineWidth = 9;
  g.strokeText(String(number), 256, 380);
  g.fillText(String(number), 256, 380);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }));
}

export { outlineMaterial };
