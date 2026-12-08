// node upgrade_check.mjs <base url> <label>: opens the map page's bench scenario, counts shader failures and console noise.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const [base, label, map = 'kursk', extra = ''] = process.argv.slice(2);
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const port = 9345;
const dir = mkdtempSync(join(tmpdir(), 'upg-'));
const proc = spawn(CHROME, [`--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run', '--headless=new', '--use-angle=metal', '--ignore-gpu-blocklist',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--window-size=1600,900', '--force-device-scale-factor=1', 'about:blank'], { stdio: 'ignore' });
let list = null;
for (let i = 0; i < 80 && !list; i++) { try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { await new Promise(r => setTimeout(r, 250)); } }
const ws = new WebSocket(list.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => { ws.onopen = r; });
let id = 0; const pend = new Map(); const msgs = []; let bench = null;
ws.onmessage = e => { const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) msgs.push(m.params.type[0] + ' ' + m.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 220));
  if (m.method === 'Runtime.consoleAPICalled') { const t = m.params.args.map(a => a.value ?? '').join(' '); if (t.startsWith('[bench] ')) bench = JSON.parse(t.slice(8)); }
  if (m.method === 'Runtime.exceptionThrown') msgs.push('x ' + String(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text).slice(0, 300)); };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable'); await send('Page.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  const P = WebGL2RenderingContext.prototype; window.__glFail = { shader: 0, link: 0, programs: 0, logs: [] };
  const gsp = P.getShaderParameter; P.getShaderParameter = function (s, p) { const v = gsp.call(this, s, p); if (p === this.COMPILE_STATUS && !v) { __glFail.shader++; __glFail.logs.push(String(this.getShaderInfoLog(s)).slice(0, 200)); } return v; };
  const gpp = P.getProgramParameter; P.getProgramParameter = function (p, n) { const v = gpp.call(this, p, n); if (n === this.LINK_STATUS) { __glFail.programs++; if (!v) { __glFail.link++; __glFail.logs.push(String(this.getProgramInfoLog(p)).slice(0, 200)); } } return v; };
})();` });
const url = `${base}/map.html?map=${map}&mode=CoOp&team=1&botSkill=0.5&mute=1&bench=1&benchwarm=25&benchsecs=10&seed=1${extra}`;
await send('Page.navigate', { url });
const t0 = Date.now();
while (!bench && Date.now() - t0 < 240000) await new Promise(r => setTimeout(r, 1000));
const fail = (await send('Runtime.evaluate', { expression: 'JSON.stringify(window.__glFail)', returnByValue: true })).result?.result?.value;
const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
writeFileSync(new URL(`./upg-${label}-${map}.jpg`, import.meta.url).pathname, Buffer.from(shot.result.data, 'base64'));
console.log(JSON.stringify({ label, map, url, gotBench: !!bench, fps: bench?.fps, frameMs: bench?.frameMs?.median, draws: bench?.draws?.mean, gl: JSON.parse(fail ?? 'null'), msgs: [...new Set(msgs)].slice(0, 40), nMsgs: msgs.length }, null, 1));
ws.close(); proc.kill(); setTimeout(() => { try { rmSync(dir, { recursive: true, force: true }); } catch {} ; process.exit(0); }, 1500);
