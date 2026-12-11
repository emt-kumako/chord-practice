// 標準答案取自規格，不用網站自己的移調程式，這樣題庫改錯了才測得出來
const OCT = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SPEC = {
  第一組: ['C3 E4 G4 C5', 'G3 F4 G4 B4', 'C3 E4 G4 C5', 'C3 G4 C5 E5', 'G3 G4 B4 F5', 'C3 G4 C5 E5', 'C3 G4 C5 E5', 'G3 F4 B4 D5', 'C3 E4 G4 C5'],
  第二組: ['C3 G4 C5 E5', 'B2 G4 D5 F5', 'C3 G4 C5 E5', 'C3 G4 C5 E5', 'D3 G4 B4 F5', 'E3 G4 C5 G5', 'C3 E4 G4 C5', 'F3 D4 G4 B4', 'E3 C4 G4 C5'],
  第三組: ['C3 C5 E5 G5', 'F3 A4 C5 F5', 'G3 G4 C5 E5', 'G2 F4 B4 D5', 'C3 E4 G4 C5', 'C3 G4 C5 E5', 'F3 F4 A4 D5', 'G3 E4 G4 C5', 'G2 D4 G4 B4', 'C3 E4 G4 C5'],
};
const SHIFT = { C: 0, 'C♯': 1, 'D♭': 1, D: 2, 'E♭': 3, E: 4, F: 5, 'F♯': -6, G: -5, 'G♯': -4, 'A♭': -4, A: -3, 'B♭': -2, B: -1 };

export function shiftOf(key) {
  const tonic = key.split(' ')[0], shift = SHIFT[tonic[0].toUpperCase() + tonic.slice(1)];
  if (shift === undefined) throw new Error('不認得的調：' + key);
  return shift;
}
// answer('b♭ 小調', '第一組') → 每個和弦的 MIDI 音；小調把 E、A 降半音
export function answer(key, group) {
  const minor = key.endsWith('小調'), shift = shiftOf(key);
  return SPEC[group].map(c => c.split(' ').map(n => 12 * (+n[1] + 1) + OCT[n[0]] + shift - (minor && 'EA'.includes(n[0]) ? 1 : 0)));
}
export const C_MAJOR_G1 = answer('C 大調', '第一組');
