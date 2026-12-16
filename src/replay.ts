import { GestureTracker, type GestureEvent, type HandFrame } from './gestures';

/** Hands per frame from a recorded video, as the app sees them. */
export interface Sample {
  frames: { t: number; hands: { side: string; lm: number[][]; world: number[][] }[] }[];
}

/** Plays a recorded sample through the gesture tracker; returns each event with its time, plus debug lines. */
export function replay(sample: Sample, debugEvery = 0) {
  const tracker = new GestureTracker();
  const events: (GestureEvent & { t: number })[] = [];
  const debug: string[] = [];
  sample.frames.forEach(({ t, hands }, i) => {
    const frames: HandFrame[] = hands.map((h) => ({
      landmarks: h.lm.map(([x, y]) => ({ x, y })),
      world: h.world.map(([x, y, z]) => ({ x, y, z })),
      time: t,
    }));
    for (const e of tracker.update(frames, t)) events.push({ ...e, t });
    if (debugEvery && i % debugEvery === 0) debug.push(`${t}ms ${tracker.debug.replace(/\n/g, ' | ')}`);
  });
  return { events, debug };
}
