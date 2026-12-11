import test from 'node:test';
import assert from 'node:assert/strict';
import { PAIRS, PROGS, GROUPS, getKey, realize, accidentals, keySigAlters, noteName } from '../js/theory.js';
const SECS = GROUPS.flatMap(g => g.progs);
const all = [];
for (let p = 0; p < 12; p++) for (const m of ['M', 'm']) for (const alt of [false, true]) all.push(getKey(p, m, alt));
const names = (id, key) => realize(SECS.find(p => p.id === id), key).map(c => c.notes.map(n => noteName(n) + n.oct).join(' '));

test('24 個不同的調', () => assert.equal(new Set(all.map(k => ((k.shift + 12) % 12) + k.mode)).size, 24));
test('C 大調與 c 小調', () => {
  assert.deepEqual(names('g3a', getKey(0, 'M')), ['C3 C5 E5 G5', 'F3 A4 C5 F5', 'G3 G4 C5 E5', 'G2 F4 B4 D5', 'C3 E4 G4 C5']);
  assert.deepEqual(names('g3b', getKey(0, 'm')), ['C3 G4 C5 E♭5', 'F3 F4 A♭4 D5', 'G3 E♭4 G4 C5', 'G2 D4 G4 B4', 'C3 E♭4 G4 C5']);
});
test('g♯ 小調 V7 用重升', () => assert.equal(names('g1a', getKey(8, 'm'))[1], 'D♯3 C♯4 D♯4 F𝄪4'));
test('A♭ 大調往下移', () => assert.equal(names('g1a', getKey(8, 'M'))[0], 'A♭2 C4 E♭4 A♭4'));
test('所有調：音高等於 C 調平移、升降不超過重升降、等音寫法音高相同', () => {
  for (const k of all) for (const p of PROGS) realize(p, k).forEach((ch, i) => {
    const base = realize(p, getKey(0, k.mode))[i];
    assert.deepEqual(ch.midis, base.midis.map(m => m + k.shift));
    for (const n of ch.notes) assert.ok(Math.abs(n.alter) <= 2, k.label);
    for (let j = 1; j < 4; j++) assert.ok(ch.midis[j] > ch.midis[j - 1]);
  });
});
test('大調寫調號時不需要任何臨時記號；小調只有導音', () => {
  for (const k of all.filter(k => k.vexKey)) for (const p of PROGS) {
    const ch = realize(p, k), acc = accidentals(ch, k, true);
    ch.forEach((c, i) => c.notes.forEach((n, j) => assert.equal(!!acc[i][j], !k.isMajor && n.degree === 7, `${k.label} ${p.id}`)));
  }
});
test('調號音級正確', () => {
  for (const k of all) assert.equal(keySigAlters(k.fifths)[k.step], k.alter, k.label);
});
test('臨時記號模式：所有升降音都標，c 小調 B 標還原', () => {
  const k = getKey(0, 'm'), ch = realize(SECS[0], k);
  assert.deepEqual(accidentals(ch, k, false), [[null, 'b', null, null], [null, null, null, 'n'], [null, 'b', null, null]]);
});
test('每組拍數為 2/4 整數小節', () => SECS.forEach(p => assert.equal(p.chords.reduce((s, c) => s + c.d, 0) % 2, 0)));
test('調名顯示', () => { assert.equal(getKey(4, 'm').label, 'b♭ 小調'); assert.equal(getKey(4, 'M').label, 'B♭ 大調'); assert.equal(getKey(8, 'm').label, 'g♯ 小調'); });
test('三大組各是 6 小節的連續譜', () => {
  assert.deepEqual(PROGS.map(p => p.chords.reduce((s, c) => s + c.d, 0) / 2), [6, 6, 6]);
  assert.deepEqual(PROGS.map(p => p.chords.filter(c => c.start).map(c => c.sec).join('')), ['abc', '(1)(2)(3)', '(1)(2)']);
});
