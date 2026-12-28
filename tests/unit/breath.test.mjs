import test from 'node:test';
import assert from 'node:assert/strict';
import { BreathDetector } from '../../js/breath.js';
import { Plume } from '../../js/plume.js';

const RATE = 48000, STEP = 800; // 60 calls per second
let seed = 7;
const uniform = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const gauss = () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());

const room = (gain = 0.0012) => () => gauss() * gain;
function blow(gain = 1) {
  let a = 0, b = 0;
  return () => { const w = gauss(); a += 0.08 * (w - a); b += 0.004 * (w - b); return gain * (a * 0.35 + b * 1.2 + w * 0.02) + gauss() * 0.0012; };
}
// A quiet breath heard from arm's length: mostly mid-band hiss, no wind rumble.
function distantBlow() {
  let a = 0, b = 0;
  return () => { const w = gauss(); a += 0.3 * (w - a); b += 0.02 * (a - b); return (a - b * 0.6) * 0.02 + gauss() * 0.0012; };
}
function voice(f0) {
  let phase = 0;
  return (i) => {
    phase += (2 * Math.PI * (f0 + 20 * Math.sin((2 * Math.PI * 0.8 * i) / RATE))) / RATE;
    let v = 0; for (let k = 1; k < 14; k++) v += Math.sin(phase * k) / k;
    return v * 0.06 * (0.6 + 0.4 * Math.sin((2 * Math.PI * 3 * i) / RATE)) + gauss() * 0.003;
  };
}
function hiss() { let last = 0; return () => { const w = gauss(), v = w - last; last = w; return v * 0.05; }; }
const click = () => (i) => (i % 24000 < 500 ? gauss() * 0.4 : gauss() * 0.0012);

function rig(options) {
  const d = new BreathDetector(RATE, options);
  const buffer = new Float32Array(BreathDetector.size);
  let clock = 0;
  return {
    d,
    play(source, seconds) {
      const seen = { active: 0, ticks: 0, peak: 0, first: null, pitch: 0 };
      for (let t = 0; t < seconds * 60; t++) {
        buffer.copyWithin(0, STEP);
        for (let i = 0; i < STEP; i++) buffer[buffer.length - STEP + i] = source(clock++);
        d.process(buffer, 1000 / 60);
        seen.ticks++;
        if (d.active) { seen.active++; seen.first ??= t / 60; }
        seen.peak = Math.max(seen.peak, d.strength); seen.pitch = Math.max(seen.pitch, d.pitch);
      }
      seen.share = seen.active / seen.ticks;
      return seen;
    },
  };
}
const ready = () => { const r = rig(); r.play(room(), 2.2); return r; };

test('calibrates, then stays quiet in a quiet room', () => {
  const r = rig();
  r.play(room(), 1);
  assert.equal(r.d.calibrating, true);
  r.play(room(), 1);
  assert.equal(r.d.calibrating, false);
  assert.equal(r.play(room(), 8).active, 0);
});

test('detects a breath quickly and lets go afterwards', () => {
  const r = ready();
  const during = r.play(blow(), 2);
  assert.ok(during.first < 0.35, `first at ${during.first}`);
  assert.ok(during.share > 0.8, `share ${during.share}`);
  assert.ok(during.peak > 0.6);
  r.play(room(), 0.7);
  assert.equal(r.d.active, false);
  assert.equal(r.play(room(), 2).active, 0);
});

test('detects a soft breath from a distance, weaker than a close one', () => {
  const near = ready().play(blow(), 2), far = ready().play(distantBlow(), 2);
  assert.ok(far.share > 0.7, `share ${far.share}`);
  assert.ok(far.peak < near.peak);
});

for (const f0 of [110, 160, 230]) {
  test(`ignores a voice at ${f0} Hz`, () => {
    const seen = ready().play(voice(f0), 4);
    assert.ok(seen.share < 0.03, `share ${seen.share}`);
  });
}

test('ignores speech-like alternation of voicing and breathy consonants', () => {
  const r = ready(), v = voice(140), f = distantBlow();
  const speech = (i) => ((i / RATE) % 0.45 < 0.3 ? v(i) : f(i));
  assert.ok(r.play(speech, 5).share < 0.03);
});

test('ignores hiss and key clicks', () => {
  assert.equal(ready().play(hiss(), 2).active, 0);
  assert.equal(ready().play(click(), 4).active, 0);
});

test('works over a steady fan present during calibration', () => {
  const r = rig();
  const fan = () => gauss() * 0.01;
  r.play(fan, 3);
  assert.equal(r.play(fan, 5).active, 0);
  const b = blow(1.5);
  assert.ok(r.play((i) => fan() + b(i), 2).share > 0.7);
});

test('learns a loud constant noise that starts later', () => {
  const r = ready(), noise = blow(0.6);
  r.play(noise, 14);
  assert.equal(r.play(noise, 4).active, 0);
});

test('higher sensitivity lowers the threshold', () => {
  const d = new BreathDetector(RATE);
  const before = d.threshold; d.sensitivity = 1;
  assert.ok(d.threshold < before);
});

test('a plume grows gradually, holds its limit and restarts small', () => {
  const radii = [];
  const p = new Plume((x, y, r) => radii.push(r));
  for (let i = 0; i < 180; i++) p.step(16.7, 0.8, 100, 100, 60, 400);
  assert.ok(radii[0] < 55);
  assert.ok(radii.every((r, i) => !i || r >= radii[i - 1]));
  assert.ok(radii[60] < radii[179] * 0.75, 'still growing after a second');
  assert.ok(radii[179] <= 390);
  for (let i = 0; i < 40; i++) p.step(16.7, 0, 100, 100, 60, 400);
  p.step(16.7, 0.8, 100, 100, 60, 400);
  assert.ok(radii.at(-1) < 55);
});
