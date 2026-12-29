import { Camera } from './camera.js';
import { FogGlass } from './fog.js';
import { Stroke } from './stroke.js';
import { Drips } from './drips.js';
import { View } from './view.js';
import { Tracker } from './tracker.js';
import { HandTracker } from './gestures.js';
import { BlowDetector, readMouth } from './blow.js';
import { Plume } from './plume.js';
import { LEVELS, Quality } from './quality.js';
import { Overlay } from './overlay.js';
import { paintScene, titleStrokes, writeTitle } from './intro.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const video = $('video'), scene = $('scene');
const camera = new Camera(video);
const view = new View();
const fog = new FogGlass($('fog'));
const drips = new Drips({ skim: (x, y, r) => fog.skim(x, y, r), stamp: (x, y, r) => fog.stamp(x, y, r), still: calm });
fog.drawWater = (ctx, scale, picture, version) => drips.draw(ctx, scale, picture, view.width, view.height, version);
const overlay = new Overlay($('overlay'));
const hands = new HandTracker();
const tracker = new Tracker({ delegate: params.get('delegate')?.toUpperCase() === 'CPU' ? 'CPU' : 'GPU' });
const blow = new BlowDetector();

const state = {
  mode: 'intro',        // intro | mirror (camera) | scene (no camera)
  brush: 26,
  pointers: new Map(),  // tracked hands: id -> latest gesture event
  hands: [], face: null,
  mouth: null,          // { x, y, width, time }
  breatheHeld: false,
  breathSize: 1,
};

const dryStroke = () => new Stroke((x, y, r) => fog.stamp(x, y, r));
function newStroke() {
  const finger = drips.finger();
  return new Stroke((x, y, r) => { fog.stamp(x, y, r); finger.wipe(x, y, r); }, finger.lift);
}
const newPlume = () => new Plume((x, y, r, a) => { fog.breathe(x, y, r, a); drips.feed(x, y, r, a); });
function refog() { fog.fill(); drips.clear(); }
function evaporate(ms) { fog.evaporate(ms); drips.dry(ms); }
const largestPlume = () => Math.hypot(view.width, view.height) * 0.58 * state.breathSize;

// ---- hints -------------------------------------------------------------------

let hintTimer;
function hint(text, ms = 0) {
  clearTimeout(hintTimer);
  if (text) $('hint').textContent = text;
  $('hint').classList.toggle('on', Boolean(text));
  if (text && ms) hintTimer = setTimeout(() => hint(coach()), ms);
}

// First-run guidance: one line at a time, gone once each thing has been tried.
const tried = { breath: false, draw: false };
function coach() {
  if (state.mode === 'intro') return '';
  const watching = state.mode === 'mirror' && tracker.faceReady;
  if (watching && !blow.seesFace) return 'Face the mirror so it can see your mouth';
  if (watching && blow.calibrating) return 'Learning your face. Relax your mouth for a moment.';
  if (!tried.breath) {
    return watching ? 'Purse your lips and blow, or breathe out “haaa”' : 'Hold “Breathe”, or press B, to fog the mirror';
  }
  if (!tried.draw) return tracker.ready ? 'Pinch thumb and index finger to draw, or drag' : 'Drag to draw';
  return '';
}
function learned(what) {
  if (tried[what]) return;
  tried[what] = true;
  setTimeout(() => hint(coach()), 900);
}

// ---- drawing -----------------------------------------------------------------

const handStrokes = new Map();
function applyHand(event) {
  const { id, x, y, phase } = event;
  if (phase === 'start') {
    const stroke = newStroke();
    handStrokes.set(id, stroke);
    stroke.begin(x, y, state.brush);
    learned('draw');
  } else if (phase === 'move') {
    handStrokes.get(id)?.move(x, y, state.brush);
  } else if (phase === 'end') {
    handStrokes.get(id)?.end(state.brush);
    handStrokes.delete(id);
  }
}

