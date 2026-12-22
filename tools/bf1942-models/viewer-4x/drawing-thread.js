// Local mod (features/drawing-thread): the graphics card behind a second thread (`?drawthread=1`, WebGPU only).
//
// three gets a stand-in for the WebGPU device and the canvas's context. Every call on them is written, in order, into one
// stream of numbers, and drawing-thread-worker.js runs the stream on the real card, on the page's own canvas. The page's
// frame no longer waits for the browser's half of each call. Nothing here runs without the switch.
// The page's own half is made smaller under the same switch: three.webgpu.js patches #35 and #36, level-statics.js,
// static-batch.js, sun-shadow-tsl.js.

const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
export const DRAW_THREAD = {
  // Not in a replay: its creator view copies the picture off the canvas in the task that drew it.
  on: query?.get('drawthread') === '1' && query.get('renderer') !== 'webgl' && !query.has('replay') && typeof Worker !== 'undefined' && !!globalThis.navigator?.gpu
    && typeof OffscreenCanvas !== 'undefined' && 'transferControlToOffscreen' in (globalThis.HTMLCanvasElement?.prototype ?? {}),
  /** Pictures handed over and not yet through the card, before the page waits. */
  ahead: 3,
  /** Seconds without a picture before the thread is given up. */
  patience: 20,
  /** Where the page goes when its thread is gone; a test puts its own here. */
  leave: url => location.replace(url),
  /** The running thread (`startDrawingThread`), or null. */
  live: null,
};

// The stream's words. An object is a number both sides know it by; `V` marks an entry of the message's own list.
export const OP = Object.fromEntries(['', 'MAKE', 'DESTROY', 'FREE', 'WRITE', 'WRITE_BIG', 'UNMAP', 'WRITE_TEXTURE', 'COPY_IMAGE', 'ENCODER', 'RENDER_PASS',
  'COMPUTE_PASS', 'PASS', 'END', 'FINISH', 'SUBMIT', 'PIPELINE', 'GROUP', 'VERTEX', 'INDEX', 'DRAW', 'DRAW_INDEXED', 'DISPATCH', 'VIEWPORT', 'SCISSOR',
  'BLEND', 'STENCIL', 'COPY', 'RESIZE', 'MAP', 'SCOPE', 'POP_SCOPE', 'DONE', 'BEGIN_OCCLUSION', 'END_OCCLUSION', 'BUNDLES', 'CONFIGURE'].map((k, i) => [k, i]));

const CANVAS_TEXTURE = 1, CANVAS_VIEW = 2; // what the canvas shows next, looked up as it is drawn
const BIG = 1 << 16;                       // bytes: past it a write travels as a buffer of its own, not in the stream

