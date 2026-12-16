import { describe, expect, it } from 'vitest';
import { AntlersDetector, GestureDetector, type GestureName, type HandFrame } from './gestures';

/** Index tip on screen at (x, y). pointing: index straight with the middle finger curled (3D, metres). */
function finger(time: number, x: number, y: number, pointing = true): HandFrame {
  const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.6 }));
  lm[8] = { x, y };
  const world = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  world[8] = { x: 0, y: 0.17, z: 0 };
  world[12] = { x: 0, y: pointing ? 0.08 : 0.17, z: 0 };
  return { landmarks: lm, world, time };
}

/** One loop of the index tip in 12 steps over 400 ms; dir 1 = clockwise on screen (y grows downwards). */
const loop = (dir = 1, start = 0, pointing = true) =>
  Array.from({ length: 13 }, (_, i) => {
    const a = (dir * i * Math.PI) / 6;
    return finger(start + i * 33, 0.5 + 0.05 * Math.cos(a), 0.5 + 0.05 * Math.sin(a), pointing);
  });

/**
 * Thumb, index and middle tips bunched (3D, metres); k = 0 thumb on the index tip, k = 1 thumb on the middle tip.
 * turn rotates the hand about the vertical axis, which would squash 2D distances but not 3D ones.
 */
function sprinkle(time: number, k: number, turn = 0): HandFrame {
  const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  lm[8] = { x: 0.49, y: 0.58 };
  const world = Array.from({ length: 21 }, () => ({ x: 0.1, y: 0.1, z: 0.1 }));
  const place = (x: number, y: number) => ({ x: x * Math.cos(turn), y, z: -x * Math.sin(turn) });
  world[4] = place(k * 0.02, 0.005);
  world[8] = place(0, 0);
  world[12] = place(0.02, 0);
  world[16] = world[20] = { x: 0.1, y: 0.3, z: 0.1 };
  world[0] = { x: 0.05, y: -0.08, z: 0 };
  world[9] = { x: 0.05, y: 0.01, z: 0 };
  return { landmarks: lm, world, time };
}

/**
 * Walking fingers (3D, metres): index and middle hang down as legs, ring and little tucked, the thumb holding them.
 * k = how far the legs are scissored apart, front to back; thumbK nudges the thumb against the tucked fingers.
 */
function legs(time: number, k: number, thumbK = 0): HandFrame {
  const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  const world = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  world[8] = { x: -0.01, y: -0.17, z: k * 0.03 };
  world[12] = { x: 0.01, y: -0.17, z: -k * 0.03 };
  world[16] = { x: 0.02, y: -0.07, z: 0.03 };
  world[20] = { x: 0.04, y: -0.06, z: 0.03 };
  world[4] = { x: 0.03 + thumbK * 0.02, y: -0.065, z: 0.04 };
  return { landmarks: lm, world, time };
}

/**
 * A hand by how far each fingertip reaches from the wrist, in palm lengths (wrist to middle knuckle, 9 cm).
 * About 2 is a straight finger, under 1 is curled into a fist.
 */
function shape(time: number, index: number, middle = index, ring = index, little = index): HandFrame {
  const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  const world = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  world[9] = { x: 0, y: 0.09, z: 0 };
  world[4] = { x: 0.05, y: 0.05, z: 0.03 };
  [index, middle, ring, little].forEach((r, i) => (world[8 + i * 4] = { x: -0.03 + i * 0.02, y: r * 0.09, z: 0 }));
  return { landmarks: lm, world, time };
}
const OPEN = 2, FIST = 0.8;

function run(frames: HandFrame[]): GestureName[] {
  const d = new GestureDetector();
  return frames.flatMap((f) => d.update(f).map((e) => e.name));
}

