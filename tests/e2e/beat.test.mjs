import base, { before, after } from 'node:test';
// 跟拍子暫時移除：測試先保留，重新開放時把這行改回 const test = base
const test = (name, fn) => base.skip(name + '（跟拍子暫時移除）', fn);
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { launch } from './harness.mjs';
import { C_MAJOR_G1 } from './music.mjs';
import { mastery, strike, turn, withPage } from './player.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser?.close());

const setBpm = (page, v) => page.see(x => { const e = document.querySelector('#bpm'); e.value = x; e.dispatchEvent(new Event('input')); }, v);
const results = page => page.see(() => [...document.querySelectorAll('.badge')].map(b => b.getAttribute('aria-label').split('：')[1]));
const button = page => page.see(() => document.querySelector('#goBtn').textContent);
async function startBeat(page, input, bpm) {
  await page.click(`#inputs [data-i=${input}]`);
  await page.click('#pace [data-c=beat]');
  await setBpm(page, bpm);
  await page.click('#goBtn');
  await page.untilMessage(/預備 1/); await page.untilMessage(/預備 2/);
}
test('全部跟上：每個和弦都是「對」，熟練度是「非常熟練」', () => withPage(browser, {}, async page => {
  await startBeat(page, 'midi', 120);
  for (const [i, chord] of C_MAJOR_G1.entries()) { await turn(page, i); await strike(page, chord); }
  await page.untilMessage(/整組都跟上了/);
  assert.deepEqual(await results(page), Array(9).fill('對'));
  assert.equal(await mastery(page), '非常熟練');
}));

test('一個彈錯、一個沒彈：不會停下來，結果各自標出，錯 5 顆是「再加強」', () => withPage(browser, {}, async page => {
  await startBeat(page, 'midi', 120);
  for (const [i, chord] of C_MAJOR_G1.entries()) {
    await turn(page, i);
    if (i === 1) await strike(page, chord.map((n, k) => (k === 2 ? n + 1 : n)));
    else if (i !== 4) await strike(page, chord);
  }
  await page.untilMessage(/對 7、錯 1、沒跟上 1.*錯 5 顆音：再加強/);
  assert.deepEqual(await results(page), ['對', '錯', '對', '對', '沒跟上', '對', '對', '對', '對']);
  assert.equal(await mastery(page), '再加強');
}));

test('比拍點早一點彈也算對；按停止就不再前進', () => withPage(browser, {}, async page => {
  await startBeat(page, 'midi', 60);
  await turn(page, 0);
  await strike(page, C_MAJOR_G1[0]);
  await sleep(720);                                     // 一拍 1 秒，此時離第 2 個和弦約 0.15 秒
  assert.match(await page.message(), /第 1 \/ 9/);
  await page.press(C_MAJOR_G1[1]);
  await turn(page, 1);
  await page.until('第 2 個和弦判為對', async () => (await results(page)).join() === '對,對');
  await page.release(C_MAJOR_G1[1]);
  await page.click('#goBtn');
  await sleep(1500);
  assert.equal(await page.message(), '');
  assert.equal(await button(page), '開始練習');
}));

test('在拍子內改正也算對', () => withPage(browser, {}, async page => {
  await startBeat(page, 'midi', 60);
  await turn(page, 0);
  const wrong = C_MAJOR_G1[0].map((n, k) => (k === 1 ? n - 1 : n));
  await page.press(wrong);
  await page.until('先判為錯', async () => (await results(page)).join() === '錯');
  await page.release(wrong);
  await strike(page, C_MAJOR_G1[0]);
  await page.until('改判為對', async () => (await results(page)).join() === '對');
}));

test('也能點螢幕琴鍵', () => withPage(browser, {}, async page => {
  await startBeat(page, 'keys', 40);
  await turn(page, 0);
  for (const n of C_MAJOR_G1[0]) await page.click(`.k[data-m="${n}"]`);
  await page.until('第 1 個和弦判為對', async () => (await results(page))[0] === '對');
}));

test('選真琴時不能跟拍，並說明原因', () => withPage(browser, {}, async page => {
  await page.click('#inputs [data-i=mic]');
  await page.click('#pace [data-c=beat]');
  await page.untilMessage(/跟拍子不能用真琴.*餘音/);
  await page.click('#goBtn');
  await sleep(500);
  assert.match(await page.message(), /跟拍子不能用真琴/);
  assert.equal(await button(page), '開始練習');
}));

test('拖到快下一拍才彈，仍算目前的和弦', () => withPage(browser, {}, async page => {
  await startBeat(page, 'midi', 60);
  await turn(page, 0);
  await sleep(790);
  await page.press(C_MAJOR_G1[0]);
  await page.until('第 1 個和弦判為對', async () => (await results(page))[0] === '對');
  assert.match(await page.message(), /第 1 \/ 9/);
  await page.release(C_MAJOR_G1[0]);
  await turn(page, 1);
  await sleep(300);
  await strike(page, C_MAJOR_G1[1]);
  await page.until('第 2 個和弦判為對', async () => (await results(page)).join() === '對,對');
}));

test('按著不完整的和弦到時間結束，算「錯」', () => withPage(browser, {}, async page => {
  await startBeat(page, 'midi', 60);
  await turn(page, 0);
  await page.press(C_MAJOR_G1[0].slice(0, 3));
  await turn(page, 1);
  assert.equal((await results(page))[0], '錯');
  await page.release(C_MAJOR_G1[0].slice(0, 3));
  await strike(page, C_MAJOR_G1[1]);
  await page.until('下一個和弦不受影響', async () => (await results(page)).join() === '錯,對');
}));

test('螢幕琴鍵：前一個和弦沒點完的音不會帶到下一個', () => withPage(browser, {}, async page => {
  await startBeat(page, 'keys', 40);
  await turn(page, 0);
  await page.click('.k[data-m="67"]');                  // G4 兩個和弦都有
  await turn(page, 1);
  for (const n of C_MAJOR_G1[1]) await page.click(`.k[data-m="${n}"]`);
  await page.until('第 2 個和弦判為對', async () => (await results(page)).join() === '沒跟上,對');
}));
