// Prototype drawing thread: a flat copy of the scene, kept by messages, drawn on its own canvas.
import * as THREE from '__ORIGIN__/vendor/three.webgpu.js';
let R, scene, cam, sunCam, sunRT, sunMat, crowd = null, sized;
const attrs = new Map(), geos = new Map(), mats = new Map(), texs = new Map(), objs = new Map(), bones = new Map(), dyn = new Map();
const st = { draws: 0, apply: [], render: [], gap: [], lag: [], err: [], late: 0 }; let lastDraw = 0, pending = null, busy = false, frame = 0, warm = false, vs = false;
const say = e => { if (st.err.length < 12) st.err.push(String(e?.stack ?? e).slice(0, 300)); };
const ce = console.error; console.error = (...a) => { say(a.join(' ')); };
onerror = e => say(e.message ?? e); onunhandledrejection = e => say(e.reason);
const grey = (() => { const n = 32, d = new Uint8Array(n * n * 4); for (let i = 0; i < n * n; i++) { const v = 170 + ((i * 7919) % 60); d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = v; d[i * 4 + 3] = 255; } const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t; })();
function addAttr(a) { const c = a.inst ? new THREE.InstancedBufferAttribute(a.array, a.size, a.norm) : new THREE.BufferAttribute(a.array, a.size, a.norm); if (a.dyn) c.setUsage(THREE.DynamicDrawUsage); attrs.set(a.id, c); }
function define(d) {
  for (const a of d.attrs) addAttr(a);
  for (const t of d.texs) { if (!t.bitmap) { texs.set(t.id, grey); continue; } const x = new THREE.Texture(t.bitmap); x.wrapS = t.ws; x.wrapT = t.wt; x.flipY = false; x.colorSpace = THREE.SRGBColorSpace; x.generateMipmaps = true; x.minFilter = THREE.LinearMipmapLinearFilter; x.needsUpdate = true; texs.set(t.id, x); }
  for (const g of d.geos) { const c = g.inst ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry(); if (g.index) c.setIndex(attrs.get(g.index)); for (const [n, id] of g.attrs) c.setAttribute(n, attrs.get(id)); for (const q of g.groups) c.addGroup(q.start, q.count, q.materialIndex); c.setDrawRange(g.range[0], g.range[1]); if (g.inst) c.instanceCount = g.count; if (g.sphere) c.boundingSphere = new THREE.Sphere(new THREE.Vector3(...g.sphere.slice(0, 3)), g.sphere[3]); geos.set(g.id, c); }
  for (const m of d.mats) { const c = new THREE.MeshBasicNodeMaterial(); c.map = m.map ? texs.get(m.map) : grey; if (m.map && c.map !== grey) c.color.set(0xffffff); else c.color.setHSL((m.id * 0.137) % 1, 0.25, 0.5); c.side = m.side; c.transparent = m.transparent; c.opacity = m.opacity; c.alphaTest = m.alphaTest; c.depthWrite = m.depthWrite; c.depthTest = m.depthTest; c.blending = m.blending; c.polygonOffset = m.po; c.polygonOffsetFactor = m.pof; c.polygonOffsetUnits = m.pou; c.fog = m.fog; mats.set(m.id, c); }
  for (const o of d.objs) { const g = geos.get(o.geo), m = Array.isArray(o.mat) ? o.mat.map(i => mats.get(i)) : mats.get(o.mat); let x;
    if (o.crowd) { m.positionNode = crowd.node; x = new THREE.Mesh(g, m); }
    else if (o.kind === 'skin') { x = new THREE.SkinnedMesh(g, m); const bs = o.bones.map(id => { let b = bones.get(id); if (!b) { b = new THREE.Bone(); b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false; bones.set(id, b); } return b; }); x.skeleton = new THREE.Skeleton(bs, o.inverses.map(e => new THREE.Matrix4().fromArray(e))); x.bindMatrix.fromArray(o.bind); x.bindMode = 'attached'; }
    else if (o.kind === 'inst') { x = new THREE.InstancedMesh(g, m, 1); x.instanceMatrix = attrs.get(o.im); if (o.ic) x.instanceColor = attrs.get(o.ic); x.count = o.count; }
    else x = o.kind === 'points' ? new THREE.Points(g, m) : o.kind === 'line' ? new (o.seg ? THREE.LineSegments : THREE.Line)(g, m) : new THREE.Mesh(g, m);
    x.matrixAutoUpdate = x.matrixWorldAutoUpdate = false; x.layers.mask = o.layers; x.renderOrder = o.order; x.castShadow = o.cast; x.frustumCulled = o.cull; x.visible = false; x.userData.id = o.id; objs.set(o.id, x); scene.add(x); }
}
function apply(f) {
  if (f.defs) define(f.defs);
  for (const u of f.up) { const a = attrs.get(u.id); if (!a) continue; if (u.array.length === a.array.length) a.array.set(u.array); else a.array = u.array; a.needsUpdate = true; }
  for (const r of f.ranges) { const g = geos.get(r[0]); if (g) { g.setDrawRange(r[1], r[2]); if (g.isInstancedBufferGeometry) g.instanceCount = r[3]; } }
  for (const c of f.counts) { const o = objs.get(c[0]); if (o) o.count = c[1]; }
  for (const s of f.swap) { const o = objs.get(s[0]); if (o) { o.geometry = geos.get(s[1]) ?? o.geometry; o.material = Array.isArray(s[2]) ? s[2].map(i => mats.get(i)) : mats.get(s[2]) ?? o.material; } }
  for (const l of f.layers) { const o = objs.get(l[0]); if (o) { o.layers.mask = l[1]; o.castShadow = l[2]; } }
  for (const id of f.hide) { const o = objs.get(id); if (o) o.visible = false; }
  const b = f.buf; for (let i = 0; i < f.n; i += 17) { const o = objs.get(b[i]); if (!o) { st.late++; continue; } o.matrixWorld.fromArray(b, i + 1); if (o.isSkinnedMesh) o.bindMatrixInverse.copy(o.matrixWorld).invert(); }
  for (let i = f.n; i < f.n + f.bn; i += 17) bones.get(b[i])?.matrixWorld.fromArray(b, i + 1);
  for (const id of f.show) { const o = objs.get(id); if (o) o.visible = true; else st.late++; }
  for (const w of f.crowd) { const a = w.which ? crowd.men : crowd.poses; a.array.set(w.data, w.start); const buf = R.backend.get(a).buffer; if (buf) R.backend.device.queue.writeBuffer(buf, w.start * 4, w.data); }
  cam.projectionMatrix.fromArray(f.proj); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); cam.matrixWorld.fromArray(f.view); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); cam.layers.mask = f.mask;
  sunCam.position.setFromMatrixPosition(cam.matrixWorld).add(new THREE.Vector3(120, 200, 80)); sunCam.lookAt(new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld)); sunCam.updateMatrixWorld(true); sunCam.layers.mask = f.mask | (1 << 27); sunCam.bfCastersOnly = true;
}
function draw(t0) {
  busy = false; const t = performance.now();
  try {
    if (warm) for (const o of objs.values()) if (o.visible) o.frustumCulled = false;
    if (sunOn && frame++ % 2 === 0) { scene.overrideMaterial = sunMat; R.setRenderTarget(sunRT); R.render(scene, sunCam); R.setRenderTarget(null); scene.overrideMaterial = null; }
    R.render(scene, cam);
  } catch (e) { say(e); }
  while (performance.now() - t < pad); // stands in for what the real picture costs and this one leaves out
  const n = performance.now(); st.draws++; st.render.push(n - t); if (lastDraw) st.gap.push(n - lastDraw); lastDraw = n; st.lag.push(performance.timeOrigin + n - t0);
}
let sunOn = true, newest = 0, pad = 0;
onmessage = async ({ data: f }) => {
  if (f.init) { try {
    scene = new THREE.Scene(); scene.matrixWorldAutoUpdate = false; scene.background = new THREE.Color(0xc9d3c0); scene.fog = new THREE.Fog(0xc9d3c0, 60, 600); scene.add(new THREE.HemisphereLight(0xffffff, 0x887766, 2)); const d = new THREE.DirectionalLight(0xffffff, 2); d.position.set(1, 2, 1); d.updateMatrixWorld(); scene.add(d);
    cam = new THREE.PerspectiveCamera(); cam.matrixAutoUpdate = cam.matrixWorldAutoUpdate = false; sunCam = new THREE.OrthographicCamera(-60, 60, 60, -60, 1, 600); sunRT = new THREE.RenderTarget(2048, 2048); sunMat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    R = new THREE.WebGPURenderer({ canvas: f.canvas, antialias: f.aa }); R.setSize(f.w, f.h, false); await R.init();
    const src = f.crowdSrc; const mod = await import(URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))); const poses = new THREE.StorageBufferAttribute(f.poses, 4), men = new THREE.StorageBufferAttribute(f.men, 4); crowd = { poses, men, node: mod.nodes(poses, men) };
    postMessage({ ready: true, backend: !!R.backend.isWebGPUBackend }); } catch (e) { postMessage({ fail: String(e?.stack ?? e) }); } return; }
  if (f.ask) { postMessage({ stats: { ...st, err: [...st.err] }, objs: objs.size, shown: [...objs.values()].filter(o => o.visible).length, calls: R.info.render.drawCalls, tri: R.info.render.triangles }); if (f.ask === 'reset') for (const k of ['apply', 'render', 'gap', 'lag']) st[k].length = 0; if (f.ask === 'reset') { st.draws = 0; lastDraw = 0; } return; }
  if (f.pad !== undefined) { pad = f.pad; return; }
  if (f.warm !== undefined) { warm = f.warm; if (!warm) for (const o of objs.values()) o.frustumCulled = o.userData.cull ?? o.frustumCulled; return; }
  const t = performance.now(); try { apply(f); } catch (e) { say(e); } st.apply.push(performance.now() - t); newest = f.t;
  postMessage({ buf: f.buf }, [f.buf.buffer]);
  // Every message is laid on; however many came since, one picture is drawn.
  if (!busy) { busy = true; const c = new MessageChannel(); c.port1.onmessage = () => draw(newest); c.port2.postMessage(0); }
};
