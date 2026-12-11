// 真琴校正頁：照指示在真琴上彈，統計麥克風判得準不準。聲音只在這台裝置上分析，不錄音、不上傳。
import { getContext, unlock } from './audio.js?v=20';
import { Mic } from './mic.js?v=20';
import { features } from './detect.js?v=20';
import { buildSet, rows, report, HEAD } from './calibrate-set.js?v=20';

const $ = id => document.getElementById(id);
const VERDICT = { ok: '麥克風判「對」', wrong: '麥克風判「錯」', unclear: '麥克風「沒聽清楚」' };
const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const isBlack = m => [1, 3, 6, 8, 10].includes(m % 12);
const name = m => NAMES[m % 12] + (Math.floor(m / 12) - 1);
const set = buildSet();
let at = 0, results = [], mic = null, timer = 0, locked = false;   // results[i]：第 i 題的結果，跳過的沒有

function show(id) { for (const s of ['intro', 'run', 'done']) $(s).hidden = s !== id; }
function msg(text, cls = '') { $('msg').textContent = text; $('msg').className = cls; }

function buildKeys() {
  const all = set.flatMap(q => q.play);
  const lo = Math.floor(Math.min(...all) / 12) * 12, hi = Math.ceil(Math.max(...all) / 12) * 12;   // 從 C 到 C，才不會看錯位置
  const whites = [];
  for (let m = lo; m <= hi; m++) if (!isBlack(m)) whites.push(m);
  const w = 100 / whites.length;
  for (let m = lo; m <= hi; m++) {
    const d = document.createElement('div');
    d.className = 'k ' + (isBlack(m) ? 'b' : 'w'); d.dataset.m = m;
    d.style.left = (isBlack(m) ? (whites.indexOf(m - 1) + 1) * w - w * 0.31 : whites.indexOf(m) * w) + '%';
    d.style.width = (isBlack(m) ? w * 0.62 : w) + '%';
    $('kbd').append(d);
  }
}
function ask() {
  locked = false;
  const q = set[at];
  $('count').textContent = `第 ${at + 1} / ${set.length} 題`;
  $('kind').textContent = q.want === 'ok' ? '正確的和弦' : `故意彈錯：${q.name}`;
  $('notes').textContent = `左手 ${name(q.play[0])}　右手 ${q.play.slice(1).map(name).join(' ')}`;
  for (const d of $('kbd').children) {
    const i = q.play.indexOf(+d.dataset.m);
    d.classList.toggle('ansL', i === 0); d.classList.toggle('ansR', i > 0);
    d.textContent = i >= 0 ? name(+d.dataset.m) : d.dataset.m === '60' ? '中央C' : d.dataset.m % 12 === 0 ? name(+d.dataset.m) : '';
  }
  $('back').disabled = at === 0;
  msg('照著亮起的鍵，先找好位置，再兩手同時彈，按住約 1 秒');
}
const round = v => Math.round(v * 1000) / 1000;
// 各音高的強度，每格一個字（0–z），調整判定時可以重算；還原不出琴聲
const pack = spec => { const max = Math.max(...spec) || 1; return Array.from(spec, v => Math.round((v / max) * 35).toString(36)).join(''); };
// 判定用到的數值，調整門檻時要看
function measure(buf, rate, expected) {
  const f = features(buf, rate, expected), top = expected.at(-1);
  const strongest = list => list.sort((a, b) => b.a - a.a).slice(0, 3).map(n => [n.m, round(n.a)]);
  return {
    spec: pack(f.spec), near: expected.map(m => round(f.near(m))), rel: expected.map(m => round(f.rel(m))), fit: round(f.fit),
    out: strongest(f.notes.filter(n => !n.inChord)), moved: strongest(f.notes.filter(n => n.inChord && !expected.includes(n.m) && n.m < top)),
  };
}
function heard(r, buf) {
  if (locked) return;
  locked = true;
  const q = set[at];
  results[at] = { cat: q.cat, expected: q.expected, play: q.play, verdict: r.verdict, ...measure(buf, getContext().sampleRate, q.expected) };
  msg(`${VERDICT[r.verdict]}　請放開，準備下一題`, r.verdict === q.want ? 'ok' : 'warn');
  timer = setTimeout(next, 1500);
}
function next() { clearTimeout(timer); if (at + 1 >= set.length) return finish(); at++; ask(); }

async function start() {
  unlock();                                             // iOS 規定要在點擊時啟動聲音
  show('run'); ask(); $('go').textContent = '開始';
  locked = true; msg('正在開啟麥克風…');
  const me = mic = new Mic({
    expected: () => [set[at].expected],
    onResult: (r, buf) => mic === me && heard(r, buf),
    onLevel: v => { $('meter').firstElementChild.style.transform = `scaleX(${v})`; },
    onState: s => { if (locked) return; if (s === 'hearing') msg('聽到了，請按住…'); if (s === 'waiting') msg('只聽到左手，右手也請一起按…'); if (s === 'short') msg('聲音太短，請按住約 1 秒再放開', 'warn'); },
  });
  try { await me.start(); } catch (e) {
    if (mic !== me) return;
    mic = null; show('intro');
    $('error').textContent = e.name === 'NotAllowedError' ? '沒有麥克風權限。請在 Safari 網址列的選單允許麥克風，再按一次開始。' : '無法開啟麥克風，請換 Safari 再試一次。';
    return;
  }
  if (mic !== me) return me.stop();
  ask();
}
function stopMic() { clearTimeout(timer); mic?.stop(); mic = null; }
function finish() {
  stopMic();
  const got = results.filter(Boolean);
  if (!got.length) { at = 0; results = []; $('error').textContent = '還沒有彈任何一題。'; return show('intro'); }
  show('done');
  $('sum').textContent = `彈了 ${got.length} 題，${got.filter((r) => r.verdict === (['right', 'low'].includes(r.cat) ? 'ok' : 'wrong')).length} 題判得對`;
  const line = (cells, tag) => { const tr = document.createElement('tr'); for (const c of cells) { const td = document.createElement(tag); td.textContent = c; tr.append(td); } return tr; };
  $('table').replaceChildren(line(HEAD, 'th'), ...rows(got).map(r => line(r, 'td')));
  $('text').value = report(got);
  $('copied').textContent = '';
}
async function copy() {
  $('text').select();
  let ok = false;
  try { await navigator.clipboard.writeText($('text').value); ok = true; } catch { ok = document.execCommand('copy'); }
  $('copied').textContent = ok ? '已複製' : '無法自動複製，請長按上面的文字，全選後拷貝';
}

$('go').onclick = () => { $('error').textContent = ''; start(); };
$('skip').onclick = () => { mic?.reset(); delete results[at]; next(); };
$('back').onclick = () => { mic?.reset(); clearTimeout(timer); if (at) at--; delete results[at]; ask(); };
$('again').onclick = () => { mic?.reset(); clearTimeout(timer); delete results[at]; ask(); };
$('end').onclick = finish;
$('copy').onclick = copy;
$('restart').onclick = () => { at = 0; results = []; show('intro'); };
// 離開畫面就關麥克風，結果先留著
document.addEventListener('visibilitychange', () => {
  if (!document.hidden || !mic) return;
  if (results[at] && at + 1 < set.length) at++;         // 這題已經彈完，回來從下一題繼續
  stopMic(); show('intro');
  $('go').textContent = '繼續'; $('error').textContent = '已暫停，按「繼續」接著彈。';
});

$('total').textContent = set.length;
buildKeys();
show('intro');
document.body.dataset.ready = '1';
