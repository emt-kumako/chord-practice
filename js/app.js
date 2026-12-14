import { GROUPS, PROGS, PAIRS, getKey, realize, noteName } from './theory.js?v=24';
import * as audio from './audio.js?v=24';
import { Mic } from './mic.js?v=24';
import { drawScore } from './score.js?v=24';
import { midiSupported, connect, judgeExact, Collector } from './midi.js?v=24';
import { timeline } from './beat.js?v=24';
import { wrongNotes, WHOLE, closest, LEVELS, levelOf, upgrade } from './grade.js?v=24';

const $ = id => document.getElementById(id);
const PRESETS = {
  learn: { staff: true, keys: true, roman: true, deg: true, inC: false },
  hint: { staff: true, keys: false, roman: true, deg: true, names: false, inC: true },   // 看 C 大調的譜移調
};
const STORE = 'chord-practice-v1';
let saved = {};
try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* 無法讀取就用預設 */ }
const cfg = Object.assign({ pair: 0, mode: 'M', prog: 'g1', show: { ...PRESETS.learn, names: false }, useSig: true, alt: {}, bpm: 60, input: 'mic', pace: 'wait', examN: 6, examG: ['g1', 'g2', 'g3'] }, saved.cfg);
let marks = migrate(saved.marks || {});                          // 熟練度：'pair-mode-prog' → {p: 練習, e: 模擬考}，見 grade.js
// 舊版按 8 小題記錄，換成按 3 大組
function migrate(old) {
  const out = {}, seen = new Set();
  for (const k in old) {
    const [p, m, g] = k.split('-');
    if (PROGS.some(x => x.id === g)) { out[k] = upgrade(old[k]); continue; }
    const id = `${p}-${m}-${g.slice(0, 2)}`, group = GROUPS.find(x => x.id === g.slice(0, 2));
    if (seen.has(id) || !group) continue;
    seen.add(id);
    const subs = group.progs.map(s => old[`${p}-${m}-${s.id}`]);
    if (!subs.every(Boolean)) continue;                 // 整組都練過才算
    out[id] = upgrade({ p: 1, e: subs.some(s => s.e === 'fail') ? 'fail' : subs.every(s => s.e === 'pass') && 'pass' });
  }
  return out;
}
// 打開時一律先顯示第一組、C 大調。跟拍子暫時移除：選項藏起來，一律等我彈對
Object.assign(cfg, { pair: 0, mode: 'M', prog: 'g1', pace: 'wait' });
// marks 是現在這個人的紀錄，others 是這台裝置上其他人的：名字 → 紀錄
let user = saved.user || '';
const others = new Map(saved.others || []);
// 舊版的「提示」「背譜」都不顯示譜和琴鍵，合併成現在的「提示」
if (cfg.show.inC === undefined) Object.assign(cfg.show, cfg.show.staff || cfg.show.keys ? { inC: false } : PRESETS.hint);
const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ cfg, marks, user, others: [...others] })); } catch { /* 私密瀏覽 */ } };

// 執行中的狀態
let view = 'practice', running = false, cur = 0, status = [], wrongs = 0, missed = 0, reveal = false, locked = false, dir = null;
let sel = new Set(), keyMarks = {}, lit = new Set(), exam = null, override = null, lastInfo = '';
let mic = null, playTimers = [], stepTimer = 0;
let midi = null, midiNames = [];
let beat = null, graded = false;                         // 跟拍子：進行中的狀態；譜上要不要標結果
if (cfg.input === 'midi' && !midiSupported()) cfg.input = 'mic';
const NO_MIDI = '這個瀏覽器不支援 MIDI。電腦請用 Chrome 或 Edge；iPad 的 Safari 請用「真琴」。';

const keyId = () => `${cfg.pair}-${cfg.mode}`;
const curKey = () => { const m = override || cfg.mode; return getKey(cfg.pair, m, !!cfg.alt[`${cfg.pair}-${m}`]); };
const curProg = () => PROGS.find(p => p.id === cfg.prog) || PROGS[0];
const chords = () => realize(curProg(), curKey());
const inExam = () => !!exam && !exam.finished;
const EXAM_SHOW = PRESETS.hint;
const inC = () => visible().inC;                          // 譜固定是 C 大調或 c 小調（臨時記號），學生自己移調
// 第 i 個和弦可以接受的彈法。移調時往下、往上移八度都可以，彈對一個和弦後就固定方向（真琴聽不準八度，不固定）
function targets(i) {
  const m = chords()[i].midis;
  if (!inC()) return [m];
  const down = curKey().shift < 0 ? m : m.map(n => n - 12), both = [down, down.map(n => n + 12)];
  return dir == null ? both : [both[dir]];
}
const answer = i => dir == null ? chords()[i].midis : targets(i)[0];   // 示範與答案
const lockDir = (r, i) => { if (inC() && cfg.input !== 'mic' && r.verdict === 'ok' && r.target) dir ??= r.target[0] === targets(i)[0][0] ? 0 : 1; };
const assess = (notes, i) => closest(targets(i).map(t => ({ ...judgeExact(notes, t), target: t })));
const onBeat = () => cfg.pace === 'beat' && !inExam();
const aim = () => beat ? Math.max(beat.target, 0) : cur;  // 現在彈的算哪一個和弦
const visible = () => inExam() ? EXAM_SHOW : cfg.show;

