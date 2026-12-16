import { describe, expect, it } from 'vitest';
import { replay, type Sample } from './replay';

// Real hands: webcam videos run through the app's hand tracker (scripts/extract_samples.py).
const samples = import.meta.glob<Sample>('../samples/*.json', { eager: true, import: 'default' });
const play = (name: string) => replay(samples[`../samples/${name}.json`]).events;
const kinds = (name: string) => new Set(play(name).map((e) => e.name));

describe('recorded gestures', () => {
  it('antlers summon once', () => {
    expect(play('antlers').map((e) => e.name)).toEqual(['antlers']);
  });

  it('a shoo swipes once', () => {
    expect(play('go-away').map((e) => e.name)).toEqual(['swipe']);
  });

  it('everyday hand movements (clasping, scratching, chin on hand) fire nothing', () => {
    expect(play('mix-up')).toEqual([]);
  });

  it('sprinkling snows from the first rubs to the end, and nothing else', () => {
    const events = play('sprinkle');
    expect(kinds('sprinkle')).toEqual(new Set(['sprinkle']));
    expect(events[0].t).toBeLessThan(3500);
    expect(events.at(-1)!.t).toBeGreaterThan(14000);
  });

  it('walking, right hand then left, runs the team through each stretch, and nothing else', () => {
    const times = play('walk').map((e) => e.t);
    expect(kinds('walk')).toEqual(new Set(['walk']));
    for (const [from, to] of [[2500, 11000], [11500, 14000], [15500, 17500], [18500, 23500]]) {
      const inside = times.filter((t) => t >= from && t <= to);
      expect(inside.length, `${from}-${to}`).toBeGreaterThan((to - from) / 100);
    }
  });

  it('twirling spins the tree, and nothing else', () => {
    expect(kinds('twirl')).toEqual(new Set(['twirl']));
    expect(play('twirl').length).toBeGreaterThan(50);
  });
});
