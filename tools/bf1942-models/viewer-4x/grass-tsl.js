// The grass on WebGPU (features/webgpu-renderer): grass.js's GLSL vertex and
// fragment shaders (tufts, cards, flowers, rocks, rubble) as TSL node
// materials. Same grid-of-cells-around-the-eye scheme and the same hashes, so
// a tuft grows where the GLSL path grows it, lit by gfx-lab's light and sun
// shadow (sun-shadow-tsl.js). Fog is the game's (fog-tsl.js `fogAt`): distance,
// Berlin's height haze, the ground fog and near haze.
import * as THREE from './vendor/three.module.js';
import { fogAt } from './fog-tsl.js';
import { gfxLightRatio } from './sun-shadow-tsl.js';

// Made on first use: this module is loaded on WebGL too, whose three build has no wgslFn.
let hashFn = null;
const hashN = args => (hashFn ??= THREE.wgslFn(`
fn gHashN( seed: u32, n: u32 ) -> u32 {
  var s = seed;
  for ( var i = 0u; i < n; i = i + 1u ) {
    s = ( s ^ ( s >> 16u ) ) * 0x7feb352du;
    s = ( s ^ ( s >> 15u ) ) * 0x846ca68bu;
    s = s ^ ( s >> 16u );
  }
  return s;
}`))(args);

/** One material. `kind`: near | far | flowers | rocks | rubble. `u`: that
 *  ring's uniform dict from grass.js (by reference, read live). */
