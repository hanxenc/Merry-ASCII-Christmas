import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { createAsciiPass } from './ascii';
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
const micBtn = $<HTMLButtonElement>('mic');
micBtn.hidden = !import.meta.env.DEV;

// --- Scene and ASCII rendering ---
const renderer = new THREE.WebGLRenderer({ canvas: stageCanvas, antialias: false });
const stage = new Stage(createTree());
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(stage.scene, stage.camera));
const ascii = createAsciiPass();
composer.addPass(ascii);
composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.3, 0.35));
composer.addPass(new OutputPass());

// Slow devices step down: first fewer pixels, then bigger character cells. They step back up once it runs smoothly.
const QUALITY = [
  { ratio: Math.min(devicePixelRatio, 2), cellsAcross: 120 },
  { ratio: 1, cellsAcross: 120 },
  { ratio: 1, cellsAcross: 90 },
];
let quality = 0;

function resize() {
  const { ratio, cellsAcross } = QUALITY[quality];
  const w = stageCanvas.clientWidth, h = stageCanvas.clientHeight;
  renderer.setPixelRatio(ratio);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(ratio);
  composer.setSize(w, h);
  ascii.uniforms.resolution.value.set(w * ratio, h * ratio);
  ascii.uniforms.cellSize.value = Math.max(2.5 * ratio, (w * ratio) / cellsAcross);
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
    if (debugEl) debugEl.textContent = tracker.debug;
    watchFps(dt);
  }

  stage.update(dt, now / 1000);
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
  // Sound must not hold up the camera: some browsers never finish starting audio.
  Sound.start().then((s) => (sound = s), console.error);
  recorder = new Recorder(camCanvas, stageCanvas, () => sound?.stream ?? voice);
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

let micOn = false;
let voice: MediaStream | null = null;
const openMic = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });

// Asks for the microphone when switched on, but only opens it while a clip is recording.
micBtn.onclick = async () => {
  if (!micOn) {
    try {
      (await openMic()).getTracks().forEach((t) => t.stop());
    } catch {
      return;
    }
  }
  micOn = !micOn;
  micBtn.classList.toggle('on', micOn);
  micBtn.setAttribute('aria-pressed', String(micOn));
};

recBtn.onclick = async () => {
  if (!recorder) return;
  if (recorder.recording) return recorder.stop();
  recBtn.disabled = true;
  voice = micOn ? await openMic().catch(() => null) : null;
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
