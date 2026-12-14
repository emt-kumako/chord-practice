import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch } from './harness.mjs';
import { C_MAJOR_G1, answer } from './music.mjs';
import { answersOn, chooseKey, degrees, drawing, marksOn, mastery, otherWay, playThrough, romans, startMidi, strike, turn, withPage } from './player.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser?.close());
const [C3, E4, G4, C5] = C_MAJOR_G1[0], Eb4 = E4 - 1;

for (const [n, group] of ['第一組', '第二組', '第三組'].entries()) for (const key of ['C 大調', 'c 小調']) {
  test(`${key}${group}從頭彈到尾，熟練度是「非常熟練」`, () => withPage(browser, {}, async page => {
    assert.equal(await mastery(page, `${key} ${group}`), '還沒練');
    await page.click('#tabs [data-view=practice]');
    await page.click(`#progs [data-id=g${n + 1}]`);
    await chooseKey(page, key);
    await startMidi(page);
    await playThrough(page, answer(key, group));
    assert.equal(await mastery(page, `${key} ${group}`), '非常熟練');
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

test('提示模式錯 3 次才顯示答案', () => withPage(browser, {}, async page => {
  await page.click('#presets [data-p=hint]');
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

test('跳過任何一個和弦就不記等級', () => withPage(browser, {}, async page => {
  await startMidi(page);
  for (const [i, chord] of C_MAJOR_G1.entries()) {
    await turn(page, i);
    if (i === 3) await page.click('#skipBtn'); else await strike(page, chord);
  }
  await page.untilMessage(/練完了/);
  assert.equal(await mastery(page), '還沒練');
}));

test('從中間的和弦開始，不記等級', () => withPage(browser, {}, async page => {
  await page.see(() => document.querySelectorAll('#score .hit')[7].dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await startMidi(page, 7);
  for (const i of [7, 8]) { await turn(page, i); await strike(page, C_MAJOR_G1[i]); }
  await page.untilMessage(/練完了/);
  assert.equal(await mastery(page), '還沒練');
}));

test('錯音累加：重彈的也算，等級看最近一次', () => withPage(browser, {}, async page => {
  const bad = [C3, Eb4, G4, C5], run = async times => {
    await page.click('#tabs [data-view=practice]');
    await page.click('#goBtn');
    for (const [i, chord] of C_MAJOR_G1.entries()) {
      await turn(page, i);
      for (let k = 0; i === 0 && k < times; k++) {
        await page.press(bad);
        await page.until('標出錯音', async () => (await marksOn(page, [Eb4]))[0] === 'extra');
        await page.release(bad);
        await page.press([C3]); await page.release([C3]);  // 再按一下，清掉上一次的標示
      }
      await strike(page, chord);
    }
    await page.untilMessage(/整組完成/);
    return page.message();
  };
  await page.click('#inputs [data-i=midi]');
  assert.match(await run(2), /錯 2 顆音：熟練/);
  assert.equal(await mastery(page), '熟練');
  assert.match(await run(3), /錯 3 顆音：再加強/);
  assert.equal(await mastery(page), '再加強');
  assert.match(await run(0), /沒有錯音：非常熟練/);
  assert.equal(await mastery(page), '非常熟練');
  assert.equal(await mastery(page, 'C 大調 第一組', '模擬考'), '還沒練');
}));

test('提示模式：大調都看 C 大調、小調都看 c 小調的譜，一律用臨時記號', () => withPage(browser, {}, async page => {
  assert.deepEqual(await page.see(() => [...document.querySelectorAll('#presets button')].map(b => b.textContent)), ['學習', '提示']);
  for (const id of ['g1', 'g2', 'g3']) {
    await page.click(`#progs [data-id=${id}]`);
    await page.click('#presets [data-p=learn]');
    await page.click('#sigs [data-s=""]');
    const ref = {};
    for (const key of ['C 大調', 'c 小調']) {
      await chooseKey(page, key);
      ref[key] = [await drawing(page), await romans(page), await degrees(page)];
      assert.ok(ref[key].every(Boolean));
    }
    assert.notEqual(ref['C 大調'][0], ref['c 小調'][0]);
    await page.click('#sigs [data-s="1"]');                 // 選了調號也不影響提示模式
    await chooseKey(page, 'c 小調');
    assert.notEqual(await drawing(page), ref['c 小調'][0], 'c 小調用調號時譜本來不同');
    await page.click('#presets [data-p=hint]');
    for (const key of ['C 大調', 'c 小調', 'f♯ 小調', 'A♭ 大調', 'e♭ 小調']) {
      await chooseKey(page, key);
      const want = ref[key.includes('大調') ? 'C 大調' : 'c 小調'];
      assert.deepEqual([await drawing(page), await romans(page), await degrees(page)], want, `${id} ${key}`);
      assert.deepEqual(await answersOn(page), [], '不顯示琴鍵答案');
    }
  }
  await page.click('#presets [data-p=learn]');
  await chooseKey(page, 'f♯ 小調');
  assert.match(await romans(page), /^i /, '學習模式仍看本調的譜');
}));

test('提示模式：往上或往下移八度都算對，中途換方向算錯', () => withPage(browser, {}, async page => {
  await page.click('#presets [data-p=hint]');
  await chooseKey(page, 'a 小調');
  const chords = answer('a 小調', '第一組'), other = otherWay('a 小調', chords);
  await startMidi(page);
  await playThrough(page, other);
  assert.equal(await mastery(page, 'a 小調 第一組'), '非常熟練');
  await page.click('#tabs [data-view=practice]');
  await startMidi(page);
  await strike(page, chords[0]);
  await turn(page, 1);
  await page.press(other[1]);
  await page.untilMessage(/八度不對|低音不對|多了/);
  await page.release(other[1]);
  await strike(page, chords[1]);
  await turn(page, 2);
}));

test.skip('提示模式也能跟拍子（跟拍子暫時移除）', () => withPage(browser, {}, async page => {
  await page.click('#presets [data-p=hint]');
  await chooseKey(page, 'D 大調');
  await page.click('#pace [data-c=beat]');
  const chords = otherWay('D 大調', answer('D 大調', '第一組'));
  await startMidi(page);
  for (const [i, chord] of chords.entries()) { await turn(page, i); await strike(page, chord); }
  await page.untilMessage(/整組都跟上了.*非常熟練/);
}));

test('沒有跟拍子：看不到拍子選項，之前選過跟拍子的也改成等我彈對', () => withPage(browser, { seed: { user: '測試', cfg: { pace: 'beat', input: 'midi' } } }, async page => {
  assert.equal(await page.see(() => document.querySelector('#pace').getClientRects().length), 0);
  await page.click('#goBtn');
  await turn(page, 0);
  await strike(page, C_MAJOR_G1[0].map(m => m + 1));
  await page.untilMessage(/不對|多了|少了/);
  await new Promise(ok => setTimeout(ok, 1500));
  assert.doesNotMatch(await page.message(), /第 2 \/|預備/, '彈錯不會自己往下走');
  await strike(page, C_MAJOR_G1[0]);
  await page.untilMessage(/對了/);
}));

test('提示模式：錯 3 次之前不標出該彈哪個鍵', () => withPage(browser, {}, async page => {
  await page.click('#presets [data-p=hint]');
  await startMidi(page);
  for (let i = 1; i <= 3; i++) {
    await page.press([C3, Eb4, G4, C5]);
    await page.until('標出錯音', async () => (await marksOn(page, [Eb4]))[0] === 'extra');
    assert.deepEqual(await marksOn(page, [C3, E4]), ['good', i < 3 ? '' : 'miss']);
    await page.release([C3, Eb4, G4, C5]);
    if (i < 3) { await page.press([C3]); await page.release([C3]); await page.until('標示清掉', async () => (await marksOn(page, [Eb4]))[0] === ''); }
  }
}));

test('提示模式：練習中再點提示，已固定的八度不會解開', () => withPage(browser, {}, async page => {
  await page.click('#presets [data-p=hint]');
  const chords = answer('C 大調', '第一組'), other = otherWay('C 大調', chords);
  await startMidi(page);
  await strike(page, chords[0]);
  await turn(page, 1);
  await page.click('#presets [data-p=hint]');
  await page.press(other[1]);
  await page.untilMessage(/八度不對|低音不對|多了/);
}));

test('切到提示就不顯示音名，和模擬考相同', () => withPage(browser, {}, async page => {
  const label = () => page.see(() => document.querySelector('.k[data-m="62"]').textContent);
  await page.click('#toggles [data-t=names]');
  assert.equal(await label(), 'D');
  await page.click('#presets [data-p=hint]');
  assert.equal(await label(), '');
}));

test('提示模式用真琴往下移八度彈錯，琴鍵標在彈的位置', () => withPage(browser, {}, async page => {
  await page.see(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const A = await import(document.querySelector('script[type=module]').src.replace('app.js', 'audio.js'));
      await A.load();
      const c = new AudioContext(), out = c.createMediaStreamDestination();
      window.__play = notes => notes.forEach(m => A.renderNote(c, out, m, c.currentTime + 0.02, 1.3, 0.25));
      return out.stream;
    };
  });
  await page.click('#presets [data-p=hint]');
  await page.click('#inputs [data-i=mic]');
  await page.click('#goBtn');
  await turn(page, 0, 20000);
  await new Promise(ok => setTimeout(ok, 400));
  await page.see(() => window.__play([36, 53, 55, 60]));
  await page.untilMessage(/多了|不對|沒彈到/);
  assert.deepEqual(await marksOn(page, [C3, E4, G4, C5]), ['', '', '', '']);
  assert.deepEqual(await marksOn(page, [53]), ['extra']);
}));