/** The thread, its canvas and the stand-ins: `{ canvas, device, context, busy, flush, stats }`. Null where it can't start. */
export async function startDrawingThread() {
  const canvas = document.createElement('canvas');
  const worker = new Worker(new URL('./drawing-thread-worker.js', import.meta.url), { type: 'module' });
  const off = canvas.transferControlToOffscreen();
  const asked = new Map(); // question -> its promise's ends
  let questions = 0, started = null, failed = false;

  // --- the stream -----------------------------------------------------------
  let bytes = new ArrayBuffer(1 << 20), u32 = new Uint32Array(bytes), f32 = new Float32Array(bytes), u8 = new Uint8Array(bytes), p = 0;
  let list = [], moved = [], queued = false, shows = false, current = 0;
  const pool = [];
  const stats = { sent: 0, words: 0, pictures: 0, through: 0, waits: 0, split: 0, objects: 0, freed: 0, errors: [], worker: null };

  function room(n) {
    if (p + n <= u32.length) return;
    const next = new ArrayBuffer(Math.max(bytes.byteLength * 2, (p + n) * 8));
    new Uint32Array(next).set(u32.subarray(0, p));
    bytes = next; u32 = new Uint32Array(bytes); f32 = new Float32Array(bytes); u8 = new Uint8Array(bytes);
  }
  function later() { if (!queued) { queued = true; queueMicrotask(() => { if (queued) flush(); }); } }
  function put(op, a = 0, b = 0, c = 0) { room(8); u32[p++] = op; u32[p++] = a; u32[p++] = b; u32[p++] = c; if (!queued) later(); }
  const V = value => list.push(value) - 1;

  /** What was written so far, sent. `midway`: not the end of the page's turn, so a picture begun is not finished with it; the
   *  worker holds that part and runs it with the rest, or half a picture could reach the screen. */
  function flush(midway = false) {
    queued = false;
    const more = midway === true && shows;
    if (more) stats.split++;
    if (!p && !shows) return;
    room(4);
    if (shows && !more) { shows = false; stats.pictures++; u32[p++] = OP.DONE; u32[p++] = stats.pictures; u32[p++] = 0; u32[p++] = 0; }
    stats.sent++; stats.words += p;
    worker.postMessage({ bytes, n: p, list, more }, moved.length ? [bytes, ...moved] : [bytes]);
    bytes = pool.pop() ?? new ArrayBuffer(1 << 20);
    u32 = new Uint32Array(bytes); f32 = new Float32Array(bytes); u8 = new Uint8Array(bytes);
    p = 0; list = []; moved = []; current = 0;
    if (more) later();
  }
  const ask = (op, ...rest) => new Promise((yes, no) => { asked.set(++questions, { yes, no }); put(op, questions, ...rest); });

  // --- the stand-ins ----------------------------------------------------------
  let ids = 16;
  // A number whose object the page has let go of is let go of over there, or a long match's views and groups pile up.
  const gone = new FinalizationRegistry(id => { stats.freed++; put(OP.FREE, id); });
  class Thing {
    constructor(id = 0) { this.id = id || ids++; this.label = ''; if (!id) { stats.objects++; gone.register(this, this.id); } }
  }
  /** A descriptor as the worker can read it: every stand-in in it as its number. */
  function plain(v) {
    if (v === null || typeof v !== 'object') return typeof v === 'function' ? undefined : v;
    if (v instanceof Thing) return { $: v.id };
    if (Array.isArray(v)) return v.map(plain);
    if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return v;
    if (typeof v[Symbol.iterator] === 'function') return Array.from(v, plain);
    const out = {};
    for (const k in v) if (v[k] !== undefined) out[k] = plain(v[k]);
    return out;
  }
  function make(kind, thing, d, from = 0) { thing.label = d?.label ?? ''; put(OP.MAKE, thing.id, V([kind, plain(d), from])); return thing; }

  class Buffer extends Thing {
    constructor(d) { super(); this.size = d.size; this.usage = d.usage; this.mapState = d.mappedAtCreation ? 'mapped' : 'unmapped'; this._data = d.mappedAtCreation ? new ArrayBuffer(d.size) : null; this._first = !!d.mappedAtCreation; }
    getMappedRange(offset = 0, size = this.size - offset) { return offset === 0 && size === this._data.byteLength ? this._data : this._data.slice(offset, offset + size); }
    unmap() { if (this._first) { put(OP.UNMAP, this.id, V(this._data)); moved.push(this._data); this._first = false; } this._data = null; this.mapState = 'unmapped'; }
    async mapAsync(mode, offset = 0, size = this.size - offset) {
      if (mode !== GPUMapMode.READ) throw new Error('drawing thread: a buffer mapped to write');
      this.mapState = 'pending';
      this._data = await ask(OP.MAP, this.id, V([offset, size]));
      this.mapState = 'mapped';
    }
    destroy() { put(OP.DESTROY, this.id); }
  }
  class Texture extends Thing {
    constructor(d, id) {
      super(id);
      const s = d.size; [this.width, this.height, this.depthOrArrayLayers] = typeof s === 'number' ? [s, 1, 1] : s[Symbol.iterator] ? [s[0], s[1] ?? 1, s[2] ?? 1] : [s.width, s.height ?? 1, s.depthOrArrayLayers ?? 1];
      this.mipLevelCount = d.mipLevelCount ?? 1; this.sampleCount = d.sampleCount ?? 1; this.dimension = d.dimension ?? '2d'; this.format = d.format; this.usage = d.usage;
    }
    createView(d) { return this.id === CANVAS_TEXTURE ? canvasView : make('view', new Thing(), d, this.id); }
    destroy() { put(OP.DESTROY, this.id); }
  }
  class Pipeline extends Thing { getBindGroupLayout(i) { return make('layoutOf', new Thing(), i, this.id); } }

  class Pass {
    constructor(id) { this.id = id; }
    _on() { if (current !== this.id) { current = this.id; put(OP.PASS, this.id); } }
    setPipeline(x) { this._on(); put(OP.PIPELINE, x.id); }
    setBindGroup(i, x, offsets) { this._on(); if (offsets?.length) { put(OP.GROUP, i, x?.id ?? 0, V(Array.from(offsets)) + 1); } else put(OP.GROUP, i, x?.id ?? 0, 0); }
    setVertexBuffer(i, x, offset = 0, size) { this._on(); room(6); u32[p++] = OP.VERTEX; u32[p++] = i; u32[p++] = x?.id ?? 0; u32[p++] = offset; u32[p++] = size === undefined ? 0xffffffff : size; later(); }
    setIndexBuffer(x, format, offset = 0, size) { this._on(); room(6); u32[p++] = OP.INDEX; u32[p++] = x.id; u32[p++] = format === 'uint32' ? 1 : 0; u32[p++] = offset; u32[p++] = size === undefined ? 0xffffffff : size; later(); }
    draw(n, instances = 1, first = 0, firstInstance = 0) { this._on(); room(6); u32[p++] = OP.DRAW; u32[p++] = n; u32[p++] = instances; u32[p++] = first; u32[p++] = firstInstance; later(); }
    drawIndexed(n, instances = 1, first = 0, base = 0, firstInstance = 0) { this._on(); room(6); u32[p++] = OP.DRAW_INDEXED; u32[p++] = n; u32[p++] = instances; u32[p++] = first; u32[p++] = base; u32[p++] = firstInstance; later(); }
    dispatchWorkgroups(x, y = 1, z = 1) { this._on(); put(OP.DISPATCH, x, y, z); }
    setViewport(x, y, w, h, near, far) { this._on(); room(8); u32[p++] = OP.VIEWPORT; f32[p++] = x; f32[p++] = y; f32[p++] = w; f32[p++] = h; f32[p++] = near; f32[p++] = far; later(); }
    setScissorRect(x, y, w, h) { this._on(); room(6); u32[p++] = OP.SCISSOR; u32[p++] = x; u32[p++] = y; u32[p++] = w; u32[p++] = h; later(); }
    setBlendConstant(c) { this._on(); put(OP.BLEND, V(c)); }
    setStencilReference(r) { this._on(); put(OP.STENCIL, r); }
    beginOcclusionQuery(i) { this._on(); put(OP.BEGIN_OCCLUSION, i); }
    endOcclusionQuery() { this._on(); put(OP.END_OCCLUSION); }
    executeBundles(b) { this._on(); put(OP.BUNDLES, V(b.map(x => x.id))); }
    end() { this._on(); put(OP.END); current = 0; }
  }
  let passes = 0;
  class Encoder extends Thing {
    constructor(d) { super(ids++); put(OP.ENCODER, this.id, V(plain(d) ?? null)); }
    beginRenderPass(d) {
      for (const c of d.colorAttachments) if (c && (c.view === canvasView || c.resolveTarget === canvasView)) shows = true;
      const pass = new Pass(++passes); put(OP.RENDER_PASS, this.id, pass.id, V(plain(d))); current = pass.id; return pass;
    }
    beginComputePass(d) { const pass = new Pass(++passes); put(OP.COMPUTE_PASS, this.id, pass.id, V(plain(d) ?? null)); current = pass.id; return pass; }
    _copy(name, args) { put(OP.COPY, this.id, V([name, args.map(plain)])); }
    copyBufferToBuffer(...a) { this._copy('copyBufferToBuffer', a); }
    copyBufferToTexture(...a) { this._copy('copyBufferToTexture', a); }
    copyTextureToBuffer(...a) { this._copy('copyTextureToBuffer', a); }
    copyTextureToTexture(...a) { this._copy('copyTextureToTexture', a); }
    clearBuffer(...a) { this._copy('clearBuffer', a); }
    resolveQuerySet(...a) { this._copy('resolveQuerySet', a); }
    finish() { put(OP.FINISH, this.id); return this; }
  }

  let paint = null; // a page canvas's picture, copied out here to be sent
  /** What can cross: a picture of its own, given away where the page is done with it (`__bfRelease`, and the packing that closes it after), else a copy. */
  function sendable(source, last) {
    if (source instanceof ImageBitmap) {
      if (last && source.__bfRelease === true) { // its size is still asked for after
        const { width, height } = source;
        moved.push(source);
        return [source, () => Object.defineProperties(source, { width: { value: width, configurable: true }, height: { value: height, configurable: true } })];
      }
      return [source, null];
    }
    if (source instanceof ImageData) return [source, null];
    const w = source.naturalWidth || source.videoWidth || source.displayWidth || source.width, h = source.naturalHeight || source.videoHeight || source.displayHeight || source.height;
    paint ??= new OffscreenCanvas(1, 1);
    paint.width = w; paint.height = h;
    paint.getContext('2d').drawImage(source, 0, 0);
    const picture = paint.transferToImageBitmap();
    moved.push(picture);
    return [picture, null];
  }

  const queue = {
    label: '',
    submit(buffers) { put(OP.SUBMIT, V(buffers.map(b => b.id))); },
    writeBuffer(buffer, offset, data, start = 0, size) {
      // `start` and `size` count elements of a typed array, bytes of a plain buffer (the WebGPU spec's own rule).
      const unit = ArrayBuffer.isView(data) && data.BYTES_PER_ELEMENT ? data.BYTES_PER_ELEMENT : 1;
      const from = (ArrayBuffer.isView(data) ? data.byteOffset : 0) + start * unit, whole = data.byteLength - start * unit, n = size === undefined ? whole : size * unit;
      const source = ArrayBuffer.isView(data) ? data.buffer : data;
      if (n > BIG) { const copy = source.slice(from, from + n); moved.push(copy); put(OP.WRITE_BIG, buffer.id, offset, V(copy)); return; }
      const words = (n + 3) >> 2;
      room(words + 8);
      u32[p++] = OP.WRITE; u32[p++] = buffer.id; u32[p++] = offset; u32[p++] = n;
      if (unit === 4 && (from & 3) === 0) { if (words <= 16) { const a = new Uint32Array(source, from, words); for (let i = 0; i < words; i++) u32[p + i] = a[i]; } else u32.set(new Uint32Array(source, from, words), p); } else u8.set(new Uint8Array(source, from, n), p * 4);
      p += words;
      later();
    },
    writeTexture(to, data, layout, size) {
      const view = ArrayBuffer.isView(data), copy = view ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data.slice(0);
      moved.push(copy);
      put(OP.WRITE_TEXTURE, V([plain(to), copy, layout, plain(size)]));
    },
    copyExternalImageToTexture(from, to, size) {
      const [picture, after] = sendable(from.source, to.texture.label === 'bc7-source');
      put(OP.COPY_IMAGE, V([{ source: picture, origin: from.origin && plain(from.origin), flipY: from.flipY }, plain(to), plain(size)]));
      flush(true); // now: the page may close the picture, or draw on it, right after
      after?.();
    },
    onSubmittedWorkDone: () => ask(OP.MAP, 0, 0),
  };

  const answer = await new Promise((yes, no) => {
    started = yes;
    setTimeout(no, 10000, new Error('drawing thread: no answer in 10 s'));
    worker.onerror = e => no(new Error(`drawing thread: ${e.message}`));
    worker.onmessage = onMessage;
    worker.postMessage({ start: true, canvas: off }, [off]);
  }).catch(err => { console.warn(err); return null; });
  if (!answer?.ok) { console.warn('[draw thread] not started:', answer?.why ?? 'no answer'); worker.terminate(); return null; }
  worker.onerror = e => { stats.errors.push(e.message); fail(`${e.message} ${e.filename}:${e.lineno}`); };

  /** The thread or its card is gone, and the canvas with it: nothing can draw on this page again. Loaded anew without it. */
  function fail(why) {
    console.error('[draw thread] stopped:', why);
    if (failed) return;
    failed = true;
    const to = new URL(location.href);
    to.searchParams.set('drawthread', '0');
    DRAW_THREAD.leave(to.href);
  }

  function onMessage({ data: m }) {
    if (m.back) { if (pool.length < 6) pool.push(m.back); return; }
    if (m.through) { stats.through = m.through; stats.worker = m.stats; return; }
    if (m.answer) { const q = asked.get(m.answer); asked.delete(m.answer); if (m.error) q?.no(new Error(m.error)); else q?.yes(m.value); return; }
    if (m.started) { started(m.started); return; }
    if (m.failed) { stats.errors.push(m.failed); fail(m.failed); return; }
    if (m.error) { if (stats.errors.length < 50) stats.errors.push(m.error); console.error('[draw thread]', m.error); return; }
    if (m.lost) { lost({ reason: m.lost.reason, message: m.lost.message }); fail(`the graphics card was lost (${m.lost.message})`); return; }
  }

  // Alive but silent: a picture under way and none through in 20 of the page's own seconds (a page that is itself held up,
  // or hidden, counts none).
  let quiet = 0, last = 0;
  setInterval(() => {
    quiet = document.hidden || stats.pictures === stats.through || stats.through !== last ? 0 : quiet + 1;
    last = stats.through;
    if (quiet >= DRAW_THREAD.patience) fail(`no picture through in ${quiet} s`);
  }, 1000);

  let lost;
  const device = {
    label: 'drawing thread', queue, features: new Set(answer.features), limits: answer.limits, onuncapturederror: null,
    lost: new Promise(yes => { lost = yes; }),
    addEventListener() {}, removeEventListener() {}, destroy() { worker.terminate(); },
    createBuffer: d => make('buffer', new Buffer(d), d),
    createTexture: d => make('texture', new Texture(d), d),
    createSampler: d => make('sampler', new Thing(), d),
    createShaderModule: d => { const t = make('shader', new Thing(), d); t.getCompilationInfo = async () => ({ messages: [] }); return t; },
    createBindGroupLayout: d => make('groupLayout', new Thing(), d),
    createPipelineLayout: d => make('pipelineLayout', new Thing(), d),
    createBindGroup: d => make('group', new Thing(), d),
    createRenderPipeline: d => make('pipeline', new Pipeline(), d),
    createComputePipeline: d => make('computePipeline', new Pipeline(), d),
    createRenderPipelineAsync: d => { const t = new Pipeline(); return new Promise((yes, no) => { asked.set(++questions, { yes: () => yes(t), no }); put(OP.MAKE, t.id, V(['pipelineAsync', plain(d), 0]), questions); }); },
    createComputePipelineAsync: async d => device.createComputePipeline(d),
    createQuerySet: d => { const t = make('querySet', new Thing(), d); t.type = d.type; t.count = d.count; t.destroy = () => put(OP.DESTROY, t.id); return t; },
    createCommandEncoder: d => new Encoder(d),
    // Mipmaps only (three's `_mipmapCreateBundles`): written down whole, made over there.
    createRenderBundleEncoder(d) {
      const calls = [], bundle = {};
      for (const name of ['setPipeline', 'setBindGroup', 'setVertexBuffer', 'setIndexBuffer', 'draw', 'drawIndexed']) bundle[name] = (...a) => { calls.push([name, a.map(plain)]); };
      bundle.finish = () => make('bundle', new Thing(), { d, calls });
      return bundle;
    },
    pushErrorScope(filter) { put(OP.SCOPE, V(filter)); },
    popErrorScope: () => ask(OP.POP_SCOPE),
  };

  // The page's canvas element: what is drawn on it comes from the thread, so its size is a message, not a setting.
  let width = 300, height = 150;
  const canvasView = new Thing(CANVAS_VIEW), canvasTexture = new Texture({ size: [width, height], format: navigator.gpu.getPreferredCanvasFormat(), usage: 0 }, CANVAS_TEXTURE);
  const resize = () => { canvasTexture.width = width; canvasTexture.height = height; put(OP.RESIZE, width, height); };
  Object.defineProperties(canvas, {
    width: { configurable: true, get: () => width, set(v) { v = Math.max(1, Math.floor(v)); if (v !== width) { width = v; resize(); } } },
    height: { configurable: true, get: () => height, set(v) { v = Math.max(1, Math.floor(v)); if (v !== height) { height = v; resize(); } } },
  });
  const context = {
    canvas,
    configure(d) { canvasTexture.format = d.format; put(OP.CONFIGURE, V({ format: d.format, usage: d.usage, alphaMode: d.alphaMode })); },
    unconfigure() {},
    getCurrentTexture: () => canvasTexture,
  };

  const thread = {
    canvas, device, context, flush, stats, worker,
    /** Whether the page is far enough ahead that its next frame should wait. */
    busy() { const late = stats.pictures - stats.through >= DRAW_THREAD.ahead; if (late) stats.waits++; return late; },
  };
  if (query.has('shots')) globalThis.__drawThread = thread;
  return DRAW_THREAD.live = thread;
}
