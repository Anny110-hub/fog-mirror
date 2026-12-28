# Fog Mirror

Instructions for any coding agent working here (`CLAUDE.md` only imports this file).
`README.md` is the source for usage, privacy and how each part works: read it first, and keep it correct when
behaviour changes.

## What it is

A webcam mirror you can breathe on. Making a blowing face fogs the glass from the mouth; pinching thumb and index
finger wipes lines through it to the sharp live picture. Every action also has a mouse, touch or keyboard route, and
the page works without a camera.

## Rules to keep

- **Plain HTML, CSS and JavaScript.** ES modules, no build step, no npm packages, no framework, no backend.
- **Everything stays on the device.** No uploads, analytics, CDN files, web fonts or other outside requests. No
  recording or storage. A photo is made only when the user presses the button.
- **The security policy exists in four places:** `index.html` (meta tag), `_headers`, `vercel.json` and
  `scripts/serve.mjs`. Change them together. The meta tag leaves out `frame-ancestors`, which only works in a header.
- **MediaPipe stays pinned** at the version in `vendor/`. 1.x sends usage statistics to Google (see `vendor/README.md`).
  Do not edit vendored files.
- **Never cover the live `<video>` with a copy of itself.** The fog canvas sits on top, and wiping makes it transparent.
- **Keep tracking off the main thread**, one frame at a time, with the existing CPU and main-thread fallbacks.
- **No microphone.** Blowing is read from the face, and the page headers block the microphone.
- **Leave the GPU free for the hands.** Do not paint the fog more often than the camera delivers pictures, except while
  someone is drawing. Measure tracking with the glass fully fogged, not clear.
- **Keep `blow.js`, `hand-search.js`, `BreathDetector`, `gestures.js` and the behaviour in `drips.js` free of browser APIs**, so they can be tested in plain Node.
- **Keep it accessible:** labels, keyboard shortcuts, status messages, and the reduced-motion path (`calm` in `main.js`).
- Never commit certificates or key files.
- **Log every change** in the handoff log below. **Commit or push only after the owner says yes** to that commit.

## Where to change things

| To change | Look in |
| --- | --- |
| Page structure, control labels | `index.html` |
| Look of the page and controls | `css/style.css` |
| Fog appearance, blur, wiping | `js/fog.js` |
| Water beads, running drops, trails | `js/drips.js` |
| How a breath spreads | `js/plume.js` |
| Blow detection from the face | `js/blow.js` |
| Which hand model runs, and when | `js/hand-search.js` |
| Workers, frame timing, GPU or CPU | `js/tracker.js`, `js/tracker-core.js` |
| Earlier microphone detector (unused) | `js/breath.js` |
| Pinch thresholds (`PINCH`) and smoothing | `js/gestures.js` |
| Line smoothness | `js/stroke.js` |
| Opening scene and written title | `js/intro.js` |
| Hand pointers, landmark overlays | `js/overlay.js` |
| Keyboard shortcuts (`KEYS`), frame loop, controls | `js/main.js` |

A new or changed shortcut must also be updated in the settings panel in `index.html` and the table in `README.md`.

## Run and check

Needs `localhost` or HTTPS; opening `index.html` directly does not work.

- Node 20+: `npm start`, then http://localhost:8080
- Python 3: `python -m http.server 8080 --bind 127.0.0.1`
- Tests (Node only): `npm test`
- `?debug` exposes the app as `fogMirror` in the console; `?delegate=cpu` forces CPU tracking.

Tests use synthetic data. Blow, pinch and camera changes also need a try with a real camera; say so
if that was not done.

## Design references

The owner wants this project to go further than its references, not to remake them. For each reference, record the
link, what to learn from it and what to leave out. Do not guess at one that could not be opened. Never copy other
people's images, video, music, wording or branding into the repo.

### 1. "How I build my fog mirror", Instagram reel by lilian.chiuuu (October 2026)

https://www.instagram.com/reel/DeNd35pxMxL/ (viewed 2026-12-28 as 13 still frames of a 41-second video, without sound)

- **Seen:** soft, pale, very blurred fog; dark, sharp lines wiped through it; earlier strokes look fainter than new
  ones, as if misting over again; handwriting, hearts and smiley faces; hand and breath control; almost no interface,
  only a small floating control. The creator compares a wet, beaded fog with a softer, blurrier one.
