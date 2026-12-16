export type GestureName = 'twirl' | 'sprinkle' | 'antlers' | 'walk' | 'swipe' | 'clench' | 'release';
export type ActionName = 'spin' | 'snow' | 'summon' | 'sleigh' | 'fly' | 'chain' | 'unchain';

// Change what each gesture does here.
export const GESTURE_ACTIONS: Record<GestureName, ActionName> = {
  twirl: 'spin',
  sprinkle: 'snow',
  antlers: 'summon',
  walk: 'sleigh',
  swipe: 'fly',
  clench: 'chain',
  release: 'unchain',
};

export const GESTURE_HINTS: Record<GestureName, { icon: string; label: string; flip?: boolean }> = {
  twirl: { icon: '☝️↻', label: 'Twirl' },
  sprinkle: { icon: '🤌', label: 'Sprinkle' },
  antlers: { icon: '✌️🙂✌️', label: 'Antlers' },
  walk: { icon: '✌️', label: 'Walk', flip: true },
  swipe: { icon: '👋↗', label: 'Swipe' },
  clench: { icon: '🖐️→✊', label: 'Fist' },
  release: { icon: '✊→🖐️', label: 'Open' },
};

export interface Point { x: number; y: number }
export interface Point3 { x: number; y: number; z: number }

export interface HandFrame {
  /** 21 MediaPipe landmarks, mirrored so x grows to the viewer's right. */
  landmarks: Point[];
  /** The same 21 points in metres, in 3D, so distances don't depend on how the hand is turned. */
  world?: Point3[];
  /** Milliseconds. */
  time: number;
}

/**
 * twirl: finger turning speed in radians/s, positive = clockwise on screen. sprinkle: hand x position, 0 (left) to 1 (right).
 * swipe: signed speed in screen widths/s. Others: 1.
 */
export interface GestureEvent { name: GestureName; value: number }

const WRIST = 0, THUMB_TIP = 4, MIDDLE_KNUCKLE = 9, INDEX_TIP = 8, MIDDLE_TIP = 12, RING_TIP = 16, LITTLE_TIP = 20;
const TIPS = [4, 8, 12, 16, 20];
const TIP_NAMES: Record<number, string> = { 4: 'thumb', 8: 'index', 12: 'middle', 16: 'ring', 20: 'little' };
const POINT_RATIO = 1.4;
const TWIRL_STEP = 0.004;
const TWIRL_WINDOW_MS = 800;
const TWIRL_MIN_TURN = Math.PI;
const LEG_RATIO = 1.4;
const LEG_REACH = 1.1;
const STEP_SWING_M = 0.015;
const STEP_WINDOW_MS = 1000;
const STEPS = 2;
const AFTER_POSE_MS = 1000;
const OPEN_REACH = 1.4;
const FIST_REACH = 1.05;
const SHAPE_CHANGE_MS = 1000;
const SHAPE_HOLD_MS = 120;
const TRAIL_MS = 150;
const SWIPE_SPEED = 1;
const OPEN_RECENT_MS = 300;
const SWIPE_COOLDOWN_MS = 400;
const ANTLERS_HOLD_MS = 500;
const ANTLERS_FLICKER_MS = 200;
const ANTLERS_LEVEL = 1.5;
const ANTLERS_MIN_APART = 1.15;
const ANTLERS_TIPS_APART = 0.8;
const ANTLERS_MAX_APART = 6;
const BUNCH_M = 0.045;
const RUB_SWING_M = 0.006;
const RUB_WINDOW_MS = 800;
const RUB_REVERSALS = 2;

const dist3 = (a: Point3, b: Point3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const spread = (w: Point3[], [a, b, c]: number[]) => Math.max(dist3(w[a], w[b]), dist3(w[a], w[c]), dist3(w[b], w[c]));

/** How far the index, middle, ring and little fingertips reach from the wrist, in palm lengths (wrist to middle knuckle). */
function fingerReaches(w: Point3[]): number[] {
  const palm = dist3(w[WRIST], w[MIDDLE_KNUCKLE]);
  return [INDEX_TIP, MIDDLE_TIP, RING_TIP, LITTLE_TIP].map((tip) => dist3(w[WRIST], w[tip]) / palm);
}

const flat = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);

