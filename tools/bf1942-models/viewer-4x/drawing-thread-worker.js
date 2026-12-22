// Local mod (features/drawing-thread): the second thread. Owns the canvas and the graphics card, and runs what the page
// wrote (drawing-thread.js) in the order it was written.
import { OP } from './drawing-thread.js';

let device = null, queue = null, context = null, canvas = null, config = null;
const things = []; // number -> the card's own object
const passes = new Map(), encoders = new Map(), done = new Map();
const held = [];
const stats = { messages: 0, busy: [] };
const say = error => postMessage({ error: String(error?.message ?? error).slice(0, 900) });

self.addEventListener('unhandledrejection', e => say(e.reason));

async function start(target) {
  canvas = target;
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) return { ok: false, why: 'no adapter in a worker' };
  // As three asks for it: every feature the card has, the plain limits.
  device = await adapter.requestDevice({ requiredFeatures: [...adapter.features].filter(f => f !== 'core-features-and-limits') });
  queue = device.queue;
  context = canvas.getContext('webgpu');
  device.addEventListener('uncapturederror', e => say(e.error));
  device.lost.then(info => postMessage({ lost: { reason: info.reason, message: info.message } }));
  const limits = {};
  for (const k in device.limits) limits[k] = device.limits[k];
  return { ok: true, features: [...device.features], limits };
}

const canvasTexture = () => context.getCurrentTexture();
/** A descriptor with the numbers in it changed back to the card's own objects. */
function real(v) {
  if (v === null || typeof v !== 'object') return v;
  if ('$' in v) return v.$ === 1 ? canvasTexture() : v.$ === 2 ? canvasTexture().createView() : things[v.$];
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = real(v[i]); return v; }
  if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer || v instanceof ImageBitmap || v instanceof ImageData) return v;
  for (const k in v) { const x = v[k]; if (x !== null && typeof x === 'object') v[k] = real(x); }
  return v;
}

function make(id, [kind, d, from], question) {
  const x = real(d);
  let t;
  switch (kind) {
    case 'buffer': t = device.createBuffer(x); break;
    case 'texture': t = device.createTexture(x); break;
    case 'view': t = things[from].createView(x ?? undefined); break;
    case 'sampler': t = device.createSampler(x ?? undefined); break;
    case 'shader': t = device.createShaderModule(x); break;
    case 'groupLayout': t = device.createBindGroupLayout(x); break;
    case 'pipelineLayout': t = device.createPipelineLayout(x); break;
    case 'group': t = device.createBindGroup(x); break;
    case 'pipeline': t = device.createRenderPipeline(x); break;
    case 'computePipeline': t = device.createComputePipeline(x); break;
    case 'layoutOf': t = things[from].getBindGroupLayout(d); break;
    case 'bundle': { const e = device.createRenderBundleEncoder(x.d); for (const [name, args] of x.calls) e[name](...args); t = e.finish(); break; }
    case 'querySet': t = device.createQuerySet(x); break;
    case 'pipelineAsync':
      device.createRenderPipelineAsync(x).then(made => { things[id] = made; postMessage({ answer: question }); }, err => postMessage({ answer: question, error: String(err.message ?? err) }));
      return;
  }
  things[id] = t;
}

async function map(question, id, range) {
  try {
    if (!id) { await queue.onSubmittedWorkDone(); postMessage({ answer: question }); return; }
    const buffer = things[id], [offset, size] = range;
    await buffer.mapAsync(GPUMapMode.READ, offset, size);
    const value = buffer.getMappedRange(offset, size).slice(0);
    buffer.unmap();
    postMessage({ answer: question, value }, [value]);
  } catch (err) { postMessage({ answer: question, error: String(err?.message ?? err) }); }
}

