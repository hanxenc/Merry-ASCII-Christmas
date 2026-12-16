export type GestureName = 'swipe' | 'openPalm' | 'fist' | 'sprinkle';
export type ActionName = 'spin' | 'burst' | 'gather' | 'snow';

// Change what each gesture does here.
export const GESTURE_ACTIONS: Record<GestureName, ActionName> = {
  swipe: 'spin',
  openPalm: 'burst',
  fist: 'gather',
  sprinkle: 'snow',
};

export const GESTURE_HINTS: Record<GestureName, { icon: string; label: string }> = {
  swipe: { icon: '👋', label: 'Swipe' },
  openPalm: { icon: '🖐️', label: 'Open palm' },
  fist: { icon: '✊', label: 'Fist' },
  sprinkle: { icon: '🤌', label: 'Sprinkle' },
};

export interface Point { x: number; y: number }

export interface HandFrame {
  /** 21 MediaPipe landmarks, mirrored so x grows to the viewer's right. */
  landmarks: Point[];
  /** MediaPipe canned gesture, e.g. 'Open_Palm', 'Closed_Fist', 'None'. */
  category: string;
  /** Milliseconds. */
  time: number;
}

/**
 * swipe: signed speed in screen widths/s. sprinkle: hand x position, 0 (left) to 1 (right). Others: 1.
 */
export interface GestureEvent { name: GestureName; value: number }

const WRIST = 0, THUMB_TIP = 4, INDEX_BASE = 5, INDEX_TIP = 8, MIDDLE_BASE = 9, MIDDLE_TIP = 12;
const HOLD_MS = 250;
const TRAIL_MS = 150;
const SWIPE_SPEED = 1.2;
const STILL_SPEED = 0.5;
const SWIPE_COOLDOWN_MS = 400;
const RUB_SWING = 0.12;
const RUB_WINDOW_MS = 800;
const RUB_REVERSALS = 2;

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export class GestureDetector {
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
      return [];
    }
    const { landmarks: lm, time } = frame;
    const events: GestureEvent[] = [];
    const palm = dist(lm[WRIST], lm[MIDDLE_BASE]);

    // Sprinkle: thumb, index and middle tips bunched and pointing down, thumb rubbing back and forth across them.
    const sprinklePose =
      dist(lm[THUMB_TIP], lm[INDEX_TIP]) < 0.6 * palm &&
      dist(lm[THUMB_TIP], lm[MIDDLE_TIP]) < 0.7 * palm &&
      lm[INDEX_TIP].y > lm[INDEX_BASE].y &&
      lm[MIDDLE_TIP].y > lm[MIDDLE_BASE].y;
    if (sprinklePose) {
      if (this.trackRub((dist(lm[THUMB_TIP], lm[INDEX_TIP]) - dist(lm[THUMB_TIP], lm[MIDDLE_TIP])) / palm, time)) {
        events.push({ name: 'sprinkle', value: lm[INDEX_TIP].x });
      }
      this.shape = '';
      return events;
    }
    this.rubDir = 0;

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

  /** Counts direction changes of the rub signal; true while it keeps swinging. */
  private trackRub(s: number, time: number): boolean {
    if (this.rubDir === 0) {
      this.rubDir = 1;
      this.rubPeak = s;
      this.rubTimes = [];
    } else if ((s - this.rubPeak) * this.rubDir > 0) {
      this.rubPeak = s;
    } else if (Math.abs(s - this.rubPeak) > RUB_SWING) {
      this.rubDir = -this.rubDir;
      this.rubPeak = s;
      this.rubTimes.push(time);
    }
    this.rubTimes = this.rubTimes.filter((t) => time - t < RUB_WINDOW_MS);
    return this.rubTimes.length >= RUB_REVERSALS;
  }
}