describe('GestureDetector', () => {
  it('twirls clockwise after half a loop of the pointing finger', () => {
    const d = new GestureDetector();
    const events = loop(1).flatMap((f) => d.update(f));
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((e) => e.name === 'twirl' && e.value > 0)).toBe(true);
  });

  it('twirls the other way for an anticlockwise loop', () => {
    const d = new GestureDetector();
    const events = loop(-1).flatMap((f) => d.update(f));
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((e) => e.value < 0)).toBe(true);
  });

  it('does not twirl for a straight move of the pointing finger', () => {
    expect(run(Array.from({ length: 13 }, (_, i) => finger(i * 33, 0.2 + i * 0.05, 0.5)))).toEqual([]);
  });

  it('does not twirl unless pointing', () => {
    expect(run(loop(1, 0, false))).toEqual([]);
  });

  it('stops twirling soon after the finger stops', () => {
    const d = new GestureDetector();
    loop(1).forEach((f) => d.update(f));
    expect(d.update(finger(1400, 0.55, 0.5))).toEqual([]);
  });

  it('fires sprinkle while the thumb rubs across bunched fingertips', () => {
    const frames = [0, 1, 0, 1, 0].map((k, i) => sprinkle(i * 80, k));
    const d = new GestureDetector();
    const events = frames.flatMap((f) => d.update(f));
    expect(events.map((e) => e.name)).toEqual(['sprinkle', 'sprinkle']);
    expect(events[0].value).toBeCloseTo(0.49, 2);
  });

  it('sprinkles the same with the hand turned side-on (palm down, fingers sideways)', () => {
    expect(run([0, 1, 0, 1, 0].map((k, i) => sprinkle(i * 80, k, 1.4)))).toEqual(['sprinkle', 'sprinkle']);
  });

  it('sprinkles when the tracker labels other fingertips as the bunched, rubbing ones', () => {
    const frames = [0, 1, 0, 1, 0].map((k, i) => {
      const f = sprinkle(i * 80, 0);
      f.world![4] = { x: 0.1, y: 0.1, z: 0.1 };
      f.world![12] = { x: 0.2, y: 0.2, z: 0.2 };
      f.world![16] = { x: k * 0.02, y: 0.005, z: 0 };
      f.world![20] = { x: 0.02, y: 0, z: 0 };
      return f;
    });
    expect(run(frames)).toEqual(['sprinkle', 'sprinkle']);
  });

  it('walks while the index and middle fingers step past each other', () => {
    const frames = [1, 0, -1, 0, 1, 0, -1].map((k, i) => legs(i * 80, k));
    const names = run(frames);
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((n) => n === 'walk')).toBe(true);
  });

  it('does not twirl when the middle finger looks bent for a moment mid-walk', () => {
    const walk = [1, 0, -1, 0, 1].map((k, i) => legs(i * 80, k));
    const looksLikePointing = loop(1, 400);
    expect(run([...walk, ...looksLikePointing])).not.toContain('twirl');
  });

  it('does not walk when the thumb rubs the index and middle tips (a sprinkle)', () => {
    const frames = [1, 0, -1, 0, 1, 0, -1].map((k, i) => {
      const f = legs(i * 80, k);
      f.world![4] = { x: 0, y: -0.16, z: 0 };
      return f;
    });
    expect(run(frames)).not.toContain('walk');
  });

  it('does not walk while the legs stand still', () => {
    expect(run([0, 80, 160, 240, 320].map((t) => legs(t, 0.5)))).toEqual([]);
  });

  it('does not sprinkle while making legs, even if the thumb rubs the tucked fingers', () => {
    expect(run([0, 1, 0, 1, 0, 1].map((k, i) => legs(i * 80, 0.5, k)))).toEqual([]);
  });

  it('clenches once when an open palm closes into a fist', () => {
    const frames = [OPEN, OPEN, OPEN, FIST, FIST, FIST].map((r, i) => shape(i * 80, r));
    expect(run(frames)).toEqual(['clench']);
  });

  it('releases once when a fist opens into a palm', () => {
    const frames = [FIST, FIST, FIST, OPEN, OPEN, OPEN].map((r, i) => shape(i * 80, r));
    expect(run(frames)).toEqual(['release']);
  });

  it('does not clench when the hand only curls for a moment, as when leaving the picture', () => {
    expect(run([OPEN, OPEN, OPEN, FIST].map((r, i) => shape(i * 80, r)))).toEqual([]);
  });

  it('does not count a slow change, over a second apart, as a clench', () => {
    expect(run([shape(0, OPEN), shape(600, 1.3), shape(1200, 1.3), shape(1300, FIST)])).toEqual([]);
  });

  it('does not count a pinch from an open palm as a fist', () => {
    expect(run([shape(0, OPEN), shape(80, 1.3, 1.3, FIST, FIST), shape(160, 1.3, 1.3, FIST, FIST)])).toEqual([]);
  });

  /** An open palm whose wrist and fingertip move together by (dx, dy) of the screen per frame, starting at x. */
  const sweep = (x: number, dx: number, dy = 0, reach = [OPEN, OPEN, OPEN, OPEN]) =>
    reach.map((r, i) => {
      const f = shape(i * 33, r);
      f.landmarks[0] = f.landmarks[12] = { x: x + i * dx, y: 0.5 + i * dy };
      return f;
    });

  it('swipes with a flick: the wrist stays put on the right while the fingers swing out and up', () => {
    const frames = [0, 1, 2, 3].map((i) => {
      const f = shape(i * 33, OPEN);
      f.landmarks[0] = { x: 0.82, y: 0.7 };
      f.landmarks[12] = { x: 0.55 + i * 0.06, y: 0.5 - i * 0.05 };
      return f;
    });
    expect(run(frames)).toEqual(['swipe']);
  });

  it('swipes with an open palm shooed outward, away from the middle', () => {
    expect(run(sweep(0.55, 0.08))).toEqual(['swipe']);
    expect(run(sweep(0.45, -0.08))).toEqual(['swipe']);
  });

  it('does not swipe towards the middle', () => {
    expect(run(sweep(0.75, -0.08))).toEqual([]);
  });

  it('swipes when the fingertip swings outward and steeply up', () => {
    expect(run(sweep(0.55, 0.04, -0.08))).toEqual(['swipe']);
  });

  it('does not swipe when the hand is dropping as it moves out', () => {
    expect(run(sweep(0.55, 0.06, 0.1))).toEqual([]);
    expect(run(sweep(0.45, -0.07, 0.05))).toEqual([]);
  });

  it('still swipes when the palm blurs into a half-closed shape mid-swipe', () => {
    expect(run(sweep(0.55, 0.05, 0, [OPEN, 1.3, 1.3, 1.3]))).toEqual(['swipe']);
  });

  it('does not swipe with a fast fist', () => {
    expect(run(sweep(0.55, 0.08, 0, [FIST, FIST, FIST, FIST]))).toEqual([]);
  });

  it('does not sprinkle when a twirling hand looks for a moment like rubbing fingertips', () => {
    const rubbing = [0, 1, 0, 1, 0].map((k, i) => sprinkle(450 + i * 80, k));
    expect(run([...loop(1), ...rubbing])).not.toContain('sprinkle');
  });

  it('a still bunched hand does not sprinkle', () => {
    expect(run([0, 80, 160, 240, 320].map((t) => sprinkle(t, 0)))).toEqual([]);
  });

  it('ignores tiny wobbles of the bunched fingers', () => {
    expect(run([0, 0.1, 0, 0.1, 0, 0.1].map((k, i) => sprinkle(i * 80, k)))).toEqual([]);
  });

  it('resets when the hand leaves the frame', () => {
    const d = new GestureDetector();
    [0, 1, 0].forEach((k, i) => d.update(sprinkle(i * 80, k)));
    d.update(null);
    expect(d.update(sprinkle(300, 1))).toEqual([]);
  });
});

