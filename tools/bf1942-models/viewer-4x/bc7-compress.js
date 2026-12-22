// Local mod (features/perf-2026-12-22): a colour picture kept on the graphics card as BC7, a quarter of its bytes, made
// on the card as it is uploaded. A level's pictures were 4 bytes a texel: El Alamein's took 10.4 GB (64 terrain tiles of
// 4096 px, 85 MB each), more than most cards hold, and a card that runs out swaps pictures every frame.
// Mode 6 only: one line of colours a 4x4 block, 16 steps along it, ends of 7 bits and a shared one. three.webgpu.js
// patch #25 calls it. `?bc7=0` keeps the pictures as they come.

const WGSL = /* wgsl */`
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> dst: array<vec4<u32>>;

const W = array<f32, 16>(0., 4., 9., 13., 17., 21., 26., 30., 34., 38., 43., 47., 51., 55., 60., 64.);
var<private> px: array<vec4<f32>, 16>;
var<private> idx: array<u32, 16>;

// An end as its 7 bits a channel and the shared low bit, whichever bit is nearer; an opaque block keeps alpha at 255.
fn quant(v: vec4<f32>, opaque: bool) -> vec4<u32> {
  let c = clamp(v, vec4(0.), vec4(255.));
  let q0 = vec4<u32>(clamp(round(c * .5), vec4(0.), vec4(127.))) * 2u;
  let q1 = vec4<u32>(clamp(round((c - 1.) * .5), vec4(0.), vec4(127.))) * 2u + 1u;
  let e0 = vec4<f32>(q0) - c; let e1 = vec4<f32>(q1) - c;
  return select(q0, q1, opaque || dot(e1, e1) < dot(e0, e0));
}

fn assign(a: vec4<f32>, b: vec4<f32>) -> f32 {
  let d = b - a;
  let len = max(dot(d, d), 1e-6);
  var err = 0.;
  for (var i = 0u; i < 16u; i++) {
    let t = clamp(dot(px[i] - a, d) / len, 0., 1.) * 64.;
    var k = u32(clamp(round(t * 15. / 64.), 0., 15.));
    if (k > 0u && abs(W[k - 1u] - t) < abs(W[k] - t)) { k--; }
    else if (k < 15u && abs(W[k + 1u] - t) < abs(W[k] - t)) { k++; }
    idx[i] = k;
    let e = floor((a * (64. - W[k]) + b * W[k] + 32.) / 64.) - px[i];
    err += dot(e, e);
  }
  return err;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let size = textureDimensions(src);
  let blocks = (size + 3u) / 4u;
  if (any(id.xy >= blocks)) { return; }
  var mean = vec4(0.); var lo = vec4(255.); var hi = vec4(0.);
  for (var i = 0u; i < 16u; i++) {
    let p = min(id.xy * 4u + vec2(i % 4u, i / 4u), size - 1u);
    let c = round(textureLoad(src, p, 0) * 255.);
    px[i] = c; mean += c; lo = min(lo, c); hi = max(hi, c);
  }
  mean /= 16.;
  let opaque = lo.a >= 255.;
  // The line the block's colours lie along: the covariance's main axis.
  var c0 = vec4(0.); var c1 = vec4(0.); var c2 = vec4(0.); var c3 = vec4(0.);
  for (var i = 0u; i < 16u; i++) { let d = px[i] - mean; c0 += d * d.x; c1 += d * d.y; c2 += d * d.z; c3 += d * d.w; }
  var axis = c0;
  if (c1.y > axis.x && c1.y >= c2.z && c1.y >= c3.w) { axis = c1; }
  else if (c2.z > c0.x && c2.z >= c3.w) { axis = c2; }
  else if (c3.w > c0.x) { axis = c3; }
  for (var k = 0; k < 6; k++) {
    axis = vec4(dot(c0, axis), dot(c1, axis), dot(c2, axis), dot(c3, axis));
    axis /= max(max(max(abs(axis.x), abs(axis.y)), max(abs(axis.z), abs(axis.w))), 1e-6);
  }
  axis /= max(length(axis), 1e-6);
  var t0 = 1e9; var t1 = -1e9;
  for (var i = 0u; i < 16u; i++) { let t = dot(px[i] - mean, axis); t0 = min(t0, t); t1 = max(t1, t); }
  var A = quant(mean + axis * t0, opaque);
  var B = quant(mean + axis * t1, opaque);
  var best = assign(vec4<f32>(A), vec4<f32>(B));
  var keep = idx;
  // The ends moved to the least error for the steps chosen, and the steps chosen again.
  for (var k = 0; k < 3 && best > 0.; k++) {
    var aa = 0.; var ab = 0.; var bb = 0.; var xa = vec4(0.); var xb = vec4(0.);
    for (var i = 0u; i < 16u; i++) {
      let w = W[idx[i]] / 64.; let v = 1. - w;
      aa += v * v; ab += v * w; bb += w * w; xa += px[i] * v; xb += px[i] * w;
    }
    let det = aa * bb - ab * ab;
    if (abs(det) < 1e-4) { break; }
    let a = quant((xa * bb - xb * ab) / det, opaque);
    let b = quant((xb * aa - xa * ab) / det, opaque);
    let err = assign(vec4<f32>(a), vec4<f32>(b));
    if (err >= best) { break; }
    best = err; A = a; B = b; keep = idx;
  }
  // The first texel's step has its top bit left out: the ends change places where it is set.
  if (keep[0] > 7u) { let t = A; A = B; B = t; for (var i = 0u; i < 16u; i++) { keep[i] = 15u - keep[i]; } }
  let a = A >> vec4(1u); let b = B >> vec4(1u);
  var o = vec4(0u);
  o.x = 0x40u | (a.r << 7u) | (b.r << 14u) | (a.g << 21u) | (b.g << 28u);
  o.y = (b.g >> 4u) | (a.b << 3u) | (b.b << 10u) | (a.a << 17u) | (b.a << 24u) | ((A.r & 1u) << 31u);
  o.z = (B.r & 1u) | (keep[0] << 1u);
  for (var i = 1u; i < 8u; i++) { o.z |= keep[i] << (i * 4u); }
  for (var i = 8u; i < 16u; i++) { o.w |= keep[i] << ((i - 8u) * 4u); }
  let stride = (blocks.x + 15u) / 16u * 16u; // rows of 256 bytes, as the copy asks
  dst[id.y * stride + id.x] = o;
}`;

