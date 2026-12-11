// 在 tests/detect.html 的 console 執行：(await import('/tests/bench.js')).run(judge)
export async function run({ Th, render }, judge, share = 0.5, start = 7) {
  let seed = start; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const out = {};
  for (let p = 0; p < 12; p++) for (const m of ['M', 'm']) for (const pr of Th.PROGS) for (const ch of Th.realize(pr, Th.getKey(p, m))) {
    if (rnd() > share) continue;
    const E = ch.midis, cond = { noise: rnd() < .5 ? .001 : .003, hp: [0, 140, 220][Math.floor(rnd() * 3)], gains: E.map(() => .35 + rnd() * .5), roll: rnd() * .03 };
    const i = 1 + Math.floor(rnd() * 3), d = rnd() < .5 ? 1 : -1, mut = { 正確: E };
    let a = [...E]; a[i] += d; mut.右手錯半音 = a;
    a = [...E]; a[0] += d; mut.低音錯半音 = a;
    a = [...E]; a[0] = (E[1] - E[0]) % 12 ? E[1] - 12 : E[2] - 12; if ((a[0] - E[0]) % 12) mut.轉位錯 = a;
    mut.漏一音 = E.filter((_, k) => k !== i);
    mut.高音錯 = [E[0], E[3] - 12, E[1], E[2]].sort((x, y) => x - y);
    const third = E.findIndex((x, k) => k && Math.abs(((x - E[0]) % 12) - 3.5) < 1);
    if (third > 0) { a = [...E]; a[third] += (a[third] - a[0]) % 12 === 4 ? -1 : 1; mut.大小調弄反 = a; }
    for (const [k, v] of Object.entries(mut)) { const r = judge(await render(v, cond), 48000, E).verdict; ((out[k] ??= { ok: 0, wrong: 0, unclear: 0 }))[r]++; }
  }
  return Object.entries(out).map(([k, v]) => { const n = v.ok + v.wrong + v.unclear; return `${k} n=${n} 判對 ${(v.ok / n * 100).toFixed(1)}% 判錯 ${(v.wrong / n * 100).toFixed(1)}% 沒聽清 ${(v.unclear / n * 100).toFixed(1)}%`; }).join('\n');
}
