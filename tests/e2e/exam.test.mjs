import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch } from './harness.mjs';
import { answer } from './music.mjs';
import { answersOn, chooseKey, degrees, drawing, marksOn, mastery, otherWay, romans, strike, turn, withPage } from './player.mjs';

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
const semitone = chord => chord.map((n, k) => (k === 2 ? n + 1 : n));
// wrong：{ 第幾個和弦: [先彈錯的幾次] }。彈錯不會前進，要再彈對
async function play(page, chords, wrong = {}) {
  for (const [i, chord] of chords.entries()) {
    await turn(page, i);
    for (const w of wrong[i] || []) { await strike(page, w); await page.untilMessage(/有錯誤/); }
    await strike(page, chord);
  }
}

test('成績分三級，熟練度一致；放棄算再加強，提早結束那題不記', () => withPage(browser, {}, async page => {
  await beginExam(page);
  const q1 = await question(page, 1);
  await play(page, q1.chords);
  const q2 = await question(page, 2);
  await play(page, q2.chords, { 1: [semitone(q2.chords[1])] });
  const q3 = await question(page, 3);
  await page.click('#quitQ');
  const q4 = await question(page, 4);
  await page.click('#quitX');

  assert.equal(new Set([q1, q2, q3, q4].map(q => q.key)).size, 4, '同一場的調不重複');
  const result = await page.see(() => document.querySelector('#panel').innerText);
  assert.match(result, /^3 題：非常熟練 1　熟練 1　再加強 1/);
  assert.ok(!result.includes(q4.key), '沒作答的題不計');
  const rows = result.split('\n');
  for (const [q, marks, text] of [[q1, '✓'.repeat(q1.chords.length), '沒有錯音：非常熟練'], [q2, '✓✗' + '✓'.repeat(q2.chords.length - 2), '錯 1 顆音：熟練'], [q3, '✗'.repeat(q3.chords.length), `錯 ${q3.chords.length * 4} 顆音：再加強`]]) {
    const row = rows[rows.indexOf(q.key) + 1];
    assert.equal(row.replace(/[^✓✗]/g, ''), marks, q.key);
    assert.ok(row.includes(text), row);
  }
  const exam = q => mastery(page, `${q.key} ${q.group}`, '模擬考');
  assert.equal(await exam(q1), '非常熟練');
  assert.equal(await exam(q2), '熟練');
  assert.equal(await exam(q3), '再加強');
  assert.equal(await exam(q4), '還沒練');
  assert.equal(await mastery(page, `${q1.key} ${q1.group}`, '練習'), '還沒練');
}));

test('彈錯要重彈到全對才前進，錯音累加；考完才列出錯在哪個和弦、哪個音', () => withPage(browser, {}, async page => {
  await beginExam(page);
  const q = await question(page, 1), bad = semitone(q.chords[1]);
  await play(page, q.chords, { 1: [bad, bad] });
  await question(page, 2);
  await page.click('#quitX');
  const rows = (await page.see(() => document.querySelector('#panel').innerText)).split('\n'), at = rows.indexOf(q.key);
  assert.equal(rows[at + 1].replace(/[^✓✗]/g, ''), '✓✗' + '✓'.repeat(q.chords.length - 2));
  assert.ok(rows[at + 1].includes('錯 2 顆音：熟練'), rows[at + 1]);
  const why = rows.slice(at + 1, at + 4).join('/');
  assert.match(why, /第 2 個和弦：多彈 \S+，漏彈 \S+（2 次）/, why);
  assert.doesNotMatch(why, /第 1 個和弦|第 3 個和弦/);
}));

test('譜固定是 C 大調或 c 小調、用臨時記號，只有調名會變', () => withPage(browser, {}, async page => {
  const score = {};
  await page.click('#sigs [data-s=""]');
  for (const key of ['C 大調', 'c 小調']) {
    await chooseKey(page, key);
    for (const [n, group] of ['第一組', '第二組', '第三組'].entries()) {
      await page.click(`#progs [data-id=g${n + 1}]`);
      score[`${key[0] === 'C' ? '大' : '小'}${group}`] = [await drawing(page), await romans(page), await degrees(page)];
    }
  }
  await page.click('#sigs [data-s="1"]');                   // 模擬考不看這個設定
  await chooseKey(page, 'f♯ 小調');
  assert.notEqual(await drawing(page), score['小第三組'][0], '換調後譜本來會變');
  await beginExam(page);
  const keys = [];
  for (let n = 1; n <= 6; n++) {
    const { key, group } = await question(page, n);
    keys.push(key);
    assert.equal(await page.see(() => document.querySelector('#examBar .ask').textContent), `請彈 ${key}`);
    const mode = key.endsWith('大調') ? '大' : '小';
    assert.deepEqual([await drawing(page), await romans(page), await degrees(page)], score[mode + group], `${key} ${group}`);
    await page.click('#quitQ');
  }
  assert.ok(keys.some(k => k !== 'C 大調' && k !== 'c 小調'));
}));

test('整組往另一個方向移八度也算對；中途換方向算錯', () => withPage(browser, {}, async page => {
  await beginExam(page);
  const q1 = await question(page, 1);
  await play(page, otherWay(q1.key, q1.chords));
  const q2 = await question(page, 2), other = otherWay(q2.key, q2.chords);
  await play(page, q2.chords, { 2: [other[2]] });
  await question(page, 3);
  await page.click('#quitX');
  const rows = (await page.see(() => document.querySelector('#panel').innerText)).split('\n');
  assert.ok(rows[rows.indexOf(q1.key) + 1].includes('沒有錯音'), rows.join('/'));
  assert.ok(rows[rows.indexOf(q2.key) + 1].includes('✓✓✗'), rows.join('/'));
}));