tracker.onresult = (result) => {
  if (!camera.active || document.hidden) return;
  const { time } = result;
  state.hands = result.hands;
  const events = hands.update(result.hands, {
    time,
    aspect: view.videoWidth / view.videoHeight,
    toScreen: (p) => view.toScreen(p),
    reach: Math.max(view.width, view.height) * 0.35,
  });
  events.forEach(applyHand);
  state.pointers = new Map(events.filter((e) => hands.tracks.some((t) => t.id === e.id)).map((e) => [e.id, e]));

  tracker.drawing = strokeWaiting = events.some((e) => e.pinching);
};
tracker.onface = ({ face, time }) => {
  if (!camera.active || document.hidden) return;
  blow.update(face && readMouth(face.points, face.shapes, view.videoWidth / view.videoHeight), time);
  state.face = face?.points ?? null;
  if (!face) return;
  const at = (i) => view.toScreen(face.points[i]);
  const span = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const upper = at(13), lower = at(14);
  state.mouth = {
    x: (upper.x + lower.x) / 2, y: (upper.y + lower.y) / 2, time,
    // Lips narrow when blowing, so also go by the height of the face.
    width: Math.max(span(at(61), at(291)), span(at(10), at(152)) * 0.28),
  };
};
tracker.onfaceerror = (error) => {
  $('status-breath').textContent = 'Unavailable';
  console.error('Face tracking stopped:', error);
  hint('The mirror cannot see you blow. Hold “Breathe” instead.', 6000);
};
tracker.onerror = (error) => {
  $('status-tracking').textContent = 'Unavailable';
  console.error('Tracking stopped:', error);
  hint('Hand tracking stopped. You can still draw by dragging.', 6000);
};

function endHandStrokes() {
  hands.reset().forEach(applyHand);
  state.pointers = new Map(); state.hands = []; state.face = null;
}

// Mouse, pen and touch. Several fingers can draw at once.
const glass = $('fog');
const drags = new Map();
glass.addEventListener('contextmenu', (e) => e.preventDefault());
glass.addEventListener('pointerdown', (e) => {
  if (e.button === 1) return;
  toggleSettings(false);
  try { glass.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
  if (e.shiftKey || e.button === 2) {
    drags.set(e.pointerId, { plume: newPlume(), x: e.clientX, y: e.clientY });
  } else {
    const stroke = newStroke();
    drags.set(e.pointerId, { stroke });
    stroke.begin(e.clientX, e.clientY, state.brush);
    if (state.mode !== 'intro') learned('draw');
  }
});
glass.addEventListener('pointermove', (e) => {
  const drag = drags.get(e.pointerId);
  if (!drag) return;
  if (drag.plume) { drag.x = e.clientX; drag.y = e.clientY; return; }
  const samples = e.getCoalescedEvents?.() ?? [];
  for (const s of samples.length ? samples : [e]) drag.stroke.move(s.clientX, s.clientY, state.brush);
});
const endDrag = (e) => { drags.get(e.pointerId)?.stroke?.end(state.brush); drags.delete(e.pointerId); };
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) glass.addEventListener(type, endDrag);

// ---- breath ------------------------------------------------------------------

const facePlume = newPlume(), heldPlume = newPlume();
function breathPosition(now) {
  // A blowing face may be missed for a moment; the last position still holds.
  if (state.mouth && now - state.mouth.time < 4000) return state.mouth;
  return { x: view.width / 2, y: view.height * 0.55, width: Math.min(view.width, view.height) * 0.1 };
}

let coached = '';
function stepBreath(now, dt) {
  blow.step(dt);
  const at = breathPosition(now);
  facePlume.step(dt, blow.strength, at.x, at.y, at.width, largestPlume());
  heldPlume.step(dt, state.breatheHeld ? 0.75 : 0, at.x, at.y, at.width, largestPlume());
  for (const drag of drags.values()) {
    drag.plume?.step(dt, 0.8, drag.x, drag.y, Math.max(30, state.brush * 1.6), Math.max(110, state.brush * 4));
  }
  if (blow.active || state.breatheHeld) learned('breath');

  const stage = !tracker.faceReady ? 'off' : !blow.seesFace ? 'no face' : blow.calibrating ? 'learning' : 'ready';
  if (coached !== stage) { coached = stage; hint(coach()); }
  const level = blow.calibrating ? blow.calibrationProgress : Math.min(1, blow.level / (blow.threshold * 2));
  if (Math.abs(level - (stepBreath.shown ?? 0)) > 0.01) {
    stepBreath.shown = level;
    $('meter').style.transform = `scaleX(${level.toFixed(3)})`;
  }
}

function setHeld(on) {
  state.breatheHeld = on;
  $('breathe').classList.toggle('on', on);
}

// ---- frame loop ----------------------------------------------------------------