function run({ bytes, n, list }) {
  const u = new Uint32Array(bytes, 0, n), f = new Float32Array(bytes, 0, n);
  let i = 0, pass = null;
  while (i < n) {
    const op = u[i], a = u[i + 1], b = u[i + 2], c = u[i + 3];
    switch (op) {
      case OP.PIPELINE: pass.setPipeline(things[a]); i += 4; break;
      case OP.GROUP: if (c) pass.setBindGroup(a, things[b], list[c - 1]); else pass.setBindGroup(a, b ? things[b] : null); i += 4; break;
      case OP.VERTEX: { const size = u[i + 4]; if (size === 0xffffffff) pass.setVertexBuffer(a, things[b], c); else pass.setVertexBuffer(a, things[b], c, size); i += 5; break; }
      case OP.INDEX: { const size = u[i + 4]; if (size === 0xffffffff) pass.setIndexBuffer(things[a], b ? 'uint32' : 'uint16', c); else pass.setIndexBuffer(things[a], b ? 'uint32' : 'uint16', c, size); i += 5; break; }
      case OP.DRAW: pass.draw(a, b, c, u[i + 4]); i += 5; break;
      case OP.DRAW_INDEXED: pass.drawIndexed(a, b, c, u[i + 4] | 0, u[i + 5]); i += 6; break;
      case OP.WRITE: queue.writeBuffer(things[a], b, bytes, (i + 4) * 4, (c + 3) & ~3); i += 4 + ((c + 3) >> 2); break;
      case OP.WRITE_BIG: queue.writeBuffer(things[a], b, list[c], 0, list[c].byteLength & ~3); i += 4; break;
      case OP.PASS: pass = passes.get(a); i += 4; break;
      case OP.MAKE: make(a, list[b], c); i += 4; break;
      case OP.ENCODER: encoders.set(a, device.createCommandEncoder(list[b] ?? undefined)); i += 4; break;
      case OP.RENDER_PASS: passes.set(b, pass = encoders.get(a).beginRenderPass(real(list[c]))); pass.key = b; i += 4; break;
      case OP.COMPUTE_PASS: passes.set(b, pass = encoders.get(a).beginComputePass(real(list[c]) ?? undefined)); pass.key = b; i += 4; break;
      case OP.END: pass.end(); passes.delete(pass.key); pass = null; i += 4; break;
      case OP.FINISH: done.set(a, encoders.get(a).finish()); encoders.delete(a); i += 4; break;
      case OP.SUBMIT: queue.submit(list[a].map(id => { const x = done.get(id); done.delete(id); return x; })); i += 4; break;
      case OP.DISPATCH: pass.dispatchWorkgroups(a, b, c); i += 4; break;
      case OP.VIEWPORT: pass.setViewport(f[i + 1], f[i + 2], f[i + 3], f[i + 4], f[i + 5], f[i + 6]); i += 7; break;
      case OP.SCISSOR: pass.setScissorRect(a, b, c, u[i + 4]); i += 5; break;
      case OP.BLEND: pass.setBlendConstant(list[a]); i += 4; break;
      case OP.STENCIL: pass.setStencilReference(a); i += 4; break;
      case OP.BEGIN_OCCLUSION: pass.beginOcclusionQuery(a); i += 4; break;
      case OP.END_OCCLUSION: pass.endOcclusionQuery(); i += 4; break;
      case OP.BUNDLES: pass.executeBundles(list[a].map(id => things[id])); i += 4; break;
      case OP.COPY: { const [name, args] = list[b]; encoders.get(a)[name](...args.map(real)); i += 4; break; }
      case OP.WRITE_TEXTURE: { const [to, data, layout, size] = list[a]; queue.writeTexture(real(to), data, layout, size); i += 4; break; }
      case OP.COPY_IMAGE: { const [from, to, size] = list[a]; queue.copyExternalImageToTexture(from, real(to), size); from.source.close?.(); i += 4; break; }
      case OP.UNMAP: { const t = things[a]; new Uint8Array(t.getMappedRange()).set(new Uint8Array(list[b])); t.unmap(); i += 4; break; }
      case OP.DESTROY: things[a]?.destroy(); i += 4; break;
      case OP.FREE: things[a] = undefined; i += 4; break;
      case OP.RESIZE: canvas.width = a; canvas.height = b; i += 4; break;
      case OP.CONFIGURE: context.configure({ device, ...list[a] }); i += 4; break;
      case OP.MAP: map(a, b, list[c]); i += 4; break;
      case OP.SCOPE: device.pushErrorScope(list[a]); i += 4; break;
      case OP.POP_SCOPE: device.popErrorScope().then(e => postMessage({ answer: a, value: e && { message: e.message } })); i += 4; break;
      case OP.DONE: queue.onSubmittedWorkDone().then(() => postMessage({ through: a, at: performance.timeOrigin + performance.now(), stats: { busy: stats.busy.splice(0), messages: stats.messages } })); i += 4; break;
      default: throw new Error(`drawing thread: no such word ${op} at ${i} of ${n}`);
    }
  }
}

self.onmessage = async ({ data: m }) => {
  if (m.start) { postMessage({ started: await start(m.canvas).catch(err => ({ ok: false, why: String(err?.message ?? err) })) }); return; }
  if (m.more) { held.push(m); return; } // the first part of a picture: run with the rest of it, in one go
  const t = performance.now();
  // Not one lost call but all after it, and what they made: the page is told to go on without the thread.
  try { for (const part of held) run(part); run(m); } catch (err) { postMessage({ failed: String(err?.message ?? err).slice(0, 900) }); }
  for (const part of held.splice(0)) postMessage({ back: part.bytes }, [part.bytes]);
  stats.messages++;
  stats.busy.push(performance.now() - t);
  postMessage({ back: m.bytes }, [m.bytes]);
};