/* ---------- 畫面 ---------- */
function msg(text = '', cls = '') { $('msg').textContent = text; $('msg').className = cls; lastInfo = text; }

function render() {
  const onStage = view === 'practice' || inExam();
  $('stage').hidden = !onStage; $('panel').hidden = onStage;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.view === view));
  document.body.classList.toggle('running', running); document.body.classList.toggle('in-exam', inExam());
  const key = curKey(), par = getKey(cfg.pair, key.isMajor ? 'm' : 'M', !!cfg.alt[`${cfg.pair}-${key.isMajor ? 'm' : 'M'}`]);
  $('keyBtn').textContent = key.label;
  $('keyBtn').classList.toggle('minor', !key.isMajor); $('parBtn').classList.toggle('minor', !par.isMajor);
  $('parBtn').textContent = `⇄ ${par.text} ${par.isMajor ? '大調' : '小調'}`;
  $('altBtn').hidden = !key.hasAlt || inExam();
  if (key.hasAlt) $('altBtn').textContent = `換寫法：${getKey(key.pair, key.mode, !cfg.alt[`${key.pair}-${key.mode}`]).text}`;
  $('keyBtn').disabled = inExam(); $('parBtn').hidden = inExam();
  $('progs').querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.id === cfg.prog); b.disabled = inExam(); });
  if (!onStage) return;

  $('viewbar').hidden = inExam(); $('playGrp').hidden = inExam(); $('examBar').hidden = !inExam();
  if (inExam()) {
    $('examBar').querySelector('span').textContent = `第 ${exam.i + 1} / ${exam.list.length} 題　${curProg().title}`;
    $('examBar').querySelector('b').textContent = `請彈 ${key.label}`;
    $('examBar').querySelector('b').classList.toggle('minor', !key.isMajor);
  }
  const v = visible();
  for (const b of document.querySelectorAll('#toggles button')) { const on = !!cfg.show[b.dataset.t]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  for (const b of document.querySelectorAll('#presets button')) b.classList.toggle('on', PRESETS[b.dataset.p].inC === cfg.show.inC);
  for (const b of document.querySelectorAll('#sigs button')) { b.classList.toggle('on', !!b.dataset.s === (cfg.useSig && !inC())); b.disabled = inC(); }
  for (const b of document.querySelectorAll('#inputs button')) { b.classList.toggle('on', b.dataset.i === cfg.input); b.disabled = running; }
  for (const b of document.querySelectorAll('#pace button')) { b.classList.toggle('on', b.dataset.c === cfg.pace); b.disabled = running; }
  $('bpm').disabled = !!beat;
  // 作答中不能換，收起來讓出空間；考試作答過就不能換，免得一題混用兩種
  $('inputs').hidden = running || (inExam() && exam.res.length + exam.cur.length + exam.passed > 0);
  $('goBtn').textContent = running ? (inExam() ? '暫停' : '停止') : inExam() ? '開始作答' : '開始練習';
  $('goBtn').classList.toggle('stop', running);
  $('skipBtn').hidden = !running || inExam() || onBeat();
  $('meter').hidden = !mic;
  $('bpm').value = cfg.bpm; $('bpmOut').textContent = cfg.bpm;
  const slid = $('score').scrollLeft;
  const shown = inC() ? getKey(0, key.mode) : key, useSig = cfg.useSig && !inC();
  drawScore($('score'), { chords: realize(curProg(), shown), key: shown, useSig, show: v, current: cur, status, graded, onChord: pickChord, label: `${shown.label} ${curProg().title}` });
  $('score').scrollLeft = slid; followScore();
  if (useSig && !shown.vexKey && v.staff && !running && !lastInfo) msg('這個寫法的升降太多，沒有對應的調號，改用臨時記號顯示。', 'warn');
  paintKeys();
}

