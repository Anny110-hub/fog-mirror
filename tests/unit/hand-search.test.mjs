import test from 'node:test';
import assert from 'node:assert/strict';
import { HandSearch } from '../../js/hand-search.js';

function setup() {
  const s = { visible: 1, one: 0, two: 0 };
  const hands = (n) => Array.from({ length: n }, () => ({}));
  const search = new HandSearch(() => { s.one++; return hands(Math.min(1, s.visible)); }, () => { s.two++; return hands(s.visible); });
  let time = 0;
  s.run = (frames, drawing) => { let last; for (let i = 0; i < frames; i++) last = search.detect(null, time += 45, drawing); return last; };
  return s;
}

test('one hand rarely runs the slower two-hand model, and less while drawing', () => {
  const s = setup(); s.run(200);
  assert.ok(s.two >= 5 && s.two <= 12, `${s.two}`);
  const d = setup(); d.run(200, true);
  assert.ok(d.two <= 4, `${d.two}`);
});

test('no hand never runs the two-hand model', () => {
  const s = setup(); s.visible = 0; s.run(100);
  assert.equal(s.two, 0);
});

test('a second hand is found within about a second and kept', () => {
  const s = setup(); s.run(10); s.visible = 2;
  assert.equal(s.run(22).length, 2);
  const before = s.one;
  s.run(50);
  assert.equal(s.one, before);
});

test('goes back to the quick model when the second hand leaves', () => {
  const s = setup(); s.visible = 2; s.run(5); s.visible = 1; s.run(4);
  const before = s.two;
  assert.equal(s.run(10).length, 1);
  assert.equal(s.two, before);
});
