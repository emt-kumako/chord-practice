import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch } from './harness.mjs';
import { mastery, withPage } from './player.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser?.close());

const asking = page => page.see(() => document.querySelector('#userDlg').open);
const owner = async page => { await page.click('#tabs [data-view=grid]'); return page.see(() => document.querySelector('.who b').textContent); };
async function enter(page, name, button = '#userOk') {
  await page.click('#userName');
  await page.type(name);
  await page.click(button);
}

test('第一次開啟要輸入名字，之後這台裝置記住，不再問', () => withPage(browser, { seed: null }, async page => {
  assert.equal(await asking(page), true);
  await page.click('#userOk');
  assert.equal(await asking(page), true, '沒輸入不能開始');
  await enter(page, '小明');
  assert.equal(await asking(page), false);
  assert.equal(await owner(page), '小明 的熟練度');
  await page.reload();
  assert.equal(await asking(page), false);
  assert.equal(await owner(page), '小明 的熟練度');
}));

test('原本的紀錄歸第一個輸入名字的人', () => withPage(browser, { seed: { marks: { '0-M-g1': { p: { n: 0 } } } } }, async page => {
  assert.equal(await asking(page), true);
  await enter(page, '小明');
  assert.equal(await mastery(page), '非常熟練');
}));

test('同一台裝置換人，各看各的紀錄；可以改名', () => withPage(browser, { seed: { user: '小明', marks: { '0-M-g1': { p: { n: 0 } } } } }, async page => {
  assert.equal(await mastery(page), '非常熟練');
  await page.click('#userBtn');
  await enter(page, '小華');
  assert.equal(await owner(page), '小華 的熟練度');
  assert.equal(await mastery(page), '還沒練');
  await page.reload();
  assert.equal(await owner(page), '小華 的熟練度');
  await page.click('#userBtn');
  await enter(page, '小明', '#userRename');
  assert.equal(await asking(page), true, '名字不能重複');
  await page.click('#userList button');
  assert.equal(await owner(page), '小明 的熟練度');
  assert.equal(await mastery(page), '非常熟練');
  await page.click('#userBtn');
  await enter(page, '大明', '#userRename');
  assert.equal(await owner(page), '大明 的熟練度');
  assert.equal(await mastery(page), '非常熟練');
}));

test('名字裡的特殊符號照樣顯示', () => withPage(browser, { seed: null }, async page => {
  await enter(page, '<b>A&"</b>');
  assert.equal(await owner(page), '<b>A&"</b> 的熟練度');
}));

test('三大組的小題都標 a、b、c', () => withPage(browser, {}, async page => {
  const marks = [];
  for (const id of ['g1', 'g2', 'g3']) { await page.click(`#progs [data-id=${id}]`); marks.push(await page.see(() => [...document.querySelectorAll('#score .sec')].map(t => t.textContent).join(''))); }
  assert.deepEqual(marks, ['a.b.c.', 'a.b.c.', 'a.b.']);
}));

test('第一次輸入名字不能用 Esc 跳過；之後換使用者可以', () => withPage(browser, { seed: null }, async page => {
  await page.click('#userName');
  await page.type('小');
  for (let i = 0; i < 3; i++) await page.key('Escape');
  await new Promise(ok => setTimeout(ok, 200));
  assert.equal(await asking(page), true);
  await enter(page, '明');
  await page.click('#tabs [data-view=grid]');
  await page.click('#userBtn');
  assert.equal(await asking(page), true);
  await page.key('Escape');
  await page.until('視窗關掉', async () => !(await asking(page)));
}));