const IDLE_MS = 4000;

/** `encode(queueFill, mipmap, target, w, h, levels, srgb)`: the picture put by `fill(texture)` into a plain texture, its
 *  smaller copies made by `mipmap(texture, descriptor)`, and every level of it encoded into `target`. */
export function createBC7(device) {
  if (!device.features.has('texture-compression-bc')) return null;
  const pipeline = device.createComputePipeline({ label: 'bc7', layout: 'auto', compute: { module: device.createShaderModule({ code: WGSL }), entryPoint: 'main' } });
  // The plain texture and the blocks' buffer are used again for the next picture of the size (the queue runs in order),
  // and let go once the uploads stop.
  const scratch = new Map();
  let buffer = null, timer = 0;
  const release = () => { timer = 0; for (const s of scratch.values()) s.texture.destroy(); scratch.clear(); buffer?.destroy(); buffer = null; };

  function plain(w, h, levels, srgb) {
    const key = `${w}x${h}x${levels}${srgb}`;
    let s = scratch.get(key);
    if (!s) {
      const descriptor = {
        label: 'bc7-source', size: { width: w, height: h, depthOrArrayLayers: 1 }, mipLevelCount: levels, sampleCount: 1, dimension: '2d',
        format: srgb ? 'rgba8unorm-srgb' : 'rgba8unorm', viewFormats: ['rgba8unorm'],
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
      };
      s = { texture: device.createTexture(descriptor), descriptor };
      scratch.set(key, s);
    }
    return s;
  }

  return {
    encode(fill, mipmap, target, w, h, levels, srgb) {
      const { texture, descriptor } = plain(w, h, levels, srgb);
      fill(texture, descriptor);
      if (levels > 1) mipmap(texture, descriptor);
      const strideOf = lw => Math.ceil(Math.ceil(lw / 4) / 16) * 256;
      const need = strideOf(w) * Math.ceil(h / 4);
      if (!buffer || buffer.size < need) {
        buffer?.destroy();
        buffer = device.createBuffer({ label: 'bc7-blocks', size: need, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
      }
      const encoder = device.createCommandEncoder({ label: 'bc7' });
      for (let level = 0; level < levels; level++) {
        const lw = Math.max(1, w >> level), lh = Math.max(1, h >> level), bw = Math.ceil(lw / 4), bh = Math.ceil(lh / 4);
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
          { binding: 0, resource: texture.createView({ format: 'rgba8unorm', baseMipLevel: level, mipLevelCount: 1 }) },
          { binding: 1, resource: { buffer } },
        ] }));
        pass.dispatchWorkgroups(Math.ceil(bw / 8), Math.ceil(bh / 8));
        pass.end();
        encoder.copyBufferToTexture({ buffer, bytesPerRow: strideOf(lw), rowsPerImage: bh }, { texture: target, mipLevel: level }, { width: bw * 4, height: bh * 4 });
      }
      device.queue.submit([encoder.finish()]);
      if (timer) clearTimeout(timer);
      timer = setTimeout(release, IDLE_MS);
    },
  };
}
