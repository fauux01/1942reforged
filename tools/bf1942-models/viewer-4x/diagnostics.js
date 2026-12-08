// Local mod: what a player's machine is doing, for a report from far away.
//
// The first playtest from outside (2026-11-19, Microsoft Edge on Windows, a
// Ryzen 7 5700X and an RTX 3080): "Aiming doesn't work and it rarely does,
// game on Anzio is 20 FPS, it is laggy and inconsistent performance". Nobody
// here has that machine, so the page says what it can see:
//
//   - `warnSoftwareRendering`: a browser drawing WebGL without the graphics
//     card (hardware acceleration off, or a GPU the browser blocklisted) runs
//     on a software renderer (SwiftShader, Microsoft Basic Render Driver,
//     llvmpipe). The game then crawls whatever the card. Always on: a banner
//     says so and how to turn the acceleration on.
//   - `installDiagnostics` (`?diag=1`): a small panel, live, with a Copy
//     button: the browser, the GPU the browser reports, the drawing size,
//     the frame rate (average and the worst frames of the last 10 s), the CPU
//     and GPU time per frame, the screen's refresh, the mouse (locked, raw)
//     and the right button's presses against those that reached the aim.
//     Also what the frame draws and what the page holds (draw calls,
//     triangles, scene objects, geometries, textures, JS heap), and every
//     30 s a row of all that in `history`: a frame rate that falls "after a
//     while" shows which count grew with it (the owner, 2026-11-19).
//
// Trebuchet MS, as every in-game panel.

import { abTable, benchTable } from './bench.js';

const FONT = "'Trebuchet MS','Lucida Grande','Lucida Sans Unicode',sans-serif";

/** The GPU the browser reports: `{ vendor, renderer }`, unmasked where the
 *  browser allows (Chromium answers "WebKit WebGL" in RENDERER). */
export function gpuOf(webglRenderer) {
  try {
    const gl = webglRenderer.getContext();
    let vendor = String(gl.getParameter(gl.VENDOR) ?? '');
    let name = String(gl.getParameter(gl.RENDERER) ?? '');
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    if (info) {
      vendor = String(gl.getParameter(info.UNMASKED_VENDOR_WEBGL) ?? vendor);
      name = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? name);
    }
    return { vendor, renderer: name };
  } catch {
    return { vendor: '', renderer: '' };
  }
}

/** A renderer string that names a CPU rasteriser, not a graphics card. */
export const SOFTWARE_GPU = /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/i;

export function isSoftwareRenderer(name) {
  return SOFTWARE_GPU.test(String(name ?? ''));
}

/** The banner, once, when the browser draws without the graphics card. */
export function warnSoftwareRendering(webglRenderer, doc = globalThis.document) {
  const { renderer } = gpuOf(webglRenderer);
  if (!doc || !isSoftwareRenderer(renderer)) return false;
  const box = doc.createElement('div');
  box.setAttribute('role', 'alert');
  box.style.cssText = `position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:100000;max-width:640px;
    padding:14px 18px 14px 18px;background:rgba(18,22,18,.94);color:#ece8dc;border:1px solid #c5a23a;border-radius:4px;
    font:14px/1.5 ${FONT};box-shadow:0 6px 24px rgba(0,0,0,.5)`;
  box.innerHTML = `<b style="color:#e3c35a">Your browser is drawing the game without your graphics card.</b><br>
    It is using a software renderer (<span class="sw"></span>), so the game will run slowly however fast your PC is.
    Turn on <b>Use graphics acceleration when available</b> (Edge, Chrome and Brave: Settings, then System),
    restart the browser and open the game again.
    <button type="button" style="margin-left:10px;font:inherit;color:inherit;background:none;border:1px solid #6d6a5c;border-radius:3px;padding:2px 10px;cursor:pointer">Close</button>`;
  box.querySelector('.sw').textContent = renderer;
  box.querySelector('button').addEventListener('click', () => box.remove());
  doc.body.append(box);
  return true;
}

