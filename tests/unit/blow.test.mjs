import test from 'node:test';
import assert from 'node:assert/strict';
import { BlowDetector, readMouth } from '../../js/blow.js';

const REST = { width: 0.58, pucker: 0.02, jaw: 0.03, smile: 0.02 };
const PURSED = { ...REST, width: 0.37, pucker: 0.6 };
const HAAA = { ...REST, width: 0.54, jaw: 0.55 };

function watcher() {
  const detector = new BlowDetector();
  let time = 1000;
  const show = (mouth, ms, every = 90) => {
    let ever = false;
    for (const end = time + ms; time < end; time += every) {
      detector.update(typeof mouth === 'function' ? mouth(time) : mouth, time);
      for (let i = 0; i < 5; i++) detector.step(every / 5);
      ever ||= detector.active;
    }
    return ever;
  };
  return { detector, show };
}

test('learns the resting face, then stays quiet', () => {
  const { detector, show } = watcher();
  show(REST, 600);
  assert.ok(detector.calibrating);
  show(REST, 900);
  assert.ok(!detector.calibrating);
  assert.equal(show(REST, 5000), false);
  assert.equal(detector.strength, 0);
});

test('pursed lips count as a blow and stop when relaxed', () => {
  const { detector, show } = watcher();
  show(REST, 1500);
  show(PURSED, 500);
  assert.ok(detector.active && detector.strength > 0.5);
  show(REST, 200);
  assert.ok(!detector.active);
  show(REST, 1200);
  assert.equal(detector.strength, 0);
});

test('an open "haaa" counts too', () => {
  const { detector, show } = watcher();
  show(REST, 1500);
  show(HAAA, 800);
  assert.ok(detector.active);
});

test('talking and laughing do not count', () => {
  const { show } = watcher();
  show(REST, 1500);
  assert.equal(show((t) => ({ ...REST, jaw: 0.03 + 0.4 * Math.max(0, Math.sin(t / 75)), pucker: 0.02 + 0.2 * Math.max(0, Math.sin(t / 130)) }), 5000), false);
  assert.equal(show({ width: 0.72, pucker: 0, jaw: 0.6, smile: 0.7 }, 2000), false);
});

test('higher sensitivity accepts a weaker shape', () => {
  const weak = { ...REST, width: 0.49, pucker: 0.24 };
  const seen = (sensitivity) => { const { detector, show } = watcher(); detector.sensitivity = sensitivity; show(REST, 1500); return show(weak, 800); };
  assert.equal(seen(0.2), false);
  assert.equal(seen(0.9), true);
});

test('a missed frame does not break a blow, but losing the face ends it', () => {
  const { detector, show } = watcher();
  show(REST, 1500); show(PURSED, 500);
  show(null, 180);
  assert.ok(detector.active);
  show(null, 500);
  assert.ok(!detector.active);
  show(null, 2600);
  assert.ok(detector.calibrating && !detector.seesFace);
});

test('a face that stays pursed is taken as its resting face', () => {
  const { detector, show } = watcher();
  show(REST, 1500); show(PURSED, 14500);
  assert.ok(!detector.active);
});

test('mouth width does not depend on distance from the camera', () => {
  const face = (k) => { const p = []; p[61] = { x: 0.5 - 0.05 * k, y: 0.6 }; p[291] = { x: 0.5 + 0.05 * k, y: 0.6 }; p[33] = { x: 0.5 - 0.09 * k, y: 0.4 }; p[263] = { x: 0.5 + 0.09 * k, y: 0.4 }; return p; };
  const near = readMouth(face(1), { mouthPucker: 0.3 }, 16 / 9), far = readMouth(face(0.4), {}, 16 / 9);
  assert.ok(Math.abs(near.width - far.width) < 1e-9);
  assert.equal(near.pucker, 0.3);
});
