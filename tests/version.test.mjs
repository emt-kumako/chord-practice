import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
test('所有檔案用同一個版本號，避免瀏覽器混用新舊檔案', () => {
  const refs = [...(read('index.html') + read('calibrate.html')).matchAll(/(?:href|src)="((?:js\/|styles|icons\/|favicon|site)[^"]+)"/g)].map(m => m[1]);
  for (const f of readdirSync(new URL('../js', import.meta.url))) for (const m of read('js/' + f).matchAll(/from '(\.[^']+)'/g)) refs.push(m[1]);
  const v = refs.map(r => r.match(/\?v=(\d+)$/)?.[1]);
  assert.ok(v.length >= 8 && v[0]);
  assert.equal(new Set(v).size, 1, refs.join(' '));
});
