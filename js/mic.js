// 麥克風：偵測到彈下和弦 → 等聲音穩定 → 交給 judge 判定。
import { getContext, setSession, isPlaying } from './audio.js?v=21';
import { judge, N } from './detect.js?v=21';
import { closest } from './grade.js?v=21';

const WAIT = 1500;                                      // 只聽到左手時，再等右手多久（毫秒）

// expected()：可以接受的幾種彈法，每種是一串音
export class Mic {
  constructor({ expected, onResult, onLevel, onState }) { Object.assign(this, { expected, onResult, onLevel, onState }); }
  async start() {
    setSession('play-and-record');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (e) { setSession('playback'); throw e; }
    const c = getContext();
    if (c.state !== 'running') await c.resume();
    this.src = c.createMediaStreamSource(this.stream);
    this.big = c.createAnalyser(); this.big.fftSize = N;
    this.small = c.createAnalyser(); this.small.fftSize = 2048;
    this.src.connect(this.big); this.src.connect(this.small);
    this.buf = new Float32Array(N); this.sb = new Float32Array(2048);
    this.floor = 0.002; this.hist = []; this.onset = 0; this.pending = null;
    this.need = (N / c.sampleRate) * 1000 + 120;        // 起音後要收滿一個視窗
    this.timer = setInterval(() => this.tick(), 40);
  }
  reset() { this.onset = 0; this.pending = null; }       // 忘掉正在聽的，重新開始
  stop() {
    clearInterval(this.timer);
    this.stream?.getTracks().forEach(t => t.stop());
    this.src?.disconnect();
    this.stream = null;
    setSession('playback');
  }
  tick() {
    this.small.getFloatTimeDomainData(this.sb);
    let e = 0;
    for (const v of this.sb) e += v * v;
    const rms = Math.sqrt(e / this.sb.length), now = performance.now();
    this.onLevel?.(Math.min(1, Math.max(0, (20 * Math.log10(rms + 1e-6) + 62) / 50)));
    if (isPlaying()) { this.onset = 0; this.pending = null; this.hist = []; return; }   // 自己在播音，不聽
    this.floor = rms < this.floor ? this.floor * 0.8 + rms * 0.2 : Math.min(0.01, this.floor * 1.003);
    const gate = Math.max(0.003, this.floor * 3.5);
    const low = this.hist.length ? Math.min(...this.hist) : rms;
    this.hist.push(rms);
    if (this.hist.length > 6) this.hist.shift();
    const loud = rms > gate;
    if (loud && rms > low * 1.7 && this.hist.length > 2) {
      if (!this.onset) this.onState?.('hearing');
      this.pending = null;
      this.onset = now;                                 // 兩手沒有同時下，以最後一下為準
    } else if (this.onset) {
      if (!loud && now - this.onset < this.need) {
        if (now - this.onset > 200) { this.onset = 0; this.onState?.('short'); }
      } else if (now - this.onset >= this.need) {
        this.onset = 0;
        this.big.getFloatTimeDomainData(this.buf);
        const want = this.expected(), r = closest(want.map(e => ({ ...judge(this.buf, getContext().sampleRate, e), target: e })));
        if (r.partial) { this.pending = { r, buf: this.buf.slice(), want: String(want), until: now + WAIT }; this.onState?.('waiting'); }
        else this.onResult(r, this.buf);
      }
    } else if (this.pending && now >= this.pending.until) {
      const { r, buf, want } = this.pending;
      this.pending = null;
      if (want === String(this.expected())) this.onResult(r, buf);   // 等的時候換題了就不算
    }
  }
}
