// 錯音計算與熟練度分級：純函式。紀錄 {n: 錯幾顆音, mic: 是不是用真琴}；舊紀錄不知道錯幾顆，沒有 n。

// 一個和弦錯幾顆：同一個位置多彈加漏彈只算 1 顆
export const wrongNotes = r => (r.verdict === 'ok' ? 0 : Math.max(r.missing.length, r.extra.length, 1));
export const WHOLE = 4;                                  // 整個和弦沒彈

// 好幾種彈法都可以時（考試往上或往下移八度），取最接近的一種；一樣接近取前面的
export function closest(results) {
  const cost = r => (r.verdict !== 'unclear' ? wrongNotes(r) : r.matched >= 2 ? 0.5 : 99);
  return results.reduce((best, r) => (cost(r) < cost(best) ? r : best));
}

export const LEVELS = {
  top: { name: '非常熟練', color: 'ok' },
  good: { name: '熟練', color: 'late' },
  more: { name: '再加強', color: 'bad' },
  old: { name: '未分級' },
  none: { name: '還沒練' },
};
export const levelOf = rec => (!rec ? 'none' : rec.n == null ? 'old' : rec.n === 0 ? 'top' : rec.n <= 2 ? 'good' : 'more');

// 舊紀錄 {p: 1, e: 'pass' | 'fail'}：只有「考過」確定是 0 顆錯
export function upgrade(x) {
  const out = {};
  if (x.p) out.p = typeof x.p === 'object' ? x.p : {};
  if (x.e) out.e = typeof x.e === 'object' ? x.e : x.e === 'pass' ? { n: 0 } : {};
  return out;
}