let kbdRange = '', shownCur = '';
// 寬高界線要跟 styles.css 的手機版面一致
const NARROW = matchMedia('(max-width:700px) and (min-height:501px)'), PHONE = matchMedia('(max-width:700px),(max-height:500px)');
addEventListener('resize', () => { shownCur = ''; followScore(); });
NARROW.addEventListener('change', () => render());
// 手機的譜比螢幕寬：換和弦時自動滑過去
function followScore() {
  const box = $('score'), mark = box.querySelector('.cur');
  if (box.scrollWidth <= box.clientWidth || !mark || shownCur === cfg.prog + cur) return;
  shownCur = cfg.prog + cur;
  const b = box.getBoundingClientRect(), m = mark.getBoundingClientRect();
  box.scrollTo({ left: box.scrollLeft + m.left - b.left - (b.width - m.width) / 3 });
}
function buildKeys() {
  const key = curKey(), split = NARROW.matches, isB = m => [1, 3, 6, 8, 10].includes(m % 12);
  let lo = 43 + key.shift, hi = 79 + key.shift;
  if (inC()) { if (key.shift < 0) hi += 12; else lo -= 12; } // 兩個方向都要彈得到
  if (isB(lo)) lo--; if (isB(hi)) hi++;
  if (kbdRange === `${lo}-${hi}-${split}`) return;
  kbdRange = `${lo}-${hi}-${split}`;
  const box = $('kbd'); box.replaceChildren();
  if (!split) return fillKeys(box, lo, hi, isB);
  // 手機直放：拆成高低兩排，琴鍵才夠寬。從 C 或 F 切開，那裡左邊沒有黑鍵
  const mid = (lo + hi) / 2, cut = Array.from({ length: hi - lo }, (_, i) => lo + 1 + i).filter(m => [0, 5].includes(m % 12)).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0];
  for (const [text, a, b] of [['▲ 高音', cut, hi], ['▼ 低音', lo, cut - 1]]) {
    const row = h('<div class="krow"></div>');
    box.append(h(`<div class="klabel">${text}</div>`), row);
    fillKeys(row, a, b, isB);
  }
}
function fillKeys(box, lo, hi, isB) {
  const whites = [];
  for (let m = lo; m <= hi; m++) if (!isB(m)) whites.push(m);
  const w = 100 / whites.length;
  for (let m = lo; m <= hi; m++) {
    const d = document.createElement('div');
    d.className = 'k ' + (isB(m) ? 'b' : 'w'); d.dataset.m = m;
    if (isB(m)) { d.style.left = (whites.indexOf(m - 1) + 1) * w - w * 0.31 + '%'; d.style.width = w * 0.62 + '%'; }
    else { d.style.left = whites.indexOf(m) * w + '%'; d.style.width = w + '%'; }
    box.append(d);
  }
}
const PC_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
function nameOf(m) {
  for (const c of chords()) for (const n of c.notes) if (n.midi % 12 === m % 12) return noteName(n);
  return PC_NAMES[m % 12];
}
function paintKeys() {
  buildKeys();
  const ch = chords()[cur], ans = answer(cur), show = ch && (visible().keys || reveal) && !lit.size;
  for (const d of $('kbd').querySelectorAll('.k')) {
    const m = +d.dataset.m, black = d.classList.contains('b');
    d.className = 'k ' + (black ? 'b' : 'w');
    d.textContent = cfg.show.names && !inExam() ? nameOf(m) : '';
    if (show && m === ans[0]) d.classList.add('ansL');
    else if (show && ans.includes(m)) d.classList.add('ansR');
    if (lit.has(m)) d.classList.add('lit');
    if (sel.has(m)) d.classList.add('sel');
    if (keyMarks[m]) d.classList.add(keyMarks[m]);
  }
}

/* ---------- 播放 ---------- */
function stopPlay() {
  playTimers.forEach(clearTimeout); playTimers = [];
  audio.stopAll(); lit.clear();
  if (override) override = null;
}
function ready() { const p = audio.unlock(); if (audio.sampleCount()[0] < audio.sampleCount()[1]) { msg('鋼琴聲載入中…'); return p.then(() => { if (lastInfo === '鋼琴聲載入中…') msg(); }); } return Promise.resolve(); }

// parts: [{mode, sbOnly}]
async function playSeq(parts) {
  stopPlay();
  if (running) stop();
  clearRun();
  render();
  const token = playTimers = [];
  await ready();
  if (token !== playTimers) return;
  const beat = 60 / cfg.bpm, ev = [];
  let t = 0;
  for (const p of parts) {
    override = p.mode;
    const list = chords();
    override = null;
    list.forEach((c, i) => {
      const midis = p.sb ? [c.bass.midi, c.right[2].midi] : c.midis;
      ev.push({ midis, at: t, dur: c.beats * beat * 0.97 });
      token.push(setTimeout(() => { override = parts.length > 1 ? p.mode : null; cur = i; lit = new Set(midis); render(); }, t * 1000 + 60));
      t += c.beats * beat;
    });
    t += beat;
  }
  audio.play(ev);
  token.push(setTimeout(() => { override = null; lit.clear(); cur = 0; render(); }, t * 1000));
}
async function playChord(i) {
  const token = playTimers;
  await ready();
  if (token !== playTimers) return;
  audio.play([{ midis: answer(i), at: 0, dur: 1.6 }]);
}
function pickChord(i) {
  if (inExam() || beat) return;
  if (!running) { stopPlay(); cur = i; keyMarks = {}; sel.clear(); render(); }
  if (!running || i === cur) playChord(i);
}

