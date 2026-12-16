import * as THREE from 'three';

/** Anything the hands can play with. Swap the tree for another object by implementing this. */
export interface StageObject {
  object: THREE.Object3D;
  height: number;
  /** burst: 0 = assembled, 1 = fully burst apart. */
  update(time: number, burst: number): void;
}

const IDLE_SPIN = 0.18;
const SNOW_PER_SEC = 90;
const HIDDEN_Y = -50;

export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  private pivot = new THREE.Group();
  private spinVel = 0;
  private zoom = 1;
  private zoomTarget = 1;
  private burst = 0;
  private burstTarget = 0;
  private snow: THREE.Points;
  private snowSpeed: Float32Array;
  private snowNext = 0;
  private snowBudget = 0;
  private snowX = 0;
  private snowFor = 0;
  private ground: THREE.Points;
  private groundRadius: Float32Array;

  constructor(private item: StageObject) {
    this.scene.background = new THREE.Color('#05070c');
    this.scene.add(new THREE.AmbientLight('#8fa4ff', 0.5));
    const key = new THREE.DirectionalLight('#fff4e0', 3);
    key.position.set(-4, 6, 6);
    const rim = new THREE.DirectionalLight('#6fa8ff', 1.2);
    rim.position.set(5, 3, -6);
    this.scene.add(key, rim);

    this.pivot.add(item.object);
    this.scene.add(this.pivot);

    [this.snow, this.snowSpeed] = makeSnow();
    [this.ground, this.groundRadius] = makeGround();
    this.scene.add(this.snow, this.ground);
  }

  spin(speed: number) {
    this.spinVel = THREE.MathUtils.clamp(this.spinVel + speed * 2.5, -12, 12);
  }

  zoomBy(dy: number) {
    this.zoomTarget = THREE.MathUtils.clamp(this.zoomTarget * (1 + dy * 4), 0.6, 2.4);
  }

  /** Keeps snow falling from above the hand (x: 0 left to 1 right) for a moment. */
  snowAt(x: number) {
    this.snowX = (x - 0.5) * 9;
    this.snowFor = 0.25;
  }

  burstOut() { this.burstTarget = 1; }
  gather() { this.burstTarget = 0; }

  setAspect(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  update(dt: number, t: number) {
    this.spinVel *= Math.exp(-1.6 * dt);
    this.pivot.rotation.y += (IDLE_SPIN + this.spinVel) * dt;
    this.zoom += (this.zoomTarget - this.zoom) * (1 - Math.exp(-6 * dt));
    this.burst += (this.burstTarget - this.burst) * (1 - Math.exp(-4 * dt));

    const lookY = this.item.height * 0.4;
    const dist = 15 / this.zoom;
    this.camera.position.set(0, lookY + 3.2 / this.zoom, dist);
    this.camera.lookAt(0, lookY, 0);

    this.item.update(t, this.burst);
    this.updateSnow(dt, t);
    this.updateGround(t);
  }

  private updateSnow(dt: number, t: number) {
    const pos = this.snow.geometry.attributes.position as THREE.BufferAttribute;
    if (this.snowFor > 0) {
      this.snowFor -= dt;
      this.snowBudget += SNOW_PER_SEC * dt;
      for (; this.snowBudget >= 1; this.snowBudget--) {
        const i = this.snowNext;
        this.snowNext = (i + 1) % pos.count;
        pos.setXYZ(i, this.snowX + (Math.random() - 0.5) * 4, 8 + Math.random(), -3 + Math.random() * 6);
      }
    }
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
    const shock = 0.4 + this.burst * 0.25;
    for (let i = 0; i < col.count; i++) {
      const wave = 0.5 + 0.5 * Math.sin(this.groundRadius[i] * 2.2 - t * 2.4);
      const b = 0.25 + shock * wave;
      col.setXYZ(i, 0.85 * b, 0.68 * b, 0.32 * b);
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