let lastTime = performance.now(), lastFrame = -1, sceneShown = false;
let lastPaint = 0, strokeWaiting = false, reflected = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = now - lastTime;
  lastTime = now;

  if (state.mode !== 'intro') stepBreath(now, dt);
  watchSpeed(dt);
  const effort = LEVELS[quality.level];
  let fresh = false;
  if (state.mode === 'mirror') {
    if (camera.active && (camera.frame !== lastFrame || !fog.hasReflection)) {
      lastFrame = camera.frame;
      if (video.videoWidth !== view.videoWidth || video.videoHeight !== view.videoHeight) {
        view.setVideo(video.videoWidth, video.videoHeight); // e.g. a phone was rotated
      }
      // Too blurred for the eye to miss every other picture, and it is costly.
      if (camera.frame - reflected >= effort.reflect || !fog.hasReflection) {
        reflected = camera.frame;
        fog.reflect(video, video.videoWidth, video.videoHeight, true);
      }
      tracker.submit(video);
      fresh = true;
    }
  } else if (!sceneShown || !fog.hasReflection) {
    fog.reflect(scene, scene.width, scene.height, false);
    sceneShown = true;
  }
  // Water is painted with the fog, so none may outlive it and reappear later.
  if (fog.blank && !fog.densityDirty && drips.beads.length) drips.clear();
  if (drips.step(dt)) fog.dirty = true;
  // Painting the whole screen is the heaviest work for the graphics chip, which
  // hand tracking needs too. So paint once per camera picture, not at the 120 or
  // 144 Hz of a fast screen; sooner only when someone is drawing.
  const drawing = drags.size || strokeWaiting, since = now - lastPaint;
  const running = drips.running; // moving water looks jerky below about 25 paints a second
  const pause = drags.size || state.mode !== 'mirror' ? 15 : running ? effort.run : 40;
  if (!drawing && !running && since < effort.paint && fog.hasReflection && !fog.blank) return;
  // A drawing hand moves the line only when a new reading arrives, so wait for that.
  if (tracker.drawing && !drawing && since < 45) return;
  if ((!fresh || running) && !strokeWaiting && since < pause) return;
  lastPaint = now; strokeWaiting = false;
  fog.render(now);
  overlay.render({ pointers: [...state.pointers.values()], hands: state.hands, face: state.face, mouth: state.mouth, view, brush: state.brush });
}

// If frames or hands run late, spend less where nobody can see it: fewer new
// reflections, idle paints and looks at the face. The picture itself never gets worse
// on its own. ?quality=0 to 3 fixes the level, and then also lowers the fog resolution.
const quality = new Quality(), pace = { sum: 0, count: 0 };
const fixed = params.has('quality') ? Math.min(LEVELS.length - 1, Math.max(0, Number(params.get('quality')) || 0)) : null;
function setQuality(level) {
  quality.level = level;
  tracker.faceEvery = LEVELS[level].face;
  if (fixed === null) return;
  fog.maxPixels = LEVELS[level].pixels;
  document.body.classList.toggle('light', level > 0); // blurred panels are costly over video
}
function watchSpeed(dt) {
  const loading = state.mode === 'mirror' && trackingStarted && !(tracker.stats.count > 30);
  if (fixed !== null || document.hidden || dt > 1000 || fog.blank || loading) { pace.sum = pace.count = 0; return; }
  pace.sum += dt; pace.count++;
  if (pace.sum < 2500) return;
  const average = pace.sum / pace.count;
  pace.sum = pace.count = 0;
  if (quality.report(average, state.mode === 'mirror' ? tracker.stats.ms : 0)) setQuality(quality.level);
}

function layout() {
  const w = innerWidth, h = innerHeight, dpr = devicePixelRatio || 1;
  view.setSize(w, h);
  fog.resize(w, h, dpr);
  drips.resize(w, h);
  overlay.resize(w, h, dpr);
}
let resizing;
addEventListener('resize', () => {
  cancelAnimationFrame(resizing);
  resizing = requestAnimationFrame(() => { layout(); if (state.mode !== 'mirror') { paintScene(scene, innerWidth, innerHeight); sceneShown = false; } });
});

// ---- starting and stopping -------------------------------------------------------

function setMode(mode) {
  state.mode = mode;
  document.body.dataset.mode = mode;
  video.hidden = mode !== 'mirror';
  scene.hidden = mode === 'mirror';
  sceneShown = false;
  fog.hasReflection = false;
  wake();
}

function problem(text) {
  $('problem').hidden = !text;
  $('problem').textContent = text ?? '';
}