- **Already here:** breath fog from the mouth, pinch drawing, brush size, blurred reflection.
- **Learn from it:** the calm look, how little interface it needs, and glass that keeps changing after you draw.
- **Leave out:** its layout, styling, captions, music and demo drawings.

### Ideas to go further (3 is built; 1 and 2 are proposed, not approved)

1. **Hidden messages.** A finger leaves a trace on real glass. Once a drawing has misted over, breathing there again
   faintly brings it back. Not seen in the reel. Today `breathe()` in `js/fog.js` erases drawings for good.
2. **Living fog.** Drawings slowly mist over from their edges inward, thin lines first, instead of staying until
   cleared. Needs an off setting.
3. **Water (built 2026-12-28).** Wiped fog gathers into beads at the lower edge of a stroke; heavy ones run down and leave clear trails.
   Has an amount setting and a still version for reduced motion. A viewer asked the reel's creator for drops.

## Handoff log

Add one entry after each piece of work: date, files changed, checks actually run and their results, anything unfinished.

- **2026-12-28**: added `AGENTS.md` and `CLAUDE.md`, based on the README and the code. No app code changed. The app and
  tests were not run (Node is not on the command line of the laptop used).
- **2026-12-28**: studied reference 1 and compared it with `js/fog.js` and `js/main.js`; filled in "Design references".
  Only this file changed. The three ideas wait for the owner's choice.
- **2026-12-28 · Water drips**, chosen by the owner. Committed and pushed to `main` with the owner's permission.
  - New `js/drips.js` (beads, running drops, trails, drawing) and `tests/unit/drips.test.mjs` (8 tests).
  - `js/fog.js`: keeps a map of water left in the fog, `skim()` takes it, and `drawWater` paints beads over the fog.
  - `js/stroke.js`: optional callback when a stroke ends. `js/main.js`: connects drips to strokes, breath, Clear, `G`,
    resizing and the frame loop. The written title on the opening screen does not drip.
  - `index.html`: "Water drips" slider in Settings (Off to 100%, default 50%). `README.md`: updated to match.
  - `AGENTS.md`: owner's logging and commit rules added; security policy corrected to four places.
  - Checks: all 30 unit tests pass (22 old, 8 new), run with the Node 24 inside VS Code. In the browser without a
    camera: beads, trails, slider, Off, Clear and resize worked with no console errors; stepping plus drawing took about
    2 ms a frame.
  - Not checked: real camera, microphone, pinch, phones, Safari, a saved photo, and live frame rate (the test page was in
    the background, so the simulation was stepped by hand).
  - Commit retitled "Water drips" at the owner's request, which needed a force push to `main`. App code unchanged.
- **2026-12-28 · Faster tracking, and blowing seen from the face**, at the owner's request. Committed and pushed to `main` with the
  owner's permission.
  - Kept MediaPipe. YOLO was considered but not tested: it would normally be heavier and has no ready blowing output.
  - Causes of the lag, measured: the app gave up on the GPU during its slow first run and stayed on the CPU; the fog
    repainted at the screen's refresh rate and starved the GPU; the two-hand model took about twice as long with one hand.
  - `js/tracker.js`, `tracker-core.js`, `tracker-worker.js`: separate hand (GPU) and face (CPU) workers, warm-up while
    loading, face first, two-hand model added later. New `js/hand-search.js`.
  - `js/main.js`, `js/fog.js`: fog painted once per camera picture, reflection every second picture with a shorter blur,
    and a lower fog resolution limit (1440 x 900).
  - New `js/blow.js`; `main.js` and `index.html` use it instead of the microphone. Microphone permission removed from
    `_headers`, `vercel.json` and `scripts/serve.mjs`. `js/breath.js` and its tests are kept but unused.
  - New tests `blow.test.mjs` (8) and `hand-search.test.mjs` (4). `README.md` updated.
  - Hand updates a second, headless Edge, looped test video with one hand, Intel UHD, on battery at 18%: clear glass 4.5
    before, 16.7 after; fully fogged 2.5 before, 10.7 after.
  - Checks: all 42 unit tests pass. In the same browser a test face with its mouth narrowed by image editing started the
    fog after 0.4 to 0.8 s and stopped it when relaxed.
  - The owner tried it with a real camera and said it works.
  - Not checked separately: the open "haaa", two real hands, phones, Safari. First start took
    about 14 s before hands were followed, with an empty browser cache on battery.