/** Distance between two hands' middle knuckles on screen, in hand sizes (wrist to middle knuckle). */
function handGap(a: HandFrame, b: HandFrame): number {
  const size = (flat(a.landmarks[WRIST], a.landmarks[MIDDLE_KNUCKLE]) + flat(b.landmarks[WRIST], b.landmarks[MIDDLE_KNUCKLE])) / 2;
  return flat(a.landmarks[MIDDLE_KNUCKLE], b.landmarks[MIDDLE_KNUCKLE]) / size;
}

/** Every group of three fingertips. */
const TRIOS: number[][] = [];
for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) for (let k = j + 1; k < 5; k++) TRIOS.push([TIPS[i], TIPS[j], TIPS[k]]);

/** Counts back-and-forth swings of a value: each change of direction by more than minSwing is one swing. */
class Swings {
  private dir = 0;
  private peak = 0;
  private times: number[] = [];

  constructor(private minSwing: number, private windowMs: number) {}

  reset() {
    this.dir = 0;
  }

  push(value: number, time: number) {
    if (this.dir === 0) {
      this.dir = 1;
      this.peak = value;
      this.times = [];
    } else if ((value - this.peak) * this.dir > 0) {
      this.peak = value;
    } else if (Math.abs(value - this.peak) > this.minSwing) {
      this.dir = -this.dir;
      this.peak = value;
      this.times.push(time);
    }
  }

  /** Swings within the last window. */
  count(time: number): number {
    this.times = this.times.filter((t) => time - t < this.windowMs);
    return this.times.length;
  }
}

export class GestureDetector {
  /** One-line readout of the gesture signals, shown with ?debug. */
  debug = '';
  /** Sideways speed of the middle fingertip, in screen widths/s. */
  speed = 0;
  private lastTip: Point | null = null;
  private lastStep: Point | null = null;
  private turns: { a: number; t: number }[] = [];
  private rubs = TRIOS.map(() => new Swings(RUB_SWING_M, RUB_WINDOW_MS));
  private steps = new Swings(STEP_SWING_M, STEP_WINDOW_MS);
  private lastLegs = -Infinity;
  private lastPointing = -Infinity;
  private shape: 'open' | 'fist' | null = null;
  private shapeAt = 0;
  private newShape: { shape: 'open' | 'fist'; since: number } | null = null;
  private openAt = -Infinity;
  private trail: { x: number; y: number; t: number }[] = [];
  private lastSwipe = -Infinity;

  update(frame: HandFrame | null): GestureEvent[] {
    if (!frame) {
      this.lastTip = this.lastStep = null;
      this.turns = [];
      this.rubs.forEach((r) => r.reset());
      this.steps.reset();
      this.shape = this.newShape = null;
      this.trail = [];
      this.speed = 0;
      this.debug = 'no hand';
      return [];
    }
    const w = frame.world;
    const reach = (tip: number) => (w ? dist3(w[WRIST], w[tip]) : 0);
    const pointingPose = !!w && reach(INDEX_TIP) > POINT_RATIO * reach(MIDDLE_TIP);
    const tucked = LEG_RATIO * Math.max(reach(RING_TIP), reach(LITTLE_TIP));
    // Walking legs keep the thumb off their tips; a thumb rubbing the index and middle tips is a sprinkle.
    const thumbOnLegs = !!w && Math.min(dist3(w[THUMB_TIP], w[INDEX_TIP]), dist3(w[THUMB_TIP], w[MIDDLE_TIP])) < BUNCH_M;
    // Legs stand out from the palm; fingertips curled in to rub can look like short legs.
    const legsOut = !!w && Math.max(reach(INDEX_TIP), reach(MIDDLE_TIP)) > LEG_REACH * dist3(w[WRIST], w[MIDDLE_KNUCKLE]);
    const legs = legsOut && !pointingPose && !thumbOnLegs && Math.min(reach(INDEX_TIP), reach(MIDDLE_TIP)) > tucked;
    if (legs) this.lastLegs = frame.time;
    if (pointingPose) this.lastPointing = frame.time;
    // Mid-walk the middle finger can look bent for a moment, which would read as pointing.
    const pointing = pointingPose && frame.time - this.lastLegs > AFTER_POSE_MS;
    // Mid-twirl or mid-walk, the tucked fingertips can look like a rub for a moment; so can a palm flicking shut.
    const sprinkleAllowed = frame.time - Math.max(this.lastPointing, this.lastLegs) > AFTER_POSE_MS &&
      frame.time - this.openAt > OPEN_RECENT_MS;
    const sprinkling = this.sprinkling(frame);
    // Once walking, a leg swung back can look bent and the hidden thumb can seem to touch the legs; keep going
    // while the ring and little fingers stay tucked and the steps keep coming.
    const striding = legs || (Math.max(reach(INDEX_TIP), reach(MIDDLE_TIP)) > tucked &&
      (frame.time - this.lastLegs < STEP_WINDOW_MS || this.steps.count(frame.time) > 0));
    const walking = this.walking(frame, striding);
    const change = this.shapeChange(frame);
    const swipe = this.swiping(frame);
    if (change) return [{ name: change, value: 1 }];
    if (walking) return [{ name: 'walk', value: 1 }];
    if (swipe !== null) return [{ name: 'swipe', value: swipe }];
    if (sprinkling && sprinkleAllowed) {
      return [{ name: 'sprinkle', value: frame.landmarks[INDEX_TIP].x }];
    }
    const rate = this.twirling(frame, pointing);
    return rate === null ? [] : [{ name: 'twirl', value: rate }];
  }

