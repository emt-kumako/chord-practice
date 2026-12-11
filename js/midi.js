// MIDI 鍵盤輸入。Collector 負責判斷「一個和弦彈完了」，不碰瀏覽器 API，方便測試。
export const midiSupported = () => typeof navigator !== 'undefined' && !!navigator.requestMIDIAccess;

export function parse(data) {
  const type = data[0] & 0xf0;
  if (type === 0x90 && data[2] > 0) return { on: true, note: data[1] };
  if (type === 0x80 || type === 0x90) return { on: false, note: data[1] };
  return null;                                          // 踏板、時脈等其他訊息
}

// 每個音（含八度）都要相同
export function judgeExact(notes, expected) {
  const got = [...notes].sort((a, b) => a - b), pcs = a => [...new Set(a.map(m => m % 12))].sort().join();
  const missing = expected.filter(m => !got.includes(m)), extra = got.filter(m => !expected.includes(m));
  const wrong = missing.length > 0 || extra.length > 0;
  return {
    verdict: wrong ? 'wrong' : 'ok', missing, extra,
    bassWrong: got[0] % 12 !== expected[0] % 12, sopWrong: got.at(-1) % 12 !== expected.at(-1) % 12,
    octaveOnly: wrong && pcs(got) === pcs(expected),
  };
}

export class Collector {
  // expected()：應彈的音；ready()：現在能不能判定；onChord(notes)：彈完一個和弦
  constructor({ expected, ready, onChord }) { Object.assign(this, { expected, ready, onChord }); this.held = new Set(); this.reset(); }
  reset() { clearTimeout(this.timer); this.dirty = false; this.peak = []; }
  noteOn(m) {
    this.held.add(m); this.dirty = true; this.lastOn = performance.now();
    if (this.held.size >= this.peak.length) this.peak = [...this.held];
    this.arm(90, false);                                // 兩手不會完全同時
  }
  noteOff(m) { this.held.delete(m); if (this.dirty) this.arm(this.held.size ? 90 : 0, false); }
  arm(ms, final) { clearTimeout(this.timer); this.timer = setTimeout(() => this.check(final), ms); }
  check(final) {
    if (!this.dirty) return;
    if (!this.ready()) return this.arm(60, final);      // 正在換到下一個和弦，先留著
    const exp = this.expected(), now = [...this.held];
    if (!now.length) return this.emit(this.peak);       // 全放開了，看剛才最多按了哪些
    if (judgeExact(now, exp).verdict === 'ok') return this.emit(now);
    if (now.length < exp.length) return;                // 還沒彈齊，等他繼續按或放開
    if (final) this.emit(now); else this.arm(210, true);
  }
  // 跟拍子：這個和弦的時間到了，立刻結算。next 是下一個和弦的音；earlyMs 內才彈的可能是提早彈下一個，留著繼續等
  flush(next, earlyMs = 0) {
    if (!this.dirty) return;
    const exp = this.expected(), now = [...this.held];
    if (now.length && judgeExact(now, exp).verdict === 'ok') return this.emit(now);
    const early = next && now.length && performance.now() - this.lastOn <= earlyMs;
    if (early && (this.peak.length < exp.length || now.every(m => next.includes(m)) || next.every(m => now.includes(m)))) return;
    this.emit(this.peak);
  }
  emit(notes) { this.reset(); if (notes.length >= 2) this.onChord(notes); } // 單音當作碰到，不算
}

// onNote({on, note})；onDevices(名稱陣列)。回傳 MIDIAccess
export async function connect({ onNote, onDevices }) {
  const access = await navigator.requestMIDIAccess({ sysex: false });
  const wire = () => {
    const names = [];
    for (const i of access.inputs.values()) {
      if (i.state === 'disconnected') continue;
      names.push(i.name || 'MIDI 琴');
      i.onmidimessage = e => { const n = parse(e.data); if (n) onNote(n); };
    }
    onDevices(names);
  };
  access.onstatechange = wire;
  wire();
  return access;
}
