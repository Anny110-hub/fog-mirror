// Guided recording of hand and mouth points. Uses the mirror's own camera and
// tracking, so examples look the way the mirror will see them.
import { Camera } from '../js/camera.js';
import { Tracker } from '../js/tracker.js';
import { View } from '../js/view.js';
import { Overlay } from '../js/overlay.js';
import { PREPARE, Recording, STEPS, cleanCode, newCode } from './session.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const speed = Math.max(1, Number(params.get('speed')) || 1); // for testing this page only

const camera = new Camera($('video'));
const view = new View();
const tracker = new Tracker({ delegate: params.get('delegate')?.toUpperCase() === 'CPU' ? 'CPU' : 'GPU' });
const overlay = new Overlay($('overlay'));
overlay.showHands = overlay.showFace = true;

let recording = null, index = 0, saved = true;
let phase = 'wait';     // wait | prepare | record | paused | missed
let elapsed = 0, last = performance.now(), frame = -1;
let hands = [], face = null, trackingError = '';

const stage = (name) => { document.body.dataset.stage = name; };
const step = () => STEPS[index];

// ---- setup -------------------------------------------------------------------

$('code').value = newCode();
const check = () => { $('begin').disabled = !$('agree').checked || !cleanCode($('code').value); };
$('agree').addEventListener('change', check);
$('code').addEventListener('input', check);
check();

function problem(text) { $('problem').hidden = !text; $('problem').textContent = text ?? ''; }

$('begin').addEventListener('click', async () => {
  $('begin').disabled = true;
  problem();
  try { await camera.start(); } catch (error) { problem(error.message); check(); return; }
  const { videoWidth, videoHeight } = $('video');
  view.setVideo(videoWidth, videoHeight);
  recording = new Recording({
    code: cleanCode($('code').value), light: $('light').value, glasses: $('glasses').checked,
    camera: { width: videoWidth, height: videoHeight }, recorded: new Date().toISOString(), ...(speed > 1 && { test: true }),
  });
  saved = false; index = 0; elapsed = 0; phase = 'wait'; trackingError = '';
  stage('run');
  layout();
  if (!tracker.ready && !tracker.loading) {
    tracker.loading = true;
    tracker.load().catch((error) => { trackingError = error.message; }).finally(() => { tracker.loading = false; });
  }
});

// ---- tracking ----------------------------------------------------------------

tracker.onresult = (result) => {
  hands = result.hands;
  if (phase === 'record') recording.addHands(result);
};
tracker.onface = (result) => {
  if (result.error) return;
  face = result.face?.points ?? null;
  if (phase === 'record') recording.addFace(result);
};
tracker.onerror = tracker.onfaceerror = (error) => { trackingError = error.message; };

camera.onended = () => { if (document.body.dataset.stage === 'run') end('The camera was disconnected.'); };

// ---- running through the steps -------------------------------------------------

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(now - last, 100);
  last = now;
  if (document.body.dataset.stage !== 'run') return;
  if (camera.active && camera.frame !== frame) { frame = camera.frame; tracker.submit($('video')); }
  advance(dt);
  show();
  const seen = { hands: step().group === 'hand' ? hands : [], face: step().group === 'face' ? face : null };
  overlay.render({ pointers: [], ...seen, mouth: null, view, brush: 0 });
}
requestAnimationFrame(loop);

function advance(dt) {
  if (phase === 'wait') {
    if (tracker.ready && tracker.faceReady) { phase = 'prepare'; elapsed = 0; }
    return;
  }
  if (phase !== 'prepare' && phase !== 'record') return;
  elapsed += (dt * speed) / 1000;
  if (phase === 'prepare' && elapsed >= PREPARE) {
    phase = 'record'; elapsed = 0;
    recording.begin(step(), performance.now());
  } else if (phase === 'record' && elapsed >= step().seconds) {
    elapsed = 0;
    if (recording.finish().good || speed > 1) next(); else phase = 'missed';
  }
}

