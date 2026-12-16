import * as THREE from 'three';

export const RADIUS = 4;
const SCALE = 1.8;
export const STRIDE = 0.9 * SCALE;
const CHAIN_LINKS = 8;

/** One reindeer facing +x, with hips that swing for a gallop. */
function reindeer() {
  const fur = new THREE.MeshStandardMaterial({ color: '#c8925a', emissive: '#4a2a12', roughness: 0.8 });
  const horn = new THREE.MeshStandardMaterial({ color: '#f0dcb0', emissive: '#5a4a30' });
  const deer = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.5, 4, 10), fur);
  body.rotation.z = Math.PI / 2;
  body.position.y = 0.62;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.38, 8), fur);
  neck.position.set(0.36, 0.82, 0);
  neck.rotation.z = -0.6;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.15, 0.15), fur);
  head.position.set(0.52, 0.98, 0);
  deer.add(body, neck, head);
  for (const side of [-1, 1]) {
    const antler = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.32, 5), horn);
    antler.position.set(0.44, 1.18, side * 0.07);
    antler.rotation.set(side * 0.4, 0, 0.35);
    const tine = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.16, 5), horn);
    tine.position.set(0.5, 1.22, side * 0.1);
    tine.rotation.set(side * 0.3, 0, -0.5);
    deer.add(antler, tine);
  }
  const legs: THREE.Group[] = [];
  for (const [x, z] of [[0.25, 0.09], [0.25, -0.09], [-0.25, 0.09], [-0.25, -0.09]]) {
    const hip = new THREE.Group();
    hip.position.set(x, 0.55, z);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.5, 6), fur);
    leg.position.y = -0.25;
    hip.add(leg);
    deer.add(hip);
    legs.push(hip);
  }
  return { deer, legs };
}

/** A red sled facing +x, on gold runners, with a present on board. */
function sled() {
  const red = new THREE.MeshStandardMaterial({ color: '#e0303a', emissive: '#5a0a10', roughness: 0.4 });
  const gold = new THREE.MeshStandardMaterial({ color: '#f2c450', emissive: '#6a4a10', roughness: 0.4 });
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(1, 0.18, 0.6), red);
  base.position.y = 0.38;
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.6), red);
  back.position.set(-0.45, 0.6, 0);
  const front = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.28, 0.6), red);
  front.position.set(0.47, 0.5, 0);
  g.add(base, back, front);
  for (const z of [-0.27, 0.27]) {
    const runner = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.04, 0.05), gold);
    runner.position.set(0, 0.06, z);
    const curl = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.025, 6, 12, Math.PI), gold);
    curl.position.set(0.6, 0.18, z);
    curl.rotation.z = -Math.PI / 2;
    g.add(runner, curl);
    for (const x of [-0.35, 0.35]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.26, 5), gold);
      strut.position.set(x, 0.18, z);
      g.add(strut);
    }
  }
  const gift = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.3, 0.3),
    new THREE.MeshStandardMaterial({ color: '#3fbf5f', emissive: '#155e2c' }),
  );
  gift.position.set(-0.1, 0.62, 0);
  gift.rotation.y = 0.4;
  g.add(gift);
  return g;
}

/** An iron ball and the links of its chain. */
function ballAndChain() {
  const iron = new THREE.MeshStandardMaterial({ color: '#8a909c', emissive: '#2a2e36', metalness: 0.6, roughness: 0.35 });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.35 * SCALE, 20, 14), iron);
  const linkGeo = new THREE.TorusGeometry(0.08 * SCALE, 0.022 * SCALE, 6, 12);
  const links = Array.from({ length: CHAIN_LINKS }, () => new THREE.Mesh(linkGeo, iron));
  return { ball, links };
}

/** Two reindeer pulling a sled on a circle round the tree, or chained to an iron ball. */
export function createSleigh() {
  const object = new THREE.Group();
  const s = sled();
  const team = [reindeer(), reindeer()];
  const { ball, links } = ballAndChain();
  object.add(s, ball, ...links, ...team.map((r) => r.deer));
  const onCircle = (a: number, y: number) => new THREE.Vector3(RADIUS * Math.cos(a), y, RADIUS * Math.sin(a));
  const place = (o: THREE.Object3D, a: number, size: number) => {
    o.position.copy(onCircle(a, 0));
    o.rotation.y = -a - Math.PI / 2;
    o.scale.setScalar(SCALE * size);
  };
  return {
    object,
    /**
     * angle: where the sled is round the tree, in radians. pace: 0 still to 1 full gallop.
     * gait: the legs' place in their stride, in radians. chained: an iron ball in place of the sled.
     * size: 1 is full size, smaller while popping into view.
     */
    update(angle: number, pace: number, gait: number, chained: boolean, size: number) {
      s.visible = !chained;
      ball.visible = chained;
      place(s, angle, size);
      ball.position.copy(onCircle(angle, 0.35 * SCALE));
      const firstDeer = angle + (1.37 * SCALE) / RADIUS;
      const hitch = onCircle(firstDeer - (0.42 * SCALE) / RADIUS, 0.6 * SCALE);
      links.forEach((link, i) => {
        link.visible = chained;
        link.position.lerpVectors(ball.position, hitch, (i + 0.5) / CHAIN_LINKS);
        link.lookAt(hitch);
        if (i % 2) link.rotateZ(Math.PI / 2);
        link.rotateX(Math.PI / 2);
      });
      team.forEach((r, i) => {
        const a = firstDeer + (i * 1.08 * SCALE) / RADIUS;
        place(r.deer, a, size);
        const stride = gait + i * 0.8;
        const swing = Math.sin(stride) * 0.6 * pace;
        r.legs.forEach((hip, j) => (hip.rotation.z = j === 0 || j === 3 ? swing : -swing));
        r.deer.position.y = Math.abs(Math.sin(stride)) * 0.06 * SCALE * pace;
      });
    },
  };
}
