// Local mod (features/bot-performance-plan, round 9): the frame's draw calls
// by what they draw, for the `?diag=1` report.
//
// The owner's heavy Berlin fight drew up to 1,143 calls a frame where the
// test pane saw 500-700, and the draw (three's walk and its calls) was the
// largest part of the frame. Which part of the scene made them can only be
// read on the player's own screen: this counts each call three makes
// (`renderBufferDirect`) by the object's kind, in the world's pass and in
// the sun's shadow pass apart, and keeps a mean a frame over the last
// `WINDOW` frames.
//
// The kinds, by the object or its ancestors: soldiers on their parts and
// merged (bot-visuals.js, bot-merge.js), corpses (a corpse group carries
// `userData.corpse`), vehicles (a root with `templateKind`
// 'PlayerControlObject', or a hull merge), the scenery merges and the rest of
// the level, effects (impacts, decals, sparks, smoke, tracers, the rounds'
// flashes), kits on the ground, gore, and what lies at rest batched
// (rest-batch.js: bodies and severed parts). A call from another camera (the
// first-person arms, a scope, a seat's view) is `other camera`; a full-screen
// pass of the post chain is `post`.
//
// Under `?diag` only: wrapping the call costs a walk up the object's
// ancestors, cached a second per object.

const WINDOW = 120;
const REFRESH_FRAMES = 60;

const TOP_KIND = new Map([
  ['bot-renderers', 'soldiers'], ['bot-merged', 'soldiers merged'],
  ['static-merges', 'scenery'], ['hull-merges', 'vehicles'], ['terrainEdge', 'scenery'],
  ['effects', 'effects'], ['impact-sparks', 'effects'], ['impact-dust', 'effects'], ['spark-streaks', 'effects'],
  ['tracers', 'effects'], ['smoke-plumes', 'effects'], ['smoke-plume-fires', 'effects'], ['battle-smoke', 'effects'],
  ['rocket smoke', 'effects'], ['shock-wave:air', 'effects'], ['shock-wave:ground', 'effects'], ['bot rounds', 'effects'],
  ['kit drops', 'kits'], ['gore', 'gore'], ['grass', 'grass'], ['rest-batch', 'at rest'], ['weather field', 'effects'], ['ambient-air', 'effects'],
]);

function kindOf(obj, scene) {
  if (obj.userData?.botMerged) return 'soldiers merged';
  let top = null;
  for (let a = obj; a; a = a.parent) {
    const u = a.userData;
    if (u?.corpse) return 'corpses';
    if (u?.templateKind === 'PlayerControlObject') return 'vehicles';
    if (a.parent === scene) { top = a; break; }
  }
  if (!top) return 'other';
  return TOP_KIND.get(top.name) ?? 'scenery';
}

/** `renderer` three's; `scene` and `camera()` the world's. */
export function createDrawCount(renderer, { scene, camera }) {
  // WebGPURenderer has no renderBufferDirect or shadowMap.render to wrap: no per-kind count there.
  if (!renderer.renderBufferDirect) return { frame() {}, summary: () => null };
  const frames = [];          // per frame: { kind: count }, `S kind` for the shadow pass
  let current = {};
  let inShadow = false;
  let frameNo = 0;
  const cache = new WeakMap();   // object -> [kind, frame]

  const rbd = renderer.renderBufferDirect.bind(renderer);
  renderer.renderBufferDirect = (cam, s, geometry, material, object, group) => {
    let k;
    if (inShadow) {
      k = cached(object);
      k = `shadow: ${k}`;
    } else if (s !== scene) k = 'post';
    else if (cam !== camera()) k = 'other camera';
    else k = cached(object);
    current[k] = (current[k] ?? 0) + 1;
    return rbd(cam, s, geometry, material, object, group);
  };
  const shadowRender = renderer.shadowMap.render.bind(renderer.shadowMap);
  renderer.shadowMap.render = (...args) => {
    inShadow = true;
    try { return shadowRender(...args); } finally { inShadow = false; }
  };

  function cached(object) {
    const c = cache.get(object);
    if (c && frameNo - c[1] < REFRESH_FRAMES) return c[0];
    const k = kindOf(object, scene);
    cache.set(object, [k, frameNo]);
    return k;
  }

  return {
    /** After each drawn frame. */
    frame() {
      frameNo++;
      frames.push(current);
      if (frames.length > WINDOW) frames.shift();
      current = {};
    },
    /** Calls a frame by kind, the last `WINDOW` frames' mean, largest first. */
    summary() {
      if (!frames.length) return null;
      const sum = {};
      for (const f of frames) for (const [k, v] of Object.entries(f)) sum[k] = (sum[k] ?? 0) + v;
      const out = {};
      for (const [k, v] of Object.entries(sum).sort((a, b) => b[1] - a[1])) out[k] = +(v / frames.length).toFixed(1);
      return out;
    },
  };
}
