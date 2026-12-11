import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch } from './harness.mjs';
import { answer } from './music.mjs';
import { answersOn, marksOn, mastery, strike, turn, withPage } from './player.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser?.close());

async function beginExam(page) {
  await page.click('#tabs [data-view=exam]');
  await page.click('#xi [data-i=midi]');
  await page.click('#xgo');
  await question(page, 1);
}
// 等到第 n 題，讀出題目
async function question(page, n) {
  await page.until(`第 ${n} 題`, async () => new RegExp(`第 ${n} / 6 題`).test(await page.see(() => document.querySelector('#examBar').textContent)));
  await turn(page, 0);
  const [key, group] = await page.see(() => [document.querySelector('#keyBtn').textContent, document.querySelector('#progs .on').textContent.slice(0, 3)]);
  return { key, group, chords: answer(key, group) };
}
async function play(page, chords, wrongAt = -1) {
  for (const [i, chord] of chords.entries()) {
    await turn(page, i);
    await strike(page, i === wrongAt ? chord.map((n, k) => (k === 2 ? n + 1 : n)) : chord);
  }
}

test('通過、沒過、放棄、提早結束：成績與熟練度一致', () => withPage(browser, {}, async page => {
  await beginExam(page);
  const q1 = await question(page, 1);
  await play(page, q1.chords);
  const q2 = await question(page, 2);
  await play(page, q2.chords, 1);
  const q3 = await question(page, 3);
  await page.click('#quitQ');
  const q4 = await question(page, 4);
  await page.click('#quitX');

  assert.equal(new Set([q1, q2, q3, q4].map(q => q.key)).size, 4, '同一場的調不重複');
  const result = await page.see(() => document.querySelector('#panel').innerText);
  assert.match(result, /^1 \/ 3 題通過/);
  assert.ok(!result.includes(q4.key), '沒作答的題不計');
  const rows = result.split('\n');
  for (const [q, marks] of [[q1, '✓'.repeat(q1.chords.length)], [q2, '✓✗' + '✓'.repeat(q2.chords.length - 2)], [q3, '✗'.repeat(q3.chords.length)]]) {
    assert.equal(rows[rows.indexOf(q.key) + 1].replace(/[^✓✗]/g, ''), marks, q.key);
  }
  assert.equal(await mastery(page, `${q1.key} ${q1.group}`), '考過');
  assert.equal(await mastery(page, `${q2.key} ${q2.group}`), '沒過');
  assert.equal(await mastery(page, `${q3.key} ${q3.group}`), '沒過');
  assert.equal(await mastery(page, `${q4.key} ${q4.group}`), '還沒練');
}));

test('考試中看不到提示，也不能換題換調', () => withPage(browser, {}, async page => {
  await beginExam(page);
  const { key, chords } = await question(page, 1);
  const seen = () => page.see(() => ({
    notes: document.querySelectorAll('#score .vf-stavenote').length, roman: document.querySelectorAll('#score .rom').length,
    degree: document.querySelectorAll('#score .deg').length, names: [...document.querySelectorAll('.k')].some(k => k.textContent),
    keyLocked: document.querySelector('#keyBtn').disabled, groupLocked: [...document.querySelectorAll('#progs button')].every(b => b.disabled),
    switches: ['#viewbar', '#parBtn', '#altBtn', '#playGrp'].filter(s => document.querySelector(s).getClientRects().length),
  }));
  const hidden = { notes: 0, roman: 0, degree: 0, names: false, keyLocked: true, groupLocked: true, switches: [] };
  assert.deepEqual(await seen(), hidden);
  assert.deepEqual(await answersOn(page), []);
  await page.press(chords[0].map((n, k) => (k === 2 ? n + 1 : n)));
  await page.untilMessage(/已記錄/);                     // 彈錯也不說
  assert.deepEqual(await marksOn(page, chords[0]), ['', '', '', '']);
  await turn(page, 1);
  assert.deepEqual(await seen(), hidden);
  assert.equal(await page.see(() => document.querySelector('#keyBtn').textContent), key);
}));