/* ---------- 練習／考試 ---------- */
function clearRun() { clearTimeout(stepTimer); status = []; graded = false; cur = 0; wrongs = 0; missed = 0; reveal = false; locked = false; dir = null; sel.clear(); keyMarks = {}; msg(); }
function prompt() {
  const list = chords(), n = `${list[cur].sec}　第 ${cur + 1} / ${list.length} 個和弦`;
  msg(beat ? n : ({ mic: `${n}：彈下去，按住約 1 秒`, midi: `${n}：請彈`, keys: `${n}：點 4 個琴鍵` })[cfg.input]);
}
async function start() {
  stopPlay();
  if (onBeat() && cfg.input === 'mic') return msg(NO_MIC_BEAT, 'warn');
  if (inExam() && exam.passed > cur) {                  // 上次剛彈對就暫停，這個和弦不用再彈
    if (cur + 1 < chords().length) cur++;
    else { finishQuestion(); if (!inExam()) return; }
  }
  if (!inExam()) { const from = cur; clearRun(); cur = from; }   // 先點譜上的和弦，就從那裡開始
  ready();
  running = true; shownCur = '';
  render();
  if (PHONE.matches) $(inExam() ? 'examBar' : 'score').scrollIntoView({ block: 'start' });
  if (cfg.input === 'mic') {
    msg('正在開啟麥克風…');
    const me = new Mic({
      expected: () => targets(cur),
      onResult: r => mic === me && !locked && handle(r),
      onLevel: v => { $('meter').firstElementChild.style.transform = `scaleX(${v})`; },
      onState: s => { if (locked) return; if (s === 'hearing') msg('聽到了，請按住…'); if (s === 'waiting' && !inExam()) msg('只聽到左手，右手也請一起按…'); if (s === 'short') msg('聲音太短，請按住約 1 秒再放開', 'warn'); },
    });
    mic = me;
    render();
    try { await me.start(); } catch (e) {
      if (mic === me) {
        mic = null; running = false; render();
        msg(e.name === 'NotAllowedError' ? '沒有麥克風權限。請在 Safari 網址列的選單允許麥克風，或改用「琴鍵」。' : '無法開啟麥克風，可以改用「琴鍵」作答。', 'bad');
      }
      return;
    }
    if (mic !== me) { me.stop(); return; }              // 等待授權時已按停止
  }
  if (cfg.input === 'midi') {
    msg('正在連接 MIDI 琴…'); render();
    try { await connectMidi(); } catch (e) {
      running = false; render();
      msg(midiSupported() ? '沒有 MIDI 權限。請在網址列左邊的網站設定允許 MIDI。' : NO_MIDI, 'bad');
      return;
    }
    if (!running) return;
    collector.reset();
    if (!midiNames.length && onBeat()) { running = false; render(); return msg('找不到 MIDI 琴。請接好 USB 線並開啟琴的電源，再按一次開始。', 'warn'); }
    if (!midiNames.length) { if (inExam() && !exam.t0) exam.t0 = performance.now(); render(); msg(NO_DEVICE, 'warn'); return; }
  }
  if (inExam() && !exam.t0) exam.t0 = performance.now();
  if (onBeat()) return startBeat();
  prompt(); render();
}
function stop() {
  running = false;
  if (beat) { beat.timers.forEach(clearTimeout); beat = null; audio.stopAll(); }
  mic?.stop(); mic = null;
  collector.reset();
  clearTimeout(stepTimer); locked = false;
  sel.clear(); keyMarks = {};
  msg();
}

/* 跟拍子：時間到就前進，彈錯也不停 */
const NO_MIC_BEAT = '跟拍子不能用真琴：前一個和弦的餘音會干擾麥克風判定。請改用 MIDI 或琴鍵。';
async function startBeat() {
  const run = beat = { target: -1, timers: [] };
  graded = true;
  msg('預備…'); render();
  await audio.wake();
  if (beat !== run) return;
  const list = chords(), tl = timeline(list, cur, cfg.bpm), t0 = audio.tick(tl.clicks);
  const at = (sec, fn) => run.timers.push(setTimeout(() => { if (beat === run) fn(); }, t0 + sec * 1000 - performance.now()));
  tl.clicks.filter(c => c.pre).forEach((c, k) => at(c.at, () => msg(`預備 ${k + 1}`)));
  for (const w of tl.windows) {
    at(w.openAt, () => {
      if (run.target < 0) {                             // 第一個和弦：預備時試彈過的不算
        if (!collector.held.size) collector.reset();
        run.target = w.i;
      } else { run.next = w.i; run.stale = new Set(sel); }
    });
    at(w.showAt, () => {
      if (run.target !== w.i) settleBeat(w.i, tl.early * 1000);
      run.target = cur = w.i; run.next = null;
      if (!status[cur]) keyMarks = {};                  // 提早彈的結果留著
      prompt(); render();
    });
  }
  at(tl.end, finishBeat);
}
// 目前的和弦時間到。next、earlyMs：下一個是第幾個和弦，以及多近彈的可以留給它
function settleBeat(next, earlyMs) {
  if (cfg.input === 'midi') collector.flush(next == null ? null : assess([...collector.held], next).target, earlyMs);
  else {
    const keep = [...sel].filter(m => next != null && targets(next).flat().includes(m) && !beat.stale?.has(m));
    if (sel.size - keep.length > 1) beatHit(sel);
    sel = new Set(keep);
  }
  status[beat.target] ??= 'late';
}
// 彈完一個和弦。快到下一拍時，可能是提早彈的下一個和弦
function beatHit(notes) {
  const judge = j => assess(notes, j), { target, next } = beat;
  const done = status[target] === 'ok';
  const i = next != null && (done || judge(target).verdict !== 'ok' && judge(next).verdict === 'ok') ? next : target;
  if (status[i] === 'ok') return;                       // 已經彈對了
  const r = judge(i);
  missed += wrongNotes(r);
  status[i] = r.verdict === 'ok' ? 'ok' : 'bad';
  lockDir(r, i);
  markKeys(r.target, r);
  render();
}
function finishBeat() {
  settleBeat();
  const n = s => status.filter(x => x === s).length;
  missed += n('late') * WHOLE;
  finishRun(chords().every((_, i) => status[i]), n('ok') === chords().length ? '整組都跟上了！' : `跟拍結束：對 ${n('ok')}、錯 ${n('bad')}、沒跟上 ${n('late')}`);
}
// 一組結束：從頭到尾沒有跳過（whole）才記等級
function finishRun(whole, text) {
  const done = status, rec = record(missed);
  if (whole) { (marks[`${keyId()}-${cfg.prog}`] ??= {}).p = rec; save(); text += `　${countText(rec)}`; }
  stop(); status = done; cur = 0;
  msg(text, whole && rec.n === 0 ? 'ok' : 'warn');
  render();
}
const record = n => (cfg.input === 'mic' ? { n, mic: true } : { n });
const countText = rec => `${rec.n ? `錯 ${rec.n} 顆音` : '沒有錯音'}：${LEVELS[levelOf(rec)].name}`;
// 把彈的結果標在琴鍵上。沒有顯示答案時，不標出漏彈的是哪個鍵
function markKeys(midis, r) {
  keyMarks = {};
  for (const m of midis) {
    if (!r.missing.includes(m)) keyMarks[m] = 'good';
    else if (visible().keys || reveal) keyMarks[m] = 'miss';
  }
  for (const m of r.extra) keyMarks[m] = 'extra';
}

