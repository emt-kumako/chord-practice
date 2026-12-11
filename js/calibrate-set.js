// 真琴校正的題目與統計：純函式。題目固定不隨機，不同次的結果才能比較。
import { PROGS, getKey, realize } from './theory.js?v=18';

// 要彈的音（由 expected 改成的錯法）；want 是麥克風應該有的判定
const CATS = [
  { id: 'right', name: '全對', want: 'ok', make: e => e },
  { id: 'low', name: '全對（最低的音）', want: 'ok', make: e => e },
  { id: 'semi', name: '右手錯半音', want: 'wrong', make: (e, j) => e.map((m, i) => (i === 1 + j % 3 ? m + (j % 2 ? 1 : -1) : m)) },
  { id: 'bass', name: '低音錯半音', want: 'wrong', make: (e, j) => [e[0] + (j % 2 ? 1 : -1), ...e.slice(1)] },
  { id: 'inversion', name: '轉位錯', want: 'wrong', make: e => { const b = e.slice(1).find(m => (m - e[0]) % 12 !== 0); return [b - 12 * Math.max(1, Math.round((b - e[0]) / 12)), ...e.slice(1)]; } },
  { id: 'mode', name: '大小調弄反', want: 'wrong', make: e => { const i = e.findIndex((m, k) => k && [3, 4].includes((m - e[0]) % 12)); return i < 0 ? e : e.map((m, k) => (k === i ? m + ((m - e[0]) % 12 === 4 ? -1 : 1) : m)); } },
  { id: 'top', name: '高音旋律錯', want: 'wrong', make: e => [e[0], e[3] - 12, e[1], e[2]] },
  { id: 'missing', name: '漏一個音', want: 'wrong', make: (e, j) => e.filter((_, i) => i !== 1 + j % 3) },
];
export const ROUNDS = 5;
// 高低不同的調：C 大調、f 小調（往上最多）、F♯ 大調（往下最多）、a 小調、E 大調
const KEYS = [[0, 'M'], [2, 'm'], [11, 'M'], [5, 'm'], [7, 'M']];

export function buildSet() {
  const pool = KEYS.map(([p, m]) => PROGS.flatMap(g => realize(g, getKey(p, m)).map(c => c.midis)));
  // 第三組的 G2 在 C、D♭、D 大調往下移八度，是考試會彈到最低的音
  const low = [0, 10, 3].flatMap(p => realize(PROGS[2], getKey(p, 'M')).filter(c => c.midis[0] - getKey(p, 'M').shift === 43).map(c => c.midis.map(m => m - 12)));
  const pick = (cat, j, ci) => {
    if (cat.id === 'low') return { expected: low[j], play: low[j] };
    const list = pool[j % KEYS.length];
    for (let k = 0; k < list.length; k++) {
      const expected = list[(j * 7 + ci * 3 + k) % list.length], play = cat.make(expected, j).sort((a, b) => a - b);
      const distinct = new Set(play).size === play.length, same = play.join() === expected.join();
      if (distinct && same === (cat.want === 'ok') && (cat.want === 'ok' || play[0] >= 31)) return { expected, play };
    }
    throw new Error('沒有合適的和弦：' + cat.name);
  };
  const out = [];
  for (let j = 0; j < ROUNDS; j++) CATS.forEach((cat, ci) => {
    out.push({ cat: cat.id, name: cat.name, want: cat.want, ...pick(cat, j, ci) });
    if (cat.id === 'right') out.push({ cat: cat.id, name: cat.name, want: cat.want, ...pick(cat, j, ci + 4) });
  });
  return out;
}

// results: [{cat, verdict}]，跳過的不算。回傳每一類的題數與比例
export function summarize(results) {
  return CATS.map(({ id, name, want }) => {
    const r = results.filter(x => x.cat === id), count = v => r.filter(x => x.verdict === v).length;
    return { id, name, want, n: r.length, ok: count('ok'), wrong: count('wrong'), unclear: count('unclear') };
  }).filter(x => x.n);
}
const percent = (k, n) => `${Math.round((k / n) * 100)}%（${k}）`;
export const rows = results => summarize(results).map(s => [s.name, s.want === 'ok' ? '判對' : '判錯', s.n, percent(s.ok, s.n), percent(s.wrong, s.n), percent(s.unclear, s.n)]);
export const HEAD = ['彈法', '應該', '題數', '判對', '判錯', '要求重彈'];
// 複製用的文字：表格，加上調整門檻用的明細（只有數字，沒有聲音）
export const report = results => [HEAD, ...rows(results)].map(r => r.join('\t')).join('\n') + '\n\n明細\n' + results.map(r => JSON.stringify(r)).join('\n');
