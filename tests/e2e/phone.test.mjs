import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch } from './harness.mjs';
import { C_MAJOR_G1, answer } from './music.mjs';
import { answersOn, chooseKey, mastery, startMidi, turn, withPage } from './player.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser?.close());
const PORTRAIT = { width: 375, height: 667, mobile: true }, SHORT = { width: 375, height: 553, mobile: true }, LANDSCAPE = { width: 844, height: 390, mobile: true };

// 看得到的按鈕：點按區、文字、有沒有超出螢幕或互相重疊
const layoutProblems = page => page.see(() => {
  const was = scrollY; scrollTo(0, 99999);               // 捲到底：固定的列回到原位再量
  const out = [], all = [...document.querySelectorAll('button')].filter(b => b.getClientRects().length && (!document.querySelector('dialog[open]') || b.closest('dialog')));
  const name = b => b.id || b.textContent || b.getAttribute('aria-label'), boxes = all.map(b => b.getBoundingClientRect());
  if (document.documentElement.scrollWidth > innerWidth) out.push(`整頁寬 ${document.documentElement.scrollWidth}`);
  all.forEach((b, i) => {
    const r = boxes[i];
    if (r.height < 43.5 || r.width < 43.5) out.push(`太小：${name(b)} ${r.width}×${r.height}`);
    if (b.scrollWidth > b.clientWidth + 1) out.push(`文字被截：${name(b)}`);
    if (r.left < -0.5 || r.right > innerWidth + 0.5) out.push(`超出螢幕：${name(b)}`);
    boxes.forEach((q, j) => { if (j > i && Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 1) out.push(`重疊：${name(b)} / ${name(all[j])}`); });
  });
  scrollTo(0, was);
  return out;
});
// 目前的和弦是否完整出現在譜的可視範圍
const currentVisible = page => page.see(() => {
  const b = document.querySelector('#score').getBoundingClientRect(), m = document.querySelector('#score .cur').getBoundingClientRect();
  return m.left >= b.left - 1 && m.right <= b.right + 1;
});
async function tapChord(page, notes) { for (const n of notes) await page.click(`.k[data-m="${n}"]`); }

for (const [name, size] of [['直放', PORTRAIT], ['直放（矮）', SHORT], ['橫放', LANDSCAPE]]) {
  test(`手機${name}：每個畫面的按鈕都夠大、不重疊、不超出螢幕`, () => withPage(browser, size, async page => {
    for (const key of ['C 大調', 'f♯ 小調']) { await chooseKey(page, key); assert.deepEqual(await layoutProblems(page), [], key); }
    await page.click('#keyBtn'); assert.deepEqual(await layoutProblems(page), [], '選調');
    await page.click('#keyClose');
    await page.click('#presets [data-p=hint]'); assert.deepEqual(await layoutProblems(page), [], '提示');
    await startMidi(page); assert.deepEqual(await layoutProblems(page), [], '練習中');
    await page.click('#tabs [data-view=grid]'); assert.deepEqual(await layoutProblems(page), [], '熟練度');
    await page.click('#tabs [data-view=exam]'); assert.deepEqual(await layoutProblems(page), [], '考試設定');
    await page.click('#xi [data-i=keys]'); await page.click('#xgo'); await turn(page, 0);
    assert.deepEqual(await layoutProblems(page), [], '考試中');
    await page.click('#quitQ');
    await page.until('第 2 題', async () => /第 2 /.test(await page.see(() => document.querySelector('#examBar').textContent)));
    await page.click('#quitX');
    assert.match(await page.see(() => document.querySelector('#panel').innerText), /再加強 1/);
    assert.deepEqual(await layoutProblems(page), [], '成績');
  }));

  test(`手機${name}：點螢幕琴鍵彈完一組，譜自動跟著滑`, () => withPage(browser, size, async page => {
    await chooseKey(page, 'e♭ 小調');
    await page.click('#inputs [data-i=keys]');
    await page.see(() => { document.querySelector('#score').scrollLeft = 9999; scrollTo(0, 99999); });           // 捲到下面改完設定才按開始
    await page.click('#goBtn');
    for (const [i, chord] of answer('e♭ 小調', '第一組').entries()) {
      await turn(page, i);
      assert.ok(await currentVisible(page), `第 ${i + 1} 個和弦在畫面上`);
      const fit = await page.see(ms => {
        const show = e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 0.5; };
        return ['#score', '#msg', '#goBtn', ...ms.map(m => `.k[data-m="${m}"]`)].filter(s => !show(document.querySelector(s)));
      }, chord);
      assert.deepEqual(fit, [], '譜、訊息、停止鍵與琴鍵同時看得到');
      await tapChord(page, chord);
    }
    await page.untilMessage(/整組完成/);
    assert.equal(await mastery(page, 'e♭ 小調 第一組'), '非常熟練');
  }));
}

test('手機直放：24 調的答案都畫在琴鍵上，白鍵夠寬，譜保留雙小節線與標號', () => withPage(browser, PORTRAIT, async page => {
  const keys = await page.see(() => { document.querySelector('#keyBtn').click(); const a = [...document.querySelectorAll('#keyList button')].map(b => b.getAttribute('aria-label')); document.querySelector('#keyClose').click(); return a; });
  assert.equal(keys.length, 24);
  for (const key of keys) {
    await chooseKey(page, key);
    const seen = await page.see(() => ({ white: Math.min(...[...document.querySelectorAll('.k.w')].map(k => k.getBoundingClientRect().width)), wide: document.querySelector('#kbd').scrollWidth <= innerWidth, secs: [...document.querySelectorAll('#score .sec')].map(t => t.textContent) }));
    assert.equal((await answersOn(page)).length, 4, key);
    assert.ok(seen.white >= 28, `${key} 白鍵寬 ${seen.white}`);
    assert.ok(seen.wide);
    assert.deepEqual(seen.secs, ['a.', 'b.', 'c.']);
  }
  assert.ok(await page.see(() => document.querySelector('#score svg').getBoundingClientRect().width) > 700, '譜沒有縮到看不清楚');
}));

test('手機直放：能播放整組、切換平行調', () => withPage(browser, PORTRAIT, async page => {
  await page.click('#parBtn');
  assert.equal(await page.see(() => document.querySelector('#keyBtn').textContent), 'c 小調');
  await page.click('#playAll');
  await page.until('播到第 2 個和弦', async () => (await answersOn(page)).length === 0 && await page.see(() => document.querySelectorAll('.k.lit').length === 4));
}));

test('轉動手機時琴鍵跟著換排法，不影響正在進行的練習', () => withPage(browser, PORTRAIT, async page => {
  await startMidi(page);
  assert.equal(await page.see(() => document.querySelectorAll('.krow').length), 2);
  await page.resize(LANDSCAPE);
  await page.until('變成一排', () => page.see(() => document.querySelectorAll('.krow').length === 0));
  await page.press(C_MAJOR_G1[0]);
  await turn(page, 1);
}));
