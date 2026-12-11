// 五線譜（VexFlow）＋上方音級、下方級數。譜隱藏時仍用同樣的位置顯示每個和弦。
import { accidentals } from './theory.js?v=12';
const W = 1150, H = 376, SVGNS = 'http://www.w3.org/2000/svg';
const COLORS = { ink: '#1c2733', ok: '#1f8a4c', bad: '#c9352b', late: '#a86b00' };

const MARK = { ok: ['✓', '對'], bad: ['✗', '錯'], late: ['–', '沒跟上'] };

function el(parent, tag, attrs, text) {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text !== undefined) e.textContent = text;
  parent.appendChild(e);
  return e;
}

export function drawScore(host, { chords, key, useSig, show, current, status, graded, onChord, label }) {
  host.replaceChildren();
  const VF = window.Vex?.Flow;
  if (!VF) { host.textContent = '五線譜元件載入失敗，請檢查網路後重新整理。'; return; }
  const r = new VF.Renderer(host, VF.Renderer.Backends.SVG);
  r.resize(W, H);
  const ctx = r.getContext(), svg = host.querySelector('svg');
  svg.removeAttribute('width'); svg.removeAttribute('height');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label);
  svg.style.cssText = '';
  const acc = accidentals(chords, key, useSig);

  const bars = [];
  let beat = 0;
  chords.forEach((c, i) => { if (beat % 2 === 0) bars.push([]); bars.at(-1).push(i); beat += c.beats; });

  const sig = useSig && key.vexKey ? key.vexKey : null;
  const TY = 68, BY = 198, X0 = 34, X1 = W - 14;
  const mk = (x, y, w, clef, first) => {
    const s = new VF.Stave(x, y, w);
    if (first) { s.addClef(clef); if (sig) s.addKeySignature(sig); s.addTimeSignature('2/4'); }
    return s;
  };
  const probe = mk(X0, TY, 400, 'treble', true);
  probe.setContext(ctx); probe.format();
  const PAD = 26;                                        // 拍號與第一個和弦的升降記號之間留空
  const head = probe.getNoteStartX() - X0 + PAD;
  const unit = (X1 - X0 - head) / bars.reduce((s, b) => s + b.length + 0.15, 0);
  let x = X0;
  const X = [], staves = [];
  bars.forEach((bar, bi) => {
    const w = (bar.length + 0.15) * unit + (bi ? 0 : head);
    const t = mk(x, TY, w, 'treble', !bi), b = mk(x, BY, w, 'bass', !bi);
    const last = bi === bars.length - 1, secEnd = !last && chords[bars[bi + 1][0]].start;
    for (const s of [t, b]) { s.setContext(ctx); if (last) s.setEndBarType(VF.Barline.type.END); else if (secEnd) s.setEndBarType(VF.Barline.type.DOUBLE); }
    t.format(); b.format();
    const nx = Math.max(t.getNoteStartX(), b.getNoteStartX()) + (bi ? 0 : PAD);
    t.setNoteStartX(nx); b.setNoteStartX(nx);
    staves.push(Object.assign([t, b], { secEnd, x }));
    const voices = [[], [], []];
    bar.forEach(ci => {
      const c = chords[ci], dur = c.beats === 2 ? 'h' : 'q';
      const note = (ns, as, clef, stem) => {
        const o = { clef, duration: dur, keys: ns.map(n => `${'cdefgab'[n.step]}/${n.oct}`) };
        if (stem) o.stem_direction = stem; else o.auto_stem = true;
        const s = new VF.StaveNote(o);
        as.forEach((a, i) => a && s.addModifier(new VF.Accidental(a), i));
        const col = COLORS[status?.[ci]] || COLORS.ink;
        s.setStyle({ fillStyle: col, strokeStyle: col }); s.setStemStyle({ strokeStyle: col }); s.setLedgerLineStyle({ strokeStyle: '#555', lineWidth: 1.4 });
        return s;
      };
      voices[0].push(note([c.right[2]], [acc[ci][3]], 'treble', 1));
      voices[1].push(note(c.right.slice(0, 2), acc[ci].slice(1, 3), 'treble', -1));
      voices[2].push(note([c.bass], [acc[ci][0]], 'bass', 0));
    });
    const vs = voices.map((ns, i) => new VF.Voice({ num_beats: 2, beat_value: 4 }).addTickables(ns).setStave(i < 2 ? t : b));
    voices.forEach((ns, i) => ns.forEach(n => n.setStave(i < 2 ? t : b)));
    const fm = new VF.Formatter();
    fm.joinVoices(vs.slice(0, 2)); fm.joinVoices([vs[2]]);
    fm.format(vs, w - (nx - x) - 30);
    // 每個和弦固定落在自己那一格，音級與級數才對得齊
    bar.forEach((ci, k) => {
      X[ci] = nx + (k + 0.45) * ((x + w - nx) / bar.length);
      const tc = voices[0][k].getTickContext();
      tc.setX(tc.getX() + X[ci] - 6 - voices[0][k].getAbsoluteX());
    });
    staves.at(-1).vs = vs;
    x += w;
  });

  ctx.openGroup('staves');
  if (show.staff) {
    staves.forEach(([t, b], i) => {
      t.draw(); b.draw();
      const con = ty => new VF.StaveConnector(t, b).setType(ty).setContext(ctx).draw();
      if (!i) { con(VF.StaveConnector.type.BRACE); con(VF.StaveConnector.type.SINGLE_LEFT); }
      const CT = VF.StaveConnector.type;
      con(i === staves.length - 1 ? CT.BOLD_DOUBLE_RIGHT : staves[i].secEnd ? CT.THIN_DOUBLE : CT.SINGLE_RIGHT);
      staves[i].vs.forEach((v, k) => v.draw(ctx, k < 2 ? t : b));
    });
  }
  ctx.closeGroup();

  const back = document.createElementNS(SVGNS, 'g');
  svg.insertBefore(back, svg.firstChild);
  const gap = Math.min(...X.slice(1).map((v, i) => v - X[i])), hw = Math.min(46, gap / 2 - 2), rad = Math.min(34, hw - 3);
  bars.forEach((bar, bi) => {                           // 小題標號
    const c = chords[bar[0]];
    if (c.start) el(svg, 'text', { x: bi ? staves[bi].x + 6 : X0 + 2, y: 42, class: 'sec' }, c.sec.startsWith('(') ? c.sec : c.sec + '.');
  });
  chords.forEach((c, i) => {
    const cx = X[i], st = status?.[i];
    if (i === current) el(back, 'rect', { x: cx - hw, y: 8, width: hw * 2, height: H - 16, rx: 12, class: 'cur' });
    if (!show.staff) {
      el(svg, 'circle', { cx, cy: 190, r: rad, class: `dot ${st || ''}` });
      el(svg, 'text', { x: cx, y: 199, class: 'dot-n' }, MARK[st]?.[0] || i + 1);
    }
    if (show.deg) { el(svg, 'text', { x: cx, y: 42, class: 'deg' }, c.deg); el(svg, 'path', { d: `M${cx - 6} 18l6-7 6 7`, class: 'hat' }); }
    if (show.roman) {
      const hasNum = !!c.num, y = 357;
      const t = el(svg, 'text', { x: cx - (c.fig.length && hasNum ? 8 : 0), y, class: 'rom' }, c.num);
      const w = hasNum ? t.getComputedTextLength() : 0;
      const fx = hasNum ? cx - 8 + w / 2 + 3 : cx - 8, n = c.fig.length;
      c.fig.forEach((f, k) => el(svg, 'text', { x: fx, y: n === 1 ? (f === '7' ? y - 10 : f === '6' ? y - 8 : y) : y - 2 - (n - 1 - k) * 17 + (n === 2 ? 2 : 10), class: 'fig' }, f));
    }
    if (graded && st) {                                  // 跟拍子的結果
      const b = el(svg, 'g', { class: `badge ${st}`, role: 'img', 'aria-label': `第 ${i + 1} 個和弦：${MARK[st][1]}` });
      if (show.staff) { el(b, 'circle', { cx: cx + 25, cy: 35, r: 11 }); el(b, 'text', { x: cx + 25, y: 40 }, MARK[st][0]); }
    }
    const hit = el(svg, 'rect', { x: cx - hw, y: 0, width: hw * 2, height: H, class: 'hit' });
    hit.addEventListener('click', () => onChord(i));
  });
}
