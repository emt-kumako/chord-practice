import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch } from './harness.mjs';
import { C_MAJOR_G1 } from './music.mjs';
import { mastery, startMidi, strike, turn, withPage } from './player.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser?.close());

test('沒接琴時提示，接上後自動繼續', () => withPage(browser, { midi: 'none' }, async page => {
  await page.click('#inputs [data-i=midi]');
  await page.click('#goBtn');
  await page.untilMessage(/找不到 MIDI 琴/);
  await page.plug();
  await turn(page, 0);
  await strike(page, C_MAJOR_G1[0]);
  await turn(page, 1);
}));

test('彈到一半斷線，接回來從同一個和弦繼續', () => withPage(browser, {}, async page => {
  await startMidi(page);
  await strike(page, C_MAJOR_G1[0]);
  await turn(page, 1);
  await page.press([C_MAJOR_G1[1][0] + 1]);             // 按著不在和弦裡的鍵時斷線，不能留著
  await page.unplug();
  await page.untilMessage(/斷線/);
  await page.plug();
  await turn(page, 1);
  await strike(page, C_MAJOR_G1[1]);
  await turn(page, 2);
}));

test.skip('跟拍子時斷線會停下來（跟拍子暫時移除）', () => withPage(browser, {}, async page => {
  await page.click('#inputs [data-i=midi]');
  await page.click('#pace [data-c=beat]');
  await page.click('#goBtn');
  await page.untilMessage(/預備 1/);
  await page.unplug();
  await page.untilMessage(/斷線了，已停止/);
  assert.equal(await page.see(() => document.querySelector('#goBtn').textContent), '開始練習');
}));

test('瀏覽器不支援 MIDI：說明原因，維持原本的作答方式', () => withPage(browser, { midi: 'unsupported' }, async page => {
  const chosen = () => page.see(() => document.querySelector('#inputs .on').dataset.i);
  await page.click('#inputs [data-i=keys]');
  await page.click('#inputs [data-i=midi]');
  await page.untilMessage(/不支援 MIDI/);
  assert.equal(await chosen(), 'keys');
}));

test('之前選過 MIDI，換到不支援的瀏覽器時改用真琴', () => withPage(browser, { midi: 'unsupported', seed: { user: '測試', cfg: { input: 'midi' } } }, async page => {
  assert.equal(await page.see(() => document.querySelector('#inputs .on').dataset.i), 'mic');
}));

test('打開網頁一律先顯示第一組、C 大調，其他設定照舊', () => withPage(browser, { seed: { user: '測試', cfg: { pair: 3, mode: 'm', prog: 'g3', bpm: 90 } } }, async page => {
  const now = () => page.see(() => [document.querySelector('#keyBtn').textContent.trim(), document.querySelector('#progs .on').dataset.id, document.querySelectorAll('#score .hit').length]);
  const first = await now();
  assert.match(first[0], /^C\s*大調/);
  assert.deepEqual(first.slice(1), ['g1', 9]);
  assert.equal(await page.see(() => /90/.test(document.querySelector('.bpm').textContent + document.querySelector('#bpm').value)), true);
  await page.click('#progs [data-id=g2]');
  assert.equal((await now())[1], 'g2');
  await page.reload();
  assert.deepEqual(await now(), first);
}));

test('舊紀錄換成新等級：考過＝非常熟練，其他未分級；8 小題的要同組都練過', () => {
  const seed = { user: '測試', cfg: { prog: 'g1b' }, marks: {
    '0-M-g3a': { e: 'pass' }, '0-M-g3b': { p: 1, e: 'pass' },
    '0-m-g3a': { e: 'pass' }, '0-m-g3b': { e: 'fail' },
    '1-M-g1a': { p: 1 }, '1-M-g1b': { e: 'pass' }, '1-M-g1c': { p: 1 },
    '1-m-g1a': { p: 1 }, '1-m-g1b': { p: 1 },
    '2-M-g1': { p: 1, e: 'pass' }, '2-m-g1': { e: 'fail' }, '3-M-g1': { p: { n: 0, mic: true } },
  } };
  return withPage(browser, { seed }, async page => {
    assert.equal(await page.see(() => document.querySelectorAll('#score .hit').length), 9);
    const both = async c => [await mastery(page, c, '練習'), await mastery(page, c, '模擬考')];
    assert.deepEqual(await both('C 大調 第三組'), ['未分級', '非常熟練']);
    assert.deepEqual(await both('c 小調 第三組'), ['未分級', '未分級']);
    assert.deepEqual(await both('G 大調 第一組'), ['未分級', '還沒練']);
    assert.deepEqual(await both('g 小調 第一組'), ['還沒練', '還沒練']);
    assert.deepEqual(await both('F 大調 第一組'), ['未分級', '非常熟練']);
    assert.deepEqual(await both('f 小調 第一組'), ['還沒練', '未分級']);
    assert.deepEqual(await both('D 大調 第一組'), ['非常熟練（真琴）', '還沒練']);
    assert.equal(await page.see(() => document.querySelectorAll('#panel td i').length && [...document.querySelectorAll('#panel td i')].filter(i => i.textContent === '🎤').length), 1);
  });
});

test('iPad Pro 12.9 橫放：五線譜與琴鍵不縮小，調名置中，左上角沒有能按的東西', () => withPage(browser, { width: 1366, height: 1024 }, async page => {
  const size = () => page.see(() => {
    const box = s => document.querySelector(s).getBoundingClientRect(), k = box('#keyBtn');
    return { score: box('#score').height, notes: box('#score svg').width, kbd: box('#kbd').height, center: (k.left + k.right) / 2, corner: !!document.elementFromPoint(70, 38).closest('button') };
  });
  const check = async () => {
    const s = await size();
    assert.ok(s.score >= 523, `五線譜區高度 ${s.score}`);
    assert.ok(s.notes >= 1330, `譜的寬度 ${s.notes}`);
    assert.equal(s.kbd, 270);
    assert.ok(Math.abs(s.center - 683) <= 1, `調名中心 ${s.center}`);
    assert.equal(s.corner, false);
  };
  await check();
  await startMidi(page);                                 // 練習中有訊息也一樣
  await check();
}));

test('各種 iPad 寬度：控制列的按鈕不重疊', () => withPage(browser, { width: 744, height: 1133 }, async page => {
  for (const [width, height] of [[744, 1133], [820, 1180], [834, 1194], [1024, 1366], [1133, 744], [1180, 820], [1366, 1024]]) {
    await page.resize({ width, height });
    await page.until('版面更新', () => page.see(w => innerWidth === w, width));
    const bad = await page.see(() => {
      const all = [...document.querySelectorAll('.controls button, .bpm')].filter(e => e.getClientRects().length), box = all.map(e => e.getBoundingClientRect()), out = [];
      all.forEach((e, i) => box.forEach((q, j) => { const r = box[i]; if (j > i && Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 1) out.push(`${e.textContent} / ${all[j].textContent}`); }));
      return out;
    });
    assert.deepEqual(bad, [], `${width}×${height}`);
  }
}));

test('之前選「背譜」或舊「提示」的人，自動換成新的提示', () => {
  const seed = { user: '測試', cfg: { show: { staff: false, keys: false, roman: false, deg: false, names: false } } };
  return withPage(browser, { seed }, async page => {
    assert.equal(await page.see(() => document.querySelector('#presets .on').textContent), '提示');
    assert.ok(await page.see(() => document.querySelectorAll('#score .vf-stavenote').length) > 0, '看得到譜');
  });
});
