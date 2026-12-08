// Local mod (viewer-4x): the level's warm-up (level-warmup.js) carried on through
// the round, a little at a time.
//
// `warmLevel` uploads every texture and links every program the scene holds
// when the level loads. Whatever joins the scene later -- a wreck when a tank
// dies, a bot's kit when he respawns with another class, a projectile's model
// the first time it is thrown, a pickup kit -- was uploaded and linked by the
// frame that first drew it. With the 4x textures one such frame measured
// 261 ms (a texture's upload and its mipmaps inside `setTexture2D`) and
// another 126 ms (`setProgram`): the "lag spikes" at a steady FPS.
//
// So every few frames the scene is walked for textures whose pixels have
// arrived but are not on the GPU yet, and for materials no program has been
// chosen for. Textures go up one at a time, inside a small budget a frame
// (most frames none are owed); a mesh with a new material is compiled on its
// own with `compileAsync`, which links in the background where the driver
// can. Never a whole top-level group: compiling all the bots or the whole
// level at once cost 130-250 ms a walk. An
// object drawn before its turn comes is uploaded by the draw as before: the
// trickle only takes away the ones that would have been late.

const WALK_EVERY = 45;          // frames between walks of the scene (1.5 s at 30 fps)
const UPLOAD_BUDGET_MS = 4;     // a frame's upload time, at most (one texture always goes)
const COMPILES_PER_WALK = 12;   // meshes compiled per walk
const RESCAN_WALKS = 8;         // walks between whole reads of a material's keys

export function createWarmTrickle(page) {
  const owed = [];                       // textures to upload, oldest first
  const queued = new WeakSet();          // textures already in `owed`
  const roots = [];                      // meshes with a material no program was chosen for
  const compiling = new WeakSet();
  const pending = new WeakSet();         // in `roots`
  let frame = 0;
  let uploads = 0, compiles = 0;

  function uploaded(texture) {
    return !!page.renderer.properties.get(texture).__webglTexture;
  }

  function noteTexture(t) {
    if (!t?.isTexture || t.isRenderTargetTexture || t.version === 0 || queued.has(t)) return;
    if (t.isVideoTexture || t.isCanvasTexture) return;      // redrawn every frame anyway
    if (uploaded(t)) { queued.add(t); return; }
    queued.add(t);
    owed.push(t);
  }

  // Which of a material's own keys held a texture when it was last read
  // whole, and at which walk: reading every key of every material was most
  // of a walk (about 7 ms of one frame in 45 on a 64-bot Anzio). A material
  // is read whole again every `RESCAN_WALKS` walks, for a key given its first
  // texture since; until then the draw uploads that one, as before.
  const texKeys = new WeakMap();
  let walks = 0;
  function noteMaterial(m) {
    let seen = texKeys.get(m);
    if (!seen || walks - seen.at >= RESCAN_WALKS) {
      const keys = [];
      for (const key in m) {
        const v = m[key];
        if (v && v.isTexture) keys.push(key);
      }
      texKeys.set(m, seen = { keys, at: walks });
    }
    for (const key of seen.keys) noteTexture(m[key]);
    if (m.uniforms) for (const key in m.uniforms) noteTexture(m.uniforms[key]?.value);
  }

  function walk() {
    const scene = page.scene;
    const props = page.renderer.properties;
    const fresh = new Set();
    walks++;
    scene.traverse(obj => {
      if (obj.isSkinnedMesh && obj.skeleton && !obj.skeleton.boneTexture) obj.skeleton.computeBoneTexture();
      const mats = obj.material;
      if (!mats) return;
      if (Array.isArray(mats)) { for (const m of mats) if (m) noteMaterial(m); }
      else noteMaterial(mats);
    });
    // Programs only for what can be drawn now (a hidden LOD or a parked
    // stand-in is linked by its own warm-up, or never needed); textures for
    // everything, hidden or not, so a wreck's pictures are up before it shows.
    scene.traverseVisible(obj => {
      if (!(obj.isMesh || obj.isPoints || obj.isLine) || compiling.has(obj) || pending.has(obj)) return;
      for (const m of [obj.material].flat()) {
        if (m && !props.get(m).programs) { fresh.add(obj); break; }
      }
    });
    for (const r of fresh) { pending.add(r); roots.push(r); }
    for (let i = 0; i < COMPILES_PER_WALK && roots.length; i++) {
      const root = roots.shift();
      pending.delete(root);
      if (!root.parent) continue;
      compiling.add(root);
      compiles++;
      page.renderer.compileAsync(root, page.camera, scene).catch(() => {}).finally(() => compiling.delete(root));
    }
  }

  return {
    /** After the frame's draw: a walk every `WALK_EVERY` frames, and owed
     *  textures up within the budget. */
    tick() {
      if (!page.scene || !page.renderer) return;
      frame++;
      if (frame % WALK_EVERY === 0) walk();
      if (!owed.length) return;
      const start = performance.now();
      while (owed.length) {
        const t = owed.shift();
        if (t.version > 0 && !uploaded(t)) {
          page.renderer.initTexture(t);
          uploads++;
        }
        if (performance.now() - start > UPLOAD_BUDGET_MS) break;
      }
    },
    stats: () => ({ owed: owed.length, uploads, compiles, roots: roots.length }),
  };
}
