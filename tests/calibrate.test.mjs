import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSet, summarize, rows, report } from '../js/calibrate-set.js';
const set = buildSet(), of = c => set.filter(q => q.cat === c);

test('八種彈法各有 5 題以上，分散排列，提早結束也每種都有', () => {
  const cats = [...new Set(set.map(q => q.cat))];
  assert.deepEqual(cats.sort(), ['bass', 'inversion', 'low', 'missing', 'mode', 'right', 'semi', 'top']);
  for (const c of cats) assert.ok(of(c).length >= 5, c);
  assert.equal(new Set(set.slice(0, 9).map(q => q.cat)).size, 8);
});
test('要彈的音和彈法相符', () => {
  for (const q of set) {
    assert.equal(new Set(q.play).size, q.play.length);
    assert.deepEqual(q.play, [...q.play].sort((a, b) => a - b), '由低到高');
    const changed = q.play.filter(m => !q.expected.includes(m)), pcs = a => a.map(m => m % 12);
    const label = JSON.stringify(q);
    if (['right', 'low'].includes(q.cat)) assert.deepEqual(q.play, q.expected);
    if (['semi', 'mode'].includes(q.cat)) { assert.equal(changed.length, 1, label); assert.equal(q.play[0], q.expected[0], label); }
    if (q.cat === 'bass') assert.equal(Math.abs(q.play[0] - q.expected[0]), 1, label);
    if (q.cat === 'inversion') { assert.notEqual(q.play[0] % 12, q.expected[0] % 12, label); assert.ok(pcs(q.expected).includes(q.play[0] % 12), label); }
    if (q.cat === 'top') assert.notEqual(q.play.at(-1) % 12, q.expected.at(-1) % 12, label);
    if (q.cat === 'missing') { assert.equal(q.play.length, 3); assert.equal(changed.length, 0); }
    assert.ok(q.play[0] >= 31 && q.play.at(-1) <= 91, label);
  }
});
test('涵蓋高低不同的調，包含考試最低的音 G1', () => {
  assert.equal(Math.min(...set.flatMap(q => q.play)), 31);
  assert.ok(Math.max(...of('right').map(q => q.expected.at(-1))) >= 76);
  assert.ok(of('low').every(q => q.play[0] <= 33));
});
test('統計與複製的文字', () => {
  const got = [{ cat: 'right', verdict: 'ok' }, { cat: 'right', verdict: 'ok' }, { cat: 'right', verdict: 'unclear' }, { cat: 'missing', verdict: 'wrong' }];
  assert.deepEqual(summarize(got).map(s => [s.id, s.n, s.ok, s.wrong, s.unclear]), [['right', 3, 2, 0, 1], ['missing', 1, 0, 1, 0]]);
  assert.deepEqual(rows(got)[0], ['全對', '判對', 3, '67%（2）', '0%（0）', '33%（1）']);
  assert.match(report(got), /漏一個音\t判錯\t1\t0%（0）\t100%（1）/);
});
