import * as THREE from 'three';
import type { StageObject } from './stage';

const TIERS = 7;
const TIER_H = 1.1;
const tierBase = (i: number) => 0.9 + i * 0.62;
const tierRadius = (i: number) => 2.2 - i * 0.28;

/** Scattered pieces: each has a home position on the tree and a direction it flies out to on burst. */
class Scatter {
  readonly home: Float32Array;
  readonly out: Float32Array;
  readonly phase: Float32Array;

  constructor(readonly count: number, place: (i: number) => THREE.Vector3) {
    this.home = new Float32Array(count * 3);
    this.out = new Float32Array(count * 3);
    this.phase = new Float32Array(count);
    const v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const p = place(i);
      this.home.set([p.x, p.y, p.z], i * 3);
      v.set(p.x, p.y - 2.4, p.z).normalize().add(randomUnit().multiplyScalar(0.5)).normalize();
      v.multiplyScalar(1.2 + Math.random() * 1.6);
      this.out.set([v.x, v.y + 0.8, v.z], i * 3);
      this.phase[i] = Math.random() * Math.PI * 2;
    }
  }

  position(i: number, burst: number, t: number, into: THREE.Vector3) {
    const k = i * 3;
    const wobble = Math.sin(t * 2 + this.phase[i]) * 0.15 * burst;
    return into.set(
      this.home[k] + this.out[k] * burst + wobble,
      this.home[k + 1] + this.out[k + 1] * burst + wobble,
      this.home[k + 2] + this.out[k + 2] * burst,
    );
  }
}

function randomUnit() {
  return new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
}

function onCone(i: number, f: number, angle: number, inset = 1) {
  const r = tierRadius(i) * (1 - f) * inset;
  return new THREE.Vector3(Math.cos(angle) * r, tierBase(i) + f * TIER_H, Math.sin(angle) * r);
}

function sparkleTexture() {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const glow = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  glow.addColorStop(0, '#fffbe6');
  glow.addColorStop(0.15, '#ffe17a');
  glow.addColorStop(1, '#00000000');
  g.fillStyle = glow;
  g.fillRect(0, 0, s, s);
  g.strokeStyle = '#fff2b8';
  for (const [w, len, rot] of [[5, 0.5, 0], [5, 0.5, Math.PI / 2], [2, 0.3, Math.PI / 4], [2, 0.3, -Math.PI / 4]]) {
    g.save();
    g.translate(s / 2, s / 2);
    g.rotate(rot);
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(-s * len, 0);
    g.lineTo(s * len, 0);
    g.stroke();
    g.restore();
  }
  return new THREE.CanvasTexture(c);
}

export function createTree(): StageObject {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const leaf = new THREE.MeshStandardMaterial({ color: '#3fbf5f', emissive: '#155e2c', roughness: 0.7 });
  for (let i = 0; i < TIERS; i++) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(tierRadius(i), TIER_H, 28, 1), leaf);
    cone.position.y = tierBase(i) + TIER_H / 2;
    body.add(cone);
  }
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.35, 1, 12),
    new THREE.MeshStandardMaterial({ color: '#5a3a22', roughness: 0.9 }),
  );
  trunk.position.y = 0.5;
  body.add(trunk);

  // Garland lights: a rainbow swag along each tier's lower edge, plus warm fairy lights on the surface.
  const garlandPer = (i: number) => Math.round(tierRadius(i) * 90);
  const garlandCount = Array.from({ length: TIERS }, (_, i) => garlandPer(i)).reduce((a, b) => a + b, 0);
  const fairyCount = 420;
  const lightColors: THREE.Color[] = [];
  const garlandSpots: [number, number][] = [];
  for (let i = 0; i < TIERS; i++) for (let j = 0; j < garlandPer(i); j++) garlandSpots.push([i, j / garlandPer(i)]);

  const lights = new Scatter(garlandCount + fairyCount, (n) => {
    if (n < garlandCount) {
      const [tier, u] = garlandSpots[n];
      const a = u * Math.PI * 2;
      lightColors.push(new THREE.Color().setHSL((u + tier * 0.13) % 1, 0.95, 0.6));
      const band = (n % 3) * 0.05;
      const p = onCone(tier, 0.04 + band, a, 1.03);
      p.y += Math.abs(Math.sin(a * 3)) * 0.12;
      return p;
    }
    lightColors.push(new THREE.Color().setHSL(0.1 + Math.random() * 0.05, 0.6, 0.55 + Math.random() * 0.3));
    return onCone(Math.floor(Math.random() * TIERS), Math.random() * 0.85, Math.random() * Math.PI * 2, 1.02);
  });
  const lightGeo = new THREE.BufferGeometry();
  lightGeo.setAttribute('position', new THREE.BufferAttribute(lights.home.slice(), 3));
  lightGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(lights.count * 3), 3));
  const lightPoints = new THREE.Points(
    lightGeo,
    new THREE.PointsMaterial({ size: 0.16, vertexColors: true }),
  );
  root.add(lightPoints);

  const baubleCount = 40;
  const baubles = new Scatter(baubleCount, (n) => onCone(n % TIERS, 0.12 + Math.random() * 0.1, Math.random() * Math.PI * 2, 1.04));
  const baubleMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.13, 12, 8),
    new THREE.MeshStandardMaterial({ color: '#ff2a3d', emissive: '#b0101e', roughness: 0.3 }),
    baubleCount,
  );
  root.add(baubleMesh);

  const starY = tierBase(TIERS - 1) + TIER_H + 0.15;
  const star = new THREE.Group();
  star.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.26), new THREE.MeshBasicMaterial({ color: '#fff3b0' })));
  const sparkle = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: sparkleTexture(), blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  sparkle.scale.setScalar(2.4);
  star.add(sparkle, new THREE.PointLight('#ffd970', 6, 6));
  root.add(star);

  const v = new THREE.Vector3();
  const m = new THREE.Matrix4();
  return {
    object: root,
    height: starY + 0.5,
    update(t, burst) {
      body.scale.setScalar(1 - 0.25 * burst);

      const pos = lightGeo.attributes.position as THREE.BufferAttribute;
      const col = lightGeo.attributes.color as THREE.BufferAttribute;
      for (let i = 0; i < lights.count; i++) {
        lights.position(i, burst, t, v);
        pos.setXYZ(i, v.x, v.y, v.z);
        const twinkle = 0.8 + 0.2 * Math.sin(t * 3 + lights.phase[i]);
        const c = lightColors[i];
        col.setXYZ(i, c.r * twinkle, c.g * twinkle, c.b * twinkle);
      }
      pos.needsUpdate = true;
      col.needsUpdate = true;

      for (let i = 0; i < baubleCount; i++) {
        baubleMesh.setMatrixAt(i, m.makeTranslation(baubles.position(i, burst, t, v)));
      }
      baubleMesh.instanceMatrix.needsUpdate = true;

      star.position.y = starY + burst * 0.5 + Math.sin(t * 1.5) * 0.05;
      star.rotation.y = t * 0.8;
      sparkle.scale.setScalar(1.6 + Math.sin(t * 4) * 0.2 + burst * 0.4);
    },
  };
}
