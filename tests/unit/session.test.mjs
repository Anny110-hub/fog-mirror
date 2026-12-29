import test from 'node:test';
import assert from 'node:assert/strict';
import { FACE_POINTS, Recording, STEPS, cleanCode, newCode } from '../../training/session.js';

const points = (n) => Array.from({ length: n }, (_, i) => ({ x: i / 1000 + 0.1234567, y: 0.5, z: 0 }));
const faceAt = (time) => ({ time, face: { points: points(478), shapes: { mouthPucker: 0.1234567 } } });
const handAt = (time, n = 1) => ({ time, hands: Array.from({ length: n }, () => ({ points: points(21), side: 'Left' })) });
const by = (id) => STEPS.find((s) => s.id === id);

test('steps cover both answers for face and hand, with unique ids', () => {
  assert.equal(new Set(STEPS.map((s) => s.id)).size, STEPS.length);
  for (const [group, label] of [['face', 'blow'], ['face', 'none'], ['hand', 'pinch'], ['hand', 'none']]) {
    assert.ok(STEPS.filter((s) => s.group === group && s.label === label).length >= 4);
  }
  const minutes = STEPS.reduce((sum, s) => sum + s.seconds + 3, 0) / 60;
  assert.ok(minutes < 4, `${minutes} minutes`);
});

test('keeps only the chosen face points, never the full mesh', () => {
  const r = new Recording({ code: 'A' });
  r.begin(by('rest'), 1000);
  for (let i = 0; i < 10; i++) r.addFace(faceAt(1000 + i * 90));
  assert.ok(r.finish().good);
  const [saved] = JSON.parse(JSON.stringify(r)).steps;
  assert.equal(saved.samples[0].points.length, FACE_POINTS.length * 3);
  assert.equal(saved.samples[0].shapes.mouthPucker, 0.12346);
  assert.equal(saved.label, 'none');
});

test('ignores the other tracker, older pictures and two hands at once', () => {
  const r = new Recording({});
  r.begin(by('pinch-draw'), 1000);
  r.addFace(faceAt(1100)); r.addHands(handAt(900)); r.addHands(handAt(1100, 2)); r.addHands(handAt(1200));
  assert.equal(r.current.samples.length, 1);
  assert.equal(r.current.checked, 2);
});

test('a step that was mostly unseen is not kept', () => {
  const r = new Recording({});
  r.begin(by('blow-soft'), 0);
  for (let i = 0; i < 20; i++) r.addFace(i % 2 ? faceAt(i * 90) : { time: i * 90, face: null });
  assert.equal(r.finish().good, false);
  assert.equal(r.done, 0);
});

test('a redo replaces the earlier take', () => {
  const r = new Recording({});
  for (const n of [12, 9]) { r.begin(by('open'), 0); for (let i = 0; i < n; i++) r.addHands(handAt(i * 50)); r.finish(); }
  assert.equal(r.done, 1);
  assert.equal(r.summary().notPinch, 9);
});

test('codes are short and safe in a file name', () => {
  assert.match(newCode(), /^[A-Z0-9]{5}$/);
  assert.equal(cleanCode('../a b-1'), 'AB1');
});
