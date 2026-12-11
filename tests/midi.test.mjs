import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, judgeExact, Collector } from '../js/midi.js';
const C = [48, 64, 67, 72], G = [55, 65, 67, 71];
function rig(t, exp = C) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const r = { out: [], exp, ok: true, tick: ms => { for (let i = 0; i < ms; i += 10) t.mock.timers.tick(10); } };
  r.c = new Collector({ expected: () => r.exp, ready: () => r.ok, onChord: n => r.out.push(judgeExact(n, r.exp).verdict) });
  r.on = ns => ns.forEach(n => r.c.noteOn(n)); r.off = ns => ns.forEach(n => r.c.noteOff(n));
  return r;
}
test('解析：按下、放開、力度 0、踏板', () => {
  assert.deepEqual(parse([0x93, 60, 80]), { on: true, note: 60 });
  assert.equal(parse([0x90, 60, 0]).on, false); assert.equal(parse([0x80, 60, 64]).on, false);
  assert.equal(parse([0xb0, 64, 127]), null); assert.equal(parse([0xfe]), null);
});
test('嚴格判定：八度錯、低音錯、高音錯', () => {
  assert.equal(judgeExact([72, 48, 67, 64], C).verdict, 'ok');
  const o = judgeExact([36, 64, 67, 72], C); assert.ok(o.verdict === 'wrong' && o.octaveOnly && !o.bassWrong);
  assert.ok(judgeExact([52, 64, 67, 72], C).bassWrong); assert.ok(judgeExact([48, 64, 67, 71], C).sopWrong);
});
test('彈對只算一次，放開不重複', t => { const r = rig(t); r.on(C); r.tick(100); r.off(C); r.tick(1000); assert.deepEqual(r.out, ['ok']); });
test('兩手前後差 70 毫秒仍算對', t => { const r = rig(t); r.on([48]); r.tick(70); r.on([64, 67, 72]); r.tick(400); assert.deepEqual(r.out, ['ok']); });
test('慢慢補齊也算對', t => { const r = rig(t); for (const n of C) { r.on([n]); r.tick(800); } assert.deepEqual(r.out, ['ok']); });
test('短促彈奏', t => { const r = rig(t); r.on(C); r.tick(40); r.off(C); r.tick(50); assert.deepEqual(r.out, ['ok']); });
test('錯一個音只判一次錯', t => { const r = rig(t); r.on([48, 63, 67, 72]); r.tick(1000); r.off([48, 63, 67, 72]); r.tick(500); assert.deepEqual(r.out, ['wrong']); });
test('按著改正錯音', t => { const r = rig(t); r.on([48, 63, 67, 72]); r.tick(400); r.off([63]); r.on([64]); r.tick(400); assert.deepEqual(r.out, ['wrong', 'ok']); });
test('漏音在放開時判錯；單音不算', t => { const r = rig(t); r.on([48, 64, 72]); r.tick(900); assert.deepEqual(r.out, []); r.off([48, 64, 72]); r.tick(10); r.on([60]); r.off([60]); r.tick(500); assert.deepEqual(r.out, ['wrong']); });
test('連奏：共同音 G 一直按著', t => { const r = rig(t); r.on(C); r.tick(100); r.exp = G; r.off([48, 64, 72]); r.on([55, 65, 71]); r.tick(400); assert.deepEqual(r.out, ['ok', 'ok']); });
test('連奏：前一個和弦晚 60 毫秒放開', t => { const r = rig(t); r.on(C); r.tick(100); r.exp = G; r.on([55, 65, 71]); r.tick(60); r.off([48, 64, 72]); r.tick(400); assert.deepEqual(r.out, ['ok', 'ok']); });
test('換和弦的空檔先彈，不會漏掉', t => { const r = rig(t); r.ok = false; r.on(C); r.tick(100); r.off(C); r.tick(100); r.ok = true; r.tick(100); assert.deepEqual(r.out, ['ok']); });