  /**
   * Twirl: pointing, with the index tip drawing circles. Adds up how far the tip's direction of travel turns,
   * which is a full turn per loop wherever the circle is, while a straight move turns hardly at all.
   */
  private twirling(frame: HandFrame, pointing: boolean): number | null {
    const tip = frame.landmarks[INDEX_TIP];
    if (!pointing) {
      this.lastTip = this.lastStep = null;
      this.turns = [];
    } else if (!this.lastTip) {
      this.lastTip = tip;
    } else {
      const step = { x: tip.x - this.lastTip.x, y: tip.y - this.lastTip.y };
      if (Math.hypot(step.x, step.y) >= TWIRL_STEP) {
        const prev = this.lastStep;
        if (prev) {
          this.turns.push({ a: Math.atan2(prev.x * step.y - prev.y * step.x, prev.x * step.x + prev.y * step.y), t: frame.time });
        }
        this.lastStep = step;
        this.lastTip = tip;
      }
    }
    this.turns = this.turns.filter((s) => frame.time - s.t < TWIRL_WINDOW_MS);
    const turn = this.turns.reduce((sum, s) => sum + s.a, 0);
    this.debug += ` · pointing ${pointing ? 'yes' : 'no'} · twirl ${(turn / (2 * Math.PI)).toFixed(2)} turns`;
    return Math.abs(turn) >= TWIRL_MIN_TURN ? turn / (TWIRL_WINDOW_MS / 1000) : null;
  }

  /**
   * Clench / release: an open palm closing into a fist, or a fist opening, within a second; the new shape held a moment.
   * Reaches are measured in palm lengths; a fist needs every fingertip curled right in, so a pinch doesn't count.
   */
  private shapeChange(frame: HandFrame): 'clench' | 'release' | null {
    const w = frame.world;
    if (!w) return null;
    const reaches = fingerReaches(w);
    const now = Math.min(...reaches) > OPEN_REACH ? 'open' : Math.max(...reaches) < FIST_REACH ? 'fist' : null;
    this.debug += ` · shape ${now ?? '-'}`;
    if (now === 'open') this.openAt = frame.time;
    if (!now) return null;
    if (now === this.shape) {
      this.shapeAt = frame.time;
      this.newShape = null;
      return null;
    }
    // A new shape must hold for a moment: a hand curling as it leaves the picture is not a fist.
    if (this.newShape?.shape !== now) this.newShape = { shape: now, since: frame.time };
    if (frame.time - this.newShape.since < SHAPE_HOLD_MS) return null;
    const changed = this.shape !== null && this.newShape.since - this.shapeAt < SHAPE_CHANGE_MS;
    this.shape = now;
    this.shapeAt = frame.time;
    this.newShape = null;
    return changed ? (now === 'fist' ? 'clench' : 'release') : null;
  }

