// The blast and fire particles on WebGPU (features/webgpu-renderer):
// blast-fx.js's two GLSL passes (smoke, then fire) as TSL node materials.
// Same per-instance attributes (aA..aF), motion, sizes, flipbooks and
// colours; the camera's own axes arrive as plain uniforms so no shared render
// group is touched. Fog is the scene's distance and height fog and the ground
// fog (blast-fog.js), through fog-tsl.js `fogAt`.
import * as THREE from './vendor/three.module.js';
import { fogAt } from './fog-tsl.js';
import { lampSmokeAt, lampFrontPix } from './lamp-light-tsl.js';

/** The materials for one blast system.
 *  `u`: its uniforms ({ map, flip, flameTex, uTime, uWind, uLight, uGlow }, by reference).
 *  `modes`: the MODE_ numbers; `cells`: layout of the flipbooks. */
export function createBlastMaterials(u, modes, flipFrames) {
  const {
    Fn, If, Discard, float, vec2, vec3, vec4, uniform, texture, attribute, uv, positionLocal,
    mix, smoothstep, clamp, exp, sin, cos, pow, length, normalize, dot, max, min, floor, fract, mod,
    varying, MeshBasicNodeMaterial,
  } = THREE;
  // r169's conditional node fails to set up inside varyings; a blend by 0/1 does the same (every branch must be finite).
  const select = (c, a, b) => mix(b, a, float(c));
  const { SMOKE, DIRT, FIREBALL, FLAME, DEBRIS, GLOW, FLIP } = modes;

  const live = key => uniform(u[key].value).onRenderUpdate(() => u[key].value);
  const uTime = live('uTime'), uGlow = live('uGlow');
  const uWind = uniform(u.uWind.value), uLight = uniform(u.uLight.value);
  // The camera's axes and the view-projection, written each render.
  const camRight = uniform(new THREE.Vector3()).onRenderUpdate(({ camera }, s) => { s.value.setFromMatrixColumn(camera.matrixWorld, 0); });
  const camUp = uniform(new THREE.Vector3()).onRenderUpdate(({ camera }, s) => { s.value.setFromMatrixColumn(camera.matrixWorld, 1); });
  const camBack = uniform(new THREE.Vector3()).onRenderUpdate(({ camera }, s) => { s.value.setFromMatrixColumn(camera.matrixWorld, 2); });
  const camPos = uniform(new THREE.Vector3()).onRenderUpdate(({ camera }, s) => { s.value.setFromMatrixPosition(camera.matrixWorld); });
  const viewProj = uniform(new THREE.Matrix4()).onRenderUpdate(({ camera }, s) => { s.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); });

  const aA = attribute('aA', 'vec4'), aB = attribute('aB', 'vec4'), aC = attribute('aC', 'vec4');
  const aD = attribute('aD', 'vec4'), aE = attribute('aE', 'vec4'), aF = attribute('aF', 'vec4');

  const flipUv = (cell, q) => {
    const c = mod(cell, 8.0), r = floor(cell.div(8.0));
    return vec2(c.add(q.x).mul(0.125), float(1).sub(r.add(1).sub(q.y).mul(0.125)));
  };
  const cellUv = (cell, q) => {
    const c = mod(cell, 4.0), r = floor(cell.div(4.0));
    return vec2(c.add(q.x).mul(0.25), float(1).sub(r.add(1).sub(q.y).mul(0.25)));
  };
  const eq = (m, k) => m.equal(k);
  const isFireMode = m => eq(m, FIREBALL).or(eq(m, FLAME)).or(eq(m, GLOW)).or(eq(m, FLIP));

  // One particle's vertex, shared by both passes (`fire` picks which modes it draws).
  const vertex = (fire) => {
    const mode = aD.w;
    const age = uTime.sub(aA.w).toVar();
    const life = max(aB.w, 1e-4);
    const mine = fire ? isFireMode(mode) : eq(mode, SMOKE).or(eq(mode, DIRT)).or(eq(mode, DEBRIS));
    const alive = mine.and(age.greaterThanEqual(0)).and(age.lessThan(life)).and(life.greaterThan(0));
    const t = age.div(life).toVar();

    const k = max(aD.x, 1e-3);
    const term = vec3(0, aD.y.negate(), 0).div(k).add(uWind.mul(aF.w));
    const e = exp(k.negate().mul(age));
    const pos = aA.xyz.add(term.mul(age)).add(aB.xyz.sub(term).mul(float(1).sub(e)).div(k)).toVar();
    const vel = term.add(aB.xyz.sub(term).mul(e)).toVar();

    const ease = float(1).sub(float(1).sub(t).mul(float(1).sub(t)));
    const fireballF = clamp(t, 0, 0.999).mul(7.0);
    const flipF = clamp(t, 0, 0.999).mul(flipFrames - 1);
    const isFb = eq(mode, FIREBALL), isFlip = eq(mode, FLIP), isFlame = eq(mode, FLAME), isGlow = eq(mode, GLOW), isDebris = eq(mode, DEBRIS), isDirt = eq(mode, DIRT);

    const size0 = mix(aC.x, aC.y, ease);
    const size = select(isFb, mix(aC.x, aC.y, float(1).sub(pow(float(1).sub(t), 3.0))),
      select(isFlip, mix(aC.x, aC.y, float(1).sub(pow(float(1).sub(t), 2.0))),
        select(isFlame, aC.x, size0))).toVar();  // the rendered flame moves itself: no pulse (the owner, 2026-12-17)

    const fbAlpha = smoothstep(0.0, 0.04, t).mul(float(1).sub(smoothstep(0.6, 1.0, t)));
    const flipAlpha = smoothstep(0.0, 0.015, t).mul(float(1).sub(smoothstep(0.7, 1.0, t)));
    const glowAlpha = select(aF.z.greaterThan(0), float(1).sub(t), exp(t.mul(-5.0)).mul(float(1).sub(t)));
    const smokeAlpha = smoothstep(0.0, select(isDirt, float(0.03), float(0.08)), t).mul(float(1).sub(smoothstep(0.45, 1.0, t)));
    const alphaMul = select(isFb, fbAlpha, select(isFlip, flipAlpha, select(isFlame, smoothstep(0.0, 0.2, t).mul(float(1).sub(smoothstep(0.7, 1.0, t))),
      select(isGlow, glowAlpha, select(isDebris, float(1).sub(smoothstep(0.8, 1.0, t)), smokeAlpha)))));
    const alpha = aE.w.mul(alphaMul);

    // Each card faces the eye; a flame stands upright.
    const flatRight = normalize(vec3(camRight.x, 0, camRight.z).add(1e-4));
    const right = select(isFlame, flatRight, camRight).toVar();
    const up = select(isFlame, vec3(0, 1, 0), camUp).toVar();
    const mirror = (isFlip.or(isFlame)).and(aF.y.greaterThan(0.5));
    const corner0 = vec2(select(mirror, positionLocal.x.negate(), positionLocal.x), select(isFlame, positionLocal.y.add(0.5), positionLocal.y));
    const rot0 = select(isFlip, aC.z.sub(3.1416).mul(0.04), select(isFlame, float(0), aC.z.add(aC.w.mul(age))));

    // A spark or clod in flight is drawn along its way across the screen.
    const rel = pos.sub(camPos);
    const vv = vec3(dot(vel, camRight), dot(vel, camUp), dot(vel, camBack));
    const cv = vec3(dot(rel, camRight), dot(rel, camUp), dot(rel, camBack));
    const d0 = vv.xy.add(cv.xy.mul(vv.z).div(max(cv.z.negate(), 0.5)));
    const sp = length(d0);
    const stretch = aF.z.greaterThan(0).and(sp.greaterThan(0.5));
    const d = d0.div(max(sp, 1e-4));
    const ax = select(stretch, right.mul(d.x).add(up.mul(d.y)), right);
    const ay = select(stretch, right.mul(d.y.negate()).add(up.mul(d.x)), up);
    const corner = vec2(select(stretch, corner0.x.mul(float(1).add(aF.z.mul(min(sp, 30.0)).mul(0.05))), corner0.x), corner0.y);
    const rot = select(stretch, float(0), rot0);
    const c = cos(rot), s = sin(rot);
    const p = vec2(corner.x.mul(c).sub(corner.y.mul(s)), corner.x.mul(s).add(corner.y.mul(c))).mul(size);
    const world = pos.add(ax.mul(p.x)).add(ay.mul(p.y));
    const clip = viewProj.mul(vec4(world, 1));

    const nearFade = smoothstep(size.mul(0.25), size.mul(1.1), length(rel));
    const vAlpha = alpha.mul(select(isGlow.or(isFb), mix(float(0.3), float(1), nearFade), nearFade));
    const fireTint = isFireMode(mode);
    const tint = select(fireTint, aE, vec4(pow(max(aE.rgb, 0), vec3(2.2)), aE.a));
    const cell = select(isFb, aD.z.add(floor(fireballF)), select(isFlip, aD.z.add(floor(flipF)), aD.z));
    const q = uv();
    const uvA = select(isFlip, flipUv(cell, q), cellUv(cell, q));
    const uvB = select(isFb, cellUv(cell.add(1), q), flipUv(min(cell.add(1), aD.z.add(flipFrames - 1)), q));
    const frameMix = select(isFb, fireballF.sub(floor(fireballF)), select(isFlip, flipF.sub(floor(flipF)), float(0)));

    return {
      clip: select(alive, clip, vec4(2, 2, 2, 1)),
      v: {
        uvA: varying(uvA, 'bUv'), uvB: varying(uvB, 'bUv2'), frameMix: varying(frameMix, 'bFrame'), alpha: varying(vAlpha, 'bAlpha'),
        t: varying(t, 'bT'), mode: varying(mode, 'bMode'), tint: varying(tint, 'bTint'), emit: varying(aF.x, 'bEmit'),
        seed: varying(aF.y, 'bSeed'), quad: varying(q, 'bQuad'),
        depth: varying(dot(rel, camBack.negate()), 'bDepth'), world: varying(world, 'bWorld'),
        lamp: varying(lampSmokeAt(pos), 'bLamp'),   // the night's lamps on the sprite (lamp-light-tsl.js)
      },
    };
  };

  const fireRamp = (h0) => {
    const h = clamp(h0, 0, 1);
    return vec3(smoothstep(0.05, 0.4, h), smoothstep(0.3, 0.75, h), smoothstep(0.7, 1.0, h)).mul(float(0.2).add(h.mul(h).mul(2.4)));
  };
  // The game's fog to the card's point (blast-fog.js GF_PREMULT), on a premultiplied (colour, cover): colour through
  // what the fog lets by, plus the fog's colour and light weighted by the cover.
  const fogged = (rgb, cover, depth, at) => {
    const { F, C } = fogAt(at, depth);
    return vec4(rgb.mul(float(1).sub(F)).add(C.mul(F).mul(cover)), cover);
  };

  const make = (fire) => {
    const { clip, v } = vertex(fire);
    const m = new MeshBasicNodeMaterial();
    m.transparent = true;
    m.depthWrite = false;
    m.fog = false;
    m.blending = THREE.CustomBlending;
    m.blendEquation = THREE.AddEquation;
    m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
    m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    m.uniforms = u;
    m.vertexNode = clip;

    const atlas = (uvn) => texture(u.map.value, uvn);
    const flipTex = (uvn) => texture(u.flip.value, uvn);
    const mode = v.mode;
    if (fire) {
      m.fragmentNode = Fn(() => {
        // FLIP: a rendered explosion.
        const fx = mix(flipTex(v.uvA), flipTex(v.uvB), v.frameMix);
        const fDens = fx.r.mul(v.alpha);
        const fHeat = fx.g.mul(v.tint.r);
        let fEmit = fireRamp(fHeat).mul(float(1).add(fHeat.mul(fHeat).mul(fHeat).mul(2.5))).mul(fDens).mul(uGlow).mul(1.15);
        const fSmoke = fDens.mul(float(1).sub(smoothstep(0.05, 0.35, fHeat))).mul(v.tint.g);
        fEmit = fEmit.add(uLight.mul(v.tint.b).mul(float(0.035).add(fx.b.mul(0.5))).mul(fSmoke));
        // FIREBALL: the atlas's rolling ball.
        const bx = mix(atlas(v.uvA), atlas(v.uvB), v.frameMix);
        const bDens = bx.r.mul(v.alpha);
        const bHeat = bx.g.mul(float(0.95).sub(v.t.mul(0.6))).mul(v.tint.r);
        const soot = bDens.mul(float(1).sub(smoothstep(0.05, 0.6, bHeat))).mul(float(0.35).add(v.t.mul(0.6))).mul(v.tint.g);
        const bEmit = fireRamp(bHeat).mul(bDens).mul(uGlow).add(uLight.mul(0.05).mul(soot));
        // FLAME: the looping flame flipbook, each sprite at its own phase.
        const qx = select(v.seed.greaterThan(0.5), float(1).sub(v.quad.x), v.quad.x);
        const qy = clamp(v.quad.y, 0, 1);
        // 80 frames (8 x 10, make_flame03_flipbook.py) at 40 a second.
        const fr = fract(uTime.mul(0.5).add(v.seed.mul(7.3))).mul(80.0);
        const f0 = floor(fr);
        const f1 = mod(f0.add(1), 80.0);
        const cellOf = f => vec2(mod(f, 8.0), floor(f.div(8.0)));
        const c0 = cellOf(f0), c1 = cellOf(f1);
        const fa = texture(u.flameTex.value, vec2(c0.x.add(qx).div(8), float(9).sub(c0.y).add(qy).div(10)));
        const fb = texture(u.flameTex.value, vec2(c1.x.add(qx).div(8), float(9).sub(c1.y).add(qy).div(10)));
        const ft = mix(fa, fb, fr.sub(f0));
        const lDens = ft.r.mul(v.alpha);
        const lHeat = clamp(float(0.05).add(ft.g.mul(0.68)), 0, 1);
        const lEmit = fireRamp(lHeat).mul(lDens).mul(v.tint.rgb).mul(uGlow).mul(1.8);
        // GLOW: flash, spark, ember.
        const gx = atlas(v.uvA);
        const gEmit = v.tint.rgb.mul(gx.r.mul(v.alpha)).mul(v.emit).mul(uGlow);

        const emit = select(mode.equal(FLIP), fEmit, select(mode.equal(FIREBALL), bEmit, select(mode.equal(FLAME), lEmit, gEmit)));
        const occ = select(mode.equal(FLIP), fSmoke, select(mode.equal(FIREBALL), soot, select(mode.equal(FLAME), lDens.mul(0.6), float(0))));
        If(emit.x.add(emit.y).add(emit.z).add(occ).lessThan(0.002), () => { Discard(); });
        return fogged(emit, occ, v.depth, v.world);
      })();
    } else {
      m.fragmentNode = Fn(() => {
        const tx = atlas(v.uvA);
        const isDebris = mode.equal(DEBRIS);
        const thr = pow(v.t, 1.4).mul(select(mode.equal(DIRT), float(0.75), float(0.6)));
        const aSmoke = tx.r.mul(smoothstep(thr, thr.add(0.3), tx.b)).mul(v.alpha);
        const aDebris = smoothstep(0.3, 0.6, tx.r).mul(v.alpha);
        const a = select(isDebris, aDebris, aSmoke);
        const lit = v.tint.rgb.mul(uLight.add(v.lamp));
        const colDebris = lit.mul(float(0.35).add(tx.g.mul(0.9)));
        const colSmoke = lit.mul(float(0.55).add(tx.g.mul(0.75)))
          .add(vec3(1.0, 0.38, 0.08).mul(0.5).mul(v.emit).mul(exp(v.t.mul(-9.0))).mul(float(1).sub(tx.g.mul(0.5))).mul(uGlow));
        const col = select(isDebris, colDebris, colSmoke);
        If(a.lessThan(0.004), () => { Discard(); });
        const out = fogged(col.mul(a), a, v.depth, v.world);
        return vec4(out.rgb.add(lampFrontPix(v.world, camPos).mul(a)), out.a);   // the cones between it and the eye
      })();
    }
    return m;
  };

  return { smoke: make(false), fire: make(true) };
}