async function start() {
  const button = $('start');
  button.disabled = true;
  button.textContent = 'Starting camera…';
  problem();
  try {
    video.hidden = false; // Safari will not play a hidden video
    await camera.start();
  } catch (error) {
    video.hidden = state.mode !== 'mirror';
    problem(error.message);
    return;
  } finally {
    button.disabled = false;
    button.textContent = 'Start mirror';
  }
  finishTitle();
  view.setVideo(video.videoWidth, video.videoHeight);
  setMode('mirror');
  evaporate(calm ? 1 : 2200);
  $('status-camera').textContent = `${video.videoWidth} × ${video.videoHeight}`;
  blow.calibrate();
  startTracking();
}

let trackingStarted = false;
async function startTracking() {
  if (trackingStarted) return;
  trackingStarted = true;
  $('status-tracking').textContent = $('status-breath').textContent = 'Loading';
  try {
    await tracker.load();
    if (tried.breath) hint(coach());
  } catch (error) {
    trackingStarted = false;
    tracker.onerror(error);
  }
}

function startWithoutCamera() {
  finishTitle();
  setMode('scene');
  evaporate(calm ? 1 : 1600);
  hint(coach());
}

camera.onended = () => {
  endHandStrokes();
  blow.calibrate();
  $('status-camera').textContent = $('status-breath').textContent = 'Off';
  setHeld(false); hint('');
  paintScene(scene, innerWidth, innerHeight);
  setMode('intro');
  refog();
  problem('The camera was disconnected. Reconnect it, then start again.');
};

document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
addEventListener('blur', release);
function release() {
  setHeld(false);
  for (const drag of drags.values()) drag.stroke?.end(state.brush);
  drags.clear();
  if (document.hidden) endHandStrokes();
}
addEventListener('pagehide', () => { camera.stop(); });
addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

// ---- controls ------------------------------------------------------------------

function slider(id, format, apply) {
  const input = $(id);
  const update = () => {
    const share = (input.value - input.min) / (input.max - input.min);
    input.style.setProperty('--fill', `${share * 100}%`);
    $(`${id}-value`).textContent = format(input.value);
    apply(Number(input.value));
  };
  input.addEventListener('input', update);
  update();
  return (step) => { input.value = Number(input.value) + step; update(); };
}
const stepBrush = slider('brush', (v) => `${v * 2} px`, (v) => { state.brush = v; });
const stepIntensity = slider('intensity', (v) => `${v}%`, (v) => fog.setIntensity(v / 100));
slider('sensitivity', (v) => `${v}%`, (v) => { blow.sensitivity = v / 100; });
slider('breath-size', (v) => `${v}%`, (v) => { state.breathSize = v / 100; });
slider('drips', (v) => (Number(v) ? `${v}%` : 'Off'), (v) => drips.setAmount(v / 100));

function clearGlass() { evaporate(calm ? 1 : 450); }

function recalibrate() {
  if (state.mode === 'mirror') blow.calibrate();
}

