globalThis.__dt = async () => {
  const src = __WORKER__; const R = window.__renderer, sc = window.__scene, cam = window.__camera, sleep = ms => new Promise(r => setTimeout(r, ms));
  const { BOT_CROWD } = await import('/bot-crowd.js'); let crowdSrc = await (await fetch('/bot-crowd.js')).text(); crowdSrc = crowdSrc.replace("'./vendor/three.module.js'", `'${location.origin}/vendor/three.webgpu.js'`) + '\nexport { nodes };\n';
  const canvas = document.createElement('canvas'), own = R.domElement; canvas.id = 'dt'; canvas.width = own.width; canvas.height = own.height; Object.assign(canvas.style, { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', pointerEvents: 'none', display: 'none' }); own.after(canvas);
  const off = canvas.transferControlToOffscreen(); const W = new Worker(URL.createObjectURL(new Blob([src.replaceAll('__ORIGIN__', location.origin)], { type: 'text/javascript' })), { type: 'module' });
  const pool = []; let onStats = null, ready = null; const failed = []; const up = new Promise((y, n) => { ready = y; W.onerror = e => n(new Error('worker: ' + e.message)); });
  W.onmessage = ({ data: m }) => { if (m.buf) pool.push(m.buf); else if (m.stats) onStats(m); else if (m.ready) ready(m); else if (m.fail) { failed.push(m.fail); ready(m); } };
  const seenA = new Map(), seenG = new Map(), seenM = new Map(), seenT = new Map(), recs = new Map(), skipped = {}, sent = { bytes: 0 }; let serial = 1, defs = null, wait = [], transfers = [], tiny = null;
  const crowdQ = []; const real = BOT_CROWD.renderer; const POSEN = 256 * 2 * 128 * 12;
  const poses = new Float32Array(POSEN), men = new Float32Array(256 * 16);
  const tap = { backend: { get: a => real.backend.get(a), device: { queue: { writeBuffer(buf, byte, array, start, count) { const which = array.length === POSEN ? 0 : 1; crowdQ.push({ which, start, data: array.slice(start, start + count) }); if (!on) real.backend.device.queue.writeBuffer(buf, byte, array, start, count); } } } } };
  let on = false;
  const blank = () => ({ attrs: [], geos: [], mats: [], texs: [], objs: [] });
  const attr = (a, inst) => { const arr = a.isInterleavedBufferAttribute ? null : a.array; let s = seenA.get(a); if (s) return s.id; const id = serial++; let out; if (arr) out = arr.slice(); else { out = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k); } seenA.set(a, s = { id, v: a.version }); sent.bytes += out.byteLength; defs.attrs.push({ id, array: out, size: a.itemSize, norm: a.normalized && !!arr, inst: inst || a.isInstancedBufferAttribute, dyn: a.usage === 35048 }); transfers.push(out.buffer); return id; };
  const geo = g => { let id = seenG.get(g); if (id) return id; seenG.set(g, id = serial++); if (!g.boundingSphere) g.computeBoundingSphere(); const s = g.boundingSphere; defs.geos.push({ id, index: g.index ? attr(g.index) : 0, attrs: Object.entries(g.attributes).filter(([n]) => ['position', 'normal', 'uv', 'skinIndex', 'skinWeight', 'crowdSlot'].includes(n)).map(([n, a]) => [n, attr(a)]), groups: g.groups, range: [g.drawRange.start, g.drawRange.count], inst: !!g.isInstancedBufferGeometry, count: g.instanceCount, sphere: s && Number.isFinite(s.radius) ? [...s.center.toArray(), s.radius] : null }); return id; };
  const texOf = m => { if (m.map) return m.map; let t = null; try { m.colorNode?.traverse?.(n => { if (!t && n.isTextureNode && n.value?.isTexture && n.value.image) t = n.value; }); } catch {} return t; };
  const tex = t => { let id = seenT.get(t); if (id) return id; seenT.set(t, id = serial++); const im = t.image; const d = { id, bitmap: null, ws: t.wrapS, wt: t.wrapT }; if (im?.width > 0 && (im instanceof ImageBitmap || im instanceof HTMLCanvasElement)) { try { const w = Math.min(512, im.width), h = Math.min(512, im.height), c = new OffscreenCanvas(w, h), x = c.getContext('2d'); if (t.flipY) { x.translate(0, h); x.scale(1, -1); } x.drawImage(im, 0, 0, w, h); d.bitmap = c.transferToImageBitmap(); transfers.push(d.bitmap); } catch {} } d.bitmap ? tinyN.real++ : tinyN.grey++; defs.texs.push(d); return id; };
  const tinyN = { real: 0, grey: 0 };
  const mat = (m, g) => { let id = seenM.get(m); if (id) return id; seenM.set(m, id = serial++); const t = texOf(m); defs.mats.push({ id, map: t ? tex(t) : 0, lit: !!g.attributes.normal && !m.transparent, side: m.side, transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest, depthWrite: m.depthWrite, depthTest: m.depthTest, blending: m.blending, po: m.polygonOffset, pof: m.polygonOffsetFactor, pou: m.polygonOffsetUnits, fog: m.fog !== false }); return id; };
  const mm = (m, g) => Array.isArray(m) ? m.map(x => mat(x, g)) : mat(m, g);
  // What the prototype has no copy of: a picture made by a vertex program of its own (grass, particles, sky).
  const cannot = o => { const m = Array.isArray(o.material) ? o.material[0] : o.material; if (o.name === 'bot-crowd') return false; return !o.geometry.attributes.position || !!(m.vertexNode || m.fragmentNode || m.isShaderMaterial) || (o.geometry.isInstancedBufferGeometry) || (!!m.positionNode && !o.isInstancedMesh && /grass|spark|dust|smoke|blast|weather|ambient|track|wake|tracer/i.test(o.name)); };
  const make = o => { if (cannot(o)) { const k = (o.name || o.type).replace(/\d+/g, '#').slice(0, 24); skipped[k] = (skipped[k] ?? 0) + 1; return null; } const r = { id: serial++, at: -9, m: new Float64Array(16), geo: o.geometry, mat: o.material, layers: o.layers.mask, cast: o.castShadow, count: o.count, dyn: null, rs: o.geometry.drawRange.start, rc: o.geometry.drawRange.count, ic: o.geometry.instanceCount };
    const d = { id: r.id, geo: geo(o.geometry), mat: mm(o.material, o.geometry), layers: r.layers, order: o.renderOrder, cast: r.cast, cull: o.frustumCulled, crowd: o.name === 'bot-crowd', kind: o.isSkinnedMesh ? 'skin' : o.isInstancedMesh ? 'inst' : o.isPoints ? 'points' : o.isLine ? 'line' : 'mesh', seg: !!o.isLineSegments };
    if (d.kind === 'skin') { r.bones = o.skeleton.bones.map(b => { let id = boneId.get(b); if (!id) boneId.set(b, id = serial++); return id; }); d.bones = r.bones; d.inverses = o.skeleton.boneInverses.map(m => m.toArray()); d.bind = o.bindMatrix.toArray(); }
    if (d.kind === 'inst') { d.im = attr(o.instanceMatrix, true); d.count = o.count; if (o.instanceColor) d.ic = attr(o.instanceColor, true); }
    const list = [o.geometry.index, ...Object.values(o.geometry.attributes), o.instanceMatrix, o.instanceColor].filter(a => a && seenA.has(a)); r.dyn = d.kind === 'inst' || d.crowd || /merge|batch/i.test(o.name) || list.some(a => a.usage === 35048) ? list : null;
    defs.objs.push(d); recs.set(o, r); return r; };
  const boneId = new Map(), none = new WeakSet(), WALK = globalThis.__bfWalk;
  let epoch = 0, last = [], cur = [], f, n, SUN = 1 << 27, budget = Infinity, mask = 0; const bonesOut = [];
  const visit = o => { if (!o.visible || o._bfState === -WALK.epoch) return;
    if ((o.isMesh || o.isPoints || o.isLine) && (o.layers.mask & mask) !== 0) { let r = recs.get(o); if (!r && !none.has(o)) { r = make(o); if (!r) none.add(o); }
      if (r) { const e = o.matrixWorld.elements, m = r.m; const isNew = r.at !== epoch - 1;
        if (isNew) f.show.push(r.id);
        if (isNew || m[12] !== e[12] || m[13] !== e[13] || m[14] !== e[14] || m[0] !== e[0] || m[1] !== e[1] || m[2] !== e[2] || m[5] !== e[5]) { const b = f.buf; b[n++] = r.id; for (let i = 0; i < 16; i++) { m[i] = e[i]; b[n++] = e[i]; } }
        r.at = epoch; r.o = o; cur.push(r);
        if (r.geo !== o.geometry || r.mat !== o.material) { r.geo = o.geometry; r.mat = o.material; f.swap.push([r.id, geo(o.geometry), mm(o.material, o.geometry)]); }
        if (r.layers !== o.layers.mask || r.cast !== o.castShadow) { r.layers = o.layers.mask; r.cast = o.castShadow; f.layers.push([r.id, r.layers, r.cast]); }
        if (r.dyn) { const g = o.geometry; if (r.rs !== g.drawRange.start || r.rc !== g.drawRange.count || r.ic !== g.instanceCount) { r.rs = g.drawRange.start; r.rc = g.drawRange.count; r.ic = g.instanceCount; f.ranges.push([geo(g), r.rs, r.rc, r.ic]); } if (r.count !== o.count) { r.count = o.count; f.counts.push([r.id, o.count]); }
          for (const a of r.dyn) { const s = seenA.get(a); if (s.v !== a.version) { s.v = a.version; const c = a.array.slice(); f.up.push({ id: s.id, array: c }); transfers.push(c.buffer); } } }
        if (r.bones) bonesOut.push(o, r); } }
    const c = o.children; for (let i = 0; i < c.length; i++) visit(c[i]); };
  const cost = { ms: [], KB: [], moved: [], defs: 0 };
  // One frame's changes. The page's own walk marks what no camera can see (`_bfState`), so the first walk of a frame is short.
  const post = () => { const t = performance.now(); epoch++; defs = blank(); transfers = []; mask = cam.layers.mask | SUN; f = { t: performance.timeOrigin + t, buf: pool.pop() ?? new Float32Array(600000), show: [], hide: [], swap: [], layers: [], ranges: [], counts: [], up: [], crowd: crowdQ.splice(0), proj: cam.projectionMatrix.toArray(), view: cam.matrixWorld.toArray(), mask: cam.layers.mask }; n = 0; bonesOut.length = 0; [last, cur] = [cur, last]; cur.length = 0; visit(sc); f.n = n; const done = new Set(); for (let i = 0; i < bonesOut.length; i += 2) { const bs = bonesOut[i].skeleton.bones, ids = bonesOut[i + 1].bones; for (let k = 0; k < bs.length; k++) if (!done.has(ids[k])) { done.add(ids[k]); f.buf[n++] = ids[k]; const e = bs[k].matrixWorld.elements; for (let j = 0; j < 16; j++) f.buf[n++] = e[j]; } } f.bn = n - f.n;
    for (const r of last) if (r.at !== epoch) f.hide.push(r.id);
    if (defs.objs.length || defs.geos.length || defs.mats.length) { f.defs = defs; cost.defs++; } let extra = 0; for (const u of f.up) extra += u.array.byteLength; for (const c of f.crowd) extra += c.data.byteLength; W.postMessage(f, [f.buf.buffer, ...transfers]); cost.ms.push(performance.now() - t); cost.KB.push((n * 4 + extra) / 1024); cost.moved.push(f.n / 17); };
  let frameNo = 0, done = -1; const tick = () => { frameNo++; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  W.postMessage({ init: true, canvas: off, w: own.width, h: own.height, aa: R.samples > 0 || !!R._samples, crowdSrc, poses, men }, [off, poses.buffer, men.buffer]);
  const r0 = await up; if (failed.length) throw new Error(failed[0]);
  const saved = {};
  const api = { backend: r0.backend, skipped, sent, cost, tinyN, canvas,
    stats: (reset) => new Promise(y => { onStats = y; W.postMessage({ ask: reset ? 'reset' : 'keep' }); }), warm: v => W.postMessage({ warm: v }), pad: v => W.postMessage({ pad: v }), post,
    // The page keeps drawing while the copy is made; `on` hands the picture over.
    on() { if (on) return; on = true; canvas.style.display = ''; for (const k of ['render', 'compute', 'clear', 'clearDepth']) { saved[k] = Object.hasOwn(R, k) ? R[k] : null; R[k] = k === 'render' ? () => { if (done === frameNo) return; done = frameNo; sc.updateMatrixWorld(); post(); } : () => {}; } },
    off() { if (!on) return; on = false; canvas.style.display = 'none'; for (const k in saved) { if (saved[k]) R[k] = saved[k]; else delete R[k]; } },
    stop() { api.off(); BOT_CROWD.renderer = real; W.terminate(); canvas.remove(); } };
  BOT_CROWD.renderer = tap; return api;
};