/* MIDI 琴：琴自己會發聲，網站不重複出聲 */
const NO_DEVICE = '找不到 MIDI 琴。請接好 USB 線並開啟琴的電源，接上後會自動繼續。';
const collector = new Collector({
  expected: () => assess([...collector.held], aim()).target,
  ready: () => running && !locked && (!beat || beat.target >= 0),
  onChord: played,
});
async function connectMidi() {
  if (midi) return;
  if (!midiSupported()) throw new Error('unsupported');
  midi = await connect({
    onNote({ on, note }) {
      const active = running && cfg.input === 'midi';
      if (on) {
        if (active) {
          if (!locked && Object.keys(keyMarks).length) { keyMarks = {}; if (status[cur] === 'bad' && !inExam() && !beat) { status[cur] = undefined; render(); } }
          collector.noteOn(note);
        } else collector.held.add(note);
      } else collector.noteOff(note);
      sel = active || !running ? new Set(collector.held) : sel;
      paintKeys();
    },
    onDevices(names) {
      const had = midiNames.length; midiNames = names;
      if (!names.length) { collector.held.clear(); collector.reset(); }
      if (!running || cfg.input !== 'midi' || !midi) return;
      if (had && !names.length && beat) { stop(); clearRun(); render(); return msg('MIDI 琴斷線了，已停止。接好後再按一次開始。', 'bad'); }
      if (had && !names.length) msg('MIDI 琴斷線了。' + NO_DEVICE, 'bad');
      if (!had && names.length) prompt();
    },
  });
}

function played(notes) { if (beat) beatHit(notes); else handle(assess(notes, cur)); }
function explain(r, ans) {
  if (r.octaveOnly && !r.bassWrong && !r.sopWrong) return '音名對，但有音的八度不對';
  const p = [];
  if (r.bassWrong) p.push('低音不對');
  if (r.sopWrong) p.push('高音旋律不對');
  const ex = [...new Set(r.extra.map(nameOf))];
  if (ex.length) p.push(`多了 ${ex.join('、')}`);
  const inner = r.missing.filter(m => !(r.bassWrong && m === ans[0]) && !(r.sopWrong && m === ans.at(-1)));
  if (inner.length && visible().keys) p.push(`少了 ${inner.map(nameOf).join('、')}`);
  else if (inner.length) p.push('有音沒彈到');
  return p.join('，') || '再試一次';
}
// 考完列出的錯誤：只寫音名，同名的音同時多彈又漏彈就是八度不對
function describe(r) {
  const ex = [...new Set(r.extra.map(nameOf))], mi = [...new Set(r.missing.map(nameOf))], oct = ex.filter(n => mi.includes(n)), p = [];
  if (ex.length > oct.length) p.push(`多彈 ${ex.filter(n => !oct.includes(n)).join('、')}`);
  if (mi.length > oct.length) p.push(`漏彈 ${mi.filter(n => !oct.includes(n)).join('、')}`);
  if (oct.length) p.push(`${oct.join('、')} 八度不對`);
  return p.join('，') || '有錯誤';
}
function handle(r) {
  if (r.verdict === 'unclear') { msg('沒聽清楚，請再彈一次', 'warn'); return; }
  const list = chords(), ok = r.verdict === 'ok';
  if (inExam()) {                                       // 只說全對或有錯，錯在哪考完才看
    lockDir(r, cur);
    if (ok) { exam.passed = cur + 1; status[cur] = 'done'; msg('全對', 'ok'); return advance(400); }
    exam.cur[cur] = (exam.cur[cur] ?? 0) + wrongNotes(r);
    (exam.why[cur] ??= []).push(describe(r));
    msg('有錯誤，請再彈一次', 'bad');
    return render();
  }
  lockDir(r, cur);
  const ans = r.target || answer(cur);
  if (!ok && wrongs === 2) reveal = true;               // 第 3 次彈錯
  markKeys(ans, r);
  if (ok) {
    status[cur] = 'ok'; msg('對了！', 'ok');
    return advance(cfg.input === 'midi' ? 350 : 650);
  }
  status[cur] = 'bad'; wrongs++; missed += wrongNotes(r);
  let t = explain(r, ans);
  if (wrongs === 3) { t += '。聽一次正確的聲音'; stepTimer = setTimeout(() => { keyMarks = {}; sel.clear(); playChord(cur); render(); }, 900); }
  msg(t, 'bad');
  render();
}
function advance(ms) {
  locked = true; render();
  stepTimer = setTimeout(() => {
    locked = false; sel.clear(); keyMarks = {}; wrongs = 0; reveal = false;
    if (cur + 1 < chords().length) { cur++; prompt(); render(); return; }
    if (inExam()) return finishQuestion();
    const whole = chords().every((_, i) => status[i] === 'ok');
    finishRun(whole, whole ? '整組完成！' : '練完了，有些和弦沒練到或跳過，這次不記等級。');
  }, ms);
}
function skip() {
  if (!running || locked) return;
  status[cur] = 'bad'; advance(0);
}

