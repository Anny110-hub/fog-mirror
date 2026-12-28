# Vendored files

| File | Source | Licence |
| --- | --- | --- |
| `mediapipe/` | npm `@mediapipe/tasks-vision` **0.10.35** (source-map comment removed) | Apache-2.0 |
| `models/hand_landmarker.task` | `storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/` | Apache-2.0 |
| `models/face_landmarker.task` | `storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/` | Apache-2.0 |

**Do not upgrade MediaPipe without checking.** The 1.x releases checked (1.0.0
and 1.5.0) contain usage logging that posts to `odml.pa.googleapis.com`. 0.10.35
does not. Search a new `vision_bundle.mjs` for `/v1/log` before replacing it. The
app's `connect-src 'self'` policy and the guard in `js/tracker-worker.js` would
block such requests, but it is better not to ship the code.