export function createGrassMaterial(kind, u, extra = {}) {
  const {
    Fn, If, Discard, float, int, uint, vec2, vec3, vec4, uniform, texture, attribute, uv, instanceIndex,
    positionLocal, mix, smoothstep, clamp, floor, fract, mod, sin, cos, pow, length, distance, normalize,
    cross, dot, max, min, abs, log2, dFdx, dFdy, screenCoordinate, varying, MeshBasicNodeMaterial,
  } = THREE;
  // r169's conditional node fails to set up in a vertexNode; a blend by 0/1 does the same (every branch must be finite).
  const sel = (c, a, b) => mix(b, a, float(c));
  // smoothstep with equal edges is NaN on WebGPU (a [0,0] fade band means "none").
  const ss = (a, b, x) => smoothstep(float(a), float(b).add(1e-4), x);
  const U = n => uint(n);

  // Own camera uniforms: three's built-in ones live in the shared render group (buffer overrun across materials).
  const viewProj = uniform(new THREE.Matrix4()).onRenderUpdate(({ camera }, s) => { s.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); });
  const pX = uniform(1).onRenderUpdate(({ camera }) => camera.projectionMatrix.elements[0]);
  const pY = uniform(1).onRenderUpdate(({ camera }) => camera.projectionMatrix.elements[5]);

  const live = k => uniform(u[k].value).onRenderUpdate(() => u[k].value);
  const ref = k => uniform(u[k].value);
  const uTime = live('uTime'), uHeight = live('uHeight'), uAmount = live('uAmount');
  const uEye = ref('uEye'), uColour = ref('uColour'), uLook = ref('uLook'), uShape = ref('uShape');
  const uBase = ref('uBase'), uFade = ref('uFade'), uDither = ref('uDither'), uThin = ref('uThin'), uMask = ref('uMask');
  const uShare = live('uShare');
  const world = u.uWorld.value, hdim = u.uHDim.value, hsp = u.uHSpacing.value, water = u.uWater.value;
  const cell = u.uCell.value, side = u.uSide.value, salt = u.uSalt.value, scale = u.uScale.value;
  const densityTex = u.uDensity.value, scatterTex = u.uScatter.value, heightTex = u.uHeights.value;
  // The ground bake (grass.js bakeGround), read as the GLSL does. A WebGPU target's rows run top-down and three's WGSL
  // builder does not flip them (isFlipY false; its WebGL2 fallback does), so v is flipped here when the builder won't.
  // Without a bake: the level's colour for the grass, a neutral grey under the stones.
  const groundTex = u.uGround?.value ?? null;
  const uGroundBlur = groundTex ? live('uGroundBlur') : null;
  const bakeUv = xz => Fn(builder => (builder.isFlipY() ? mapUv(xz) : vec2(xz.x.div(world), float(1).add(xz.y.div(world)))))();
  const groundAt = (xz, fallback) => (groundTex ? texture(groundTex, bakeUv(xz)).level(uGroundBlur).rgb.toVar() : fallback);

  // --- hashing: grass.js gHash / gRand. The n-th draw is one WGSL call from the cell's seed: chained in TSL
  // (s = hash(s), each a .toVar()) three r169's build walked every draw's whole history again, doubling per draw,
  // so the grass's 10+ draws hung the page for minutes. ---
  const hash = x => hashN({ seed: x, n: U(1) });
  const cellSeed = (cx, cz) => hash(uint(int(cx)).mul(U(73856093)).bitXor(uint(int(cz)).mul(U(19349663))).bitXor(U(salt))).toVar();
  const rng = seed0 => {
    let k = 0;
    const next = () => { k++; return float(hashN({ seed: seed0, n: U(k) }).bitAnd(U(0xffffff))).div(16777216.0).toVar(); };
    next.state = () => hashN({ seed: seed0, n: U(k) });
    return next;
  };
  // Shared values are pinned as vars (.toVar()): a plain node is written out again at every use, and nested uses multiply.
  const rot2 = (a, x, y) => { const c = cos(a).toVar(), s = sin(a).toVar(); return vec2(c.mul(x).sub(s.mul(y)), s.mul(x).add(c.mul(y))).toVar(); };
  const tallOf = g => sel(g.lessThan(0.5), mix(float(0.35), float(1), g.mul(2)), mix(float(1), float(2.5), g.mul(2).sub(1)));

  // --- the height lattice: the engine's two triangles a cell ---
  const gH = (i, j) => texture(heightTex, vec2(clamp(i, 0, hdim).add(0.5), clamp(j, 0, hdim).add(0.5)).div(hdim + 1)).level(float(0)).r;
  const gGround = xz => {
    const a = xz.x.div(hsp), b = xz.y.negate().div(hsp);
    const fi = floor(a).toVar(), fj = floor(b).toVar();
    const fx = a.sub(fi).toVar(), fz = b.sub(fj).toVar();
    const h00 = gH(fi, fj).toVar(), h10 = gH(fi.add(1), fj).toVar(), h01 = gH(fi, fj.add(1)).toVar(), h11 = gH(fi.add(1), fj.add(1)).toVar();
    const even = mod(fi.add(fj), 2.0).lessThan(0.5);
    const e = sel(fz.greaterThanEqual(fx),
      h01.add(h11.sub(h01).mul(fx)).add(h00.sub(h01).mul(float(1).sub(fz))),
      h10.add(h00.sub(h10).mul(float(1).sub(fx))).add(h11.sub(h10).mul(fz)));
    const o = sel(float(1).sub(fx).lessThan(fz),
      h11.add(h01.sub(h11).mul(float(1).sub(fx))).add(h10.sub(h11).mul(float(1).sub(fz))),
      h00.add(h10.sub(h00).mul(fx)).add(h01.sub(h00).mul(fz)));
    return sel(even, e, o).toVar();
  };
  const gWind = root => {
    const gust = float(0.55).add(sin(uTime.mul(0.37).add(root.x.mul(0.021)).add(root.z.mul(0.017))).mul(0.45));
    const w = sin(uTime.mul(1.9).add(root.x.mul(0.23)).add(root.z.mul(0.31))).mul(0.6)
      .add(sin(uTime.mul(3.3).add(root.x.mul(-0.41)).add(root.z.mul(0.17))).mul(0.25));
    return vec2(0.8, 0.6).mul(w.mul(gust));
  };

  // The grid cell of this instance: its world index.
  const instCell = () => {
    const id = float(instanceIndex);
    const row = floor(id.div(side));
    const col = id.sub(row.mul(side));
    const half = Math.floor(side / 2);
    return { col, row, c: vec2(uBase.x.add(col).sub(half), uBase.y.add(row).sub(half)) };
  };
  const inWorld = xz => xz.x.greaterThanEqual(0).and(xz.x.lessThanEqual(world)).and(xz.y.lessThanEqual(0)).and(xz.y.greaterThanEqual(-world));
  const mapUv = xz => vec2(xz.x, xz.y.negate()).div(world);
  const paintedAt = xz => texture(densityTex, mapUv(xz)).level(float(0)).rgb;
  // Out of the view, with `r` to spare (the shader's own frustum test).
  const inView = (root, lift, r) => {
    const clip = viewProj.mul(vec4(root.add(vec3(0, lift, 0)), 1));
    return clip.w.greaterThanEqual(r.negate())
      .and(abs(clip.x).lessThanEqual(clip.w.add(r.mul(abs(pX))).add(r)))
      .and(abs(clip.y).lessThanEqual(clip.w.add(r.mul(abs(pY))).add(r)));
  };

  // One cell of the grass grid (grass.js gCell).
  const gCell = () => {
    const { c } = instCell();
    const rnd = rng(cellSeed(c.x, c.y));
    const jx = rnd(), jz = rnd(), keep = rnd();
    const xz = vec2(c.x.add(jx), c.y.add(jz)).mul(cell).toVar();
    const painted = paintedAt(xz);
    const dens = min(painted.r.mul(uAmount), 1.0);
    const tall = tallOf(painted.g);
    const y = gGround(xz).toVar();
    const root = vec3(xz.x, y, xz.y).toVar();
    const d = distance(root, uEye);
    const fadeOut = sel(uDither.x.greaterThan(0.5), float(1), float(1).sub(ss(uFade.z, uFade.w, d)));
    const fadeIn = sel(uDither.y.greaterThan(0.5).or(uFade.y.lessThanEqual(0)), float(1), ss(uFade.x, uFade.y, d));
    const thin = sel(uThin.y.greaterThan(uThin.x), mix(float(1), uThin.z, ss(uThin.x, uThin.y, d)), float(1));
    const p = dens.mul(fadeIn).mul(fadeOut).mul(thin);
    const r = float(0.9).mul(max(tall, 1.0)).mul(max(max(uShape.y, uHeight.mul(uShape.x.add(1))), 1.0));
    const ok = inWorld(xz).and(distance(xz, uEye.xz).lessThanEqual(uFade.w))
      .and(dens.greaterThan(0.004)).and(y.greaterThanEqual(water + 0.15))
      .and(uDither.y.lessThanEqual(0.5).or(d.greaterThanEqual(uFade.x.sub(1))))
      .and(keep.lessThan(p)).and(inView(root, tall.mul(0.3), r));
    const size = clamp(p.sub(keep).div(0.15), 0, 1).mul(mix(float(0.55), float(1), dens)).toVar();
    let tint = mix(uColour, groundAt(xz, uColour).mul(uLook.y), uLook.x);
    const lum = dot(tint, vec3(0.3, 0.59, 0.11));
    tint = mix(tint, lum.mul(vec3(1.55, 1.25, 0.55)), clamp(painted.b.add(uLook.z), 0, 1).mul(0.9));
    const v1 = rnd().sub(0.5), v2 = rnd().sub(0.5);
    tint = tint.mul(float(1).add(v2.mul(0.22))).mul(vec3(float(1).add(v1.mul(0.10)), float(1).add(v1.mul(0.04)), float(1).sub(v1.mul(0.12)))).toVar();
    return { ok, root, rnd, size, tint, tall };
  };

  // One cell of a scatter grid (grass.js sCellAt). `want`: the stone variant this cell must pick (rocks), or null.
  const sCellAt = (cx, cz, want, rad) => {
    const seed = cellSeed(cx, cz);
    let ok = float(1).greaterThan(0);
    if (want) {
      const pick = hash(seed.bitXor(U(0x9e3779b9)));
      ok = float(pick.sub(pick.div(U(3)).mul(U(3)))).equal(want);
    }
    const rnd = rng(seed);
    const jx = rnd(), jz = rnd(), keep = rnd();
    const xz = vec2(cx.add(jx), cz.add(jz)).mul(cell).toVar();
    const p = dot(texture(scatterTex, mapUv(xz)).level(float(0)).rgb, uMask).mul(uShare).toVar();
    const y = gGround(xz).toVar();
    const root = vec3(xz.x, y, xz.y).toVar();
    ok = ok.and(inWorld(xz)).and(distance(xz, uEye.xz).lessThanEqual(uFade.w)).and(keep.lessThan(p))
      .and(y.greaterThanEqual(water + 0.1)).and(inView(root, float(0.3), float(rad)));
    return { ok, root, rnd, big: clamp(p.sub(keep).div(max(p, 1e-3)), 0, 1).toVar(), ground: groundAt(xz, vec3(0.12)) };
  };

  // The flowers' kinds, by 16 m patch (grass.js fKind): 0 daisy, 1 buttercup, 2 poppy, 3 cornflower.
  const fKind = (root, s) => {
    const bx = floor(root.x.div(16.0)), bz = floor(root.z.div(16.0));
    const bs = hash(uint(int(bx)).mul(U(2654435761)).bitXor(uint(int(bz)).mul(U(40503))).bitXor(U(977)));
    const r = float(s.shiftRight(U(8)).bitAnd(U(255))).div(256.0);
    const a = float(bs.bitAnd(U(1023))).div(1024.0), b = float(s.shiftRight(U(16)).bitAnd(U(1023))).div(1024.0);
    const pick = sel(r.lessThan(0.85), a, b);
    return sel(pick.lessThan(0.36), float(0), sel(pick.lessThan(0.72), float(1), sel(pick.lessThan(0.9), float(2), float(3))));
  };
  const fPetal = k => sel(k.lessThan(0.5), vec3(0.24, 0.24, 0.22), sel(k.lessThan(1.5), vec3(0.24, 0.17, 0.012),
    sel(k.lessThan(2.5), vec3(0.22, 0.02, 0.01), vec3(0.04, 0.07, 0.24))));
  const fEye = k => sel(k.lessThan(0.5), vec3(0.24, 0.16, 0.01), sel(k.lessThan(1.5), vec3(0.2, 0.14, 0.01),
    sel(k.lessThan(2.5), vec3(0.02, 0.015, 0.015), vec3(0.03, 0.05, 0.18))));

  const OFF = vec4(2, 2, 2, 1);
  const toClip = (ok, world3) => mix(OFF, viewProj.mul(vec4(world3, 1)), float(ok));
  const mat = new MeshBasicNodeMaterial();
  mat.name = `grass ${kind}`;
  mat.side = extra.side ?? THREE.DoubleSide;
  mat.fog = false;

  // The hand-over dissolve between grids (grass.js gDissolved), a pixel at a time.
  let vDist, vColour, vPos;
  const dissolved = () => {
    const n = fract(float(52.9829189).mul(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))));
    return uDither.x.greaterThan(0.5).and(n.greaterThanEqual(float(1).sub(ss(uFade.z, uFade.w, vDist))))
      .or(uDither.y.greaterThan(0.5).and(n.lessThan(float(1).sub(ss(uFade.x, uFade.y, vDist)))));
  };
  // The distance fog, then the ground fog and near haze as every fogged material takes them (fog-tsl.js), at the
  // grass's own world point: the vertex stage places it, so three's positionWorld is the template's.
  // gfx-lab's light and sun shadow (WebGL's fog chunk, which takes a point this near the ground at the ground's normal).
  // shortcut: straight up for the ground's normal; upgrade if grass on slopes facing the sun reads wrong.
  const fogged = rgb => { const { F, C } = fogAt(vPos, vDist); return vec4(mix(rgb.mul(gfxLightRatio(vPos, vec3(0, 1, 0))), C, F), 1); };
  const plain = () => Fn(() => { If(dissolved(), () => { Discard(); }); return fogged(vColour); })();
  // Facet normal from the screen derivatives, turned toward the eye.
  const facetNormal = vWorld => {
    const c = cross(dFdx(vWorld), dFdy(vWorld));
    const n = c.div(max(length(c), 1e-8));
    return n.mul(sel(dot(n, uEye.sub(vWorld)).lessThan(0), float(-1), float(1)));
  };

  if (kind === 'near') {
    const { ok, root, rnd, size, tint, tall } = gCell();
    const t = attribute('t', 'float'), blade = attribute('blade', 'float'), tone = attribute('tone', 'float');
    const wide = mix(float(1), tall, 0.15);
    const drop = rnd().mul(0.3);
    const keepBlade = fract(blade.mul(0.618034).add(rnd())).greaterThanEqual(drop);
    const yaw = rnd().mul(6.2831853);
    const s = mix(float(0.75), float(1.25), rnd()).mul(size);
    const hs = max(float(0.15), float(1).add(uShape.x.mul(rnd().mul(2).sub(1)))).mul(uHeight);
    const pxz = rot2(yaw, positionLocal.x, positionLocal.z);
    const sx = s.mul(wide).mul(uShape.y);
    const wnd = gWind(root).mul(float(0.12).mul(t).mul(t).mul(s).mul(tall));
    const w3 = root.add(vec3(pxz.x.mul(sx).add(wnd.x), positionLocal.y.mul(s).mul(hs).mul(tall), pxz.y.mul(sx).add(wnd.y))).sub(vec3(0, 0.03, 0));
    vDist = varying(distance(w3, uEye), 'gDist'); vPos = varying(w3, 'gPos');
    const toneC = mix(vec3(0.86, 0.95, 0.72), vec3(1.05, 0.95, 0.62), tone);
    vColour = varying(tint.mul(toneC).mul(mix(float(0.45), float(1), pow(max(t, 0), 0.8))), 'gColour');
    mat.vertexNode = toClip(ok.and(keepBlade), w3);
    mat.fragmentNode = plain();
  } else if (kind === 'far') {
    const { ok, root, rnd, size, tint, tall } = gCell();
    const corner = attribute('corner', 'vec2');
    // Flower specks on the card past the flower grid (grass.js: only where uSpeck.w > 0, and it then draws a rand).
    let speck = vec3(0);
    if (u.uSpeck.value.w > 0) {
      const uSpeck = ref('uSpeck');
      const sd = distance(root, uEye);
      const share = texture(scatterTex, mapUv(root.xz)).level(float(0)).b
        .mul(sel(uSpeck.y.greaterThan(0), ss(uSpeck.x, uSpeck.y, sd), float(1))).mul(float(1).sub(ss(uSpeck.z, uSpeck.w, sd)));
      speck = vec3(share, fKind(root, rnd.state()), rnd().mul(17.0));
    }
    const wide = mix(float(1), tall, 0.15);
    const variant = floor(rnd().mul(4.0));
    const mirror = sel(rnd().lessThan(0.5), float(-1), float(1));
    const s = mix(float(0.8), float(1.2), rnd()).mul(size).mul(scale);
    const hs = max(float(0.15), float(1).add(uShape.x.mul(0.75).mul(rnd().mul(2).sub(1)))).mul(uHeight);
    const toEye = uEye.xz.sub(root.xz);
    const flatD = max(length(toEye), 0.001);
    const n = toEye.div(flatD);
    const right = vec2(n.y, n.x.negate());
    const lean = clamp(uEye.y.sub(root.y).div(flatD), 0, 1).mul(0.7);
    const w = s.mul(wide).mul(uShape.y), h = s.mul(hs).mul(tall).mul(0.47);
    const wnd = gWind(root).mul(corner.y.mul(corner.y).mul(s).mul(tall).mul(0.06));
    const w3 = vec3(
      root.x.add(right.x.mul(corner.x).mul(w)).sub(n.x.mul(lean).mul(corner.y).mul(h)).add(wnd.x),
      root.y.add(corner.y.mul(h)).sub(0.03),
      root.z.add(right.y.mul(corner.x).mul(w)).sub(n.y.mul(lean).mul(corner.y).mul(h)).add(wnd.y));
    vDist = varying(distance(w3, uEye), 'gDist'); vPos = varying(w3, 'gPos');
    vColour = varying(tint, 'gColour');
    const cellUv = vec2(mod(variant, 2.0).mul(0.5), sel(variant.lessThan(2.0), float(0.5), float(0)));
    const vUv = varying(cellUv.add(vec2(corner.x.mul(mirror).add(0.5).mul(0.5), corner.y.mul(0.47))), 'gUv');
    const vT = varying(corner.y, 'gT');
    const vSpeck = varying(speck, 'gSpeck');
    mat.vertexNode = toClip(ok, w3);
    const cards = u.uCards.value, cs = u.uCardsSize.value;
    mat.fragmentNode = Fn(() => {
      // No coarser than mip 3 (a far card's alpha averaged over its gaps would thin the grass to nothing).
      const px = vUv.mul(vec2(cs.x, cs.y));
      const dx = dFdx(px), dy = dFdy(px);
      const mip = clamp(log2(max(max(dot(dx, dx), dot(dy, dy)), 1e-8)).mul(0.5), 0, 3);
      const q = vec2(vUv.x.mul(18.0).add(vSpeck.z), vT.mul(5.0));
      const cq = floor(q);
      const hh = fract(sin(dot(cq, vec2(12.9898, 78.233))).mul(43758.5453));
      const off = vec2(fract(hh.mul(7.13)), fract(hh.mul(3.71))).mul(0.4).sub(0.2);
      const isSpeck = vSpeck.x.greaterThan(0.01).and(vT.greaterThan(0.4)).and(hh.lessThan(vSpeck.x.mul(0.3)))
        .and(length(fract(q).sub(0.5).sub(off)).lessThan(0.3));
      const c = texture(cards, vUv).level(mip);
      const a = c.a.mul(float(1).add(mip.mul(0.12)));
      If(isSpeck.not().and(a.lessThan(0.5)), () => { Discard(); });
      If(dissolved(), () => { Discard(); });
      const col = sel(isSpeck, fPetal(vSpeck.y).mul(mix(float(0.6), float(0.8), fract(hh.mul(11.0)))),
        vColour.mul(c.rgb).mul(mix(float(0.5), float(1), pow(max(vT, 0), 0.8))));
      return fogged(col);
    })();
  } else if (kind === 'flowers') {
    const part = attribute('part', 'float');
    const { c } = instCell();
    const sc = sCellAt(c.x, c.y, null, 1.2);
    const { root, rnd } = sc;
    const painted = paintedAt(root.xz);
    const ok = sc.ok.and(painted.r.mul(uAmount).greaterThanEqual(0.05));
    const tall = tallOf(painted.g);
    const k = fKind(root, rnd.state());
    const stem = mix(float(0.3), float(0.52), rnd()).mul(mix(float(1), tall, 0.75)).mul(uHeight);
    const head = mix(float(0.055), float(0.08), rnd()).mul(sel(k.greaterThan(0.5).and(k.lessThan(1.5)), float(0.85), float(1)));
    const rx = rnd().sub(0.5), rz = rnd().sub(0.5);
    const lean = vec2(rx, rz).mul(float(0.25).mul(stem)).add(gWind(root).mul(float(0.05).mul(stem)));
    const top = root.add(vec3(lean.x, stem, lean.y));
    const grass = mix(uColour, sc.ground.mul(uLook.y), uLook.x);
    // The stem: a thin triangle across the line to the eye.
    const te = normalize(uEye.xz.sub(root.xz).add(1e-4));
    const sRight = vec2(te.y, te.x.negate());
    const wStem = mix(root.sub(vec3(0, 0.03, 0)), top, positionLocal.y).add(vec3(sRight.x, 0, sRight.y).mul(positionLocal.x));
    // The head: faces up, turned part of the way to the eye, spun.
    const up = normalize(mix(vec3(0, 1, 0), normalize(uEye.sub(top)), float(0.45)));
    const t1 = normalize(cross(up, vec3(0, 0, 1)));
    const t2 = cross(t1, up);
    const pxz = rot2(rnd().mul(6.2831853), positionLocal.x, positionLocal.z);
    const wHead = top.add(t1.mul(pxz.x).add(up.mul(positionLocal.y)).add(t2.mul(pxz.y)).mul(head));
    const isStem = part.lessThan(0.5);
    const w3 = sel(isStem, wStem, wHead);
    const cHead = sel(part.lessThan(1.5), fEye(k), fPetal(k).mul(sel(part.lessThan(2.5), float(1), float(0.85))));
    vColour = varying(sel(isStem, grass.mul(mix(float(0.5), float(0.85), positionLocal.y)), cHead), 'gColour');
    vDist = varying(distance(w3, uEye), 'gDist'); vPos = varying(w3, 'gPos');
    mat.vertexNode = toClip(ok, w3);
    mat.fragmentNode = plain();
  } else if (kind === 'rocks' || kind === 'rubble') {
    const rock = kind === 'rocks';
    let sc;
    if (rock) {
      const { c } = instCell();
      sc = sCellAt(c.x, c.y, attribute('variant', 'float'), 1.2);
    } else {
      // One draw a piece: only the cells whose pattern picks this one (piece = (3 x + z + salt) mod n).
      const np = u.uPieces.value, vr = u.uVariant.value;
      const { col, row } = instCell();
      const b = vec2(uBase.x.sub(Math.floor(side / 2)), uBase.y.sub(Math.floor(side / 2)));
      const cx = b.x.add(col);
      const r0 = mod(float(vr).sub(cx.mul(3)).sub(b.y).sub(salt), float(np));
      const cz = b.y.add(r0).add(row.mul(np));
      sc = sCellAt(cx, cz, null, 0.8);
      sc.ok = sc.ok.and(cz.lessThan(b.y.add(side)));
    }
    const { root, rnd, big } = sc;
    const stoneGround = sc.ground;
    const uvIn = uv();
    let w3, tintC;
    const gl = max(dot(stoneGround, vec3(0.3, 0.59, 0.11)), 1e-3);
    if (rock) {
      // Ankle to knee: most small, a few large where the map says many, now and then a low boulder.
      const w = mix(float(0.3), float(0.9), big).mul(mix(float(0.85), float(1.15), rnd())).toVar();
      const sx = w.mul(mix(float(0.85), float(1.15), rnd())), sy = w.mul(mix(float(0.75), float(1.15), rnd())), sz = w.mul(mix(float(0.85), float(1.15), rnd()));
      const boulder = sel(rnd().lessThan(big.mul(0.08)), float(1), float(0));
      const scl = vec3(sx.mul(mix(float(1), float(1.7), boulder)), sy.mul(mix(float(1), float(1.2), boulder)), sz.mul(mix(float(1), float(1.7), boulder))).toVar();
      const yaw = rnd().mul(6.2831853);
      const tilt = rnd().sub(0.5).mul(0.35);
      const p0 = positionLocal.mul(scl).toVar();
      const pxy = rot2(tilt, p0.x, p0.y);
      const pxz = rot2(yaw, pxy.x, p0.z);
      // Sunk to the lowest ground under it, and a little more.
      const r = max(scl.x, scl.z).mul(0.45).toVar();
      const y = min(min(gGround(root.xz.add(vec2(r, 0))), gGround(root.xz.sub(vec2(r, 0)))),
        min(gGround(root.xz.add(vec2(0, r))), gGround(root.xz.sub(vec2(0, r)))));
      const yy = min(y, root.y).sub(scl.y.mul(0.12));
      w3 = vec3(root.x.add(pxz.x), yy.add(pxy.y), root.z.add(pxz.y));
      tintC = mix(vec3(1), stoneGround.div(gl), 0.25).mul(mix(float(1), clamp(gl.div(0.12), 0.6, 1.4), 0.35)).mul(mix(float(0.8), float(1.15), rnd()));
    } else {
      // Small, as made: 0.75 to 1.1 times; each vertex on the ground under it.
      const s = mix(float(0.75), float(1), big).mul(mix(float(0.9), float(1.1), rnd())).toVar();
      const yaw = rnd().mul(6.2831853);
      const tilt = rnd().sub(0.5).mul(0.12);
      const p0 = positionLocal.mul(s).toVar();
      const pxy = rot2(tilt, p0.x, p0.y);
      const pxz = rot2(yaw, pxy.x, p0.z);
      const xz = root.xz.add(pxz).toVar();
      w3 = vec3(xz.x, gGround(xz).add(pxy.y).sub(s.mul(0.012)), xz.y);
      tintC = mix(vec3(1), stoneGround.div(gl), 0.3).mul(mix(float(1), clamp(gl.div(0.12), 0.6, 1.4), 0.45)).mul(mix(float(0.7), float(0.95), rnd()));
    }
    vColour = varying(tintC, 'gColour');
    vDist = varying(distance(w3, uEye), 'gDist'); vPos = varying(w3, 'gPos');
    const vWorld = varying(w3, 'gWorld');
    mat.vertexNode = toClip(sc.ok, w3);
    const uSun = ref('uSun'), uRockGain = live('uRockGain');
    if (rock) {
      const stone = u.uStone.value;
      mat.fragmentNode = Fn(() => {
        If(dissolved(), () => { Discard(); });
        const n = facetNormal(vWorld);
        const a = abs(n);
        const tuv = sel(a.y.greaterThan(max(a.x, a.z)), vWorld.xz, sel(a.x.greaterThan(a.z), vec2(vWorld.z, vWorld.y), vec2(vWorld.x, vWorld.y)));
        const lit = float(0.5).add(max(dot(n, normalize(uSun.xyz)), 0).mul(0.6));
        return fogged(texture(stone, tuv.mul(0.9)).rgb.mul(vColour).mul(lit).mul(uRockGain));
      })();
    } else {
      const atlas = u.uRubble.value;
      const vUv = varying(uvIn, 'gRUv'), vMat = varying(attribute('mat', 'float'), 'gMat');
      mat.fragmentNode = Fn(() => {
        If(dissolved(), () => { Discard(); });
        const n = facetNormal(vWorld);
        // The face's metres wrapped into its tile of the 4 x 2 atlas, a 4 px margin; the gradient from the unwrapped uv so the wrap draws no seam.
        const m = floor(vMat.add(0.5));
        const tile = vec2(mod(m, 4.0), floor(m.div(4.0)));
        const inset = 4 / 256;
        const f = fract(vUv).mul(1 - 2 * inset).add(inset);
        const auv = vec2(tile.x.add(f.x).div(4.0), float(1).sub(tile.y).add(f.y).div(2.0));
        const g = vec2(0.25, 0.5).mul(1 - 2 * inset);
        const c = texture(atlas, auv).grad(dFdx(vUv).mul(g), dFdy(vUv).mul(g)).rgb;
        const lit = float(0.45).add(max(dot(n, normalize(uSun.xyz)), 0).mul(0.65));
        return fogged(c.mul(vColour).mul(lit).mul(uRockGain));
      })();
    }
  }
  return mat;
}
