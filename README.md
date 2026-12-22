# Merry ASCII Christmas

A Christmas tree drawn in text characters that you control with your hands through your webcam.

**▶ Play it: https://hanxenc.github.io/Merry-ASCII-Christmas/**

<img src="docs/screenshot.png" alt="The ASCII Christmas tree with the reindeer team and sleigh, drawn in coloured text characters" width="420">

Open the link, press start, allow the camera, and hold your hands up where the camera can see them.

## Gestures

| Gesture | How | What happens |
|---|---|---|
| ☝️↻ **Twirl** | Point one finger and draw circles in the air | The tree spins your way, then slowly coasts to a stop |
| 🤌 **Sprinkle** | Rub your fingertips together, like sprinkling salt | Snow falls under that hand |
| ✌️🙂✌️ **Antlers** | Both hands up beside your head, two fingers up or open hands, held for half a second | A reindeer team and sleigh arrive |
| ✌️ **Walk** | Hang two fingers down like legs and walk them | The team runs round the tree |
| 👋↗ **Swipe** | Shoo the team away: flick an open hand outward | The team flies off |
| 🖐️→✊ **Fist** | Close an open hand into a fist | The team is chained to an iron ball |
| ✊→🖐️ **Open** | Open your fist again | The team is set free |

The panel on the left lights up whenever a gesture is recognised.

## Tips

- Use good light, sit about an arm's length from the camera, and keep your whole hand in the picture.
- Do one gesture at a time, and hold poses steadily: fast moves blur on a webcam.
- **● Rec** saves a clip of up to 60 seconds with your voice and the music: your camera view above the tree, ready to post. On a phone you can share it straight away. If you don't allow the mic, the clip records without your voice.
- If the tree turns blocky, your device is busy. The picture gets simpler to keep things smooth, and turns sharp again once your device catches up. Closing other apps and tabs helps.
- Inside some apps' built-in browsers the camera doesn't work. Open the link in Chrome or Safari.

## Privacy

Everything runs in your browser. Your camera picture and voice are never uploaded or stored anywhere, and recorded clips are saved only to your own device.

## Run it yourself

You need [Node.js](https://nodejs.org/) 22 or newer.

```sh
npm install
npm run dev      # then open the address it prints
npm test         # gesture tests, including replays of real recorded hands
npm run build    # production build in dist/
```

Add `?debug` to the address to see what the tracker reads from each hand.

Every push to `main` is tested, built and published to GitHub Pages.

## How it works

- **Hand tracking:** [MediaPipe](https://ai.google.dev/edge/mediapipe) finds 21 points on each hand in 3D. The gesture rules in `src/gestures.ts` work on those points, so they don't depend on how your hand is turned.
- **The tree:** a [Three.js](https://threejs.org/) scene, redrawn every frame as text characters by a shader in `src/ascii.ts`.
- **Sound:** [Tone.js](https://tonejs.github.io/).
- **Testing on real hands:** `samples/` holds hand points recorded from webcam videos (points only, no pictures). `src/samples.test.ts` plays them back through the gesture rules. `scripts/extract_samples.py` turns a new video into a sample.

## Credits

MediaPipe's model and runtime files in `public/` are © Google, under the Apache License 2.0; see `public/mediapipe/LICENSE` and `NOTICE`. Three.js and Tone.js are MIT-licensed.