function next() {
  if (index + 1 >= STEPS.length) return end();
  index++; elapsed = 0; phase = 'prepare';
}

const text = (id, value) => { if ($(id).textContent !== value) $(id).textContent = value; };
function show() {
  const current = step(), loading = phase === 'wait';
  document.body.dataset.phase = phase;
  text('count', loading ? 'Getting ready' : `Step ${index + 1} of ${STEPS.length}`);
  text('title', loading ? (trackingError ? 'Tracking could not start' : 'Loading the trackers') : current.title);
  text('detail', loading ? (trackingError || 'The first time can take up to half a minute.') : current.detail);
  const visible = current.group === 'face' ? face : hands.length === 1;
  const see = current.group === 'face' ? 'your face' : 'one hand';
  text('phase', {
    wait: '', paused: 'Paused',
    prepare: visible ? 'Get into position' : `Show ${see} to the camera`,
    record: 'Recording: keep going',
    missed: `The camera did not see ${see} well enough. Press Try again.`,
  }[phase]);
  const total = phase === 'record' ? current.seconds : PREPARE;
  $('bar').firstElementChild.style.transform = `scaleX(${phase === 'prepare' || phase === 'record' ? Math.min(1, elapsed / total) : 0})`;
  text('pause', phase === 'paused' ? 'Continue' : phase === 'missed' ? 'Try again' : 'Pause');
  $('pause').disabled = $('skip').disabled = loading;
  $('redo').disabled = loading || index === 0;
}

/** Any interruption starts the step over, so no take is half one pose, half another. */
function restart(to = 'prepare') { recording?.cancel(); elapsed = 0; phase = to; }

$('pause').addEventListener('click', () => restart(phase === 'paused' || phase === 'missed' ? 'prepare' : 'paused'));
$('redo').addEventListener('click', () => { index = Math.max(0, index - 1); restart(); });
$('skip').addEventListener('click', () => { recording.cancel(); next(); });
$('stop').addEventListener('click', () => end());
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (phase === 'record' || phase === 'prepare')) restart('paused');
});

// ---- finishing -----------------------------------------------------------------

function end(reason = '') {
  recording.cancel();
  camera.stop();
  hands = []; face = null; phase = 'wait';
  stage('finish');
  const { done } = recording;
  $('finish-title').textContent = done ? 'Thank you' : 'Nothing was recorded';
  $('finish-text').textContent = `${reason ? `${reason} ` : ''}${done} of ${STEPS.length} steps recorded.`;
  $('save').hidden = !done;
  const names = { blow: 'Blowing', notBlow: 'Not blowing', pinch: 'Pinching', notPinch: 'Not pinching' };
  $('totals').replaceChildren(...Object.entries(recording.summary()).flatMap(([key, count]) => {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = names[key]; dd.textContent = `${count} examples`;
    return [dt, dd];
  }));
  $('discard').textContent = done ? 'Discard' : 'Start again';
  $('finish-title').focus();
}

$('save').addEventListener('click', () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(recording)], { type: 'application/json' }));
  link.download = `fog-recording-${recording.details.code}-${recording.details.recorded.slice(0, 19).replace(/[-:]/g, '').replace('T', '-')}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  saved = true;
  $('finish-text').textContent = `Saved to your downloads as ${link.download}`;
  $('discard').textContent = 'Record someone else';
});

$('discard').addEventListener('click', () => {
  if (!saved && recording.done && !confirm('Discard this recording? It cannot be brought back.')) return;
  recording = null; saved = true;
  $('code').value = newCode();
  $('agree').checked = $('glasses').checked = false;
  check();
  stage('setup');
});

addEventListener('beforeunload', (e) => { if (!saved && recording?.done) e.preventDefault(); });
addEventListener('pagehide', () => camera.stop());

function layout() {
  view.setSize(innerWidth, innerHeight);
  overlay.resize(innerWidth, innerHeight, devicePixelRatio || 1);
}
addEventListener('resize', layout);
layout();

if (params.has('debug')) window.recorder = { tracker, camera, get recording() { return recording; } };
