import { GROUPS, PROGS, PAIRS, getKey, realize, noteName } from './theory.js?v=7';
import * as audio from './audio.js?v=7';
import { Mic } from './mic.js?v=7';
import { drawScore } from './score.js?v=7';
import { midiSupported, connect, judgeExact, Collector } from './midi.js?v=7';

const $ = id => document.getElementById(id);
const PRESETS = {
  learn: { staff: true, keys: true, roman: true, deg: true },
  hint: { staff: false, keys: false, roman: true, deg: true },
  memo: { staff: false, keys: false, roman: false, deg: false },
};
const STORE = 'chord-practice-v1';
let saved = {};
try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* 無法讀取就用預設 */ }
const cfg = Object.assign({ pair: 0, mode: 'M', prog: 'g1', show: { ...PRESETS.learn, names: false }, useSig: true, alt: {}, bpm: 60, input: 'mic', examN: 6, examG: ['g1', 'g2', 'g3'] }, saved.cfg);
const marks = migrate(saved.marks || {});                        // 熟練度：'pair-mode-prog' → {p, e}
// 舊版按 8 小題記錄，換成按 3 大組
function migrate(old) {
  const out = {}, seen = new Set();
  for (const k in old) {
    const [p, m, g] = k.split('-');
    if (PROGS.some(x => x.id === g)) { out[k] = old[k]; continue; }
    const id = `${p}-${m}-${g.slice(0, 2)}`, group = GROUPS.find(x => x.id === g.slice(0, 2));
    if (seen.has(id) || !group) continue;
    seen.add(id);
    const subs = group.progs.map(s => old[`${p}-${m}-${s.id}`]);
    if (!subs.every(Boolean)) continue;                 // 整組都練過才算
    out[id] = { p: 1 };
    if (subs.some(s => s.e === 'fail')) out[id].e = 'fail'; else if (subs.every(s => s.e === 'pass')) out[id].e = 'pass';
  }
  return out;
}
if (!PROGS.some(p => p.id === cfg.prog)) cfg.prog = cfg.prog.slice(0, 2);
const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ cfg, marks })); } catch { /* 私密瀏覽 */ } };

// 執行中的狀態
let view = 'practice', running = false, cur = 0, status = [], wrongs = 0, reveal = false, locked = false;
let sel = new Set(), keyMarks = {}, lit = new Set(), exam = null, override = null, lastInfo = '';
let mic = null, playTimers = [], stepTimer = 0;
let midi = null, midiNames = [];
if (cfg.input === 'midi' && !midiSupported()) cfg.input = 'mic';
const NO_MIDI = '這個瀏覽器不支援 MIDI。電腦請用 Chrome 或 Edge；iPad 的 Safari 請用「真琴」。';

const keyId = () => `${cfg.pair}-${cfg.mode}`;
const curKey = () => { const m = override || cfg.mode; return getKey(cfg.pair, m, !!cfg.alt[`${cfg.pair}-${m}`]); };
const curProg = () => PROGS.find(p => p.id === cfg.prog) || PROGS[0];
const chords = () => realize(curProg(), curKey());
const inExam = () => !!exam && !exam.finished;
const visible = () => inExam() ? PRESETS.memo : cfg.show;

/* ---------- 畫面 ---------- */
function msg(text = '', cls = '') { $('msg').textContent = text; $('msg').className = cls; lastInfo = text; }

function render() {
  const onStage = view === 'practice' || inExam();
  $('stage').hidden = !onStage; $('panel').hidden = onStage;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.view === view));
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
  if (inExam()) $('examBar').firstChild.textContent = `第 ${exam.i + 1} / ${exam.list.length} 題　${key.label}　${curProg().title}`;
  const v = visible();
  for (const b of document.querySelectorAll('#toggles button')) { const on = !!cfg.show[b.dataset.t]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  for (const b of document.querySelectorAll('#presets button')) b.classList.toggle('on', Object.entries(PRESETS[b.dataset.p]).every(([k, x]) => cfg.show[k] === x));
  for (const b of document.querySelectorAll('#sigs button')) b.classList.toggle('on', !!b.dataset.s === cfg.useSig);
  for (const b of document.querySelectorAll('#inputs button')) { b.classList.toggle('on', b.dataset.i === cfg.input); b.disabled = running; }
  $('goBtn').textContent = running ? (inExam() ? '暫停' : '停止') : inExam() ? '開始作答' : '開始練習';
  $('goBtn').classList.toggle('stop', running);
  $('skipBtn').hidden = !running || inExam();
  $('meter').hidden = !mic;
  $('bpm').value = cfg.bpm; $('bpmOut').textContent = cfg.bpm;
  drawScore($('score'), { chords: chords(), key, useSig: cfg.useSig, show: v, current: cur, status, onChord: pickChord, label: `${key.label} ${curProg().title}` });
  if (cfg.useSig && !key.vexKey && v.staff && !running && !lastInfo) msg('這個寫法的升降太多，沒有對應的調號，改用臨時記號顯示。', 'warn');
  paintKeys();
}

