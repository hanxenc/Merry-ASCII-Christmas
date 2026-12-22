import * as Tone from 'tone';

// Jingle Bells chorus (J. L. Pierpont, 1857, public domain): [note, length in beats].
const MELODY: [string, number][] = [
  ['E5', 1], ['E5', 1], ['E5', 2], ['E5', 1], ['E5', 1], ['E5', 2],
  ['E5', 1], ['G5', 1], ['C5', 1.5], ['D5', 0.5], ['E5', 4],
  ['F5', 1], ['F5', 1], ['F5', 1.5], ['F5', 0.5], ['F5', 1], ['E5', 1], ['E5', 1], ['E5', 0.5], ['E5', 0.5],
  ['E5', 1], ['D5', 1], ['D5', 1], ['E5', 1], ['D5', 2], ['G5', 2],
  ['E5', 1], ['E5', 1], ['E5', 2], ['E5', 1], ['E5', 1], ['E5', 2],
  ['E5', 1], ['G5', 1], ['C5', 1.5], ['D5', 0.5], ['E5', 4],
  ['F5', 1], ['F5', 1], ['F5', 1.5], ['F5', 0.5], ['F5', 1], ['E5', 1], ['E5', 1], ['E5', 0.5], ['E5', 0.5],
  ['G5', 1], ['G5', 1], ['F5', 1], ['D5', 1], ['C5', 4],
];
const BASS = ['C3', 'C3', 'C3', 'C3', 'F2', 'C3', 'D3', 'G2', 'C3', 'C3', 'C3', 'C3', 'F2', 'C3', 'G2', 'C3'];
const PENTATONIC = ['C6', 'D6', 'E6', 'G6', 'A6', 'C7'];

const beatsToTime = (b: number) => `${Math.floor(b / 4)}:${Math.floor(b % 4)}:${(b % 1) * 4}`;
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

export class Sound {
  readonly stream: MediaStream;
  private dest: MediaStreamAudioDestinationNode;
  private sparkle: Tone.PolySynth;
  private noise: Tone.NoiseSynth;
  private sweep: Tone.Filter;

  /**
   * Call from a user tap: browsers only allow audio after one. Some phones are slow to allow it or
   * suspend it later, so every tap, and coming back to the page, asks again until it plays.
   */
  static start(): Sound {
    Sound.wake();
    document.addEventListener('pointerdown', Sound.wake);
    document.addEventListener('visibilitychange', Sound.wake);
    return new Sound();
  }

  static wake() {
    if (Tone.getContext().state !== 'running') Tone.start().catch(() => {});
  }

  get playing() { return Tone.getContext().state === 'running'; }

  private constructor() {
    const reverb = new Tone.Reverb({ decay: 3, wet: 0.35 }).toDestination();

    this.sparkle = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.001, decay: 0.25, sustain: 0, release: 0.2 },
    }).connect(reverb);
    this.sparkle.volume.value = -16;

    this.sweep = new Tone.Filter(400, 'bandpass').connect(reverb);
    this.noise = new Tone.NoiseSynth({ noise: { type: 'pink' }, envelope: { attack: 0.04, decay: 0.4, sustain: 0 } }).connect(this.sweep);
    this.noise.volume.value = -10;

    const melodySynth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.01, decay: 0.3, sustain: 0.2, release: 0.6 },
    }).connect(reverb);
    melodySynth.volume.value = -22;
    const bassSynth = new Tone.Synth({ oscillator: { type: 'sine' }, envelope: { attack: 0.02, decay: 0.5, sustain: 0.3, release: 0.5 } }).connect(reverb);
    bassSynth.volume.value = -34;

    let beat = 0;
    const notes = MELODY.map(([note, len]) => {
      const ev = { time: beatsToTime(beat), note, dur: len * 0.25 };
      beat += len;
      return ev;
    });
    const melody = new Tone.Part((time, ev) => melodySynth.triggerAttackRelease(ev.note, `${ev.dur}m`, time), notes);
    const bass = new Tone.Part(
      (time, note: string) => bassSynth.triggerAttackRelease(note, '2n', time),
      BASS.flatMap((note, bar): [string, string][] => [[`${bar}:0:0`, note], [`${bar}:2:0`, note]]),
    );
    for (const part of [melody, bass]) {
      part.loop = true;
      part.loopEnd = '16m';
      part.start(0);
    }
    const transport = Tone.getTransport();
    transport.bpm.value = 112;
    transport.start('+0.1');

    this.dest = Tone.getContext().createMediaStreamDestination();
    Tone.getDestination().connect(this.dest);
    this.stream = this.dest.stream;
  }

  /** Mixes a microphone into recordings only, never the speakers. Returns a function that takes it out again. */
  addVoice(mic: MediaStream): () => void {
    const ctx = Tone.getContext();
    const source = ctx.createMediaStreamSource(mic);
    // The browser's automatic gain pushes the voice to full volume, far over the music and into distortion:
    // turn it down, and limit the peaks.
    const level = ctx.createGain();
    level.gain.value = 0.3;
    // Threshold near the top: the browser adds back volume in proportion to how hard the limiter works.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.ratio.value = 20;
    limiter.knee.value = 0;
    source.connect(level).connect(limiter).connect(this.dest);
    return () => source.disconnect();
  }

  get muted() { return Tone.getDestination().mute; }
  set muted(m: boolean) { Tone.getDestination().mute = m; }

  private lastPlayed = new Map<string, number>();

  /** Starts a sound at most once per gap, so two hands doing the same gesture together don't clash. */
  private startOnce(key: string, gap: number): number | null {
    const now = Tone.now();
    if (now - (this.lastPlayed.get(key) ?? -Infinity) < gap) return null;
    this.lastPlayed.set(key, now);
    return now;
  }

  whoosh(direction: number) {
    const now = this.startOnce('whoosh', 0.4);
    if (now === null) return;
    const [from, to] = direction > 0 ? [300, 3000] : [3000, 300];
    this.sweep.frequency.setValueAtTime(from, now);
    this.sweep.frequency.exponentialRampToValueAtTime(to, now + 0.35);
    this.noise.triggerAttackRelease(0.35, now);
  }

  chime() {
    const now = this.startOnce('sparkle', 0.3);
    if (now !== null) ['C6', 'E6', 'G6', 'C7', 'E7'].forEach((n, i) => this.sparkle.triggerAttackRelease(n, '16n', now + i * 0.05));
  }

  clank() {
    const now = this.startOnce('clank', 0.3);
    if (now === null) return;
    this.sweep.frequency.setValueAtTime(180, now);
    this.noise.triggerAttackRelease(0.15, now);
  }

  tinkle() {
    const now = this.startOnce('sparkle', 0.25);
    if (now !== null) this.sparkle.triggerAttackRelease(pick(PENTATONIC), '32n', now, 0.4);
  }
}
