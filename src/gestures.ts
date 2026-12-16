export type GestureName = 'swipe' | 'openPalm' | 'fist' | 'sprinkle';
export type ActionName = 'spin' | 'burst' | 'gather' | 'snow';

// Change what each gesture does here.
export const GESTURE_ACTIONS: Record<GestureName, ActionName> = {
  swipe: 'spin',
  openPalm: 'burst',
  fist: 'gather',
  sprinkle: 'snow',
};

export const GESTURE_HINTS: Record<GestureName, { icon: string; label: string; flip?: boolean }> = {
  swipe: { icon: '👋', label: 'Swipe' },
  openPalm: { icon: '🖐️', label: 'Open palm' },
  fist: { icon: '✊', label: 'Fist' },
  sprinkle: { icon: '🤌', label: 'Sprinkle', flip: true },
};

export interface Point { x: number; y: number }
export interface Point3 { x: number; y: number; z: number }

export interface HandFrame {
  /** 21 MediaPipe landmarks, mirrored so x grows to the viewer's right. */
  landmarks: Point[];
  /** The same 21 points in metres, in 3D, so distances don't depend on how the hand is turned. */
  world?: Point3[];
  /** MediaPipe canned gesture, e.g. 'Open_Palm', 'Closed_Fist', 'None'. */
  category: string;
  /** Milliseconds. */
  time: number;
}

/**
 * swipe: signed speed in screen widths/s. sprinkle: hand x position, 0 (left) to 1 (right). Others: 1.
 */
export interface GestureEvent { name: GestureName; value: number }

const WRIST = 0, THUMB_TIP = 4, INDEX_TIP = 8, MIDDLE_TIP = 12;
const HOLD_MS = 250;
const TRAIL_MS = 150;
const SWIPE_SPEED = 1.2;
const STILL_SPEED = 0.5;
const SWIPE_COOLDOWN_MS = 400;
const BUNCH_M = 0.045;
const RUB_SWING_M = 0.006;
const RUB_WINDOW_MS = 800;
const RUB_REVERSALS = 2;

const dist3 = (a: Point3, b: Point3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export class GestureDetector {
  /** One-line readout of the sprinkle signals, shown with ?debug. */
  debug = '';
  private shape = '';
  private shapeSince = 0;
  private shapeFired = false;
  private trail: { x: number; t: number }[] = [];
  private lastSwipe = -Infinity;
  private rubPeak = 0;
  private rubDir = 0;
  private rubTimes: number[] = [];

  update(frame: HandFrame | null): GestureEvent[] {
    if (!frame) {
      this.shape = '';
      this.trail = [];
      this.rubDir = 0;
      this.debug = 'no hand';
      return [];
    }
    const { landmarks: lm, time } = frame;

    if (this.sprinkling(frame)) {
      this.shapeSince = time;
      return [{ name: 'sprinkle', value: lm[INDEX_TIP].x }];
    }

    const events: GestureEvent[] = [];
    this.trail.push({ x: lm[WRIST].x, t: time });
    while (this.trail.length > 1 && time - this.trail[0].t > TRAIL_MS) this.trail.shift();
    const first = this.trail[0];
    const dt = (time - first.t) / 1000;
    const speed = dt > 0.05 ? (lm[WRIST].x - first.x) / dt : 0;

    if (Math.abs(speed) > SWIPE_SPEED && time - this.lastSwipe > SWIPE_COOLDOWN_MS) {
      events.push({ name: 'swipe', value: speed });
      this.lastSwipe = time;
      this.trail = [];
    }

    // A held shape fires once, and only while the hand is fairly still, so a swipe doesn't also burst.
    const shape = frame.category;
    if (shape !== this.shape || Math.abs(speed) > STILL_SPEED) {
      if (shape !== this.shape) this.shapeFired = false;
      this.shape = shape;
      this.shapeSince = time;
    }
    if (!this.shapeFired && time - this.shapeSince >= HOLD_MS) {
      const name = shape === 'Open_Palm' ? 'openPalm' : shape === 'Closed_Fist' ? 'fist' : null;
      if (name) {
        events.push({ name, value: 1 });
        this.shapeFired = true;
      }
    }
    return events;
  }

  /**
   * Sprinkle: thumb, index and middle tips bunched, thumb rubbing back and forth across them.
   * Any hand orientation works. Each rub also restarts the shape hold, so rubbing never counts as a still fist.
   */
  private sprinkling(frame: HandFrame): boolean {
    const w = frame.world;
    const toIndex = w ? dist3(w[THUMB_TIP], w[INDEX_TIP]) : Infinity;
    const toMiddle = w ? dist3(w[THUMB_TIP], w[MIDDLE_TIP]) : Infinity;
    const bunched = toIndex < BUNCH_M && toMiddle < BUNCH_M;
    if (!bunched) this.rubDir = 0;
    else {
      const s = toIndex - toMiddle;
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
        this.shapeSince = frame.time;
      }
    }
    this.rubTimes = this.rubTimes.filter((t) => frame.time - t < RUB_WINDOW_MS);
    const cm = (m: number) => (m * 100).toFixed(1);
    this.debug = `thumb→index ${cm(toIndex)}cm · thumb→middle ${cm(toMiddle)}cm · bunched ${bunched ? 'yes' : 'no'} · rubs ${this.rubTimes.length}`;
    return bunched && this.rubTimes.length >= RUB_REVERSALS;
  }
}
