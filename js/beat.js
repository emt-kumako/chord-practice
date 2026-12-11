// 跟拍子的時間表：純計算，單位是秒，從第一下預備拍算起。
export const PRE = 2;                                   // 預備一小節（2/4 拍）

// 每個和弦的時間是 showAt 到下一個 showAt；openAt 早一點，這段時間也收提早彈的下一個和弦
export function timeline(chords, from, bpm) {
  const beat = 60 / bpm, early = Math.min(0.25, beat * 0.25);
  const before = chords.slice(0, from).reduce((s, c) => s + c.beats, 0);
  const windows = [];
  let b = PRE;
  for (let i = from; i < chords.length; i++) {
    windows.push({ i, showAt: b * beat, openAt: b * beat - early });
    b += chords[i].beats;
  }
  const clicks = Array.from({ length: b }, (_, k) => ({ at: k * beat, pre: k < PRE, accent: k < PRE ? k === 0 : (before + k - PRE) % 2 === 0 }));
  return { windows, clicks, early, end: b * beat };
}