let kbdRange = '';
function buildKeys() {
  const key = curKey(), isB = m => [1, 3, 6, 8, 10].includes(m % 12);
  let lo = 43 + key.shift, hi = 79 + key.shift;
  if (isB(lo)) lo--; if (isB(hi)) hi++;
  if (kbdRange === lo + '-' + hi) return;
  kbdRange = lo + '-' + hi;
  const box = $('kbd'); box.replaceChildren();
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
  const ch = chords()[cur], show = ch && (visible().keys || reveal) && !lit.size;
  for (const d of $('kbd').children) {
    const m = +d.dataset.m, black = d.classList.contains('b');
    d.className = 'k ' + (black ? 'b' : 'w');
    d.textContent = cfg.show.names && !inExam() ? nameOf(m) : '';
    if (show && m === ch.bass.midi) d.classList.add('ansL');
    if (show && ch.right.some(n => n.midi === m)) d.classList.add('ansR');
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
  audio.play([{ midis: chords()[i].midis, at: 0, dur: 1.6 }]);
}
function pickChord(i) {
  if (inExam()) return;
  if (!running) { stopPlay(); cur = i; keyMarks = {}; sel.clear(); render(); }
  if (!running || i === cur) playChord(i);
}

/* ---------- 練習／考試 ---------- */
function clearRun() { clearTimeout(stepTimer); status = []; cur = 0; wrongs = 0; reveal = false; locked = false; sel.clear(); keyMarks = {}; msg(); }
function prompt() {
  const list = chords(), n = `${list[cur].sec}　第 ${cur + 1} / ${list.length} 個和弦`;
  msg(({ mic: `${n}：彈下去，按住約 1 秒`, midi: `${n}：請彈`, keys: `${n}：點 4 個琴鍵` })[cfg.input]);
}
async function start() {
  stopPlay();
  if (!inExam()) { const from = cur; clearRun(); cur = from; }   // 先點譜上的和弦，就從那裡開始
  ready();
  running = true;
  if (cfg.input === 'mic') {
    msg('正在開啟麥克風…');
    const me = new Mic({
      expected: () => chords()[cur].midis,
      onResult: r => mic === me && !locked && handle(r),
      onLevel: v => { $('meter').firstElementChild.style.transform = `scaleX(${v})`; },
      onState: s => { if (locked) return; if (s === 'hearing') msg('聽到了，請按住…'); if (s === 'short') msg('聲音太短，請按住約 1 秒再放開', 'warn'); },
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
    if (!midiNames.length) { if (inExam() && !exam.t0) exam.t0 = performance.now(); render(); msg(NO_DEVICE, 'warn'); return; }
  }
  if (inExam() && !exam.t0) exam.t0 = performance.now();
  prompt(); render();
}
function stop() {
  running = false;
  mic?.stop(); mic = null;
  collector.reset();
  clearTimeout(stepTimer); locked = false;
  sel.clear(); keyMarks = {};
  msg();
}

/* MIDI 琴：琴自己會發聲，網站不重複出聲 */
const NO_DEVICE = '找不到 MIDI 琴。請接好 USB 線並開啟琴的電源，接上後會自動繼續。';
const collector = new Collector({
  expected: () => chords()[cur].midis,
  ready: () => running && !locked,
  onChord: notes => handle(judgeExact(notes, chords()[cur].midis)),
});
async function connectMidi() {
  if (midi) return;
  if (!midiSupported()) throw new Error('unsupported');
  midi = await connect({
    onNote({ on, note }) {
      const active = running && cfg.input === 'midi';
      if (on) {
        if (active) {
          if (!locked && Object.keys(keyMarks).length) { keyMarks = {}; if (status[cur] === 'bad' && !inExam()) { status[cur] = undefined; render(); } }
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
      if (had && !names.length) msg('MIDI 琴斷線了。' + NO_DEVICE, 'bad');
      if (!had && names.length) prompt();
    },
  });
}

function explain(r) {
  if (r.octaveOnly && !r.bassWrong && !r.sopWrong) return '音名對，但有音的八度不對';
  const p = [];
  if (r.bassWrong) p.push('低音不對');
  if (r.sopWrong) p.push('高音旋律不對');
  const ex = [...new Set(r.extra.map(nameOf))];
  if (ex.length) p.push(`多了 ${ex.join('、')}`);
  const inner = r.missing.filter(m => !(r.bassWrong && m === chords()[cur].bass.midi) && !(r.sopWrong && m === chords()[cur].right[2].midi));
  if (inner.length && visible().keys) p.push(`少了 ${inner.map(nameOf).join('、')}`);
  else if (inner.length) p.push('有音沒彈到');
  return p.join('，') || '再試一次';
}
function handle(r) {
  if (r.verdict === 'unclear') { msg('沒聽清楚，請再彈一次', 'warn'); return; }
  const list = chords(), ok = r.verdict === 'ok';
  if (inExam()) {
    exam.cur.push(ok); status[cur] = 'done';
    msg('已記錄');
    return advance(400);
  }
  keyMarks = {};
  if (ok) {
    for (const m of list[cur].midis) keyMarks[m] = 'good';
    status[cur] = 'ok'; msg('對了！', 'ok');
    return advance(cfg.input === 'midi' ? 350 : 650);
  }
  for (const m of list[cur].midis) keyMarks[m] = r.missing.includes(m) ? 'miss' : 'good';
  for (const m of r.extra) keyMarks[m] = 'extra';
  status[cur] = 'bad'; wrongs++;
  let t = explain(r);
  if (wrongs === 3) { reveal = true; t += '。聽一次正確的聲音'; stepTimer = setTimeout(() => { keyMarks = {}; sel.clear(); playChord(cur); render(); }, 900); }
  msg(t, 'bad');
  render();
}
function advance(ms) {
  locked = true; render();
  stepTimer = setTimeout(() => {
    locked = false; sel.clear(); keyMarks = {}; wrongs = 0; reveal = false;
    if (cur + 1 < chords().length) { cur++; prompt(); render(); return; }
    if (inExam()) return finishQuestion();
    const clean = status.every(s => s === 'ok') && chords().every((_, i) => status[i] === 'ok');
    if (clean) { (marks[`${keyId()}-${cfg.prog}`] ??= {}).p = 1; save(); }
    const done = status;
    stop(); status = done; cur = 0;
    msg(clean ? '整組完成！可以換平行調再練一次。' : '練完了，有些和弦沒練到或跳過。', clean ? 'ok' : 'warn');
    render();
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
  if (!running || cfg.input !== 'keys' || locked) {
    d.classList.add('lit'); setTimeout(() => d.classList.remove('lit'), 250);
    return;
  }
  if (Object.keys(keyMarks).length) { keyMarks = {}; sel.clear(); if (status[cur] === 'bad') status[cur] = undefined; }
  sel.has(m) ? sel.delete(m) : sel.add(m);
  const exp = chords()[cur].midis;
  if (sel.size < exp.length) { paintKeys(); return; }
  const r = judgeExact(sel, exp);
  sel.clear();
  handle(r);
});
$('kbd').addEventListener('contextmenu', e => e.preventDefault());

/* ---------- 模擬考 ---------- */
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; }

function showExamSetup() {
  const c = h(`<div class="card"><h2>模擬考</h2><div>只會看到調名和題號。每個和弦一次機會，彈錯也繼續；沒聽清楚可以重彈。</div>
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
  exam = { list, i: 0, res: [], cur: [], t0: 0, finished: false, back: { pair: cfg.pair, mode: cfg.mode, prog: cfg.prog } };
  $('examBar').replaceChildren(h('<span></span>'), h('<button id="quitQ">放棄這題</button>'), h('<button id="quitX" style="margin-left:0">結束考試</button>'));
  $('quitQ').onclick = () => { if (!locked) finishQuestion(); };
  $('quitX').onclick = () => endExam();
  loadQuestion();
  start();
}
function loadQuestion() {
  const q = exam.list[exam.i];
  Object.assign(cfg, { pair: q.pair, mode: q.mode, prog: q.prog });
  exam.cur = []; exam.t0 = 0;
  clearRun();
  render();
}
function finishQuestion() {
  const q = exam.list[exam.i], n = chords().length;
  const marksQ = Array.from({ length: n }, (_, i) => !!exam.cur[i]), pass = marksQ.every(Boolean);
  exam.res.push({ ...q, ok: marksQ, pass, sec: exam.t0 ? (performance.now() - exam.t0) / 1000 : 0 });
  (marks[`${q.pair}-${q.mode}-${q.prog}`] ??= {}).e = pass ? 'pass' : 'fail';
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
  const n = x.res.filter(r => r.pass).length;
  const c = h(`<div class="card"><h2>${n} / ${x.res.length} 題通過</h2><div class="res"></div><button class="primary">再考一次</button></div>`);
  for (const r of x.res) {
    const pr = PROGS.find(p => p.id === r.prog), k = getKey(r.pair, r.mode, !!cfg.alt[`${r.pair}-${r.mode}`]);
    const go = h('<button>看譜練習</button>');
    go.onclick = () => jump(r.pair, r.mode, r.prog);
    c.querySelector('.res').append(h(`<b style="color:var(--${r.pass ? 'ok' : 'bad'})">${k.label}</b>`), h(`<span>${pr.title} <span class="m">${r.ok.map((v, i) => (i && pr.chords[i].start ? '｜' : '') + (v ? '✓' : '✗')).join('')}</span></span>`), h(`<span>${r.sec.toFixed(0)} 秒</span>`), go);
  }
  c.querySelector('.primary').onclick = showExamSetup;
  $('panel').replaceChildren(c);
}

/* ---------- 熟練度 ---------- */
function showGrid() {
  const st = (p, m, g) => { const x = marks[`${p}-${m}-${g}`]; return !x ? ['', '還沒練'] : x.e === 'pass' ? ['s-pass', '考過'] : x.e === 'fail' ? ['s-fail', '沒過'] : ['s-p', '練過']; };
  const box = h(`<div style="width:100%;max-width:900px"><div class="legend"><span><i></i>還沒練</span><span><i class="s-p"></i>練習完成過</span><span><i class="s-pass"></i>模擬考通過</span><span><i class="s-fail"></i>模擬考沒過</span></div>
  <table><thead><tr><th></th>${PROGS.map(p => `<th>${p.title}　${p.sub}</th>`).join('')}</tr></thead><tbody>
  ${PAIRS.map((_, p) => ['M', 'm'].map(m => { const k = getKey(p, m, !!cfg.alt[`${p}-${m}`]); return `<tr><th class="kn">${k.label}</th>${PROGS.map(g => { const [c, t] = st(p, m, g.id); return `<td><button class="${c}" data-p="${p}" data-m="${m}" data-g="${g.id}" aria-label="${k.label} ${g.title} ${t}"></button></td>`; }).join('')}</tr>`; }).join('')).join('')}</tbody></table></div>`);
  box.addEventListener('click', e => { const b = e.target.closest('button'); if (b) jump(+b.dataset.p, b.dataset.m, b.dataset.g); });
  $('panel').replaceChildren(box);
}
function jump(pair, mode, prog) { Object.assign(cfg, { pair, mode, prog }); save(); setView('practice'); }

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
  const b = h(`<button data-id="${g.id}">${g.title}　${g.sub}</button>`);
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
$('inputs').onclick = e => { const i = e.target.dataset.i; if (!i || running) return; if (i === 'midi' && !midiSupported()) return msg(NO_MIDI, 'warn'); msg(); cfg.input = i; save(); render(); };
$('bpm').oninput = e => { cfg.bpm = +e.target.value; $('bpmOut').textContent = cfg.bpm; save(); };
$('playAll').onclick = () => playSeq([{ mode: cfg.mode }]);
$('playSB').onclick = () => playSeq([{ mode: cfg.mode, sb: true }]);
$('playCmp').onclick = () => playSeq([{ mode: 'M' }, { mode: 'm' }]);
$('goBtn').onclick = () => { if (running) { stop(); if (!inExam()) clearRun(); render(); } else start(); };
$('skipBtn').onclick = skip;
document.addEventListener('visibilitychange', () => { if (document.hidden) { stopPlay(); if (running) { stop(); if (!inExam()) clearRun(); msg('已暫停，按開始繼續。', 'warn'); render(); } } });

audio.setSession('playback');
render();
