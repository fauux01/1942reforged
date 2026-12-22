(async () => { const sleep = ms => new Promise(r => setTimeout(r, ms)); const R = window.__renderer, sc = window.__scene;
 const src = `onmessage = e => { const t = performance.now(); while (performance.now() - t < 10); postMessage(e.data, [e.data.buffer]); }`;
 const worker = new Worker(URL.createObjectURL(new Blob([src]))); const pool = []; worker.onmessage = e => pool.push(e.data);
 const prev = new WeakMap(); let mode = 'on', done = -1, frameNo = 0; const mir = { ms: [], moved: [], bytes: [], shown: [], geos: [], walkMs: [] }; let known = new WeakSet();
 const tick = () => { frameNo++; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
 // The scene's changes, as a drawing thread would need them: moved matrices, what appeared or went, the bones.
 let buf, n, epoch = 0, fresh = 0, shown = 0, movedN = 0;
 const put = (id, e) => { if (n + 17 > buf.length) return; buf[n++] = id; for (let i = 0; i < 16; i++) buf[n++] = e[i]; };
 const visit = o => { if (!o.visible) return; if (o.isMesh || o.isPoints || o.isLine) { shown++; const e = o.matrixWorld.elements; let p = prev.get(o);
   if (!p) { prev.set(o, p = { m: new Float64Array(16), at: 0 }); if (!known.has(o.geometry)) { known.add(o.geometry); fresh++; } }
   const m = p.m; if (p.at !== epoch - 1 || m[12] !== e[12] || m[13] !== e[13] || m[14] !== e[14] || m[0] !== e[0] || m[1] !== e[1] || m[2] !== e[2] || m[5] !== e[5]) { for (let i = 0; i < 16; i++) m[i] = e[i]; put(o.id, e); movedN++; } p.at = epoch;
   if (o.isSkinnedMesh) for (const b of o.skeleton.bones) put(b.id, b.matrixWorld.elements); }
   const c = o.children; for (let i = 0; i < c.length; i++) visit(c[i]); };
 const mirror = () => { const t = performance.now(); buf = pool.pop() ?? new Float32Array(400000); n = 1; epoch++; fresh = shown = movedN = 0; visit(sc); buf[0] = n; const cut = performance.now(); worker.postMessage(buf, [buf.buffer]); mir.walkMs.push(cut - t); mir.ms.push(performance.now() - t); mir.moved.push(movedN); mir.bytes.push(n * 4); mir.shown.push(shown); mir.geos.push(fresh); };
 const own = Object.getOwnPropertyNames(R).filter(k => ['render', 'renderAsync', 'compute', 'computeAsync', 'clear', 'clearDepth'].includes(k)); const saved = {};
 const stub = () => { for (const k of ['render', 'compute', 'clear', 'clearDepth']) { const f = R[k]; if (typeof f !== 'function') continue; saved[k] = f; R[k] = k === 'render' ? function () { if (done === frameNo) return; done = frameNo; sc.updateMatrixWorld(); if (mode === 'mirror') mirror(); } : () => {}; } };
 const unstub = () => { for (const k in saved) { if (own.includes(k)) R[k] = saved[k]; else delete R[k]; delete saved[k]; } };
 const measure = async ms => { const g = []; let last = 0; await new Promise(r => { const t0 = performance.now(); const f = () => { const t = performance.now(); if (last) g.push(t - last); last = t; t - t0 > ms ? r() : requestAnimationFrame(f); }; requestAnimationFrame(f); }); return g; };
 const heal = setInterval(() => { try { window.__damage(-1000); } catch {} }, 100);
 const place = () => { const m = window.__bots().filter(b => !b.vehicle && b.pos); let best, k = -1; const near = b => m.filter(o => Math.hypot(o.pos[0] - b.pos[0], o.pos[2] - b.pos[2]) < 60); for (const b of m) { const q = near(b).length; if (q > k) { k = q; best = b; } } const c = near(best); window.__teleport(...best.pos, Math.atan2(c.reduce((a, o) => a + o.pos[0], 0) / c.length - best.pos[0], c.reduce((a, o) => a + o.pos[2], 0) / c.length - best.pos[2])); };
 const all = { on: [], off: [], mirror: [] }, per = { on: [], off: [], mirror: [] }, names = ['on', 'off', 'mirror'];
 const q = (v, p) => { const s = [...v].sort((a, b) => a - b); return +s[Math.floor(p * (s.length - 1))].toFixed(2); };
 for (let k = 0; k < 10; k++) { if (!window.__soldier()) { window.__deploy.offered.some(i => window.__deploy.select(i)); window.__deploy.spawn(); await sleep(500); } place(); await sleep(500);
  for (let j = 0; j < 3; j++) { mode = names[(j + k) % 3]; if (mode !== 'on') stub(); await sleep(400); const g = await measure(2000); if (mode !== 'on') unstub(); all[mode].push(...g); per[mode].push(q(g, .5)); } }
 // What else goes to the card in a drawn frame, and how the pictures drawn on the page change.
 mode = 'on'; await sleep(500); const Q = R.backend.device.queue, cnt = {}; const wrap = (k, size) => { const f = Q[k]; Q[k] = function (...a) { const c = cnt[k] ??= [0, 0]; c[0]++; c[1] += size(a); return f.apply(this, a); }; return () => { Q[k] = f; }; };
 const un = [wrap('writeBuffer', a => a[4] !== undefined ? a[4] * (a[2].BYTES_PER_ELEMENT ?? 1) : a[2].byteLength), wrap('writeTexture', a => a[1].byteLength), wrap('copyExternalImageToTexture', a => (a[2].width ?? a[2][0]) * (a[2].height ?? a[2][1]) * 4)]; const f0 = frameNo; await sleep(4000); const fr = frameNo - f0; un.forEach(f => f());
 clearInterval(heal); worker.terminate();
 const sum = v => ({ n: v.length, mean: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2), p50: q(v, .5), p90: q(v, .9), p99: q(v, .99) });
 return JSON.stringify({ on: sum(all.on), off: sum(all.off), mirror: sum(all.mirror), rounds: per, mirrorCost: { ms: q(mir.ms, .5), msP90: q(mir.ms, .9), walk: q(mir.walkMs, .5), moved: q(mir.moved, .5), movedP90: q(mir.moved, .9), KB: Math.round(q(mir.bytes, .5) / 1024), shown: q(mir.shown, .5), newGeoFrames: mir.geos.filter(x => x).length, frames: mir.geos.length }, perFrame: Object.fromEntries(Object.entries(cnt).map(([k, [c, b]]) => [k, [+(c / fr).toFixed(1), Math.round(b / fr / 1024) + ' KB']])), onFoot: window.__bots().filter(b => !b.vehicle).length }); })()
