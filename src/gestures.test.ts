import { describe, expect, it } from 'vitest';
import { GestureDetector, type GestureName, type HandFrame } from './gestures';

/** A hand with its palm centred at (x, y); pinch = thumb-to-index gap as a fraction of palm size. */
function hand(x: number, y: number, pinch = 1, category = 'None', time = 0): HandFrame {
  const lm = Array.from({ length: 21 }, () => ({ x, y }));
  lm[0] = { x, y: y + 0.1 };
  lm[9] = { x, y };
  lm[4] = { x: x - pinch * 0.05, y: y - 0.05 };
  lm[8] = { x: x + pinch * 0.05, y: y - 0.05 };
  return { landmarks: lm, category, time };
}

/**
 * Thumb, index and middle tips bunched (3D, metres); k = 0 thumb on the index tip, k = 1 thumb on the middle tip.
 * turn rotates the hand about the vertical axis, which would squash 2D distances but not 3D ones.
 */
function sprinkle(time: number, k: number, category = 'None', turn = 0): HandFrame {
  const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  lm[8] = { x: 0.49, y: 0.58 };
  const world = Array.from({ length: 21 }, () => ({ x: 0.1, y: 0.1, z: 0.1 }));
  const place = (x: number, y: number) => ({ x: x * Math.cos(turn), y, z: -x * Math.sin(turn) });
  world[4] = place(k * 0.02, 0.005);
  world[8] = place(0, 0);
  world[12] = place(0.02, 0);
  return { landmarks: lm, world, category, time };
}

function run(frames: HandFrame[]): GestureName[] {
  const d = new GestureDetector();
  return frames.flatMap((f) => d.update(f).map((e) => e.name));
}

const at = (ms: number, x = 0.5, y = 0.5, pinch = 1, category = 'None') => hand(x, y, pinch, category, ms);

describe('GestureDetector', () => {
  it('fires openPalm once after the palm is held still', () => {
    const frames = [0, 100, 200, 300, 400, 500].map((t) => at(t, 0.5, 0.5, 1, 'Open_Palm'));
    expect(run(frames)).toEqual(['openPalm']);
  });

  it('does not fire a shape held for less than the hold time', () => {
    expect(run([at(0, 0.5, 0.5, 1, 'Closed_Fist'), at(200, 0.5, 0.5, 1, 'Closed_Fist')])).toEqual([]);
  });

  it('fires fist after switching from an open palm', () => {
    const frames = [
      ...[0, 300].map((t) => at(t, 0.5, 0.5, 1, 'Open_Palm')),
      ...[400, 500, 700].map((t) => at(t, 0.5, 0.5, 1, 'Closed_Fist')),
    ];
    expect(run(frames)).toEqual(['openPalm', 'fist']);
  });

  it('detects a fast horizontal swipe with its direction', () => {
    const d = new GestureDetector();
    const events = [0, 33, 66, 100].flatMap((t, i) => d.update(at(t, 0.3 + i * 0.08)));
    expect(events).toHaveLength(1);
    expect(events[0].name).toBe('swipe');
    expect(events[0].value).toBeGreaterThan(0);
  });

  it('ignores slow drifting', () => {
    expect(run([0, 100, 200, 300].map((t, i) => at(t, 0.5 + i * 0.01)))).toEqual([]);
  });

  it('does not burst while an open palm is swiping', () => {
    const frames = [0, 33, 66, 100, 133, 166, 200, 233].map((t, i) => at(t, 0.1 + i * 0.1, 0.5, 1, 'Open_Palm'));
    expect(run(frames)).not.toContain('openPalm');
  });

  it('fires sprinkle while the thumb rubs across bunched fingertips', () => {
    const frames = [0, 1, 0, 1, 0].map((k, i) => sprinkle(i * 80, k));
    const d = new GestureDetector();
    const events = frames.flatMap((f) => d.update(f));
    expect(events.map((e) => e.name)).toEqual(['sprinkle', 'sprinkle']);
    expect(events[0].value).toBeCloseTo(0.49, 2);
  });

  it('sprinkles the same with the hand turned side-on (palm down, fingers sideways)', () => {
    expect(run([0, 1, 0, 1, 0].map((k, i) => sprinkle(i * 80, k, 'None', 1.4)))).toEqual(['sprinkle', 'sprinkle']);
  });

  it('a still bunched hand does not sprinkle, but still counts as a fist', () => {
    expect(run([0, 80, 160, 240, 320].map((t) => sprinkle(t, 0, 'Closed_Fist')))).toEqual(['fist']);
  });

  it('does not count rubbing as a fist', () => {
    expect(run([0, 1, 0, 1, 0, 1, 0, 1].map((k, i) => sprinkle(i * 80, k, 'Closed_Fist')))).not.toContain('fist');
  });

  it('ignores tiny wobbles of the bunched fingers', () => {
    expect(run([0, 0.1, 0, 0.1, 0, 0.1].map((k, i) => sprinkle(i * 80, k)))).toEqual([]);
  });

  it('resets when the hand leaves the frame', () => {
    const d = new GestureDetector();
    d.update(at(0, 0.5, 0.5, 1, 'Open_Palm'));
    d.update(null);
    expect(d.update(at(300, 0.5, 0.5, 1, 'Open_Palm'))).toEqual([]);
  });
});
