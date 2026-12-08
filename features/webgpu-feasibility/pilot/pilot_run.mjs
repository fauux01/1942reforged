// node pilot_run.mjs "<query>" [...]  -> runs each query of the pilot page in a fresh headless Chrome
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const port = 9343;
async function run(query, size = '1920x1080') {
  const [W, H] = size.split('x');
  const dir = mkdtempSync(join(tmpdir(), 'pilot-'));
  const proc = spawn(CHROME, [`--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--headless=new',
    '--use-angle=metal', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', '--enable-webgpu-developer-features',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--disable-gpu-vsync', '--disable-frame-rate-limit', `--window-size=${W},${H}`, '--force-device-scale-factor=1', 'about:blank'], { stdio: 'ignore' });
  let list = null;
  for (let i = 0; i < 80 && !list; i++) { try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { await new Promise(r => setTimeout(r, 250)); } }
  const ws = new WebSocket(list.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => { ws.onopen = r; });
  let id = 0, result = null; const errs = [];
  ws.onmessage = e => { const m = JSON.parse(e.data);
    if (m.method === 'Runtime.consoleAPICalled') { const t = m.params.args.map(a => a.value ?? a.description ?? '').join(' ');
      if (t.startsWith('[pilot] ')) result = JSON.parse(t.slice(8)); else if (m.params.type === 'error' || m.params.type === 'warning') errs.push(t.slice(0, 200)); }
    if (m.method === 'Runtime.exceptionThrown') errs.push(String(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text).slice(0, 300)); };
  const send = (method, params = {}) => ws.send(JSON.stringify({ id: ++id, method, params }));
  send('Runtime.enable');
  send('Page.navigate', { url: `http://localhost:5291/pilot/index.html?mute=1&${query}` });
  const t0 = Date.now();
  while (!result && Date.now() - t0 < 180000 && !(errs.length && errs.some(e => /Error/.test(e)) && Date.now() - t0 > 20000)) await new Promise(r => setTimeout(r, 500));
  ws.close(); proc.kill(); setTimeout(() => { try { rmSync(dir, { recursive: true, force: true }); } catch {} }, 2000);
  return { query, ...(result ?? { failed: true }), errs: [...new Set(errs)].slice(0, 4) };
}
for (const q of process.argv.slice(2)) { const r = await run(q); console.log(JSON.stringify(r)); await new Promise(r => setTimeout(r, 1500)); }
process.exit(0);
