export type GestureName = 'twirl' | 'sprinkle' | 'walk' | 'clench' | 'release';
export type ActionName = 'spin' | 'snow' | 'sleigh' | 'chain' | 'unchain';

// Change what each gesture does here.
export const GESTURE_ACTIONS: Record<GestureName, ActionName> = {
  twirl: 'spin',
  sprinkle: 'snow',
  walk: 'sleigh',
  clench: 'chain',
  release: 'unchain',
};

export const GESTURE_HINTS: Record<GestureName, { icon: string; label: string; flip?: boolean }> = {
  twirl: { icon: '☝️', label: 'Twirl' },
  sprinkle: { icon: '🤌', label: 'Sprinkle', flip: true },
  walk: { icon: '✌️', label: 'Walk', flip: true },
  clench: { icon: '✊', label: 'Palm → fist' },
  release: { icon: '🖐️', label: 'Fist → palm' },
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
 * walk, clench, release: 1.
 */
export interface GestureEvent { name: GestureName; value: number }

const WRIST = 0, MIDDLE_KNUCKLE = 9, INDEX_TIP = 8, MIDDLE_TIP = 12, RING_TIP = 16, LITTLE_TIP = 20;
const TIPS = [4, 8, 12, 16, 20];
const TIP_NAMES: Record<number, string> = { 4: 'thumb', 8: 'index', 12: 'middle', 16: 'ring', 20: 'little' };
const POINT_RATIO = 1.4;
const TWIRL_STEP = 0.004;
const TWIRL_WINDOW_MS = 800;
const TWIRL_MIN_TURN = Math.PI;
const LEG_RATIO = 1.4;
const STEP_SWING_M = 0.015;
const STEP_WINDOW_MS = 1000;
const STEPS = 2;
const AFTER_LEGS_MS = 1000;
const OPEN_REACH = 1.4;
const FIST_REACH = 1.05;
const SHAPE_CHANGE_MS = 1000;
const BUNCH_M = 0.045;
const RUB_SWING_M = 0.006;
const RUB_WINDOW_MS = 800;
const RUB_REVERSALS = 2;

const dist3 = (a: Point3, b: Point3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const spread = (w: Point3[], [a, b, c]: number[]) => Math.max(dist3(w[a], w[b]), dist3(w[a], w[c]), dist3(w[b], w[c]));

/** The three fingertips closest together, if they are within BUNCH_M of each other. */
function tightestTrio(w: Point3[]): number[] | null {
  let best: number[] | null = null;
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) for (let k = j + 1; k < 5; k++) {
    const trio = [TIPS[i], TIPS[j], TIPS[k]];
    if (spread(w, trio) < BUNCH_M && (!best || spread(w, trio) < spread(w, best))) best = trio;
  }
  return best;
}

export class GestureDetector {
  /** One-line readout of the sprinkle signals, shown with ?debug. */
  debug = '';
  private lastTip: Point | null = null;
  private lastStep: Point | null = null;
  private turns: { a: number; t: number }[] = [];
  private rubPeak = 0;
  private rubDir = 0;
  private rubTimes: number[] = [];
  private trio: number[] | null = null;
  private legDir = 0;
  private legPeak = 0;
  private stepTimes: number[] = [];
  private lastLegs = -Infinity;
  private shape: 'open' | 'fist' | null = null;
  private shapeAt = 0;

  update(frame: HandFrame | null): GestureEvent[] {
    if (!frame) {
      this.lastTip = this.lastStep = null;
      this.turns = [];
      this.rubDir = 0;
      this.legDir = 0;
      this.shape = null;
      this.debug = 'no hand';
      return [];
    }
    const w = frame.world;
    const reach = (tip: number) => (w ? dist3(w[WRIST], w[tip]) : 0);
    const pointingPose = !!w && reach(INDEX_TIP) > POINT_RATIO * reach(MIDDLE_TIP);
    const tucked = LEG_RATIO * Math.max(reach(RING_TIP), reach(LITTLE_TIP));
    const legs = !!w && !pointingPose && Math.min(reach(INDEX_TIP), reach(MIDDLE_TIP)) > tucked;
    if (legs) this.lastLegs = frame.time;
    // Mid-walk the middle finger can look bent for a moment, which would read as pointing.
    const pointing = pointingPose && frame.time - this.lastLegs > AFTER_LEGS_MS;
    const sprinkling = this.sprinkling(frame);
    const walking = this.walking(frame, legs);
    const change = this.shapeChange(frame);
    if (change) return [{ name: change, value: 1 }];
    if (walking) return [{ name: 'walk', value: 1 }];
    if (sprinkling && !pointingPose && !legs) {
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
   * Clench / release: an open palm closing into a fist, or a fist opening, within a second.
   * Reaches are measured in palm lengths; a fist needs every fingertip curled right in, so a pinch doesn't count.
   */
  private shapeChange(frame: HandFrame): 'clench' | 'release' | null {
    const w = frame.world;
    if (!w) return null;
    const palm = dist3(w[WRIST], w[MIDDLE_KNUCKLE]);
    const reaches = [INDEX_TIP, MIDDLE_TIP, RING_TIP, LITTLE_TIP].map((tip) => dist3(w[WRIST], w[tip]) / palm);
    const now = Math.min(...reaches) > OPEN_REACH ? 'open' : Math.max(...reaches) < FIST_REACH ? 'fist' : null;
    this.debug += ` · shape ${now ?? '-'}`;
    if (!now) return null;
    const changed = this.shape !== null && now !== this.shape && frame.time - this.shapeAt < SHAPE_CHANGE_MS;
    this.shape = now;
    this.shapeAt = frame.time;
    return changed ? (now === 'fist' ? 'clench' : 'release') : null;
  }

  /** Walk: index and middle out as legs (ring and little tucked), the two tips stepping past each other. */
  private walking(frame: HandFrame, legs: boolean): boolean {
    const w = frame.world;
    if (!legs || !w) this.legDir = 0;
    else {
      const gap = dist3(w[INDEX_TIP], w[MIDDLE_TIP]);
      if (this.legDir === 0) {
        this.legDir = 1;
        this.legPeak = gap;
        this.stepTimes = [];
      } else if ((gap - this.legPeak) * this.legDir > 0) {
        this.legPeak = gap;
      } else if (Math.abs(gap - this.legPeak) > STEP_SWING_M) {
        this.legDir = -this.legDir;
        this.legPeak = gap;
        this.stepTimes.push(frame.time);
      }
    }
    this.stepTimes = this.stepTimes.filter((t) => frame.time - t < STEP_WINDOW_MS);
    this.debug += ` · legs ${legs ? 'yes' : 'no'} · steps ${this.stepTimes.length}`;
    return legs && this.stepTimes.length >= STEPS;
  }

  /**
   * Sprinkle: three fingertips bunched, one rubbing back and forth against the other two. Any three count,
   * because when the thumb is hidden the tracker often mixes up which finger is which. Any hand orientation works.
   */
  private sprinkling(frame: HandFrame): boolean {
    const w = frame.world;
    if (!w) this.trio = null;
    else if (!this.trio || spread(w, this.trio) >= BUNCH_M) {
      this.trio = tightestTrio(w);
      this.rubDir = 0;
    }
    if (w && this.trio) {
      const [a, b, c] = this.trio;
      const s = dist3(w[a], w[b]) - dist3(w[a], w[c]);
      if (this.rubDir === 0) {
        this.rubDir = 1;
        this.rubPeak = s;
        this.rubTimes = [];
      } else if ((s - this.rubPeak) * this.rubDir > 0) {
        this.rubPeak = s;
      } else if (Math.abs(s - this.rubPeak) > RUB_SWING_M) {
        this.rubDir = -this.rubDir;
        this.rubPeak = s;
        this.rubTimes.push(frame.time);
      }
    }
    this.rubTimes = this.rubTimes.filter((t) => frame.time - t < RUB_WINDOW_MS);
    const bunch = w && this.trio ? `${this.trio.map((t) => TIP_NAMES[t]).join('+')} ${(spread(w, this.trio) * 100).toFixed(1)}cm` : 'no';
    this.debug = `bunched ${bunch} · rubs ${this.rubTimes.length}`;
    return !!this.trio && this.rubTimes.length >= RUB_REVERSALS;
  }

}
