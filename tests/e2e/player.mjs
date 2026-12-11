// 使用者會做的事
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

export async function withPage(browser, options, fn) {
  const page = await browser.open(options);
  try { await fn(page); assert.deepEqual(page.errors, []); } finally { await page.close(); }
}
// 熟練度表上某一格的狀態，例如 mastery(page, 'C 大調 第一組') → '練過'
export async function mastery(page, cell = 'C 大調 第一組') {
  await page.click('#tabs [data-view=grid]');
  return page.see(c => document.querySelector(`#panel td button[aria-label^="${c} "]`)?.getAttribute('aria-label').slice(c.length + 1), cell);
}
export const turn = (page, i, ms) => page.untilMessage(new RegExp(`第 ${i + 1} / \\d+ 個和弦`), ms);
export async function startMidi(page, from = 0) {
  await page.click('#inputs [data-i=midi]');
  await page.click('#goBtn');
  await turn(page, from);
}
export async function strike(page, notes) { await page.press(notes); await sleep(130); await page.release(notes); }
export async function chooseKey(page, label) {
  await page.click('#keyBtn');
  await page.click(`#keyList [aria-label="${label}"]`);
}
export async function playThrough(page, chords) {
  for (const [i, chord] of chords.entries()) {
    await turn(page, i);
    await page.press(chord);
    await page.untilMessage(/對了/);
    await page.release(chord);
  }
  await page.untilMessage(/整組完成/);
}
// 琴鍵上的標示：good 彈對、extra 多彈、miss 漏彈、ansL/ansR 答案
export const marksOn = (page, notes) => page.see(ms => ms.map(m => ['good', 'extra', 'miss'].find(c => document.querySelector(`.k[data-m="${m}"]`).classList.contains(c)) ?? ''), notes);
export const answersOn = page => page.see(() => [...document.querySelectorAll('.k.ansL, .k.ansR')].map(k => +k.dataset.m).sort((a, b) => a - b));