  /**
   * Swipe: an open palm shooed outward, away from the middle of the picture; a flick swings the fingers out and up.
   * Not a hand that is dropping, so lowering the hands doesn't count. Returns its signed speed. Measured at the
   * fingertip, which moves most in a flick of the hand; the wrist says which side the hand is on. The palm only
   * needs to have looked open lately, as motion blur can bend the fingers.
   */
  private swiping(frame: HandFrame): number | null {
    const { x, y } = frame.landmarks[MIDDLE_TIP];
    const t = frame.time;
    this.trail.push({ x, y, t });
    while (this.trail.length > 1 && t - this.trail[0].t > TRAIL_MS) this.trail.shift();
    const first = this.trail[0];
    const dt = (t - first.t) / 1000;
    const speed = dt > 0.05 ? (x - first.x) / dt : 0;
    this.speed = speed;
    this.debug += ` · speed ${speed.toFixed(1)}`;
    const open = t - this.openAt < OPEN_RECENT_MS;
    const outward = Math.sign(speed) === Math.sign(frame.landmarks[WRIST].x - 0.5);
    const dropping = y - first.y > 0.5 * Math.abs(x - first.x);
    if (!open || !outward || dropping || Math.abs(speed) < SWIPE_SPEED || t - this.lastSwipe < SWIPE_COOLDOWN_MS) {
      return null;
    }
    this.lastSwipe = t;
    this.trail = [];
    return speed;
  }

  /** Walk: index and middle out as legs (ring and little tucked), the two tips stepping past each other. */
  private walking(frame: HandFrame, legs: boolean): boolean {
    const w = frame.world;
    if (!legs || !w) this.steps.reset();
    else this.steps.push(dist3(w[INDEX_TIP], w[MIDDLE_TIP]), frame.time);
    const steps = this.steps.count(frame.time);
    this.debug += ` · legs ${legs ? 'yes' : 'no'} · steps ${steps}`;
    return legs && steps >= STEPS;
  }

  /**
   * Sprinkle: three fingertips bunched, one rubbing back and forth against the other two. Any three count,
   * because when the thumb is hidden the tracker often mixes up which finger is which. Each group of three keeps
   * its own count, since with all the fingertips bunched the closest three change from frame to frame.
   */
  private sprinkling(frame: HandFrame): boolean {
    const w = frame.world;
    let best = 0, bestTrio = -1;
    TRIOS.forEach((trio, i) => {
      const rub = this.rubs[i];
      const size = w ? spread(w, trio) : Infinity;
      // A little slack before giving up on a group, so tracking wobble doesn't wipe its count.
      if (size > BUNCH_M * 1.25) rub.reset();
      else if (size < BUNCH_M) {
        const [a, b, c] = trio;
        rub.push(dist3(w![a], w![b]) - dist3(w![a], w![c]), frame.time);
      }
      const n = size < BUNCH_M ? rub.count(frame.time) : 0;
      if (n > best || (bestTrio < 0 && size < BUNCH_M)) [best, bestTrio] = [n, i];
    });
    const bunch = bestTrio < 0 ? 'no' : TRIOS[bestTrio].map((t) => TIP_NAMES[t]).join('+');
    this.debug = `bunched ${bunch} · rubs ${best}`;
    return best >= RUB_REVERSALS;
  }


}

/**
 * Antlers: both hands up beside the head, index and middle fingers straight and pointing up (a V or an open hand),
 * side by side at the same height, held for half a second. Distances are in hand sizes (wrist to middle knuckle), so it works near or far from the camera.
 * It fires once per pose: the hands must come down before it fires again.
 */
export class AntlersDetector {
  /** One-line readout for ?debug. */
  debug = '';
  /** Whether the hands are in the antlers pose right now. */
  posed = false;
  private since: number | null = null;
  private lastSeen = -Infinity;
  private fired = false;

  update(hands: HandFrame[], time: number): boolean {
    this.posed = this.isAntlers(hands);
    if (this.posed) {
      this.lastSeen = time;
      this.since ??= time;
    } else if (time - this.lastSeen > ANTLERS_FLICKER_MS) {
      this.since = null;
      this.fired = false;
    }
    if (this.fired || this.since === null || time - this.since < ANTLERS_HOLD_MS) return false;
    this.fired = true;
    return true;
  }

