// 用電腦上的 Edge 或 Chrome 開真的網頁來測，不需要安裝任何套件。
// 只從使用者碰得到的地方操作：點畫面、彈（模擬的）MIDI 琴、看畫面結果。
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const BROWSERS = [
  process.env.BROWSER_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
].filter(Boolean);

function serve() {
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const file = join(ROOT, path.endsWith('/') ? path + 'index.html' : path);
    try {
      const body = readFileSync(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok(server)));
}

// 假的 MIDI 琴：在網頁載入前換掉瀏覽器的 MIDI 入口。midi：connected 已接琴、none 沒接琴、unsupported 瀏覽器不支援
function setup(midi, seed) {
  if (seed && location.protocol.startsWith('http') && !localStorage.getItem('chord-practice-v1')) localStorage.setItem('chord-practice-v1', seed);
  const input = { name: '模擬鋼琴', state: 'connected', onmidimessage: null };
  const access = { inputs: new Map(midi === 'connected' ? [['1', input]] : []), onstatechange: null };
  Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: midi === 'unsupported' ? undefined : async () => access });
  window.__piano = (status, note) => input.onmidimessage?.({ data: [status, note, status === 0x90 ? 80 : 0] });
  window.__plug = on => { on ? access.inputs.set('1', input) : access.inputs.clear(); access.onstatechange?.(); };
}

export async function launch() {
  const exe = BROWSERS.find(existsSync);
  if (!exe) throw new Error('找不到 Chrome 或 Edge，請用 BROWSER_PATH 指定瀏覽器的位置');
  const server = await serve(), profile = mkdtempSync(join(tmpdir(), 'chord-e2e-'));
  const proc = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--mute-audio', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const exited = new Promise(ok => proc.once('exit', ok));
  let ws;
  async function close() {
    ws?.close();
    proc.kill();
    await Promise.race([exited, sleep(5000, undefined, { ref: false })]);
    server.closeAllConnections();
    server.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  try {
    const url = await new Promise((ok, no) => {
      let log = '';
      const t = setTimeout(() => no(new Error('瀏覽器沒有啟動：' + log)), 20000);
      proc.stderr.on('data', d => { log += d; const m = log.match(/DevTools listening on (ws:\S+)/); if (m) { clearTimeout(t); ok(m[1]); } });
      proc.once('error', no);
    });
    ws = new WebSocket(url);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('連不上瀏覽器')); });
  } catch (e) { await close(); throw e; }

  let id = 0;
  const waiting = new Map(), listeners = new Map();
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (!m.id) return listeners.get(m.sessionId)?.(m);
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    m.error ? w.no(new Error(m.error.message)) : w.ok(m.result);
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params, sessionId })); });

  // 每一頁都是全新的瀏覽環境，紀錄是空的
  async function open({ width = 1366, height = 1024, midi = 'connected', seed = { user: '測試' }, mobile = false, path = '', ready = '#score .hit' } = {}) {
    const { browserContextId } = await send('Target.createBrowserContext');
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const cdp = (m, p) => send(m, p, sessionId), errors = [];
    listeners.set(sessionId, m => { if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
    await cdp('Page.enable'); await cdp('Runtime.enable');
    await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });   // 頁面一律當成在前景，否則偶爾會被暫停
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(${setup})(${JSON.stringify(midi)}, ${JSON.stringify(seed && JSON.stringify(seed))})` });
    await cdp('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/${path}` });

    const see = async (fn, ...args) => {
      const r = await cdp('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const message = () => see(() => document.querySelector('#msg')?.textContent ?? '（頁面還沒載入）');
    async function until(what, check, ms = 8000) {
      const end = Date.now() + ms;
      let last;
      do { try { if (await check()) return; last = ''; } catch (e) { last = `；${e.message}`; } await sleep(30); } while (Date.now() < end);
      throw new Error(`等不到：${what}。畫面訊息是「${await message().catch(() => '讀不到')}」${last}${errors.length ? `；網頁錯誤：${errors.join(' / ')}` : ''}`);
    }
    const page = {
      see, message, until, errors,
      untilMessage: (re, ms) => until(`畫面出現 ${re}`, async () => re.test(await message()), ms),
      // 像使用者一樣點：捲到看得見，確認沒被別的東西擋住，再按下
      async click(selector) {
        let at;
        await until(`可以點 ${selector}`, async () => (at = await see(s => {
          const e = document.querySelector(s);
          if (!e || e.disabled) return null;
          const spot = () => {
            const b = e.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2, hit = document.elementFromPoint(x, y);
            return b.width && hit && (e === hit || e.contains(hit)) ? { x, y } : null;
          };
          const now = spot();
          if (now) return now;
          e.scrollIntoView({ block: 'center', inline: 'nearest' });
          return spot();
        }, selector)));
        for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
      },
      async key(key) { for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: { Escape: 27 }[key] }); },
      type: text => cdp('Input.insertText', { text }),
      async reload() { await cdp('Page.reload'); await sleep(300); await until('重新載入', () => see(() => document.readyState === 'complete' && document.querySelectorAll('#score .hit').length > 0).catch(() => false), 20000); },
      resize: s => cdp('Emulation.setDeviceMetricsOverride', { width: s.width, height: s.height, deviceScaleFactor: s.mobile ? 2 : 1, mobile: !!s.mobile }),
      press: notes => see(ns => ns.forEach(n => window.__piano(0x90, n)), notes),
      release: notes => see(ns => ns.forEach(n => window.__piano(0x80, n)), notes),
      plug: () => see(() => window.__plug(true)),
      unplug: () => see(() => window.__plug(false)),
      async close() { listeners.delete(sessionId); await send('Target.disposeBrowserContext', { browserContextId }); },
    };
    await until('網站載入完成', () => see(s => document.querySelectorAll(s).length > 0, ready), 20000);
    return page;
  }
  return { open, close };
}
