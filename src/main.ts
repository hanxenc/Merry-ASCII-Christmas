import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { AsciiEffect } from './ascii';
import { Stage } from './stage';
import { createTree } from './tree';
import { GESTURE_ACTIONS, GESTURE_HINTS, GestureTracker, type ActionName, type GestureEvent, type GestureName } from './gestures';
import { Hands, loadRecognizer } from './hands';
import { Sound } from './sound';
import { Recorder, saveOrShare } from './recorder';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const stageCanvas = $<HTMLCanvasElement>('stage');
const camCanvas = $<HTMLCanvasElement>('cam');
const camMsg = $('cam-msg');
const goBtn = $<HTMLButtonElement>('go');
const muteBtn = $<HTMLButtonElement>('mute');
const recBtn = $<HTMLButtonElement>('record');

// --- Scene and ASCII rendering ---
const renderer = new THREE.WebGLRenderer({ canvas: stageCanvas, antialias: false });
const stage = new Stage(createTree());
// Slow devices step down to fewer pixels, and back up once it runs smoothly. Bigger character cells
// were tried as a further step, but they barely save any work.
const QUALITY = [
  { ratio: Math.min(devicePixelRatio, 2), cellsAcross: 90 },
  { ratio: 1, cellsAcross: 90 },
];
let quality = 0;

const ascii = new AsciiEffect();
const composer = new EffectComposer(renderer);
composer.addPass(ascii.pass);
// No glow (bloom): it costs about a quarter of the drawing time, and on the lower quality level it
// breaks into a grid of round blotches. The characters are drawn thicker and brighter instead.
composer.addPass(new OutputPass());

function resize() {
  const { ratio, cellsAcross } = QUALITY[quality];
  const w = stageCanvas.clientWidth, h = stageCanvas.clientHeight;
  renderer.setPixelRatio(ratio);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(ratio);
  composer.setSize(w, h);
  const sceneH = ascii.setSize(w * ratio, h * ratio, Math.max(2.5 * ratio, (w * ratio) / cellsAcross));
  // three.js sizes points by the screen, so shrink them to match the smaller scene picture.
  stage.scene.traverse((o) => {
    if (!(o instanceof THREE.Points)) return;
    const m = o.material as THREE.PointsMaterial;
    m.userData.size ??= m.size;
    m.size = (m.userData.size * sceneH) / (h * ratio);
  });
  stage.setAspect(w / h);
  camCanvas.width = camCanvas.clientWidth * ratio;
  camCanvas.height = camCanvas.clientHeight * ratio;
}
addEventListener('resize', resize);
resize();

// --- Gestures → actions ---
let sound: Sound | null = null;
const ACTIONS: Record<ActionName, (value: number) => void> = {
  spin: (v) => { stage.spin(v); sound?.whoosh(v); },
  snow: (x) => { stage.snowAt(x); sound?.tinkle(); },
  summon: () => { stage.summon(); sound?.chime(); },
  sleigh: () => { stage.walk(); sound?.tinkle(); },
  fly: () => { stage.flyAway(); sound?.whoosh(1); },
  chain: () => { stage.chain(); sound?.clank(); },
  unchain: () => { stage.unchain(); sound?.tinkle(); },
};

const hintEls = new Map<GestureName, HTMLLIElement>();
const hintTimers = new Map<GestureName, number>();
for (const name of Object.keys(GESTURE_ACTIONS) as GestureName[]) {
  const li = document.createElement('li');
  const { icon, label, flip } = GESTURE_HINTS[name];
  li.innerHTML = `<span class="icon${flip ? ' flip' : ''}">${icon}</span>${label}`;
  li.title = `${label} → ${GESTURE_ACTIONS[name]}`;
  $('hints').append(li);
  hintEls.set(name, li);
}

function fire(e: GestureEvent) {
  ACTIONS[GESTURE_ACTIONS[e.name]](e.value);
  const li = hintEls.get(e.name)!;
  li.classList.add('on');
  clearTimeout(hintTimers.get(e.name));
  hintTimers.set(e.name, window.setTimeout(() => li.classList.remove('on'), 500));
}

if (import.meta.env.DEV) Object.assign(window, { fire: (name: GestureName, value = 1) => fire({ name, value }) });

