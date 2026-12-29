import test from 'node:test';
import assert from 'node:assert/strict';
import { Drips } from '../../js/drips.js';
import { Stroke } from '../../js/stroke.js';

/** Fog on a 1 px grid that gives up its water once. */
function glass({ foggy = true, still = false, amount = 0.5, seed = 7 } = {}) {
  const W = 600, H = 800, water = new Uint8Array(W * H).fill(foggy ? 1 : 0), cleared = [];
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const skim = (x, y, r) => {
    let sum = 0;
    for (let j = Math.max(0, Math.ceil(y - r)); j <= Math.min(H - 1, y + r); j++) {
      for (let i = Math.max(0, Math.ceil(x - r)); i <= Math.min(W - 1, x + r); i++) {
        if (Math.hypot(i - x, j - y) <= r) { sum += water[j * W + i]; water[j * W + i] = 0; }
      }
    }
    return sum;
  };
  const drips = new Drips({ skim, stamp: (x, y, r) => cleared.push({ x, y, r }), random, still });
  drips.resize(W, H); drips.setAmount(amount);
  return { drips, cleared };
}
function draw(drips, from, to, radius = 26) {
  const finger = drips.finger();
  const stroke = new Stroke(finger.wipe, finger.lift);
  stroke.begin(...from, radius);
  for (let i = 1; i <= 20; i++) stroke.move(from[0] + (to[0] - from[0]) * i / 20, from[1] + (to[1] - from[1]) * i / 20, radius);
  stroke.end(radius);
}
const run = (drips, seconds) => { for (let i = 0; i < seconds * 60; i++) drips.step(1000 / 60); };
const total = (drips) => drips.beads.reduce((sum, b) => sum + b.r ** 3, 0);

test('a line through fog leaves beads along its lower edge', () => {
  const { drips } = glass();
  draw(drips, [100, 200], [500, 200]);
  assert.ok(drips.beads.length >= 5, `${drips.beads.length} beads`);
  for (const b of drips.beads) assert.ok(b.y > 220 && b.y < 230, `bead at ${b.y}`);
});

test('clear glass gives no water, and neither does wiping the same place twice', () => {
  const dry = glass({ foggy: false });
  draw(dry.drips, [100, 200], [500, 200]);
  assert.equal(dry.drips.beads.length, 0);
  const { drips } = glass();
  draw(drips, [100, 200], [500, 200]);
  const once = total(drips);
  draw(drips, [100, 200], [500, 200]);
  assert.ok(total(drips) <= once * 1.05);
});

test('a downward line pushes its water to the bottom', () => {
  const { drips } = glass();
  draw(drips, [300, 100], [300, 400]);
  const lowest = Math.max(...drips.beads.map((b) => b.y));
  assert.ok(lowest > 415);
  assert.ok(Math.max(...drips.beads.map((b) => b.r)) > 4);
});

test('heavy beads run down and clear a trail, then everything settles', () => {
  const { drips, cleared } = glass();
  draw(drips, [100, 200], [500, 200]);
  run(drips, 6);
  assert.ok(cleared.length > 20, `${cleared.length} trail marks`);
  assert.ok(Math.max(...cleared.map((c) => c.y)) > 260);
  run(drips, 60);
  assert.ok(drips.beads.every((b) => b.speed === 0));
});

test('more water means more running; none means none', () => {
  const marks = (amount) => { const g = glass({ amount }); draw(g.drips, [100, 200], [500, 200]); run(g.drips, 10); return g.cleared.length; };
  assert.equal(marks(0), 0);
  assert.ok(marks(1) > marks(0.25));
});

test('reduced motion: beads form but stay where they are', () => {
  const { drips, cleared } = glass({ still: true, amount: 1 });
  draw(drips, [100, 200], [500, 200]);
  const at = drips.beads.map((b) => b.y);
  run(drips, 3);
  assert.deepEqual(drips.beads.map((b) => b.y), at);
  assert.equal(cleared.length, 0);
});

test('clearing the mirror dries the beads within the given time', () => {
  const { drips } = glass({ still: true });
  draw(drips, [100, 200], [500, 200]);
  drips.dry(450);
  run(drips, 0.5);
  assert.equal(drips.beads.length, 0);
});

test('the number of beads is limited', () => {
  const { drips } = glass({ still: true, amount: 1 });
  for (let y = 20; y < 780; y += 14) draw(drips, [10, y], [590, y], 6);
  assert.ok(drips.beads.length <= 240);
});

test('beads that touch merge and keep their water', () => {
  const wet = glass({ still: true, amount: 1 });
  draw(wet.drips, [100, 200], [500, 200]);
  const [a, b] = wet.drips.beads, before = a.r ** 3 + b.r ** 3;
  Object.assign(a, { x: 300, y: 300 }); Object.assign(b, { x: 300, y: 300 + (a.r + b.r) * 0.5 });
  wet.drips.beads = [a, b];
  wet.drips.feed(300, 300, 1, 0);
  assert.equal(wet.drips.beads.length, 1);
  assert.ok(Math.abs(total(wet.drips) - before) < 0.01);
});

test('two running drops that meet leave one drop, not none', () => {
  const { drips } = glass({ foggy: true, amount: 1 });
  draw(drips, [300, 100], [300, 160]);
  const [seed] = drips.beads;
  drips.beads = [{ ...seed, x: 300, y: 300, r: 7, speed: 120 }, { ...seed, x: 300, y: 306, r: 7, speed: 120 }];
  drips.step(16);
  assert.equal(drips.beads.filter((b) => b.r > 5).length, 1);
  assert.ok(drips.beads[0].r > 8.5);
});

test('a heavier drop runs faster', () => {
  const reach = (r) => {
    const { drips } = glass();
    draw(drips, [300, 40], [300, 60]);
    drips.beads = [{ ...drips.beads[0], x: 300, y: 100, r, speed: 0 }];
    run(drips, 0.6);
    return Math.max(...drips.beads.map((b) => b.y));
  };
  assert.ok(reach(9) > reach(6.5) + 20);
});

test('clearing the mirror also dries drops that are still running', () => {
  const { drips } = glass({ amount: 1 });
  draw(drips, [100, 200], [500, 200]);
  run(drips, 0.5);
  assert.ok(drips.beads.some((b) => b.speed));
  drips.dry(450);
  run(drips, 0.6);
  assert.equal(drips.beads.length, 0);
});
