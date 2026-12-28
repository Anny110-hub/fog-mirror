# Fog Mirror

A webcam mirror you can breathe on. Make a blowing face and fog spreads from
your mouth, with no microphone; pinch thumb and index finger to wipe lines through it and see
the sharp live picture underneath.

Plain HTML, CSS and JavaScript. No build step, no packages to install, no backend.

## Run it on your Mac

With Node 20 or newer:

```bash
npm start
```

Or with Python 3:

```bash
python3 -m http.server 8080 --bind 127.0.0.1
```

Then open <http://localhost:8080>, press **Start mirror**, and allow the camera.
Keep your mouth relaxed for a second while it learns your face. The very first
start can take several seconds longer before hands are followed. Opening `index.html` directly from Finder will not work: browsers only
allow the camera on `https://` or `localhost`.

If macOS blocks access, check System Settings > Privacy & Security > Camera.

## Use it

| Action | Hands and face | Mouse, touch, keyboard |
| --- | --- | --- |
| Fog the mirror | Purse your lips and blow, or breathe out an open “haaa” | Hold **Breathe** or `B`; Shift-drag or right-drag to fog under the pointer; `G` fogs everything |
| Draw | Pinch and move; part your fingers to stop | Drag (several fingers at once on touch screens) |
| Water drips | Draw through fog; heavy drops run down | **Water drips** in Settings, from Off to 100% |
| Clear | | `R` |
| Save photo | | `S` |
| Full screen | | `F` |
| Brush size | | `[` and `]` |
| Fog intensity | | `-` and `=` |
| Learn my face again | | `C` |
| Hand / face landmarks | | `1` / `2` |
| Hide controls / settings | | `H` / `?` |

Controls fade after a few seconds; move the pointer to bring them back. If blowing
is missed or triggers too easily, change **Blow sensitivity** in Settings, or press
`C` with a relaxed mouth.

## Put it online

Upload the folder to any static host that serves HTTPS. `_headers` (Netlify,
Cloudflare Pages) and `vercel.json` set the security headers. Other hosts work
too, because the page carries the same policy in a `<meta>` tag. The host must
serve `.mjs` as JavaScript. The first visit downloads about 23 MB of tracking
code and models, all from your own site.

To test from a phone on your network you need HTTPS, for example with
[mkcert](https://github.com/FiloSottile/mkcert):

```bash
mkcert -cert-file cert.pem -key-file key.pem localhost YOUR-MAC.local
```

```bash
npm start -- --host 0.0.0.0 --port 8443 --cert cert.pem --key key.pem
```

Keep the key file private and do not upload it with the site.

## Privacy

- Video is processed in the browser's memory. There is no upload code
  and nothing is recorded or stored.
- MediaPipe and its models are included in `vendor/`, not loaded from a CDN.
- The Content Security Policy only allows connections back to the same site, so
  the browser itself blocks anything else.
- MediaPipe is pinned to 0.10.35 because 1.x versions send usage statistics to
  Google. See `vendor/README.md`.
- A photo is created only when you press the button, and goes to your downloads.

## How it works

| File | Job |
| --- | --- |
| `js/main.js` | Connects everything: frame loop, input, controls |
| `js/camera.js`, `js/view.js` | Webcam, and mapping landmarks to the mirrored screen |
| `js/fog.js` | Condensation: blurred reflection and opacity masks (Canvas 2D) |
| `js/stroke.js` | Joins samples into smooth, evenly stamped curves |
| `js/drips.js` | Water: beads under a line, running drops and their trails |
| `js/tracker*.js` | MediaPipe hand and face landmarkers, each in its own Web Worker |
| `js/hand-search.js` | When to look for a second hand |
| `js/gestures.js` | Pinch detection, hysteresis, smoothing, two-hand identity |
| `js/blow.js`, `js/plume.js` | Blowing seen from the face, and how a breath spreads |
| `js/breath.js` | Earlier microphone detector; not used by the app |
| `js/overlay.js`, `js/intro.js` | Hand pointers, debug overlays, opening screen |

**Fog.** The live `<video>` is never covered by a copy of itself. A canvas on top
holds only the fog, and wiping makes that canvas transparent.

**Water.** Fog holds water, and each patch gives it up once. Wiping pushes it along
and leaves beads under the line. Beads above a certain weight run down, clear a
trail, and swallow the beads they meet. Breath adds water back. With reduced
motion switched on, beads form but do not run.

**Pinch.** The thumb-to-index gap is measured relative to the palm, so distance
from the camera does not matter. Drawing starts below 0.30 and stops above 0.46,
each needing two readings. A fist is rejected because its index finger is folded.
Adjust the values in `PINCH` in `js/gestures.js`.

**Blowing.** MediaPipe scores the expression (puckered lips, open jaw, smile), and
the landmarks give the mouth's width relative to the eyes. Both are compared with
the same face at rest. A shape must be held briefly, so talking does not count,
and a smile rules out laughing. It sees the shape only: it cannot tell a real
breath from a pretend one.

**Speed.** Hands run on the GPU and the face on the CPU, each in its own worker, so
they do not wait for each other. A two-hand model searches the whole picture
whenever it sees fewer than two hands, so one hand is followed with a one-hand
model and a second is looked for about once a second. Fog is painted once per
camera picture, not at the screen's refresh rate, which leaves the GPU free for
tracking. The blur works at 72 pixels wide. Fog resolution drops if frames run
late, and tracking moves from GPU to CPU if the GPU stalls. Settings shows
updates a second and time per frame. On laptops with two graphics chips, setting
the browser to the faster one, and plugging in, may help. Add `?delegate=cpu` to
the address to force CPU tracking.

## Tests

```bash
npm test
```

These cover pinch logic, stroke interpolation, coordinate mapping, blowing
from synthetic mouth shapes, hand search, the unused sound detector, plume growth, and water drips. Add `?debug` to the address to
inspect the running app as `fogMirror` in the console.