/* 點琴鍵 */
$('kbd').addEventListener('pointerdown', e => {
  const d = e.target.closest('.k');
  if (!d) return;
  e.preventDefault();
  const m = +d.dataset.m;
  ready().then(() => audio.play([{ midis: [m], at: 0, dur: 0.9 }]));
  if (!running || cfg.input !== 'keys' || locked || beat?.target < 0) {
    d.classList.add('lit'); setTimeout(() => d.classList.remove('lit'), 250);
    return;
  }
  if (Object.keys(keyMarks).length) { keyMarks = {}; sel.clear(); if (status[cur] === 'bad' && !beat) status[cur] = undefined; }
  sel.has(m) ? sel.delete(m) : sel.add(m);
  const exp = chords()[aim()].midis;
  if (sel.size < exp.length) { paintKeys(); return; }
  const notes = [...sel];
  sel.clear();
  played(notes);
});
$('kbd').addEventListener('contextmenu', e => e.preventDefault());

/* ---------- 模擬考 ---------- */
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; }

function showExamSetup() {
  const c = h(`<div class="card"><h2>模擬考</h2><div>譜固定是 C 大調，請移到題目指定的調彈，往上或往下移都可以。每個和弦都要彈到全對才前進，作答時只會說「全對」或「有錯誤」，考完才看錯在哪裡；沒聽清楚可以重彈。</div>
    <h3>範圍（可複選）</h3><div class="row" id="xg">${GROUPS.map(g => `<button data-g="${g.id}">${g.title}　${g.sub}</button>`).join('')}</div>
    <h3>題數</h3><div class="row" id="xn">${[6, 12, 24].map(n => `<button data-n="${n}">${n === 24 ? '全部 24 調' : n + ' 題'}</button>`).join('')}</div>
    <h3>作答方式</h3><div class="row" id="xi"><button data-i="mic">🎤 真琴</button><button data-i="midi">🎹 MIDI</button><button data-i="keys">👆 螢幕琴鍵</button></div><div id="xmsg" style="color:var(--bad);margin-top:8px"></div>
    <button class="primary" id="xgo">開始考試</button></div>`);
  const sync = () => {
    c.querySelectorAll('[data-g]').forEach(b => b.classList.toggle('on', cfg.examG.includes(b.dataset.g)));
    c.querySelectorAll('[data-n]').forEach(b => b.classList.toggle('on', +b.dataset.n === cfg.examN));
    c.querySelectorAll('[data-i]').forEach(b => b.classList.toggle('on', b.dataset.i === cfg.input));
    c.querySelector('#xgo').disabled = !cfg.examG.length;
    save();
  };
  c.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.g) cfg.examG = cfg.examG.includes(b.dataset.g) ? cfg.examG.filter(x => x !== b.dataset.g) : [...cfg.examG, b.dataset.g];
    else if (b.dataset.n) cfg.examN = +b.dataset.n;
    else if (b.dataset.i) { const no = b.dataset.i === 'midi' && !midiSupported(); c.querySelector('#xmsg').textContent = no ? NO_MIDI : ''; if (!no) cfg.input = b.dataset.i; }
    else if (b.id === 'xgo') return beginExam();
    sync();
  });
  sync(); $('panel').replaceChildren(c);
}
function beginExam() {
  const keys = [], progs = PROGS.filter(p => cfg.examG.includes(p.id));
  PAIRS.forEach((_, p) => keys.push([p, 'M'], [p, 'm']));
  const bag = [];
  while (bag.length < cfg.examN) bag.push(...shuffle([...progs]));
  const list = shuffle(keys).slice(0, cfg.examN).map(([pair, mode], i) => ({ pair, mode, prog: bag[i].id }));
  exam = { list, i: 0, res: [], cur: [], why: [], passed: 0, t0: 0, finished: false, back: { pair: cfg.pair, mode: cfg.mode, prog: cfg.prog } };
  $('examBar').replaceChildren(h('<span></span>'), h('<b class="ask"></b>'), h('<button id="quitQ">放棄這題</button>'), h('<button id="quitX" style="margin-left:0">結束考試</button>'));
  $('quitQ').onclick = () => { if (locked) return; collector.reset(); mic?.reset(); finishQuestion(); };
  $('quitX').onclick = () => endExam();
  loadQuestion();
  start();
}
function loadQuestion() {
  const q = exam.list[exam.i];
  Object.assign(cfg, { pair: q.pair, mode: q.mode, prog: q.prog });
  exam.cur = []; exam.why = []; exam.passed = 0; exam.t0 = 0;
  clearRun();
  render();
}
function finishQuestion() {
  const q = exam.list[exam.i], n = chords().length;
  // 每次彈錯都累加；放棄時還沒彈對的和弦，每個再加 4 顆
  const wrong = Array.from({ length: n }, (_, i) => (exam.cur[i] ?? 0) + (i < exam.passed ? 0 : WHOLE)), rec = record(wrong.reduce((a, b) => a + b));
  exam.res.push({ ...q, wrong, rec, why: exam.why, sec: exam.t0 ? (performance.now() - exam.t0) / 1000 : 0 });
  (marks[`${q.pair}-${q.mode}-${q.prog}`] ??= {}).e = rec;
  save();
  if (++exam.i >= exam.list.length) { exam.i--; return endExam(); }
  loadQuestion();
  if (running) { exam.t0 = performance.now(); prompt(); }
}
function endExam() {
  stop();
  const x = exam;
  x.finished = true; exam = null;
  Object.assign(cfg, x.back); clearRun(); save();
  view = 'exam'; render();
  if (!x.res.length) return showExamSetup();
  const sum = ['top', 'good', 'more'].map(l => `${LEVELS[l].name} ${x.res.filter(r => levelOf(r.rec) === l).length}`).join('　');
  const c = h(`<div class="card"><h2>${x.res.length} 題：${sum}</h2><div class="res"></div><button class="primary">再考一次</button></div>`);
  for (const r of x.res) {
    const pr = PROGS.find(p => p.id === r.prog), k = getKey(r.pair, r.mode, !!cfg.alt[`${r.pair}-${r.mode}`]);
    const go = h('<button>看譜練習</button>');
    go.onclick = () => jump(r.pair, r.mode, r.prog);
    const why = r.why.map((list, i) => {
      if (!list) return '';
      const n = new Map();
      for (const t of list) n.set(t, (n.get(t) || 0) + 1);
      return `<div>第 ${i + 1} 個和弦：${[...n].map(([t, k]) => t + (k > 1 ? `（${k} 次）` : '')).join('；')}</div>`;
    }).join('');
    c.querySelector('.res').append(h(`<b style="color:var(--${LEVELS[levelOf(r.rec)].color})">${k.label}</b>`), h(`<span>${pr.title} <span class="m">${r.wrong.map((v, i) => (i && pr.chords[i].start ? '｜' : '') + (v ? '✗' : '✓')).join('')}</span> ${countText(r.rec)}${why && `<span class="why">${why}</span>`}</span>`), h(`<span>${r.sec.toFixed(0)} 秒</span>`), go);
  }
  c.querySelector('.primary').onclick = showExamSetup;
  $('panel').replaceChildren(c);
}