test('螢幕琴鍵兩個方向都點得到', () => withPage(browser, {}, async page => {
  await page.click('#tabs [data-view=exam]');
  await page.click('#xi [data-i=keys]');
  await page.click('#xgo');
  for (let n = 1; n <= 6; n++) {
    const { key, chords } = await question(page, n);
    const missing = await page.see(ms => ms.filter(m => !document.querySelector(`.k[data-m="${m}"]`)), [...chords, ...otherWay(key, chords)].flat());
    assert.deepEqual(missing, [], key);
    if (n === 1) { for (const m of otherWay(key, chords)[0]) await page.click(`.k[data-m="${m}"]`); await turn(page, 1); }
    await page.click('#quitQ');
  }
}));

test('考試中看不到琴鍵答案和對錯，也不能換題換調；五線譜不縮小', () => withPage(browser, {}, async page => {
  await beginExam(page);
  const { key, chords } = await question(page, 1);
  const seen = () => page.see(() => ({
    names: [...document.querySelectorAll('.k')].some(k => k.textContent),
    keyLocked: document.querySelector('#keyBtn').disabled, groupLocked: [...document.querySelectorAll('#progs button')].every(b => b.disabled),
    switches: ['#viewbar', '#parBtn', '#altBtn', '#playGrp'].filter(s => document.querySelector(s).getClientRects().length),
  }));
  const hidden = { names: false, keyLocked: true, groupLocked: true, switches: [] };
  assert.deepEqual(await seen(), hidden);
  assert.deepEqual(await answersOn(page), []);
  const size = await page.see(() => ['#score', '#kbd'].map(s => document.querySelector(s).getBoundingClientRect().height));
  assert.ok(size[0] >= 523, `五線譜區 ${size[0]}`);
  assert.equal(size[1], 270);
  await page.press(chords[0].map((n, k) => (k === 2 ? n + 1 : n)));
  await page.untilMessage(/有錯誤/);                     // 只說有錯，不說錯在哪
  assert.doesNotMatch(await page.message(), /多|少|低音|高音|八度|[A-G]/);
  assert.deepEqual(await marksOn(page, chords[0]), ['', '', '', '']);
  await page.release(chords[0].map((n, k) => (k === 2 ? n + 1 : n)));
  await new Promise(ok => setTimeout(ok, 1000));
  assert.match(await page.message(), /有錯誤|第 1 \/ /, '彈錯不會前進');
  await page.press(chords[0]);
  await page.untilMessage(/全對/);
  assert.deepEqual(await marksOn(page, chords[0]), ['', '', '', '']);
  await page.release(chords[0]);
  await turn(page, 1);
  assert.deepEqual(await seen(), hidden);
  assert.equal(await page.see(() => document.querySelector('#keyBtn').textContent), key);
}));

for (const at of ['中間', '最後']) test(`剛記錄${at}的和弦就暫停，回來從下一個繼續，成績不會錯位`, () => withPage(browser, {}, async page => {
  await beginExam(page);
  const q = await question(page, 1), n = q.chords.length, stopAt = at === '最後' ? n - 1 : 0;
  await play(page, q.chords.slice(0, stopAt));
  await turn(page, stopAt);
  await page.press(q.chords[stopAt]);
  await page.untilMessage(/全對/);
  await page.click('#goBtn');
  await page.release(q.chords[stopAt]);
  await page.click('#goBtn');
  if (at === '中間') { for (let i = 1; i < n; i++) {
    await turn(page, i);
    if (i === 2) { await strike(page, semitone(q.chords[i])); await page.untilMessage(/有錯誤/); }
    await strike(page, q.chords[i]);
  } }
  await question(page, 2);
  await page.click('#quitX');
  const marks = (await page.see(() => document.querySelector('#panel .res').innerText)).replace(/[^✓✗]/g, '');
  assert.equal(marks, q.chords.map((_, i) => (at === '中間' && i === 2 ? '✗' : '✓')).join(''));
}));

test('考完一題就存檔，中途重新載入不會不見', () => withPage(browser, {}, async page => {
  await beginExam(page);
  const q = await question(page, 1);
  await play(page, q.chords);
  await question(page, 2);
  await page.reload();
  assert.equal(await mastery(page, `${q.key} ${q.group}`, '模擬考'), '非常熟練');
}));

test('放棄時按著的琴鍵，不會算進下一題', () => withPage(browser, {}, async page => {
  await beginExam(page);
  const q = await question(page, 1);
  await page.press(q.chords[0].slice(0, 3));
  await page.click('#quitQ');
  await question(page, 2);
  await page.release(q.chords[0].slice(0, 3));
  await new Promise(ok => setTimeout(ok, 300));
  assert.match(await page.message(), /第 1 \/ /);
}));

test('考試暫停時不能換作答方式，開始作答前可以', () => withPage(browser, {}, async page => {
  const choosing = () => page.see(() => document.querySelector('#inputs').getClientRects().length > 0);
  await beginExam(page);
  await page.click('#goBtn');
  assert.equal(await choosing(), true, '還沒作答');
  await page.click('#goBtn');
  const q = await question(page, 1);
  await play(page, q.chords.slice(0, 1));
  await turn(page, 1);
  await page.click('#goBtn');
  assert.equal(await choosing(), false);
}));
