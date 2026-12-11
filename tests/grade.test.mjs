import test from 'node:test';
import assert from 'node:assert/strict';
import { wrongNotes, closest, levelOf, upgrade } from '../js/grade.js';
import { judgeExact } from '../js/midi.js';
const C = [48, 64, 67, 72], wrong = notes => wrongNotes(judgeExact(notes, C));

test('錯音：彈錯一個位置、漏一個、多一個都算 1 顆', () => {
  assert.equal(wrong(C), 0);
  assert.equal(wrong([48, 63, 67, 72]), 1);
  assert.equal(wrong([48, 64, 72]), 1);
  assert.equal(wrong([48, 64, 67, 70, 72]), 1);
  assert.equal(wrong([48, 63, 68, 72]), 2);
  assert.equal(wrong([50, 65, 69, 74]), 4);
});
test('等級：0 顆、1–2 顆、3 顆以上', () => {
  assert.deepEqual([0, 1, 2, 3, 20].map(n => levelOf({ n })), ['top', 'good', 'good', 'more', 'more']);
  assert.equal(levelOf(undefined), 'none');
  assert.equal(levelOf({}), 'old');
});
test('舊紀錄：只有「考過」換成非常熟練', () => {
  assert.deepEqual(upgrade({ p: 1, e: 'pass' }), { p: {}, e: { n: 0 } });
  assert.deepEqual(upgrade({ e: 'fail' }), { e: {} });
  assert.deepEqual(upgrade({ p: { n: 2, mic: true } }), { p: { n: 2, mic: true } });
});
test('真琴兩個八度都試：取聽起來對的；真的沒聽清楚才算沒聽清楚', () => {
  const ok = { verdict: 'ok' }, bad = { verdict: 'wrong', missing: [48], extra: [] }, none = { verdict: 'unclear', missing: [], extra: [], matched: 0 }, hazy = { ...none, matched: 4 };
  assert.equal(closest([bad, ok]), ok);
  assert.equal(closest([none, bad]), bad);
  assert.equal(closest([hazy, bad]), hazy);
  assert.equal(closest([none]), none);
});