describe('AntlersDetector', () => {
  /** A hand at x on screen, one hand-size (0.1) from wrist to knuckle; fingers up (tip above wrist) or down. */
  const hand = (x: number, { reach = OPEN, up = true, y = 0.5 } = {}) => {
    const f = shape(0, reach);
    f.landmarks = Array.from({ length: 21 }, () => ({ x, y }));
    f.landmarks[0] = { x, y: y + 0.1 };
    f.landmarks[12] = { x, y: up ? y - 0.1 : y + 0.25 };
    return f;
  };
  const antlers = () => [hand(0.35), hand(0.65)];
  const hold = (d: AntlersDetector, frames: HandFrame[][], start = 0) =>
    frames.map((hands, i) => d.update(hands, start + i * 100));

  it('summons once both open hands are held up like antlers for half a second', () => {
    const d = new AntlersDetector();
    expect(hold(d, Array(8).fill(antlers()))).toEqual([false, false, false, false, false, true, false, false]);
  });

  it('does not summon with fists up', () => {
    expect(hold(new AntlersDetector(), Array(8).fill([hand(0.35, { reach: FIST }), hand(0.65, { reach: FIST })]))).not.toContain(true);
  });

  it('does not summon with open hands hanging down', () => {
    expect(hold(new AntlersDetector(), Array(8).fill([hand(0.35, { up: false }), hand(0.65, { up: false })]))).not.toContain(true);
  });

  it('does not summon with one hand up high and the other low', () => {
    expect(hold(new AntlersDetector(), Array(8).fill([hand(0.35), hand(0.65, { y: 0.8 })]))).not.toContain(true);
  });

  it('a one-frame tracking flicker does not restart the hold', () => {
    const frames = [antlers(), antlers(), antlers(), [hand(0.35)], antlers(), antlers(), antlers()];
    expect(hold(new AntlersDetector(), frames)).toContain(true);
  });

  it('summons again only after the hands come down', () => {
    const d = new AntlersDetector();
    expect(hold(d, Array(16).fill(antlers())).filter(Boolean)).toHaveLength(1);
    expect(hold(d, [[], [], [], ...Array(7).fill(antlers())], 1600).filter(Boolean)).toHaveLength(1);
  });

  it('needs two hands', () => {
    expect(hold(new AntlersDetector(), Array(8).fill([hand(0.5)]))).not.toContain(true);
  });
});
