// 和弦判定：已知該彈哪個和弦，比對收到的聲音。純函式，不碰麥克風，方便測試。
export const N = 32768;
const LOW = 34, LOWEST = 28, HI = 92, PER = 4, TOP = 106;   // 分析的音域，有很低的音時才往下延伸；每半音 4 格

const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));

function fftMag(x) {
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0, j = 0; i < N; i++) {
    re[j] = x[i] * win[i];
    let b = N >> 1;
    while (j & b) { j ^= b; b >>= 1; }
    j |= b;
  }
  for (let len = 2; len <= N; len <<= 1) {
    const h = len >> 1, a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let s = 0; s < N; s += len) {
      let cr = 1, ci = 0;
      for (let k = s; k < s + h; k++) {
        const tr = re[k + h] * cr - im[k + h] * ci, ti = re[k + h] * ci + im[k + h] * cr;
        re[k + h] = re[k] - tr; im[k + h] = im[k] - ti;
        re[k] += tr; im[k] += ti;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  const m = new Float32Array(N / 2);
  for (let i = 0; i < N / 2; i++) m[i] = Math.hypot(re[i], im[i]);
  return m;
}

const hz = m => 440 * 2 ** ((m - 69) / 12);

function logSpec(x, rate, LO, BINS) {
  const mag = fftMag(x), out = new Float32Array(BINS);
  for (let b = 0; b < BINS; b++) {
    const mid = LO - 0.5 + b / PER;
    const lo = hz(mid - 0.5 / PER) * N / rate, hi = hz(mid + 0.5 / PER) * N / rate;
    let v = 0;
    for (let k = Math.ceil(lo); k <= hi; k++) v = Math.max(v, mag[k]);
    const p = (lo + hi) / 2, k = Math.floor(p);
    v = Math.max(v, mag[k] * (1 - p + k) + mag[k + 1] * (p - k));
    out[b] = Math.sqrt(v);                              // 壓縮動態
  }
  const clean = new Float32Array(BINS);                 // 扣掉鄰近底噪
  for (let b = 0; b < BINS; b++) {
    const w = Array.from(out.subarray(Math.max(0, b - 14), b + 15)).sort((a, c) => a - c);
    clean[b] = Math.max(0, out[b] - 1.3 * w[Math.floor(w.length * 0.4)]);
  }
  return clean;
}

const AMP = [0.8, 1, 0.8, 0.65, 0.55, 0.45, 0.38, 0.32, 0.26, 0.22, 0.18, 0.15];
const cache = {};
function templatesFor(LO, BINS) {
  if (cache[LO]) return cache[LO];
  const templates = cache[LO] = [];
  for (let m = LO; m <= HI; m++) {
    const t = new Float32Array(BINS), B = 0.0003;
    AMP.forEach((a, i) => {
      const h = i + 1, pos = (m + 12 * Math.log2(h * Math.sqrt(1 + B * h * h)) - LO + 0.5) * PER;
      const sd = (0.22 + 4 / (hz(m) * h)) * PER;        // 低頻解析度較差
      for (let b = Math.max(0, Math.floor(pos - 8)); b < Math.min(BINS, pos + 8); b++) t[b] += a * Math.exp(-0.5 * ((b - pos) / sd) ** 2);
    });
    let s = 0;
    for (const v of t) s += v;
    templates.push(t.map(v => v / s));
  }
  return templates;
}

// 非負分解：算出每個琴鍵（LO..HI）的強度
export function activations(x, rate, LO = LOW) {
  const BINS = (TOP - LO + 2) * PER, templates = templatesFor(LO, BINS);
  const S = logSpec(x, rate, LO, BINS), K = templates.length;
  const a = new Float32Array(K).fill(1), R = new Float32Array(BINS);
  let total = 0;
  for (const v of S) total += v;
  for (let it = 0; it < 120; it++) {
    R.fill(1e-6);
    for (let k = 0; k < K; k++) if (a[k] > 1e-6) for (let b = 0; b < BINS; b++) R[b] += a[k] * templates[k][b];
    for (let k = 0; k < K; k++) {
      let g = 0;
      const t = templates[k];
      for (let b = 0; b < BINS; b++) g += t[b] * S[b] / R[b];
      a[k] = Math.max(0, a[k] * g - 0.0004 * total / K);
    }
  }
  let err = 0;
  for (let b = 0; b < BINS; b++) err += Math.abs(S[b] - R[b]);
  return { act: a, lo: LO, spec: S, fit: total ? 1 - err / total : 0 };
}

const pcOf = m => ((m % 12) + 12) % 12;

// expected：應彈的 MIDI 音（由低到高，第一個是低音、最後一個是高音旋律）
export function features(x, rate, expected) {
  const LO = expected[0] < LOW + 2 ? LOWEST : LOW, { act, spec, fit } = activations(x, rate, LO);
  const max = Math.max(...act) || 1, smax = Math.max(...spec) || 1;
  const rel = m => (m < LO || m > HI ? 0 : act[m - LO] / max);
  const near = m => { const b = (m - LO) * PER + 2; return Math.max(spec[b - 1], spec[b], spec[b + 1]) / smax; };
  const pcs = new Set(expected.map(pcOf));
  const notes = [];
  for (let m = LO; m <= HI; m++) notes.push({ m, a: rel(m), s: near(m), inChord: pcs.has(pcOf(m)) });
  return { fit, spec, notes, rel, near, pcs };
}

// 低音的泛音會讓右手的音看起來有響。右手聽到的音全都能用泛音解釋、其他都沒聽到，可能是右手還沒彈。
const HARMONICS = [12, 19, 24, 28, 31, 34, 36];
function onlyBass(expected, missing, extra) {
  const overtone = m => HARMONICS.includes(m - expected[0]), upper = expected.slice(1);
  return !missing.includes(expected[0]) && extra.every(overtone)
    && upper.some(m => missing.includes(m)) && upper.every(m => missing.includes(m) || overtone(m));
}

// partial：可能只聽到左手，值得再等右手。
// 回傳 verdict：ok / wrong / unclear。門檻由 tests/detect.html 的鋼琴取樣實驗決定。
export const T = { missSpec: 0.07, missAct: 0.06, extra: 0.14, maybeExtra: 0.1, sopWrong: 0.4, sopMaybe: 0.22, sopAct: 0.02 };
export function judge(x, rate, expected) {
  const f = features(x, rate, expected);
  const missing = expected.filter(m => f.near(m) < T.missSpec && f.rel(m) < T.missAct);
  const extra = f.notes.filter(n => !n.inChord && n.a > T.extra).map(n => n.m);
  const partial = onlyBass(expected, missing, extra);
  if (expected.length - missing.length <= 1) return { verdict: 'unclear', partial, extra: [], missing: [], matched: 0 };
  const top = expected[expected.length - 1];
  const misplaced = f.notes.filter(n => n.inChord && !expected.includes(n.m) && n.m < top).sort((a, b) => b.a - a.a)[0];
  const sopLost = f.rel(top) < T.sopAct && misplaced;
  const r = { extra, missing, bassWrong: missing.includes(expected[0]), sopWrong: missing.includes(top) };
  if (sopLost && misplaced.a > T.sopWrong) { r.sopWrong = true; extra.push(misplaced.m); if (!missing.includes(top)) missing.push(top); }
  if (extra.length || missing.length) return { verdict: 'wrong', partial, ...r };
  if ((sopLost && misplaced.a > T.sopMaybe) || f.notes.some(n => !n.inChord && n.a > T.maybeExtra)) return { verdict: 'unclear', extra: [], missing: [], matched: expected.length };
  return { verdict: 'ok', ...r };
}
