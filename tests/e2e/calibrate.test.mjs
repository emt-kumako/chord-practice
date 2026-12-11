import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { launch } from './harness.mjs';
import { withPage } from './player.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser?.close());

const PAGE = { path: 'calibrate.html', ready: 'body[data-ready]' };
// 假的麥克風：在同一頁用鋼琴取樣發聲，接到錄音的入口
const fakeMic = page => page.see(() => {
  navigator.mediaDevices.getUserMedia = async () => {
    const src = document.querySelector('script[type=module]').src, A = await import(src.replace('calibrate.js', 'audio.js'));
    await A.load();
    const c = new AudioContext(), out = c.createMediaStreamDestination();
    window.__play = (notes, gap = 0) => notes.forEach((m, i) => A.renderNote(c, out, m, c.currentTime + 0.02 + (i ? gap : 0), gap ? 3 - (i ? gap : 0) : 1.3, 0.25));
    return out.stream;
  };
});
const text = (page, s) => page.see(q => document.querySelector(q).textContent, s);
const lit = page => page.see(() => [...document.querySelectorAll('#kbd .ansL, #kbd .ansR')].map(k => +k.dataset.m).sort((a, b) => a - b));
const question = (page, n) => page.until(`第 ${n} 題`, async () => (await text(page, '#count')).startsWith(`第 ${n} /`) && /照著亮起的鍵/.test(await page.message()), 15000);
async function begin(page) { await page.click('#go'); await question(page, 1); await sleep(400); }
async function answer(page) {
  const notes = await lit(page);
  await page.see(ns => window.__play(ns), notes);
  await page.untilMessage(/麥克風/, 6000);
  return page.message();
}
const table = page => page.see(() => [...document.querySelectorAll('#table tr')].slice(1).map(tr => [...tr.children].map(td => td.textContent)));

test('照指示彈，列出每一類的判定比例，可以複製', () => withPage(browser, PAGE, async page => {
  await fakeMic(page);
  await begin(page);
  assert.equal(await text(page, '#kind'), '正確的和弦');
  assert.deepEqual(await lit(page), [48, 64, 67, 72]);
  assert.equal(await text(page, '#notes'), '左手 C3　右手 E4 G4 C5');
  assert.match(await answer(page), /判「對」/);
  await question(page, 2);
  assert.match(await answer(page), /判「對」/);
  await question(page, 3);
  await page.click('#skip');                            // 最低的音
  await question(page, 4);
  assert.match(await text(page, '#kind'), /右手錯半音/);
  assert.match(await answer(page), /判「錯」/);
  await page.click('#end');
  assert.deepEqual(await table(page), [['全對', '判對', '2', '100%（2）', '0%（0）', '0%（0）'], ['右手錯半音', '判錯', '1', '0%（0）', '100%（1）', '0%（0）']]);
  assert.match(await text(page, '#sum'), /彈了 3 題，3 題判得對/);
  const copied = await page.see(() => document.querySelector('#text').value);
  assert.match(copied, /全對\t判對\t2/);
  const detail = copied.split('明細\n')[1].split('\n').map(l => JSON.parse(l));
  assert.equal(detail.length, 3);
  assert.equal(detail[0].near.length, 4);
  await page.click('#copy');
  await page.until('說明複製的結果', async () => /複製/.test(await text(page, '#copied')));
}));

test('可以回上一題重彈，不會重複計算', () => withPage(browser, PAGE, async page => {
  await fakeMic(page);
  await begin(page);
  await answer(page);
  await question(page, 2);
  await page.click('#back');
  await question(page, 1);
  await sleep(1800);                                    // 等前一次的琴聲停
  await answer(page);
  await page.click('#again');                           // 判完也能馬上重彈
  await question(page, 1);
  await sleep(1800);
  assert.match(await text(page, '#count'), /^第 1 /);
  await answer(page);
  await question(page, 2);
  await page.click('#end');
  assert.equal((await table(page))[0][2], '1');
}));

test('琴鍵從 C 開始，標出中央 C 和要彈的音名', () => withPage(browser, PAGE, async page => {
  await fakeMic(page);
  await begin(page);
  const keys = await page.see(() => [...document.querySelectorAll('#kbd .k')].map(k => [+k.dataset.m, k.textContent]));
  assert.equal(keys[0][0] % 12, 0);
  assert.equal(keys.at(-1)[0] % 12, 0);
  const names = Object.fromEntries(keys);
  assert.equal(names[60], '中央C');
  assert.deepEqual([48, 64, 67, 72].map(m => names[m]), ['C3', 'E4', 'G4', 'C5']);
}));

test('右手晚一點才彈，會等到右手再判定', () => withPage(browser, PAGE, async page => {
  await fakeMic(page);
  await begin(page);
  await page.see(() => window.__play([48, 64, 67, 72], 1.2));
  await page.untilMessage(/只聽到左手/, 4000);
  await page.untilMessage(/判「對」/, 5000);
}));

test('右手一直沒彈，等一下就判定，不會卡住', () => withPage(browser, PAGE, async page => {
  await fakeMic(page);
  await begin(page);
  await page.see(() => window.__play([48]));
  await page.untilMessage(/只聽到左手/, 4000);
  await page.untilMessage(/判「錯」|沒聽清楚/, 5000);
  await question(page, 2);
}));

test('全部跳過就沒有結果；沒有麥克風權限時說明', () => withPage(browser, PAGE, async page => {
  await fakeMic(page);
  await begin(page);
  await page.click('#end');
  assert.match(await text(page, '#error'), /還沒有彈/);
  await page.see(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', 'NotAllowedError'); }; });
  await page.click('#go');
  await page.until('說明沒有權限', async () => /沒有麥克風權限/.test(await text(page, '#error')));
}));

for (const [name, size] of [['iPad 橫放', { width: 1366, height: 1024 }], ['iPad 直放', { width: 1024, height: 1366 }], ['手機', { width: 375, height: 667, mobile: true }]]) {
  test(`${name}：琴鍵和按鈕都看得到`, () => withPage(browser, { ...PAGE, ...size }, async page => {
    await fakeMic(page);
    await begin(page);
    const out = await page.see(() => ['#notes', '#msg', '#back', '#again', '#skip', '#end', '#kbd'].filter(s => { const r = document.querySelector(s).getBoundingClientRect(); return r.top < 0 || r.bottom > innerHeight + 1 || r.left < 0 || r.right > innerWidth + 1; }));
    assert.deepEqual(out, []);
  }));
}

test('只彈左手後重彈，不會把上一次算進來', () => withPage(browser, PAGE, async page => {
  await fakeMic(page);
  await begin(page);
  await page.see(() => window.__play([48]));
  await page.untilMessage(/只聽到左手/, 4000);
  await page.click('#again');
  await sleep(2500);
  assert.match(await page.message(), /照著亮起的鍵/);
  assert.match(await text(page, '#count'), /^第 1 /);
}));

test('暫停過再測一次，按鈕寫「開始」', () => withPage(browser, PAGE, async page => {
  await fakeMic(page);
  await begin(page);
  await answer(page);
  await page.see(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; });
  assert.equal(await text(page, '#go'), '繼續');
  await page.click('#go');
  await question(page, 2);
  await page.click('#end');
  await page.click('#restart');
  assert.equal(await text(page, '#go'), '開始');
}));
