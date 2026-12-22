// The drawing thread's stream (viewer-4x/drawing-thread.js, drawing-thread-worker.js): what three asks of the stand-in
// card on the page has to reach the real one unchanged and in order. Both halves run here against a card that writes down
// its calls.
import assert from 'node:assert/strict';

const calls = [];
class Card { constructor(kind, d) { this.kind = kind; this.d = d; } }
const log = (name, ...a) => { calls.push([name, ...a.map(x => (x instanceof Card ? x.kind : ArrayBuffer.isView(x) || x instanceof ArrayBuffer ? Array.from(new Uint8Array(x.buffer ?? x, x.byteOffset ?? 0, x.byteLength)) : x))]); };
const passOf = kind => new Proxy(new Card(kind), { get: (t, k) => (k in t || typeof k === 'symbol' ? t[k] : (...a) => log(k, ...a)) });
const texture = d => Object.assign(new Card('texture', d), { createView: v => (log('createView', v), new Card('view')), destroy: () => log('destroy') });
const device = {
  features: new Set(['timestamp-query']), limits: { maxTextureDimension2D: 8192 }, lost: new Promise(() => {}), addEventListener() {},
  createBuffer: d => (log('createBuffer', d), Object.assign(new Card('buffer', d), { destroy: () => log('destroy') })),
  createTexture: d => (log('createTexture', d), texture(d)),
  createShaderModule: d => (log('createShaderModule', d), new Card('shader')),
  createBindGroup: d => (log('createBindGroup', { ...d, entries: d.entries.map(e => ({ ...e, resource: e.resource.buffer ? { buffer: e.resource.buffer.kind } : e.resource.kind })) }), new Card('group')),
  createRenderPipeline: d => (log('createRenderPipeline', d.vertex.module.kind), Object.assign(new Card('pipeline'), { getBindGroupLayout: i => (log('getBindGroupLayout', i), new Card('layout')) })),
  createCommandEncoder: () => ({ beginRenderPass: d => (log('beginRenderPass', d.colorAttachments[0].view.kind), passOf('pass')), copyTextureToTexture: (...a) => log('copy', a[0].texture.kind, a[2]), finish: () => new Card('commands') }),
  queue: { writeBuffer: (b, at, data, from = 0, size) => log('writeBuffer', b.kind, at, new Uint8Array(data.buffer ?? data, (data.byteOffset ?? 0) + from, size)), submit: l => log('submit', l.map(x => x.kind)), copyExternalImageToTexture: (f, to, size) => log('copyExternalImageToTexture', to.texture.kind, size), onSubmittedWorkDone: async () => {} },
};
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
define('navigator', { gpu: { getPreferredCanvasFormat: () => 'bgra8unorm', requestAdapter: async () => ({ features: new Set(['timestamp-query', 'core-features-and-limits']), requestDevice: async d => { log('requestDevice', d); return device; } }) } });
define('location', { search: '?drawthread=1', href: 'http://localhost/map.html?map=Gavutu&drawthread=1', replace() {} });
define('ImageBitmap', class {}); define('ImageData', class {}); define('OffscreenCanvas', class { getContext() { return { drawImage() {} }; } transferToImageBitmap() { return { width: 2, height: 2 }; } });
define('HTMLCanvasElement', class { transferControlToOffscreen() {} });
const screen = { width: 0, height: 0, getContext: () => ({ configure: d => log('configure', d.format), getCurrentTexture: () => texture() }) };
define('document', { hidden: false, createElement: () => ({ transferControlToOffscreen: () => screen }) });
define('self', { addEventListener() {} });
let worker = null;
// A message crosses as a copy, and what is given away is gone on this side: the page must not count on it afterwards.
define('Worker', class { constructor() { worker = this; this.ready = import(new URL('../viewer-4x/drawing-thread-worker.js', import.meta.url)); }
  postMessage(data, transfer) { const over = data.start ? data : structuredClone(data, { transfer: transfer?.filter(x => x instanceof ArrayBuffer) }); this.ready.then(() => self.onmessage({ data: over })); } terminate() { log('terminate'); } });
define('postMessage', data => queueMicrotask(() => worker.onmessage({ data })));

const { DRAW_THREAD, OP, startDrawingThread } = await import(new URL('../viewer-4x/drawing-thread.js', import.meta.url));
assert.equal(DRAW_THREAD.on, true);
assert.equal(new Set(Object.values(OP)).size, Object.keys(OP).length);
const thread = await startDrawingThread(), page = thread.device, settle = () => new Promise(r => setTimeout(r, 20));
assert.deepEqual([...page.features], ['timestamp-query']);
assert.deepEqual(calls.shift(), ['requestDevice', { requiredFeatures: ['timestamp-query'] }]);

