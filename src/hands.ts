import { FilesetResolver, GestureRecognizer, type Landmark, type NormalizedLandmark } from '@mediapipe/tasks-vision';
import type { HandFrame } from './gestures';

const BASE = import.meta.env.BASE_URL;

export async function loadRecognizer(): Promise<GestureRecognizer> {
  const fileset = await FilesetResolver.forVisionTasks(`${BASE}mediapipe`);
  const create = (delegate: 'GPU' | 'CPU') =>
    GestureRecognizer.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: `${BASE}models/gesture_recognizer.task`, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
    });
  return create('GPU').catch(() => create('CPU'));
}

/** Draws the mirrored camera with the hand skeletons, and returns each hand for gesture detection. */
export class Hands {
  private ctx: CanvasRenderingContext2D;
  private lastVideoTime = -1;
  private hands: NormalizedLandmark[][] = [];
  private world: Landmark[][] = [];
  private categories: string[] = [];
  private sides: string[] = [];

  constructor(private recognizer: GestureRecognizer, private video: HTMLVideoElement, private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  /** Hands in view, keyed by side ('Left' / 'Right') so each keeps its own gesture state across frames. */
  step(now: number): Map<string, HandFrame> {
    const frames = new Map<string, HandFrame>();
    const { video } = this;
    if (video.readyState < 2) return frames;
    if (video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = video.currentTime;
      const res = this.recognizer.recognizeForVideo(video, now);
      this.hands = res.landmarks;
      this.world = res.worldLandmarks;
      this.categories = res.gestures.map((g) => g[0]?.categoryName ?? 'None');
      this.sides = res.handedness.map((h) => h[0]?.categoryName ?? 'Hand');
    }
    this.draw();
    this.hands.forEach((hand, i) => {
      const key = frames.has(this.sides[i]) ? `${this.sides[i]}${i}` : this.sides[i];
      frames.set(key, {
        landmarks: hand.map((p) => ({ x: 1 - p.x, y: p.y })),
        world: this.world[i],
        category: this.categories[i],
        time: now,
      });
    });
    return frames;
  }

  private draw() {
    const { ctx, canvas, video } = this;
    const cw = canvas.width, ch = canvas.height;
    const scale = Math.max(cw / video.videoWidth, ch / video.videoHeight);
    const dw = video.videoWidth * scale, dh = video.videoHeight * scale;
    const ox = (cw - dw) / 2, oy = (ch - dh) / 2;

    ctx.save();
    ctx.translate(cw, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, ox, oy, dw, dh);
    ctx.restore();

    const px = (p: NormalizedLandmark) => ox + (1 - p.x) * dw;
    const py = (p: NormalizedLandmark) => oy + p.y * dh;
    const unit = Math.max(1.5, cw / 300);
    ctx.lineWidth = unit;
    ctx.strokeStyle = '#ffffffd0';
    ctx.fillStyle = '#ffffff';
    for (const hand of this.hands) {
      ctx.beginPath();
      for (const { start, end } of GestureRecognizer.HAND_CONNECTIONS) {
        ctx.moveTo(px(hand[start]), py(hand[start]));
        ctx.lineTo(px(hand[end]), py(hand[end]));
      }
      ctx.stroke();
      for (const p of hand) {
        ctx.beginPath();
        ctx.arc(px(p), py(p), unit * 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}
