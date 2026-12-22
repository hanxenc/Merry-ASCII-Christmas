const MAX_MS = 60000;
const WIDTH = 720;

/** Records the camera panel stacked over the scene panel, with sound, as one portrait video. */
export class Recorder {
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private rec: MediaRecorder | null = null;
  private timer = 0;

  constructor(private top: HTMLCanvasElement, private bottom: HTMLCanvasElement, private audio: () => MediaStream | null) {}

  get recording() { return this.rec !== null; }

  /** Call right after each render so the WebGL canvas still holds the frame. */
  frame() {
    if (!this.rec) return;
    const { canvas, ctx, top, bottom } = this;
    const topH = canvas.height * top.clientHeight / (top.clientHeight + bottom.clientHeight);
    ctx.drawImage(top, 0, 0, canvas.width, topH);
    ctx.drawImage(bottom, 0, topH, canvas.width, canvas.height - topH);
  }

  start(onDone: (file: File) => void) {
    const { top, bottom } = this;
    this.canvas.width = WIDTH;
    this.canvas.height = Math.round(WIDTH * (top.clientHeight + bottom.clientHeight) / top.clientWidth / 2) * 2;
    const stream = this.canvas.captureStream(30);
    this.audio()?.getAudioTracks().forEach((t) => stream.addTrack(t));

    // Every choice names a sound codec or none: a video-only codec list can record no sound.
    const mimeType = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,opus', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/mp4', 'video/webm']
      .find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
    // Chrome asks for a key frame every 100 frames by default; an Android phone's MP4 encoder stalled on that
    // request and the clip stopped there. Asking (almost) never lets the encoder place its own.
    const options: MediaRecorderOptions & { videoKeyFrameIntervalCount?: number } = { videoKeyFrameIntervalCount: 1e6 };
    if (mimeType) options.mimeType = mimeType;
    const rec = new MediaRecorder(stream, options);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      const type = rec.mimeType || 'video/webm';
      const ext = type.includes('mp4') ? 'mp4' : 'webm';
      onDone(new File(chunks, `merry-ascii-christmas.${ext}`, { type }));
    };
    rec.start(250);
    this.rec = rec;
    this.timer = window.setTimeout(() => this.stop(), MAX_MS);
  }

  stop() {
    clearTimeout(this.timer);
    this.rec?.stop();
    this.rec = null;
  }
}

export async function saveOrShare(file: File) {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Merry ASCII Christmas' });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
