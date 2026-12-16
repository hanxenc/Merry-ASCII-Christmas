"""Runs the app's hand-tracking model over webcam videos and saves the hands per frame, as the app sees them.

uv run --python 3.12 --with opencv-python --with mediapipe python scripts/extract_samples.py OUT_DIR VIDEO.mp4 ...
Each video becomes OUT_DIR/<name>.json, for src/samples.test.ts. Only hand points are saved, never pictures.
"""
import json, os, sys
import cv2
import mediapipe as mp
from mediapipe.tasks.python import BaseOptions, vision

out, videos = sys.argv[1], sys.argv[2:]
model = os.path.join(os.path.dirname(__file__), '..', 'public', 'models', 'gesture_recognizer.task')
r4 = lambda v: round(v, 4)
for video in videos:
    name = os.path.splitext(os.path.basename(video))[0]
    rec = vision.GestureRecognizer.create_from_options(vision.GestureRecognizerOptions(
        base_options=BaseOptions(model_asset_path=model), running_mode=vision.RunningMode.VIDEO, num_hands=2))
    cap = cv2.VideoCapture(video)
    fps = cap.get(cv2.CAP_PROP_FPS)
    frames, i = [], 0
    while True:
        ok, bgr = cap.read()
        if not ok: break
        t = int(i * 1000 / fps)
        img = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))
        res = rec.recognize_for_video(img, t)
        hands = []
        for lm, world, side in zip(res.hand_landmarks, res.hand_world_landmarks, res.handedness):
            hands.append({
                'side': side[0].category_name,
                # Mirrored like the app's camera view, so x grows to the viewer's right.
                'lm': [[r4(1 - p.x), r4(p.y)] for p in lm],
                'world': [[r4(p.x), r4(p.y), r4(p.z)] for p in world],
            })
        frames.append({'t': t, 'hands': hands})
        i += 1
    rec.close()
    seen = sum(1 for f in frames if f['hands'])
    two = sum(1 for f in frames if len(f['hands']) == 2)
    print(f'{name}: {len(frames)} frames, hands seen in {seen}, two hands in {two}')
    with open(f'{out}/{name.replace(" ", "-")}.json', 'w') as fh:
        json.dump({'name': name, 'frames': frames}, fh, separators=(',', ':'))
