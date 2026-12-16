import { describe, expect, it } from 'vitest';
import { GestureDetector, type GestureName, type HandFrame } from './gestures';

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

  it('does not walk while the legs stand still', () => {
    expect(run([0, 80, 160, 240, 320].map((t) => legs(t, 0.5)))).toEqual([]);
  });

  it('does not sprinkle while making legs, even if the thumb rubs the tucked fingers', () => {
    expect(run([0, 1, 0, 1, 0, 1].map((k, i) => legs(i * 80, 0.5, k)))).toEqual([]);
  });

  it('clenches once when an open palm closes into a fist', () => {
    expect(run([shape(0, OPEN), shape(80, OPEN), shape(160, FIST), shape(240, FIST)])).toEqual(['clench']);
  });

  it('releases once when a fist opens into a palm', () => {
    expect(run([shape(0, FIST), shape(80, FIST), shape(160, OPEN), shape(240, OPEN)])).toEqual(['release']);
  });

  it('does not count a slow change, over a second apart, as a clench', () => {
    expect(run([shape(0, OPEN), shape(600, 1.3), shape(1200, 1.3), shape(1300, FIST)])).toEqual([]);
  });

  it('does not count a pinch from an open palm as a fist', () => {
    expect(run([shape(0, OPEN), shape(80, 1.3, 1.3, FIST, FIST), shape(160, 1.3, 1.3, FIST, FIST)])).toEqual([]);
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