function savePhoto() {
  const out = document.createElement('canvas');
  const ctx = out.getContext('2d');
  out.width = fog.element.width; out.height = fog.element.height;
  const { width: w, height: h } = out;
  if (state.mode === 'mirror') {
    const c = view.cover, k = w / view.width;
    ctx.save();
    ctx.translate(w, 0); ctx.scale(-1, 1);
    ctx.drawImage(video, c.x * k, c.y * k, c.w * k, c.h * k);
    ctx.restore();
  } else {
    ctx.drawImage(scene, 0, 0, w, h);
  }
  ctx.drawImage(fog.element, 0, 0);
  $('flash').classList.remove('on'); void $('flash').offsetWidth; $('flash').classList.add('on');
  out.toBlob((blob) => {
    if (!blob) return hint('The photo could not be saved. Try again.', 4000);
    const now = new Date(), two = (n) => String(n).padStart(2, '0');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `fog-mirror-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    hint('Photo saved to your downloads', 2500);
  }, 'image/png');
}

const root = document.documentElement;
const enterFullscreen = root.requestFullscreen ?? root.webkitRequestFullscreen;
$('fullscreen').hidden = !enterFullscreen;
function toggleFullscreen() {
  if (!enterFullscreen) return;
  if (document.fullscreenElement ?? document.webkitFullscreenElement) (document.exitFullscreen ?? document.webkitExitFullscreen).call(document);
  else Promise.resolve(enterFullscreen.call(root)).catch(() => hint('Full screen is not available here.', 3000));
}
function fullscreenChanged() {
  const on = Boolean(document.fullscreenElement ?? document.webkitFullscreenElement);
  $('fullscreen').querySelector('span').textContent = on ? 'Exit full screen' : 'Full screen';
}
document.addEventListener('fullscreenchange', fullscreenChanged);
document.addEventListener('webkitfullscreenchange', fullscreenChanged);

function toggleSettings(open = $('settings').hidden) {
  $('settings').hidden = !open;
  $('more').setAttribute('aria-expanded', String(open));
}
function showLandmarks(which, on) {
  overlay[which === 'hands' ? 'showHands' : 'showFace'] = on;
  $(`show-${which}`).checked = on;
}

$('start').addEventListener('click', start);
$('without').addEventListener('click', startWithoutCamera);
$('clear').addEventListener('click', clearGlass);
$('photo').addEventListener('click', savePhoto);
$('fullscreen').addEventListener('click', toggleFullscreen);
$('more').addEventListener('click', () => toggleSettings());
$('calibrate').addEventListener('click', recalibrate);
$('show-hands').addEventListener('change', (e) => showLandmarks('hands', e.target.checked));
$('show-face').addEventListener('change', (e) => showLandmarks('face', e.target.checked));

const breathe = $('breathe');
breathe.addEventListener('pointerdown', (e) => { if (e.button === 0) { try { breathe.setPointerCapture(e.pointerId); } catch { /* gone */ } setHeld(true); } });
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) breathe.addEventListener(type, () => setHeld(false));
breathe.addEventListener('contextmenu', (e) => e.preventDefault());
breathe.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setHeld(true); } });
breathe.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') setHeld(false); });

let controlsHidden = false;
const KEYS = {
  g: () => { refog(); learned('breath'); },
  r: clearGlass, s: savePhoto, c: recalibrate,
  '[': () => stepBrush(-4), ']': () => stepBrush(4),
  '-': () => stepIntensity(-5), '=': () => stepIntensity(5), '+': () => stepIntensity(5),
  1: () => showLandmarks('hands', !overlay.showHands), 2: () => showLandmarks('face', !overlay.showFace),
  h: () => { controlsHidden = !controlsHidden; if (controlsHidden) { toggleSettings(false); document.body.classList.add('idle'); } else wake(); },
  '?': () => { controlsHidden = false; wake(); toggleSettings(); },
  escape: () => toggleSettings(false),
};
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const key = e.key.toLowerCase();
  if (key === 'f') { if (!e.repeat) toggleFullscreen(); return; }
  if (state.mode === 'intro') return;
  if (key === 'b') { if (!e.repeat) setHeld(true); return; }
  const action = KEYS[key];
  if (!action || (e.repeat && !'[]-=+'.includes(key))) return;
  e.preventDefault();
  action();
});
addEventListener('keyup', (e) => { if (e.key.toLowerCase() === 'b') setHeld(false); });

// Controls fade while nobody is using them, so the mirror is just a mirror.
let idleTimer;
function wake() {
  clearTimeout(idleTimer);
  if (controlsHidden) return;
  document.body.classList.remove('idle');
  idleTimer = setTimeout(() => {
    const busy = state.mode === 'intro' || !$('settings').hidden || state.breatheHeld || $('controls').matches(':has(:focus-visible)');
    if (busy) wake(); else document.body.classList.add('idle');
  }, 4500);
}
for (const type of ['pointermove', 'pointerdown', 'keydown', 'focusin']) addEventListener(type, wake, { passive: true });

setInterval(() => {
  if ($('settings').hidden) return;
  if (tracker.ready) {
    const { ms, rate, delegate, thread, count } = tracker.stats;
    $('status-tracking').textContent = count ? `${rate.toFixed(0)} a second, ${ms.toFixed(0)} ms, ${delegate}${thread === 'main' ? ', main thread' : ''}` : 'Warming up';
  }
  if (tracker.faceReady && state.mode === 'mirror') {
    $('status-breath').textContent = !blow.seesFace ? 'No face' : blow.calibrating ? 'Learning your face' : blow.active ? 'Blowing' : 'Watching';
  }
}, 250);

// ---- go ------------------------------------------------------------------------

paintScene(scene, innerWidth, innerHeight);
setQuality(fixed ?? 0);
layout();
fog.fill();
const finishTitle = writeTitle(titleStrokes(innerWidth, innerHeight), dryStroke, calm);
requestAnimationFrame(loop);

if (params.has('debug')) window.fogMirror = { camera, view, fog, drips, tracker, hands, blow, overlay, state, quality };
