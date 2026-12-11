import test from 'node:test';
import assert from 'node:assert/strict';
import { timeline } from '../js/beat.js';
import { PROGS, getKey, realize } from '../js/theory.js';
const g1 = realize(PROGS[0], getKey(0, 'M'));
test('每分鐘 60 拍：預備 2 拍，四分 1 拍、二分 2 拍', () => {
  const t = timeline(g1, 0, 60);
  assert.deepEqual(t.windows.map(w => w.showAt), [2, 3, 4, 6, 7, 8, 10, 11, 12]);
  assert.equal(t.end, 14);
  assert.equal(t.windows[0].openAt, 1.75);
});
test('節拍聲：每拍一下，小節第一拍加重', () => {
  const { clicks } = timeline(g1, 0, 120);
  assert.equal(clicks.length, 14);
  assert.equal(clicks[1].at, 0.5);
  assert.deepEqual(clicks.slice(0, 6).map(c => +c.accent), [1, 0, 1, 0, 1, 0]);
});
test('從小節第二拍的和弦開始，加重拍仍對得上', () => {
  const t = timeline(g1, 1, 60);
  assert.deepEqual(t.windows.map(w => w.i), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(t.clicks.slice(0, 5).map(c => +c.accent), [1, 0, 0, 1, 0]);
});
