// 樂理資料：8 組進行（以 C 大調記錄）與移調。只有資料與純函式，不碰畫面。
const NAT = [0, 2, 4, 5, 7, 9, 11];
const LETTERS = 'CDEFGAB';

// d = 和弦拍數；b = 左手低音；r = 右手由低到高；n = 級數；f = 數字低音；s = 高音音級
const c = (n, f, b, r, s, d = 1) => ({ n, f, b, r: r.split(' '), s, d });
const I_c = (s, d) => c('I', [], 'C3', 'E4 G4 C5', s, d);
const I_e = (s, d) => c('I', [], 'C3', 'G4 C5 E5', s, d);

export const GROUPS = [
  { id: 'g1', title: '第一組', sub: 'I–V7–I', progs: [
    { id: 'g1a', label: 'a', chords: [I_c(1), c('V', ['7'], 'G3', 'F4 G4 B4', 7), I_c(1, 2)] },
    { id: 'g1b', label: 'b', chords: [I_e(3), c('V', ['7'], 'G3', 'G4 B4 F5', 4), I_e(3, 2)] },
    { id: 'g1c', label: 'c', chords: [I_e(3), c('V', ['7'], 'G3', 'F4 B4 D5', 2), I_c(1, 2)] },
  ] },
  { id: 'g2', title: '第二組', sub: 'V7 轉位', progs: [
    { id: 'g2a', label: '(1)', chords: [I_e(3), c('V', ['6', '5'], 'B2', 'G4 D5 F5', 4), I_e(3, 2)] },
    { id: 'g2b', label: '(2)', chords: [I_e(3), c('V', ['4', '3'], 'D3', 'G4 B4 F5', 4), c('I', ['6'], 'E3', 'G4 C5 G5', 5, 2)] },
    { id: 'g2c', label: '(3)', chords: [I_c(1), c('V', ['4', '2'], 'F3', 'D4 G4 B4', 7), c('I', ['6'], 'E3', 'C4 G4 C5', 1, 2)] },
  ] },
  { id: 'g3', title: '第三組', sub: '終止四六', progs: [
    { id: 'g3a', label: '(1)', chords: [c('I', [], 'C3', 'C5 E5 G5', 5), c('IV', [], 'F3', 'A4 C5 F5', 4),
      c('V', ['8', '6', '4'], 'G3', 'G4 C5 E5', 3), c('', ['–7', '–5', '–3'], 'G2', 'F4 B4 D5', 2), I_c(1, 2)] },
    { id: 'g3b', label: '(2)', chords: [I_e(3), c('ii', ['6'], 'F3', 'F4 A4 D5', 2),
      c('V', ['6', '4'], 'G3', 'E4 G4 C5', 1), c('', ['–5', '–3'], 'G2', 'D4 G4 B4', 7), I_c(1, 2)] },
  ] },
];
// 題目＝一大組：把組內各小題接成連續的譜，sec 是小題標號，start 表示小題的第一個和弦
export const PROGS = GROUPS.map(g => ({
  id: g.id, title: g.title, sub: g.sub,
  chords: g.progs.flatMap(p => p.chords.map((ch, i) => ({ ...ch, sec: p.label, start: i === 0 }))),
}));

// fifths：調號（正=升、負=降）。altM / altm：另一種等音寫法
export const PAIRS = [
  { M: ['C', 0], m: ['C', -3] }, { M: ['G', 1], m: ['G', -2] }, { M: ['F', -1], m: ['F', -4] },
  { M: ['D', 2], m: ['D', -1] }, { M: ['Bb', -2], m: ['Bb', -5] }, { M: ['A', 3], m: ['A', 0] },
  { M: ['Eb', -3], m: ['Eb', -6] }, { M: ['E', 4], m: ['E', 1] },
  { M: ['Ab', -4], m: ['G#', 5], altm: ['Ab', -7] }, { M: ['B', 5], m: ['B', 2] },
  { M: ['Db', -5], m: ['C#', 4], altm: ['Db', -8] },
  { M: ['F#', 6], m: ['F#', 3], altM: ['Gb', -6], altm: ['Gb', -9] },
];

