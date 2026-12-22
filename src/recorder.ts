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

  private info = { start: 0, bytes: 0, chunks: 0, lastChunk: 0, error: '' };

  /** For ?debug: whether the recording is still taking in data. */
  get debug(): string {
    const { rec, info } = this;
    if (!rec) return '';
    const now = performance.now();
    const tracks = rec.stream.getTracks().map((t) => `${t.kind[0]}:${t.readyState}${t.muted ? ',muted' : ''}`).join(' ');
    return `\nrec ${rec.mimeType} ${rec.state} ${((now - info.start) / 1000).toFixed(0)}s ` +
      `${(info.bytes / 1024).toFixed(0)}kB ${info.chunks} chunks, last ${((now - info.lastChunk) / 1000).toFixed(1)}s ago ` +
      `${tracks}${info.error ? ' ERR ' + info.error : ''}`;
  }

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
    const webmOnly = new URLSearchParams(location.search).get('fmt') === 'webm';
    const mimeType = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,opus', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/mp4', 'video/webm']
      .find((m) => (!webmOnly || m.includes('webm')) && MediaRecorder.isTypeSupported(m)) ?? '';
    const options: MediaRecorderOptions & { videoKeyFrameIntervalCount?: number } = mimeType ? { mimeType } : {};
    if (new URLSearchParams(location.search).get('kf') === 'off') options.videoKeyFrameIntervalCount = 1e6;
    const rec = new MediaRecorder(stream, options);
    const chunks: Blob[] = [];
    const info = { start: performance.now(), bytes: 0, chunks: 0, lastChunk: 0, error: '' };
    this.info = info;
    rec.onerror = (e) => (info.error = (e as ErrorEvent).error?.message ?? 'error');
    rec.ondataavailable = (e) => {
      info.chunks++;
      info.bytes += e.data.size;
      info.lastChunk = performance.now();
      if (e.data.size) chunks.push(e.data);
    };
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