/**
 * The `?diag=1` panel. `src` reads the page: `renderer` (three's), `pacing()`
 * (frame-pacing.js `drawnFps`), `mouse()` (page-input.js `mouseReport`),
 * `aim()` (`pageInput.aimStats`), `level()`, `video()` (the stored settings),
 * `world()` (draws, tris, objects, geometries, textures, heapMB, bots...),
 * `drawsBy()` (draw-count.js: the frame's draw calls by what they draw).
 */
export function installDiagnostics(src, doc = globalThis.document) {
  if (!doc) return null;
  const gpu = gpuOf(src.renderer);
  const samples = [];   // [time, fps, cpu ms, gpu ms]
  const startedAt = performance.now();
  const history = [];   // one row every 30 s, the last 60 (half an hour)
  let window30 = [];    // [fps, cpu, gpu, paced] since the last row
  const world = () => { try { return src.world?.() ?? null; } catch { return null; } };
  // The frame's draw calls by what they draw (draw-count.js), a frame's mean.
  const drawsBy = () => { try { return src.drawsBy?.() ?? null; } catch { return null; } };
  // The frame's parts, running means (map.html `perfMean`): the world's step
  // (the AI and the bodies inside it), the presentation, the draw.
  const partsNow = () => {
    let m = null;
    try { m = src.parts?.() ?? null; } catch { m = null; }
    if (!m) return null;
    const r = k => (Number.isFinite(m[k]) ? +m[k].toFixed(1) : null);
    return { sim: r('sim'), ai: r('ai'), bodies: r('bodies'), present: r('p:present'), hud: r('p:hud'), cameras: r('p:cameras'), draw: r('draw'),
      // Local mod (round 13): the world's step and the sim's other parts.
      // `sim` = ai + world + visuals + fxTicks + afterSim + a little glue;
      // `world` = players (soldiers, driven hulls, combat area) + supply +
      // guns (rounds in flight) + bodyWorld (hull bodies, contacts) + damage
      // + onTick (the tick's snapshot for the renderer).
      world: r('world'), visuals: r('visuals'), fxTicks: r('fxTicks'), afterSim: r('afterSim'),
      worldParts: { players: r('w:players'), supply: r('w:supply'), guns: r('w:guns'), bodyWorld: r('w:bodyWorld'),
        damage: r('w:damage'), onTick: r('w:onTick') },
      // Local mod (round 15): `visuals` in parts (bot-visuals.js): the bodies
      // lying, then each man's placing, his merge and shadow switch, his gait
      // and state, his animation step, and what follows it (his matrices,
      // aim bend, flinch, canopy).
      visualsParts: { corpses: r('v:corpses'), place: r('v:place'), mergeShadow: r('v:mergeShadow'),
        gait: r('v:gait'), step: r('v:step'), post: r('v:post') } };
  };
  const panel = doc.createElement('div');
  panel.style.cssText = `position:fixed;left:12px;bottom:12px;z-index:100000;width:min(560px,calc(100vw - 24px));padding:10px 12px;
    background:rgba(10,14,12,.86);color:#e8e4d8;border:1px solid rgba(255,255,255,.18);border-radius:4px;
    font:12px/1.45 ${FONT};pointer-events:auto`;
  panel.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
      <b style="letter-spacing:.08em;color:#c9cf8f">DIAGNOSTICS</b>
      <span><button type="button" class="bench" style="font:inherit;color:inherit;background:#2b3326;border:1px solid #6d7a55;border-radius:3px;padding:2px 10px;cursor:pointer;margin-right:6px">Run benchmark</button><button type="button" class="abrun" style="font:inherit;color:inherit;background:#2b3326;border:1px solid #6d7a55;border-radius:3px;padding:2px 10px;cursor:pointer;margin-right:6px">A/B run</button><button type="button" class="copy" style="font:inherit;color:inherit;background:#2b3326;border:1px solid #6d7a55;border-radius:3px;padding:2px 10px;cursor:pointer">Copy report</button><button type="button" class="close" style="font:inherit;color:inherit;background:#2b3326;border:1px solid #6d7a55;border-radius:3px;padding:2px 10px;cursor:pointer;margin-left:6px">Close</button></span>
    </div><pre style="margin:0;white-space:pre-wrap;font:inherit"></pre>
    <pre class="benchout" style="margin:6px 0 0;white-space:pre;font:11px/1.35 Menlo,Consolas,monospace;overflow-x:auto" hidden></pre>
    <div class="note" style="margin-top:6px;color:#a9a594">Press Esc to free the mouse, then Copy.</div>`;
  doc.body.append(panel);
  const pre = panel.querySelector('pre');
  const benchOut = panel.querySelector('.benchout');
  const note = panel.querySelector('.note');
  // Local mod (features/graphics-presets): hidden, not removed, so OPTIONS >
  // VIDEO's Performance panel button brings it back with its history.
  panel.querySelector('.close').addEventListener('click', () => { panel.style.display = 'none'; });

  function report() {
    const now = performance.now();
    while (samples.length && now - samples[0][0] > 10000) samples.shift();
    const fps = samples.map(s => s[1]).filter(v => v > 0).sort((a, b) => a - b);
    const avg = list => list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
    const p = src.pacing?.() ?? {};
    const canvas = src.renderer?.domElement;
    let video = null;
    try { video = src.video?.() ?? null; } catch { video = null; }
    const mouse = src.mouse?.() ?? null;
    return {
      page: location.host + location.pathname,
      level: src.level?.() ?? null,
      browser: navigator.userAgent,
      gpu,
      softwareRenderer: isSoftwareRenderer(gpu.renderer),
      screen: { css: [innerWidth, innerHeight], dpr: devicePixelRatio, canvas: canvas ? [canvas.width, canvas.height] : null,
                pixelRatio: src.renderer?.getPixelRatio?.() ?? null, refreshHz: p.screenHz ? Math.round(p.screenHz) : null,
                fullscreen: !!doc.fullscreenElement },
      frames10s: {
        avgFps: fps.length ? +avg(fps).toFixed(1) : null,
        worst5pctFps: fps.length ? +fps[Math.floor(fps.length * 0.05)].toFixed(1) : null,
        cpuMs: samples.length ? +avg(samples.map(s => s[2]).filter(Number.isFinite)).toFixed(1) : null,
        gpuMs: samples.some(s => Number.isFinite(s[3])) ? +avg(samples.map(s => s[3]).filter(Number.isFinite)).toFixed(1) : null,
        pacedTo: p.target ? Math.round(p.target) : null,
      },
      mouse: mouse && { locked: mouse.locked, raw: mouse.raw, captured: mouse.captured },
      aim: src.aim?.() ?? null,
      video,
      cores: navigator.hardwareConcurrency ?? null,
      world: world(),
      drawsBy: drawsBy(),
      corpses: (() => { try { return src.corpses?.() ?? null; } catch { return null; } })(),
      parts: partsNow(),
      bench: src.bench?.rows ?? null,
      ab: src.bench?.abRows ?? null,
      scenario: src.bench?.scenarioResult ?? null,
      history,
    };
  }

  function text(r) {
    const f = r.frames10s;
    return [
      `${r.gpu.renderer || 'GPU unknown'}${r.softwareRenderer ? '  (SOFTWARE)' : ''}`,
      `level ${r.level ?? '-'}  ·  ${r.screen.canvas?.join('x') ?? '?'} px  ·  dpr ${r.screen.dpr}  ·  ${r.screen.refreshHz ?? '?'} Hz`,
      `fps ${f.avgFps ?? '-'} avg, ${f.worst5pctFps ?? '-'} worst  ·  paced ${f.pacedTo ?? '-'}`,
      `frame cpu ${f.cpuMs ?? '-'} ms  ·  gpu ${f.gpuMs ?? '-'} ms`,
      ...(r.parts ? [`world ${r.parts.sim ?? '-'} (ai ${r.parts.ai ?? '-'}, bodies ${r.parts.bodies ?? '-'})  ·  present ${r.parts.present ?? '-'}  ·  draw ${r.parts.draw ?? '-'} ms`] : []),
      ...(r.world ? [`draws ${r.world.draws ?? '-'}  ·  tris ${r.world.tris != null ? Math.round(r.world.tris / 1000) + 'k' : '-'}  ·  objects ${r.world.objects ?? '-'}  ·  heap ${r.world.heapMB ?? '-'} MB`] : []),
      ...(r.drawsBy ? [`draws by: ${Object.entries(r.drawsBy).slice(0, 8).map(([k, v]) => `${k} ${Math.round(v)}`).join('  ·  ')}`] : []),
      `mouse ${r.mouse ? (r.mouse.locked ? (r.mouse.raw ? 'locked, raw' : 'locked, accelerated') : 'NOT locked') : '-'}`,
      `aim: right clicks ${r.aim?.rightPresses ?? 0}, reached aim ${r.aim?.aimPresses ?? 0}${r.aim?.lastRefusal ? `, last refused: ${r.aim.lastRefusal}` : ''}`,
    ].join('\n');
  }

  setInterval(() => {
    const p = src.pacing?.() ?? {};
    samples.push([performance.now(), p.fps ?? 0, p.frameMs, p.gpuMs ?? NaN]);
    window30.push([p.fps ?? 0, p.frameMs, p.gpuMs ?? NaN, p.target ?? NaN]);
    if (window30.length >= 60) {
      const mean = i => { const v = window30.map(w => w[i]).filter(Number.isFinite); return v.length ? +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : null; };
      history.push({ min: +((performance.now() - startedAt) / 60000).toFixed(1), fps: mean(0), cpuMs: mean(1), gpuMs: mean(2), paced: mean(3), ...(world() ?? {}),
                     drawsBy: drawsBy() });
      if (history.length > 60) history.shift();
      window30 = [];
    }
    pre.textContent = text(report());
    const b = src.bench;
    if (b?.running && b.abPhase) { benchOut.hidden = false; benchOut.textContent = `A/B run ${b.abPhase}. Stand still, hands off.\n` + abTable(b.abRows); }
    else if (b?.running) { benchOut.hidden = false; benchOut.textContent = `Benchmark ${b.phase}. Stand still, hands off.\n` + benchTable(b.rows); }
  }, 500);

  panel.querySelector('.bench').addEventListener('click', () => {
    const b = src.bench;
    if (!b || b.running) return;
    benchOut.hidden = false;
    benchOut.textContent = 'Benchmark starting. Stand still, hands off, about a minute.';
    b.start((rows) => {
      benchOut.textContent = 'Benchmark done. Copy report sends it.\n' + benchTable(rows);
    });
    // Back in the game for the run: the click freed the mouse.
    doc.querySelector('canvas')?.focus?.();
  });

  // Local mod (round 12, bench.js `startAB`): each change switched off and on
  // in alternate windows inside one run, so the fight's own swing cancels.
  panel.querySelector('.abrun').addEventListener('click', () => {
    const b = src.bench;
    if (!b || b.running || !b.startAB) return;
    benchOut.hidden = false;
    benchOut.textContent = 'A/B run starting. Stand still, hands off, about a minute.';
    b.startAB((rows) => {
      benchOut.textContent = 'A/B run done. Copy report sends it.\n' + abTable(rows);
    });
    doc.querySelector('canvas')?.focus?.();
  });

  panel.querySelector('.copy').addEventListener('click', async () => {
    const body = JSON.stringify(report(), null, 1);
    try {
      await navigator.clipboard.writeText(body);
      note.textContent = 'Copied. Paste it in a message.';
    } catch {
      // No clipboard (an insecure page, a refused permission): show it to select.
      pre.textContent = body;
      note.textContent = 'Select the text above and copy it.';
    }
  });
  // Local mod (features/benchmark-63-bots): the fixed scenario's lines.
  function show(textBody) {
    benchOut.hidden = false;
    benchOut.textContent = textBody;
  }
  return { report, show, open: () => { panel.style.display = ''; } };
}
