// 鋼琴聲：Salamander Grand Piano 取樣（CC BY 3.0, Alexander Holm），載不到時改用簡易合成音。
const BASE = 'https://tonejs.github.io/audio/salamander/';
const FILES = {};
for (let oct = 1; oct <= 6; oct++)
  for (const [n, pc] of [['C', 0], ['Ds', 3], ['Fs', 6], ['A', 9]]) {
    const m = 12 * (oct + 1) + pc;
    if (m >= 33 && m <= 87) FILES[m] = `${n}${oct}.mp3`;
  }

let ctx = null, master = null, loading = null;
const buffers = {};
let live = [];
let busyUntil = 0;

export function getContext() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createDynamicsCompressor();
    master.threshold.value = -14;
    master.connect(ctx.destination);
  }
  return ctx;
}
export function setSession(type) { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch { /* 舊版 Safari */ } }

// 必須在點擊事件裡呼叫（iOS 規定）
export function unlock() {
  const c = getContext();
  if (c.state !== 'running') c.resume();
  return load();
}
export function load(onProgress) {
  return loading ??= Promise.all(Object.entries(FILES).map(async ([m, f]) => {
    try {
      const r = await fetch(BASE + f);
      if (!r.ok) throw new Error(r.status);
      buffers[m] = await getContext().decodeAudioData(await r.arrayBuffer());
    } catch { loading = null; }
    onProgress?.();
  }));
}
export const sampleCount = () => [Object.keys(buffers).length, Object.keys(FILES).length];

export function renderNote(c, dest, midi, at, dur, gain = 0.8) {
  const g = c.createGain();
  g.connect(dest);
  let best = null;
  for (const m in buffers) if (best === null || Math.abs(m - midi) < Math.abs(best - midi)) best = +m;
  let src;
  if (best !== null && Math.abs(best - midi) <= 3) {
    src = c.createBufferSource();
    src.buffer = buffers[best];
    src.playbackRate.value = 2 ** ((midi - best) / 12);
    g.gain.setValueAtTime(gain, at);
  } else {
    src = c.createOscillator();
    src.type = 'triangle';
    src.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain * 0.4, at + 0.01);
    g.gain.exponentialRampToValueAtTime(gain * 0.08, at + Math.max(dur, 0.1));
  }
  g.gain.setTargetAtTime(0, at + dur, 0.09);
  src.connect(g);
  src.start(at);
  src.stop(at + dur + 0.6);
  return { src, g };
}

// events: [{midis, at(秒), dur(秒)}]
export function play(events) {
  const c = getContext(), t0 = c.currentTime + 0.06;
  for (const e of events) for (const m of e.midis) {
    const v = renderNote(c, master, m, t0 + e.at, e.dur, 0.7);
    live.push(v);
    v.src.onended = () => { live = live.filter(x => x !== v); };
    busyUntil = Math.max(busyUntil, performance.now() + (e.at + e.dur) * 1000 + 700);
  }
}
// 確定聲音已啟動，節拍才排得準
export async function wake() {
  const c = getContext();
  if (c.state !== 'running') await Promise.race([c.resume(), new Promise(ok => setTimeout(ok, 1500))]);
}
// 節拍聲。clicks: [{at(秒), accent}]；回傳第 0 秒對應的 performance.now()
export function tick(clicks) {
  const lead = 0.15, c = getContext(), t0 = c.currentTime + lead;
  for (const k of clicks) {
    const src = c.createOscillator(), g = c.createGain(), at = t0 + k.at;
    src.frequency.value = k.accent ? 1600 : 1100;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(k.accent ? 0.4 : 0.25, at + 0.003);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.05);
    src.connect(g); g.connect(master);
    src.start(at); src.stop(at + 0.06);
    const v = { src, g };
    live.push(v);
    src.onended = () => { live = live.filter(x => x !== v); };
  }
  return performance.now() + lead * 1000;
}
export function stopAll() {
  const t = ctx?.currentTime ?? 0;
  for (const v of live) { try { v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, 0.03); v.src.stop(t + 0.2); } catch { /* 已停止 */ } }
  live = [];
  busyUntil = Math.min(busyUntil, performance.now() + 400);
}
export const isPlaying = () => performance.now() < busyUntil;
