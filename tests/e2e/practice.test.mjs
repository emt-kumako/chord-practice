import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch } from './harness.mjs';
import { C_MAJOR_G1, answer } from './music.mjs';
import { answersOn, chooseKey, marksOn, mastery, playThrough, startMidi, strike, turn, withPage } from './player.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser?.close());
const [C3, E4, G4, C5] = C_MAJOR_G1[0], Eb4 = E4 - 1;

for (const [n, group] of ['第一組', '第二組', '第三組'].entries()) for (const key of ['C 大調', 'c 小調']) {
  test(`${key}${group}從頭彈到尾，熟練度變成「練過」`, () => withPage(browser, {}, async page => {
    assert.equal(await mastery(page, `${key} ${group}`), '還沒練');
    await page.click('#tabs [data-view=practice]');
    await page.click(`#progs [data-id=g${n + 1}]`);
    await chooseKey(page, key);
    await startMidi(page);
    await playThrough(page, answer(key, group));
    assert.equal(await mastery(page, `${key} ${group}`), '練過');
  }));
}

test('升降最多的調也要彈得對（f♯ 小調、A♭ 大調）', () => withPage(browser, {}, async page => {
  for (const key of ['f♯ 小調', 'A♭ 大調']) {
    await chooseKey(page, key);
    await startMidi(page);
    await playThrough(page, answer(key, '第一組'));
  }
}));

test('彈錯時指出錯在哪裡，並停在原本的和弦', () => withPage(browser, {}, async page => {
  await startMidi(page);
  const wrong = [C3, Eb4, G4, C5];
  await page.press(wrong);
  await page.untilMessage(/多了 E♭.*少了 E/);
  assert.deepEqual(await marksOn(page, [C3, Eb4, E4, G4, C5]), ['good', 'extra', 'miss', 'good', 'good']);
  await page.release(wrong);
  await page.press(C_MAJOR_G1[1]);                      // 彈第 2 個和弦不會過
  await page.untilMessage(/低音不對/);
  await page.release(C_MAJOR_G1[1]);
  await strike(page, C_MAJOR_G1[0]);
  await turn(page, 1);
  assert.equal(await mastery(page), '還沒練');
}));

test('音名對但八度錯', () => withPage(browser, {}, async page => {
  await startMidi(page);
  await page.press([C3 - 12, E4, G4, C5]);
  await page.untilMessage(/八度不對/);
  assert.deepEqual(await marksOn(page, [C3, E4, G4, C5]), ['miss', 'good', 'good', 'good']);
}));

test('漏彈一個音，放開後指出來', () => withPage(browser, {}, async page => {
  await startMidi(page);
  await strike(page, [C3, E4, C5]);
  await page.untilMessage(/少了 G/);
  assert.deepEqual(await marksOn(page, [C3, E4, G4, C5]), ['good', 'good', 'miss', 'good']);
}));

test('背譜時錯 3 次才顯示答案', () => withPage(browser, {}, async page => {
  await page.click('#presets [data-p=memo]');
  await startMidi(page);
  for (let i = 1; i <= 3; i++) {
    assert.deepEqual(await answersOn(page), []);
    await page.press([C3, Eb4, G4, C5]);
    await page.until('標出錯音', async () => (await marksOn(page, [Eb4]))[0] === 'extra');
    await page.untilMessage(/多了 E♭/);
    if (i < 3) assert.doesNotMatch(await page.message(), /正確的聲音/);
    await page.release([C3, Eb4, G4, C5]);
    if (i < 3) { await page.press([C3]); await page.release([C3]); await page.until('標示清掉', async () => (await marksOn(page, [Eb4]))[0] === ''); }
  }
  await page.untilMessage(/聽一次正確的聲音/);
  await page.until('琴鍵上出現答案', async () => (await answersOn(page)).join() === [C3, E4, G4, C5].join());
}));

test('跳過任何一個和弦就不算「練過」', () => withPage(browser, {}, async page => {
  await startMidi(page);
  for (const [i, chord] of C_MAJOR_G1.entries()) {
    await turn(page, i);
    if (i === 3) await page.click('#skipBtn'); else await strike(page, chord);
  }
  await page.untilMessage(/練完了/);
  assert.equal(await mastery(page), '還沒練');
}));

test('從中間的和弦開始，不算「練過」', () => withPage(browser, {}, async page => {
  await page.see(() => document.querySelectorAll('#score .hit')[7].dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await startMidi(page, 7);
  for (const i of [7, 8]) { await turn(page, i); await strike(page, C_MAJOR_G1[i]); }
  await page.untilMessage(/練完了/);
  assert.equal(await mastery(page), '還沒練');
}));