/* ---------- 熟練度 ---------- */
function showGrid() {
  const who = h('<div class="who"><b></b><button id="userBtn">換使用者</button></div>');
  who.firstChild.textContent = user ? `${user} 的熟練度` : '熟練度';
  who.lastChild.onclick = askUser;
  const cell = (k, g, x = {}) => {
    const [p, e] = [x.p, x.e].map(rec => ({ level: levelOf(rec), mic: rec?.mic && rec.n != null }));
    const name = y => LEVELS[y.level].name + (y.mic ? '（真琴）' : ''), half = y => `<i class="lv-${y.level}">${y.mic ? '🎤' : ''}</i>`;
    return `<td><button data-p="${k.pair}" data-m="${k.mode}" data-g="${g.id}" aria-label="${k.label} ${g.title} 練習：${name(p)}，模擬考：${name(e)}">${half(p)}${half(e)}</button></td>`;
  };
  const rows = PAIRS.flatMap((_, p) => ['M', 'm'].map(m => getKey(p, m, !!cfg.alt[`${p}-${m}`])));
  const box = h(`<div style="width:100%;max-width:900px"><div class="legend">${Object.entries(LEVELS).map(([l, x]) => `<span><i class="lv-${l}"></i>${x.name}</span>`).join('')}<span>每格左邊是練習、右邊是模擬考　🎤 真琴，僅供參考</span></div>
  <table><thead><tr><th></th>${PROGS.map(p => `<th>${p.title}　${p.sub}</th>`).join('')}</tr></thead><tbody>
  ${rows.map(k => `<tr><th class="kn">${k.label}</th>${PROGS.map(g => cell(k, g, marks[`${k.pair}-${k.mode}-${g.id}`])).join('')}</tr>`).join('')}</tbody></table></div>`);
  box.addEventListener('click', e => { const b = e.target.closest('td button'); if (b) jump(+b.dataset.p, b.dataset.m, b.dataset.g); });
  box.prepend(who);
  $('panel').replaceChildren(box);
}
function jump(pair, mode, prog) { Object.assign(cfg, { pair, mode, prog }); save(); setView('practice'); }