const pretty = s => s[0] + s.slice(1).replace('#', '♯').replace('b', '♭');
export function getKey(pair, mode, alt = false) {
  const p = PAIRS[pair];
  const [name, fifths] = (alt && p['alt' + mode]) || p[mode];
  const step = LETTERS.indexOf(name[0]);
  const alter = name[1] === '#' ? 1 : name[1] === 'b' ? -1 : 0;
  const pc = (NAT[step] + alter + 12) % 12;
  const shift = pc <= 5 ? pc : pc - 12;       // C–F 往上移，F♯–B 往下移
  const isMajor = mode === 'M';
  const text = pretty(isMajor ? name : name[0].toLowerCase() + name.slice(1));
  return {
    pair, mode, name, fifths, step, alter, shift, isMajor, text,
    label: `${text} ${isMajor ? '大調' : '小調'}`,
    hasAlt: !!p['alt' + mode],
    vexKey: Math.abs(fifths) <= 7 ? name + (isMajor ? '' : 'm') : null, // 超過 7 個升降寫不出調號
  };
}

export const midiOf = n => 12 * (n.oct + 1) + NAT[n.step] + n.alter;
export const noteName = n => LETTERS[n.step] + ({ '-2': '𝄫', '-1': '♭', 0: '', 1: '♯', 2: '𝄪' })[n.alter];

function transpose(src, key) {
  let step = LETTERS.indexOf(src[0]);
  const oct = +src[1];
  let target = 12 * (oct + 1) + NAT[step] + key.shift;
  if (!key.isMajor && (src[0] === 'E' || src[0] === 'A')) target -= 1; // 小調 3、6 級降，7 級不降
  const dia = oct * 7 + step + key.step - (key.shift < 0 ? 7 : 0);
  const n = { step: dia % 7, oct: Math.floor(dia / 7), alter: 0, degree: step + 1 };
  n.alter = target - midiOf(n);
  n.midi = target;
  return n;
}

export function realize(prog, key) {
  return prog.chords.map(ch => {
    const bass = transpose(ch.b, key), right = ch.r.map(x => transpose(x, key));
    let num = ch.n;
    if (!key.isMajor && num !== 'V') num = num === 'ii' ? 'ii°' : num.toLowerCase();
    return { num, fig: ch.f, deg: ch.s, beats: ch.d, sec: ch.sec, start: !!ch.start, bass, right,
      notes: [bass, ...right], midis: [bass.midi, ...right.map(n => n.midi)] };
  });
}

// 調號對各音名（C–B）的升降
export function keySigAlters(fifths) {
  const a = [0, 0, 0, 0, 0, 0, 0];
  const sharps = [3, 0, 4, 1, 5, 2, 6], flats = [...sharps].reverse();
  for (let i = 0; i < Math.abs(fifths); i++) (fifths > 0 ? (a[sharps[i % 7]] += 1) : (a[flats[i % 7]] -= 1));
  return a;
}
const ACC = { '-2': 'bb', '-1': 'b', 0: 'n', 1: '#', 2: '##' };

// 決定每個音要不要寫升降記號。useSig=false 時每個升降音都標。
export function accidentals(chords, key, useSig) {
  const sig = useSig && key.vexKey ? keySigAlters(key.fifths) : [0, 0, 0, 0, 0, 0, 0];
  let state = {}, beat = 0;
  return chords.map(ch => {
    if (beat % 2 === 0) state = {};            // 2/4，新小節重新計算
    beat += ch.beats;
    return ch.notes.map((n, i) => {
      const k = (i ? 'T' : 'B') + n.step + '/' + n.oct;
      const cur = state[k] ?? sig[n.step];
      const leading = !key.isMajor && n.degree === 7;
      const show = n.alter !== cur || leading || (!(useSig && key.vexKey) && n.alter !== 0);
      state[k] = n.alter;
      return show ? ACC[n.alter] : null;
    });
  });
}