// --- Main loop ---
const tracker = new GestureTracker();
const debugEl = new URLSearchParams(location.search).has('debug') ? $('debug') : null;
let hands: Hands | null = null;
let recorder: Recorder | null = null;
let last = performance.now();
let fpsFrames = 0, fpsTime = 0;

function tick(now: number) {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;

  if (hands) {
    for (const e of tracker.update(hands.step(now), now)) fire(e);
    if (debugEl) debugEl.textContent = tracker.debug + (recorder?.debug ?? '');
    watchFps(dt);
  }

  stage.update(dt, now / 1000);
  ascii.render(renderer, stage.scene, stage.camera);
  composer.render(dt);
  recorder?.frame();
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

const SLOW_FPS = 24;
const SMOOTH_FPS = 40;
let smoothFor = 0;
// Seconds of smooth running before trying a sharper level. Doubles at each step down, so it doesn't flicker.
let upWait = 5;

function watchFps(dt: number) {
  fpsFrames++;
  fpsTime += dt;
  if (fpsTime < 4) return;
  const fps = fpsFrames / fpsTime;
  if (fps < SLOW_FPS) {
    smoothFor = 0;
    if (quality < QUALITY.length - 1) {
      quality++;
      upWait = Math.min(upWait * 2, 120);
      resize();
    }
  } else if (fps >= SMOOTH_FPS) {
    smoothFor += fpsTime;
    if (quality > 0 && smoothFor >= upWait) {
      quality--;
      smoothFor = 0;
      resize();
    }
  } else smoothFor = 0;
  fpsFrames = 0;
  fpsTime = 0;
}

// --- Start: sound + camera need a tap ---
const recognizer = loadRecognizer();
recognizer.catch(() => {});

if (/Instagram|FBAN|FBAV|TikTok|musical_ly|Bytedance|LinkedInApp|Snapchat|Line\//i.test(navigator.userAgent)) {
  $('inapp').hidden = false;
}
$('copy-link').onclick = (e) => {
  navigator.clipboard.writeText(location.href).then(() => ((e.target as HTMLElement).textContent = 'Copied!'));
};

goBtn.disabled = false;
goBtn.textContent = 'Start';
goBtn.onclick = async () => {
  $('start').hidden = true;
  sound = Sound.start();
  // Until the browser lets audio play, the music's stream is silent, so record the voice on its own.
  recorder = new Recorder(camCanvas, stageCanvas, () => (sound?.playing ? sound.stream : voice));
  camMsg.textContent = 'Starting camera…';
  try {
    const video = document.createElement('video');
    video.playsInline = true;
    video.muted = true;
    video.srcObject = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
    await video.play();
    camMsg.textContent = 'Loading hand tracking…';
    hands = new Hands(await recognizer, video, camCanvas);
    camMsg.textContent = '';
  } catch (err) {
    console.error(err);
    camMsg.textContent = 'Camera unavailable. Allow camera access, or open this page in Chrome or Safari.';
  }
};

muteBtn.onclick = () => {
  if (!sound) return;
  sound.muted = !sound.muted;
  muteBtn.textContent = sound.muted ? '🔇' : '🔊';
};

let voice: MediaStream | null = null;

// The mic is open only while a clip records; if it's refused, the clip records without voice.
recBtn.onclick = async () => {
  if (!recorder) return;
  if (recorder.recording) return recorder.stop();
  recBtn.disabled = true;
  // No echo cancellation: on Android Chrome it switches to phone-call audio, which stops the app's sound and
  // leaves the clip silent. The cost: without earphones the mic also hears the speaker, so the tune plays twice.
  // Automatic gain and noise filtering stay on, or the voice is soft and carries a low hum from the room.
  voice = await navigator.mediaDevices
    .getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } })
    .catch(() => null);
  Sound.wake();
  const removeVoice = voice && sound ? sound.addVoice(voice) : null;
  recBtn.disabled = false;
  recBtn.classList.add('on');
  recBtn.textContent = '■ Stop';
  recorder.start((file) => {
    removeVoice?.();
    voice?.getTracks().forEach((t) => t.stop());
    voice = null;
    recBtn.classList.remove('on');
    recBtn.textContent = '● Rec';
    saveOrShare(file);
  });
};
