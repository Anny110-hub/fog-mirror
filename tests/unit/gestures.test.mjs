import test from 'node:test';
import assert from 'node:assert/strict';
import { HandTracker, OneEuro, PINCH, indexReach, pinchRatio } from '../../js/gestures.js';
import { Stroke } from '../../js/stroke.js';
import { View } from '../../js/view.js';

// A schematic hand, 0.2 tall, with a chosen thumb-to-index gap (fraction of palm).
function hand(gap, { x = 0.5, y = 0.5, fist = false } = {}) {
  const p = Array.from({ length: 21 }, () => ({ x, y, z: 0 }));
  p[0] = { x, y: y + 0.2, z: 0 }; p[9] = { x, y, z: 0 };
  p[5] = { x: x - 0.03, y, z: 0 }; p[17] = { x: x + 0.05, y: y + 0.02, z: 0 };
  p[6] = { x: x - 0.03, y: y - 0.06, z: 0 };
  p[8] = { x: x - 0.04, y: fist ? y + 0.05 : y - 0.1, z: 0 };
  p[4] = { x: p[8].x - gap * 0.2, y: p[8].y, z: 0 };
  return { points: p };
}
const context = (time) => ({ time, aspect: 1, toScreen: (p) => ({ x: p.x * 1000, y: p.y * 1000 }) });
const run = (tracker, gaps, options) => gaps.map((g, i) => tracker.update(g === null ? [] : [hand(g, options)], context(1000 + i * 33))[0]?.phase);

test('ratio is the gap relative to the palm', () => {
  assert.ok(Math.abs(pinchRatio(hand(0.5).points, 1) - 0.5) < 0.01);
});

test('pinch starts after two close readings and ends after two open ones', () => {
  assert.deepEqual(run(new HandTracker(), [1, 0.1, 0.1, 0.1, 0.9, 0.9, 0.9]),
    ['hover', 'hover', 'start', 'move', 'move', 'end', 'hover']);
});

test('hysteresis: wobbling between the two thresholds never flickers', () => {
  const between = (PINCH.close + PINCH.open) / 2;
  const phases = run(new HandTracker(), [0.1, 0.1, between, 0.35, between, 0.42, 0.33, between]);
  assert.deepEqual(phases.slice(1), ['start', ...Array(6).fill('move')]);
  assert.ok(run(new HandTracker(), [between, 0.35, between, 0.42]).every((p) => p === 'hover'));
});

test('one bad reading does not start or stop a stroke', () => {
  assert.ok(!run(new HandTracker(), [1, 0.1, 1, 0.1, 1]).includes('start'));
  assert.ok(!run(new HandTracker(), [0.1, 0.1, 0.9, 0.1, 0.9, 0.1]).includes('end'));
});

test('a fist is not a pinch', () => {
  assert.ok(indexReach(hand(0.1, { fist: true }).points, 1) < 0.92);
  assert.ok(run(new HandTracker(), [0.1, 0.1, 0.1, 0.1], { fist: true }).every((p) => p === 'hover'));
});

test('stroke survives a short dropout and ends after a long one', () => {
  const t = new HandTracker();
  assert.ok(!run(t, [0.1, 0.1, null, null, 0.1]).includes('end'));
  assert.equal(t.tracks[0].pinching, true);
  assert.equal(t.update([], context(2000))[0].phase, 'end');
  assert.equal(t.tracks.length, 0);
});

test('two hands keep their identity when the result order swaps', () => {
  const t = new HandTracker();
  const a = hand(0.1, { x: 0.2 }), b = hand(0.9, { x: 0.8 });
  t.update([a, b], context(0));
  const first = t.update([a, b], context(33));
  const second = t.update([b, a], context(66));
  assert.equal(first[0].id, second[1].id);
  assert.equal(second[1].phase, 'move');
  assert.equal(second[0].phase, 'hover');
});

test('One Euro filter calms jitter yet keeps up with movement', () => {
  const f = new OneEuro();
  const still = Array.from({ length: 60 }, (_, i) => f.filter(100 + (i % 2 ? 2 : -2), i * 33)).slice(30);
  assert.ok(Math.max(...still) - Math.min(...still) < 2);
  const g = new OneEuro();
  let out; for (let i = 0; i < 30; i++) out = g.filter(i * 30, i * 33);
  assert.ok(870 - out < 45, `lag ${870 - out}px`);
});

test('stroke stamps are evenly spaced however sparse the samples', () => {
  const stamps = [];
  const s = new Stroke((x, y) => stamps.push([x, y]));
  s.begin(0, 0, 20); s.move(120, 40, 20); s.move(200, 200, 20); s.move(420, 180, 20); s.end(20);
  const gaps = stamps.slice(1).map(([x, y], i) => Math.hypot(x - stamps[i][0], y - stamps[i][1]));
  assert.ok(Math.max(...gaps) < 3.2, `gap ${Math.max(...gaps)}`);
  assert.ok(Math.hypot(stamps.at(-1)[0] - 420, stamps.at(-1)[1] - 180) < 4);
});

test('view mirrors and follows object-fit: cover', () => {
  const v = new View(); v.setSize(1000, 1000); v.setVideo(1600, 900);
  assert.deepEqual(v.toScreen({ x: 0.5, y: 0.5 }), { x: 500, y: 500 });
  assert.ok(v.toScreen({ x: 0.4, y: 0.5 }).x > 500);
  assert.ok(v.toScreen({ x: 0, y: 0 }).x > 1000);
});
