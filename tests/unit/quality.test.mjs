import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, Quality } from '../../js/quality.js';

const last = LEVELS.length - 1;

test('a fast laptop keeps the best picture', () => {
  const q = new Quality();
  for (let i = 0; i < 50; i++) q.report(16, 30);
  assert.equal(q.level, 0);
});

test('slow hands lower the picture even when the page itself is smooth', () => {
  const q = new Quality();
  assert.equal(q.report(7, 120), true);
  assert.equal(q.level, 1);
  q.report(7, 60);
  assert.equal(q.level, 1);
});

test('a laptop that gets faster at the lowest level stays there', () => {
  const q = new Quality();
  for (const ms of [90, 75, 60, 45, 45]) q.report(ms);
  assert.equal(q.level, last);
});

test('a browser held at 30 frames a second does not lose its picture for nothing', () => {
  const q = new Quality();
  for (let i = 0; i < 20; i++) q.report(33.3);
  assert.equal(q.level, 1);
});

test('after one hiccup the picture recovers, but it does not keep switching', () => {
  const q = new Quality();
  q.report(60);
  for (let i = 0; i < 10; i++) q.report(8);
  assert.equal(q.level, 0);
  q.report(60);
  for (let i = 0; i < 40; i++) q.report(8);
  assert.equal(q.level, 1);
});