// A frame as three writes one.
thread.canvas.width = 640; thread.canvas.height = 360;
thread.context.configure({ device: page, format: 'bgra8unorm' });
const buffer = page.createBuffer({ size: 64, usage: 8, label: 'b' }), shader = page.createShaderModule({ code: 'x' });
const pipeline = page.createRenderPipeline({ vertex: { module: shader } });
const group = page.createBindGroup({ layout: pipeline.getBindGroupLayout(1), entries: [{ binding: 0, resource: { buffer } }] });
page.queue.writeBuffer(buffer, 8, new Float32Array([1, 2, 3, 4]), 1, 2);          // elements of a typed array
page.queue.writeBuffer(buffer, 0, new Uint8Array([9, 8, 7, 6, 5, 4, 3, 2]).buffer, 4, 4); // bytes of a plain buffer
const encoder = page.createCommandEncoder({}), shadow = encoder.beginRenderPass({ colorAttachments: [{ view: page.createTexture({ size: [4, 2], format: 'r8unorm', usage: 16 }).createView() }] });
shadow.setPipeline(pipeline); shadow.setBindGroup(0, group, [256]); shadow.setIndexBuffer(buffer, 'uint16', 4); shadow.drawIndexed(36, 2, 6, -3, 1); shadow.end();
const eye = encoder.beginRenderPass({ colorAttachments: [{ view: thread.context.getCurrentTexture().createView() }] });
eye.setViewport(0, 0, 640, 360, 0, 0.5); eye.setVertexBuffer(2, buffer, 16, 32); eye.draw(3); eye.end();
page.queue.submit([encoder.finish()]);
await settle();
const said = name => calls.filter(c => c[0] === name).map(c => c.slice(1));
assert.deepEqual([screen.width, screen.height], [640, 360]);
assert.deepEqual(said('createBuffer'), [[{ size: 64, usage: 8, label: 'b' }]]);
assert.deepEqual(said('getBindGroupLayout'), [[1]]);
assert.deepEqual(said('createBindGroup')[0][0].entries, [{ binding: 0, resource: { buffer: 'buffer' } }]);
assert.deepEqual(said('writeBuffer'), [['buffer', 8, [0, 0, 0, 64, 0, 0, 64, 64]], ['buffer', 0, [5, 4, 3, 2]]]);
assert.deepEqual(said('setBindGroup'), [[0, 'group', [256]]]);
assert.deepEqual(said('setIndexBuffer'), [['buffer', 'uint16', 4]]);
assert.deepEqual(said('drawIndexed'), [[36, 2, 6, -3, 1]], 'a base vertex under nought crosses as one');
assert.deepEqual(said('setViewport'), [[0, 0, 640, 360, 0, 0.5]]);
assert.deepEqual(said('setVertexBuffer'), [[2, 'buffer', 16, 32]]);
assert.deepEqual(said('draw'), [[3, 1, 0, 0]]);
const order = calls.map(c => c[0]);
assert.ok(order.indexOf('createBuffer') < order.indexOf('writeBuffer') && order.lastIndexOf('writeBuffer') < order.indexOf('beginRenderPass') && order.indexOf('draw') < order.indexOf('submit'));
assert.deepEqual([thread.stats.pictures, thread.stats.through, thread.stats.errors], [1, 1, []], 'the picture is counted, and told of once it is through the card');
assert.equal(thread.busy(), false);

// The page waits once `ahead` pictures are under way.
for (let i = 0; i < DRAW_THREAD.ahead; i++) {
  const e = page.createCommandEncoder({}); e.beginRenderPass({ colorAttachments: [{ view: thread.context.getCurrentTexture().createView() }] }).end(); page.queue.submit([e.finish()]); thread.flush();
}
assert.equal(thread.busy(), true);
await settle();
assert.equal(thread.busy(), false);

// A picture copied to the card halfway through another: both halves run in one go, and it is counted once.
calls.length = 0;
{
  const image = Object.assign(new OffscreenCanvas(), { width: 2, height: 2 }), pictures = thread.stats.pictures;
  const e = page.createCommandEncoder({}); e.beginRenderPass({ colorAttachments: [{ view: thread.context.getCurrentTexture().createView() }] }).end(); page.queue.submit([e.finish()]);
  const sent = thread.stats.sent;
  page.queue.copyExternalImageToTexture({ source: image }, { texture: page.createTexture({ size: [2, 2], format: 'r8unorm', usage: 16 }) }, [2, 2]);
  assert.equal(thread.stats.sent, sent + 1, 'the picture is sent at once');
  assert.equal(thread.stats.pictures, pictures, 'but nothing is finished by it');
  await settle();
  assert.deepEqual([thread.stats.split, thread.stats.pictures, thread.stats.through], [1, pictures + 1, pictures + 1]);
  assert.deepEqual(calls.map(c => c[0]).filter(n => /submit|copyExternal/.test(n)), ['submit', 'copyExternalImageToTexture']);
}

// The thread gone, whichever way: the page goes once, to itself with the switch off.
const went = [], error = console.error; DRAW_THREAD.leave = url => went.push(url); console.error = () => {};
page.queue.writeBuffer({ id: 9999 }, 0, new Float32Array(1)); // no such buffer over there: the worker's own words throw
await settle();
assert.equal(went.length, 1, 'an exception in the worker is the end of it');
worker.onmessage({ data: { lost: { reason: 'unknown', message: 'gone' } } });
worker.onerror({ message: 'crash', filename: 'x.js', lineno: 1 });
console.error = error;
assert.deepEqual(went, ['http://localhost/map.html?map=Gavutu&drawthread=0']);
console.log('the stream carries a frame whole');
process.exit(0);
