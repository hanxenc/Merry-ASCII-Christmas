import * as THREE from 'three';
import { RADIUS, STRIDE, createSleigh } from './sleigh';

/** Anything the hands can play with. Swap the tree for another object by implementing this. */
export interface StageObject {
  object: THREE.Object3D;
  height: number;
  update(time: number): void;
}

const SNOW_PER_SEC = 90;
const SLEIGH_SPEED = 0.9;
// Where a summoned team appears: the sled on the right, reindeer heading round to the front.
const SUMMON_ANGLE = -0.5;
const APPEAR_S = 0.6;
const LEAVE_S = 4;
// The legs' turn through their stride per second at a full gallop.
const GALLOP = ((RADIUS * SLEIGH_SPEED) / STRIDE) * Math.PI * 2;
const HIDDEN_Y = -50;

export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  private pivot = new THREE.Group();
  private spinVel = 0;
  private snow: THREE.Points;
  private snowSpeed: Float32Array;
  private snowNext = 0;
  private emitters: { x: number; left: number; budget: number }[] = [];
  private ground: THREE.Points;
  private groundRadius: Float32Array;
  private sleigh: ReturnType<typeof createSleigh> | null = null;
  private sleighAngle = 0;
  private appear = 0;
  private leaving: number | null = null;
  private sleighVel = 0;
  private strain = 0;
  private gait = 0;
  private chained = false;

  constructor(private item: StageObject) {
    this.scene.background = new THREE.Color('#05070c');
    this.scene.add(new THREE.AmbientLight('#8fa4ff', 0.5));
    const key = new THREE.DirectionalLight('#fff4e0', 3);
    key.position.set(-4, 6, 6);
    const rim = new THREE.DirectionalLight('#6fa8ff', 1.2);
    rim.position.set(5, 3, -6);
    this.scene.add(key, rim);

    const lookY = item.height * 0.4;
    this.camera.position.set(0, lookY + 3.2, 15);
    this.camera.lookAt(0, lookY, 0);

    this.pivot.add(item.object);
    this.scene.add(this.pivot);

    [this.snow, this.snowSpeed] = makeSnow();
    [this.ground, this.groundRadius] = makeGround();
    this.scene.add(this.snow, this.ground);
  }

  /** Spins at a rate that follows the finger (radians/s); once the finger stops, the tree coasts to a stop. */
  spin(rate: number) {
    this.spinVel = THREE.MathUtils.clamp(rate * 0.5, -8, 8);
  }

  /** Keeps snow falling from above a hand (x: 0 left to 1 right) for a moment. Each hand gets its own spot. */
  snowAt(x: number) {
    const wx = (x - 0.5) * 9;
    const near = this.emitters.find((e) => Math.abs(e.x - wx) < 1.5);
    if (near) Object.assign(near, { x: wx, left: 0.25 });
    else this.emitters.push({ x: wx, left: 0.25, budget: 0 });
  }

  /** Pops the reindeer and sled into view beside the tree. Only ever one team. */
  summon() {
    if (this.sleigh) return;
    this.sleigh = createSleigh();
    this.scene.add(this.sleigh.object);
    Object.assign(this, { sleighAngle: SUMMON_ANGLE, sleighVel: 0, strain: 0, chained: false, appear: 0, leaving: null });
  }

  /** Keeps the team running round the tree; they coast to a stop. Chained to the ball, they gallop on the spot. */
  walk() {
    if (!this.sleigh || this.leaving !== null) return;
    if (this.chained) this.strain = 1;
    else this.sleighVel = SLEIGH_SPEED;
  }

  /** The team gallops, lifts off and flies away out of sight. Not while chained. */
  flyAway() {
    if (this.sleigh && !this.chained && this.leaving === null) this.leaving = 0;
  }

  /** Swaps the sled for an iron ball and chain, which stops the reindeer where they are. */
  chain() {
    if (!this.sleigh || this.leaving !== null) return;
    this.chained = true;
    this.sleighVel = 0;
  }

  unchain() {
    this.chained = false;
    this.strain = 0;
  }

  private dismissSleigh() {
    this.sleigh!.object.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    this.scene.remove(this.sleigh!.object);
    this.sleigh = null;
  }

  setAspect(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  update(dt: number, t: number) {
    this.spinVel *= Math.exp(-0.7 * dt);
    this.pivot.rotation.y += this.spinVel * dt;

    this.item.update(t);
    if (this.sleigh) this.updateSleigh(this.sleigh, dt);
    this.updateSnow(dt, t);
    this.updateGround(t);
  }

  private updateSleigh(sleigh: ReturnType<typeof createSleigh>, dt: number) {
    this.appear = Math.min(1, this.appear + dt / APPEAR_S);
    if (this.leaving === null) this.sleighVel *= Math.exp(-0.9 * dt);
    else {
      this.leaving += dt;
      if (this.leaving > LEAVE_S) return this.dismissSleigh();
      this.sleighVel = SLEIGH_SPEED * 1.6;
      sleigh.object.position.y = Math.max(0, this.leaving - 0.6) ** 2 * 1.5;
    }
    this.strain *= Math.exp(-2 * dt);
    this.sleighAngle += this.sleighVel * dt;
    const pace = Math.min(1, Math.max(this.sleighVel / SLEIGH_SPEED, this.strain));
    this.gait += pace * GALLOP * dt;
    // A quick overshoot as the team pops into view.
    const size = 1 + 0.25 * Math.sin(Math.PI * this.appear) - (1 - this.appear) ** 2;
    sleigh.update(this.sleighAngle, pace, this.gait, this.chained, size);
  }

  private updateSnow(dt: number, t: number) {
    const pos = this.snow.geometry.attributes.position as THREE.BufferAttribute;
    for (const e of this.emitters) {
      e.left -= dt;
      e.budget += SNOW_PER_SEC * dt;
      for (; e.budget >= 1; e.budget--) {
        const i = this.snowNext;
        this.snowNext = (i + 1) % pos.count;
        pos.setXYZ(i, e.x + (Math.random() - 0.5) * 1.5, 8 + Math.random(), -3 + Math.random() * 6);
      }
    }
    this.emitters = this.emitters.filter((e) => e.left > 0);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y <= HIDDEN_Y) continue;
      pos.setY(i, y < 0 ? HIDDEN_Y : y - this.snowSpeed[i] * dt);
      pos.setX(i, pos.getX(i) + Math.sin(t * 0.8 + i) * 0.25 * dt);
    }
    pos.needsUpdate = true;
  }

  private updateGround(t: number) {
    const col = this.ground.geometry.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < col.count; i++) {
      const wave = 0.5 + 0.5 * Math.sin(this.groundRadius[i] * 2.2 - t * 2.4);
      const b = 0.16 + 0.26 * wave;
      col.setXYZ(i, 0.75 * b, 0.64 * b, 0.4 * b);
    }
    col.needsUpdate = true;
  }
}

function makeSnow(): [THREE.Points, Float32Array] {
  const n = 1800;
  const pos = new Float32Array(n * 3);
  const speed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos[i * 3 + 1] = HIDDEN_Y;
    speed[i] = 0.6 + Math.random() * 0.8;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: '#6f7a90', size: 0.12, sizeAttenuation: true });
  const points = new THREE.Points(geo, mat);
  // Flakes start hidden below ground, so the bounds three.js computes once would cull them forever.
  points.frustumCulled = false;
  return [points, speed];
}

function makeGround(): [THREE.Points, Float32Array] {
  const pts: number[] = [];
  const radii: number[] = [];
  for (let r = 1.6; r < 9; r += 0.6) {
    const n = Math.round((Math.PI * 2 * r) / 0.08);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      if (Math.sin(a * Math.round(r * 3) + r * 7) > 0.8) continue;
      pts.push(Math.cos(a) * r, 0, Math.sin(a) * r);
      radii.push(r);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pts.length), 3));
  const mat = new THREE.PointsMaterial({ size: 0.16, vertexColors: true, sizeAttenuation: true });
  return [new THREE.Points(geo, mat), new Float32Array(radii)];
}