/* ---------- 使用者 ---------- */
function askUser() {
  $('userTitle').textContent = user ? '換使用者' : '請輸入你的名字';
  $('userOk').textContent = user ? '新增' : '開始使用';
  $('userClose').hidden = $('userRename').hidden = !user;
  $('userName').value = '';
  $('userList').replaceChildren(...[...others.keys()].map(n => { const b = document.createElement('button'); b.type = 'button'; b.textContent = n; b.onclick = () => switchUser(n); return b; }));
  $('userNote').textContent = '名字和紀錄只存在這台裝置的這個瀏覽器，不會上傳。';
  $('userDlg').showModal();
}
// 第一個輸入名字的人，接收這台裝置原本的紀錄
function switchUser(name) {
  if (user && name !== user) { others.set(user, marks); marks = others.get(name) || {}; }
  others.delete(name);
  user = name;
  userDone();
}
function userDone() { save(); $('userDlg').close(); if (view === 'grid') showGrid(); }
const typedName = () => $('userName').value.trim();
$('userForm').onsubmit = e => { e.preventDefault(); if (typedName()) switchUser(typedName()); };
$('userRename').onclick = () => {
  const name = typedName();
  if (!name) return $('userName').focus();
  if (others.has(name)) { $('userNote').textContent = `已經有「${name}」了，請換一個名字。`; return; }
  user = name; userDone();
};
$('userClose').onclick = () => $('userDlg').close();
// 第一次一定要輸入名字，按 Esc 也不能跳過
$('userDlg').oncancel = e => { if (!user) e.preventDefault(); };
$('userDlg').onclose = () => { if (!user) askUser(); };

/* ---------- 操作 ---------- */
function setView(v) {
  if (inExam()) return endExam();                        // 考到一半離開＝結束考試，看結果
  stopPlay(); if (running) stop();
  clearRun(); view = v; render();
  if (v === 'exam') showExamSetup();
  if (v === 'grid') showGrid();
}
function change(fn) { stopPlay(); if (running) stop(); clearRun(); fn(); save(); if (view !== 'practice') setView('practice'); else render(); }

for (const g of GROUPS) {
  const b = h(`<button data-id="${g.id}">${g.title}<span class="sub">　${g.sub}</span></button>`);
  b.onclick = () => change(() => { cfg.prog = g.id; });
  $('progs').append(b);
}
$('tabs').onclick = e => { const v = e.target.dataset.view; if (v) setView(v); };
$('parBtn').onclick = () => change(() => { cfg.mode = cfg.mode === 'M' ? 'm' : 'M'; });
$('altBtn').onclick = () => change(() => { cfg.alt[keyId()] = !cfg.alt[keyId()]; });
$('keyBtn').onclick = () => {
  $('keyList').replaceChildren(...PAIRS.map((_, p) => {
    const d = h('<div class="kp"></div>');
    for (const m of ['M', 'm']) {
      const k = getKey(p, m, !!cfg.alt[`${p}-${m}`]), b = h(`<button aria-label="${k.label}">${k.text}</button>`);
      b.classList.toggle('minor', m === 'm');
      b.classList.toggle('on', p === cfg.pair && m === cfg.mode);
      b.onclick = () => { $('keyDlg').close(); change(() => { cfg.pair = p; cfg.mode = m; }); };
      d.append(b);
    }
    return d;
  }));
  $('keyDlg').showModal();
};
$('keyClose').onclick = () => $('keyDlg').close();
$('presets').onclick = e => { const p = e.target.dataset.p; if (p) { Object.assign(cfg.show, PRESETS[p]); save(); render(); } };
$('toggles').onclick = e => { const t = e.target.dataset.t; if (t) { cfg.show[t] = !cfg.show[t]; save(); render(); } };
$('sigs').onclick = e => { if ('s' in e.target.dataset) { cfg.useSig = !!e.target.dataset.s; msg(); save(); render(); } };
$('inputs').onclick = e => { const i = e.target.dataset.i; if (!i || running) return; if (i === 'midi' && !midiSupported()) return msg(NO_MIDI, 'warn'); cfg.input = i; paceNote(); save(); render(); };
$('pace').onclick = e => { const c = e.target.dataset.c; if (c && !running) { cfg.pace = c; paceNote(); save(); render(); } };
function paceNote() { if (cfg.pace === 'beat' && cfg.input === 'mic') msg(NO_MIC_BEAT, 'warn'); else msg(); }
$('bpm').oninput = e => { cfg.bpm = +e.target.value; $('bpmOut').textContent = cfg.bpm; save(); };
$('playAll').onclick = () => playSeq([{ mode: cfg.mode }]);
$('playSB').onclick = () => playSeq([{ mode: cfg.mode, sb: true }]);
$('playCmp').onclick = () => playSeq([{ mode: 'M' }, { mode: 'm' }]);
$('goBtn').onclick = () => { if (running) { stop(); if (!inExam()) clearRun(); render(); } else start(); };
$('skipBtn').onclick = skip;
document.addEventListener('visibilitychange', () => { if (document.hidden) { stopPlay(); if (running) { stop(); if (!inExam()) clearRun(); msg('已暫停，按開始繼續。', 'warn'); render(); } } });

audio.setSession('playback');
render();
if (!user) askUser();