  private isAntlers(hands: HandFrame[]): boolean {
    if (hands.length !== 2) {
      this.debug = `antlers: ${hands.length} hand${hands.length === 1 ? '' : 's'} seen`;
      return false;
    }
    const size = hands.reduce((sum, h) => sum + flat(h.landmarks[WRIST], h.landmarks[MIDDLE_KNUCKLE]), 0) / 2;
    const vee = hands.every((h) => !!h.world && Math.min(...fingerReaches(h.world).slice(0, 2)) > OPEN_REACH);
    const up = hands.every((h) => h.landmarks[WRIST].y - h.landmarks[MIDDLE_TIP].y > size);
    const [a, b] = hands.map((h) => h.landmarks[MIDDLE_KNUCKLE]);
    const apart = Math.abs(a.x - b.x) / size;
    const level = Math.abs(a.y - b.y) / size < ANTLERS_LEVEL;
    // Steepled or clasped hands have their fingertips touching; antlers keep a gap.
    const tipsApart = flat(hands[0].landmarks[MIDDLE_TIP], hands[1].landmarks[MIDDLE_TIP]) / size > ANTLERS_TIPS_APART;
    const beside = apart > ANTLERS_MIN_APART && apart < ANTLERS_MAX_APART && tipsApart;
    this.debug = `antlers: two fingers straight ${vee ? 'yes' : 'no'} · fingers up ${up ? 'yes' : 'no'} · level ${level ? 'yes' : 'no'} · ${apart.toFixed(1)} hand-sizes apart`;
    return vee && up && level && beside;
  }
}

const STILL_SPEED = 0.6;
const AFTER_SUMMON_MS = 1500;
const HANDS_OVERLAP = 1.2;

/**
 * Keys hands by where they are on screen ('L' / 'R'), not by the tracker's left/right label, which often flips
 * for a frame and would wipe a hand's gesture state. A lone hand keeps the key of the nearest hand last seen.
 */
class HandKeys {
  private last = new Map<string, Point>();

  assign(hands: HandFrame[]): Map<string, HandFrame> {
    const at = (h: HandFrame) => h.landmarks[WRIST];
    let keys: string[] = [];
    if (hands.length === 2) keys = at(hands[0]).x <= at(hands[1]).x ? ['L', 'R'] : ['R', 'L'];
    else if (hands.length === 1) {
      const p = at(hands[0]);
      const near = [...this.last].sort(([, a], [, b]) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
      keys = [near[0]?.[0] ?? (p.x < 0.5 ? 'L' : 'R')];
    }
    this.last = new Map(keys.map((k, i) => [k, at(hands[i])]));
    return new Map(keys.map((k, i) => [k, hands[i]]));
  }
}

/** All the gestures for every hand in view: one detector per hand, plus the two-handed antlers. */
export class GestureTracker {
  private detectors = new Map<string, GestureDetector>();
  private keys = new HandKeys();
  private antlers = new AntlersDetector();
  private lastSummon = -Infinity;

  /** hands: the hands in view. now: milliseconds. */
  update(hands: HandFrame[], now: number): GestureEvent[] {
    const frames = this.keys.assign(hands);
    const summoned = this.antlers.update(hands, now);
    const events: [GestureDetector, GestureEvent][] = [];
    for (const key of new Set([...this.detectors.keys(), ...frames.keys()])) {
      let detector = this.detectors.get(key);
      if (!detector) this.detectors.set(key, (detector = new GestureDetector()));
      for (const e of detector.update(frames.get(key) ?? null)) events.push([detector, e]);
    }
    // Clasped or interlaced hands confuse the tracker's fingertips, which can look like a rub.
    const overlapping = hands.length === 2 && handGap(hands[0], hands[1]) < HANDS_OVERLAP;
    const out: GestureEvent[] = [];
    for (const [detector, e] of events) {
      if (e.name === 'sprinkle' && overlapping) continue;
      // Hands dropping after antlers would read as swipes, so a swipe needs the other hand fairly still and a
      // moment's gap after a summon.
      const otherMoving = [...this.detectors.values()].some((d) => d !== detector && Math.abs(d.speed) > STILL_SPEED);
      const swipeOk = !otherMoving && now - this.lastSummon > AFTER_SUMMON_MS;
      // Two-finger antlers look like the walking legs upside down.
      if ((e.name !== 'swipe' || swipeOk) && (e.name !== 'walk' || !this.antlers.posed)) out.push(e);
    }
    if (summoned) {
      this.lastSummon = now;
      out.push({ name: 'antlers', value: 1 });
    }
    return out;
  }

  /** Readout of every hand's signals, shown with ?debug. */
  get debug(): string {
    return [...[...this.detectors].map(([key, d]) => `${key}: ${d.debug}`), this.antlers.debug].join('\n');
  }
}
