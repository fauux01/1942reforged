// Playing the game's own EffectBundles in three.js.
//
// `extract_effects.py` bakes every impact, trail and explosion bundle into
// `_shared/effects.glb` as hidden template subtrees; `effects-core.js` holds
// the engine's arithmetic. This module is the glue: it stands a bundle up on
// a surface normal (or hangs it off a flying rocket), runs each emitter's
// clock, and turns the numbers into pooled sprites and mesh particles. The
// bullet hole you see after a Thompson round is `Fx_RichoStoneDecal`, a
// 0.2 m quad off `Decal_Stone_m1.sm`, placed 1 mm off the wall on the
// surface normal, alive 1-15 s and fading over its last 30% — every one of
// those numbers authored, none of them ours.

import * as THREE from './vendor/three.module.js';
import {
  basisFromNormal, EmitterClock, spawnParticleInto, newParticleRecord, integrateParticle,
  evalParticleInto, atlasGrid, frameIndex, GRAVITY,
} from './effects-core.js';

// Lids. The engine keeps 127 decals per emitter ring (`DecalEmitter::addDecal`,
// lnxded 0x081e02f0); the particle cap is ours.
export const MAX_PARTICLES = 1200;
export const MAX_DECALS = 128;
// m/s. An attached run's derived velocity above this is a jump, not motion.
const ATTACH_MAX_DERIVED_SPEED = 400;
// The baked sprite quad's width over the engine's `size` (see `#draw`).
const SPRITE_QUAD_SPAN = 2;
/** Local mod (features/bot-performance-plan, round 11): a particle out of the
 *  camera's view is not drawn. Every sprite and mesh particle was drawn with
 *  three's frustum test off: in a 64-bot Berlin fight 30 of the 55 effect
 *  calls a frame were particles behind or beside the camera (a bot's muzzle
 *  smoke, a ricochet's chips and holes). A particle's world matrix is brought
 *  up to date by its group's own walk (`#worldOf`) before three's test reads
 *  it, and a quad's bounds are its unit square's under that matrix.
 *  `?fxcull=0` draws every one as before. The owner's A/B runs measured
 *  nothing either way on the main thread (rounds 12-14); it stays, free. */
/** Local mod: the sprite textures that are dust or smoke, whatever their
 *  blend: never drawn as light (`#acquire`). Sparks, flames, flashes and the
 *  explosions' fireballs (`e_richo*`, `e_fire*`, `e_ExplAni*`, `e_muz1`) are. */
export const DUST_SPRITE = /^e_(muzs|smoke)|dust|dirt/i;
/** `?dustadd=1`: dust sprites keep the data's additive blend. */
const DUST_ADDITIVE = typeof location !== 'undefined' && new URLSearchParams(location.search).get('dustadd') === '1';
export const EFFECT_CULL = { on: typeof location === 'undefined' || new URLSearchParams(location.search).get('fxcull') !== '0' };
const DEG = Math.PI / 180;

const _pos = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _spin = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _camPos = new THREE.Vector3();
// Scratch for an `attach`ed bundle's sound point: read once at `play()` time
// and again, through the same vector, from every `follow()` call `update`
// makes later. Safe to share — each read is consumed into plain numbers
// before the next slot's `follow()` runs (`EffectAudio.update` is
// synchronous), so nothing here is ever live across two attachments at once.
const _soundPos = new THREE.Vector3();
// Scratch for `#follow`: where a child particle's anchor is now, and the turn
// it made since the last frame.
const _anchorPos = new THREE.Vector3();
const _anchorQuat = new THREE.Quaternion();
const _anchorScale = new THREE.Vector3();
const _turn = new THREE.Quaternion();
const _carry = new THREE.Vector3();

/**
 * EMT-5's `r`: a mesh particle's own local bounding box, magnitude from the
 * local origin — `length(boundsMax)` (verify-r8.md R8-13/14; equivalently
 * `length(boundsMin)` for a mesh authored near its own centre, the ordinary
 * pattern for these small effect props, but the recipe names `boundsMax`
 * specifically and this follows it rather than averaging the two or taking
 * whichever is larger). Read from the same vertex data `bf42/stdmesh.py`
 * reads the `.sm` header's `boundsMin`/`boundsMax` from — this module has no
 * access to that header at runtime, only the exported geometry it already
 * loaded, but they are the same numbers. `node` is the emitter's own node,
 * which for a `Particle` payload *is* the mesh (`bf42/assemble.py`'s
 * `bake_effect_library` puts `mesh=` directly on the node carrying
 * `effectEmitter`, the same node `#acquire` clones from) — the same
 * single-mesh lookup `#acquire` already does for a sprite's quad.
 *
 * Called once per emitter when the effect library loads (`EffectLibrary`'s
 * constructor already walks every node once), not per particle or per frame
 * (features/mesh-viewer-performance, rule 5) — "once, not baked into the
 * .glb" rather than "once, at Python bake time" only because
 * `bf42/assemble.py` is outside this track's files this round; the number is
 * identical either way, read from the same triangles.
 */
/** The scene `object` hangs in, or null when it hangs in none. */
function sceneOf(object) {
  let top = object;
  while (top?.parent) top = top.parent;
  return top?.isScene ? top : null;
}

function meshBoundingRadius(node) {
  const source = node.isMesh ? node : node.children.find(c => c.isMesh);
  if (!source?.geometry) return 0;
  source.geometry.computeBoundingBox();
  const max = source.geometry.boundingBox.max;
  return Math.hypot(max.x, max.y, max.z);
}

// D3DBLEND ordinals (verify-r8.md R8-1, three independent client functions
// decompiled and cross-checked) onto WebGL's own blend factors: the two
// enumerations agree slot for slot, D3DBLEND_ZERO/ZeroFactor through
// D3DBLEND_SRCALPHASAT/SrcAlphaSaturateFactor in the same order, so this is
// a re-labelling, not a guess. Index 0 unused — ordinals are 1-based.
const D3D_BLEND_FACTOR = [
  null, THREE.ZeroFactor, THREE.OneFactor, THREE.SrcColorFactor,
  THREE.OneMinusSrcColorFactor, THREE.SrcAlphaFactor, THREE.OneMinusSrcAlphaFactor,
  THREE.DstAlphaFactor, THREE.OneMinusDstAlphaFactor, THREE.DstColorFactor,
  THREE.OneMinusDstColorFactor, THREE.SrcAlphaSaturateFactor,
];

/** Quaternion whose local X/Y/-Z are the frame's right/up/dof. */
function frameQuaternion(basis, out) {
  _x.set(basis.right[0], basis.right[1], basis.right[2]);
  _y.set(basis.up[0], basis.up[1], basis.up[2]);
  _z.set(-basis.dof[0], -basis.dof[1], -basis.dof[2]);
  _m.makeBasis(_x, _y, _z);
  return out.setFromRotationMatrix(_m);
}

/** The frame a quaternion describes, as plain arrays for effects-core,
 *  written into `out` (a spawn's scratch frame: nothing keeps it). */
function quaternionFrame(q, out) {
  _m.makeRotationFromQuaternion(q);
  const e = _m.elements;
  out.right[0] = e[0]; out.right[1] = e[1]; out.right[2] = e[2];
  out.up[0] = e[4]; out.up[1] = e[5]; out.up[2] = e[6];
  out.dof[0] = -e[8]; out.dof[1] = -e[9]; out.dof[2] = -e[10];
  return out;
}
const _frame = { right: [0, 0, 0], up: [0, 0, 0], dof: [0, 0, 0] };
const noop = () => {};
const _origin = [0, 0, 0];

/**
 * Move a flipbook sprite's quad onto its current atlas cell (ledger SPR-6):
 * writes straight into `geometry`'s own UV attribute, no allocation, so this
 * is safe on the per-frame draw path (features/mesh-viewer-performance, rule
 * 5). `geometry` must be a private clone of the shared template quad — see
 * `#acquire` below — since every other sprite sharing that quad would move
 * with it otherwise. Vertex order matches `_sprite_quad_mesh` in assemble.py
 * (bottom-left, bottom-right, top-right, top-left); that quad's v=0 is the
 * texture's top row and v=1 its bottom, so a cell's own bottom edge is the
 * larger v within it. Which corner of the atlas frame 0 sits in, and whether
 * frames run row-major, was not read from the engine (open, see the doc) —
 * this is the ordinary convention.
 */
function writeAtlasUv(geometry, col, row, cell) {
  const uv = geometry.attributes.uv;
  const u0 = col * cell, u1 = u0 + cell;
  const vTop = row * cell, vBottom = vTop + cell;
  const a = uv.array;
  a[0] = u0; a[1] = vBottom;
  a[2] = u1; a[3] = vBottom;
  a[4] = u1; a[5] = vTop;
  a[6] = u0; a[7] = vTop;
  uv.needsUpdate = true;
}

/**
 * The baked bundle templates, indexed by name.
 *
 * Each bundle root's subtree is walked once: every node carrying
 * `effectEmitter` is recorded with its transform relative to the root, so a
 * play needs only the root frame. Sprite materials are shared across the
 * library by the exporter and cloned per particle here.
 *
 * `level` is a second library, the bundles the loaded level's own scripts
 * declare (`<level>/effects.glb`, `extract_effects.py --levels`). The engine
 * runs a level's scripts before the mod's and the first `create` of a name
 * wins (`extract_map.LevelFirst`), so a name the level declares answers from
 * there, and every other name from the mod's `_shared/effects.glb`.
 */
export class EffectLibrary {
  constructor(root) {
    this.root = root;
    this.level = null;
    this.bundles = new Map();
    root.updateWorldMatrix(true, true);
    for (const bundle of root.children) {
      const info = bundle.userData?.effectBundle;
      if (!info) continue;
      const emitters = [];
      const inverse = bundle.matrixWorld.clone().invert();
      bundle.traverse(node => {
        const spec = node.userData?.effectEmitter;
        if (!spec) return;
        // Local mod: an emitter left out of its bundle (DROPPED_EMITTERS).
        if (DROPPED_EMITTERS.has(String(spec.template ?? '').toLowerCase())) return;
        // EMT-5: a mesh particle's drag law needs its body's bounding
        // radius; compute it once, here, from the real geometry this node
        // already carries (see `meshBoundingRadius`) rather than per spawn.
        if (spec.particle?.kind === 'mesh' && spec.particle.radius == null) {
          spec.particle.radius = meshBoundingRadius(node);
        }
        // Local mod: a few particles' own words, overridden (PARTICLE_TUNES).
        const tune = PARTICLE_TUNES[String(spec.particle?.template ?? '').toLowerCase()];
        if (tune && !spec.particle.tuned) {
          Object.assign(spec.particle, structuredClone(tune), { tuned: true });
          // `dragRate` (1/s) is the drag a tune wants, turned into the word
          // the mesh drag law reads (`integrateParticle`: k = pi r^2 drag / m,
          // m 1) for this particle's own radius.
          const r = spec.particle.radius;
          if (tune.dragRate > 0 && r > 0) spec.particle.drag = ['n', tune.dragRate / (Math.PI * r * r), 0, 0];
        }
        const local = inverse.clone().multiply(node.matrixWorld);
        const position = new THREE.Vector3();
        const quaternion = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        local.decompose(position, quaternion, scale);
        const pace = BUNDLE_PACE[info.name.toLowerCase()];
        emitters.push({ spec, position, quaternion, node,
          pace: typeof pace === 'number' ? pace
            : (pace?.[String(spec.template ?? '').toLowerCase()] ?? pace?.default ?? 1) });
      });
      this.bundles.set(info.name.toLowerCase(), { name: info.name, node: bundle, emitters });
    }
    root.visible = false;
  }

  static async load(url, loader) {
    const gltf = await loader.loadAsync(url);
    return new EffectLibrary(gltf.scene);
  }

  /** Put a level's own bundles in front of these, or take them away (null). */
  setLevel(library) { this.level = library && library !== this ? library : null; }
  /** Local mod: bundles a grafted weapon brings from another pack
   *  (`_shared/effects-grafts.glb`, graft_shotgun.py), behind the mod's own. */
  setGrafts(library) { this.grafts = library && library !== this ? library : null; }
  has(name) {
    return !!name && (!!this.level?.has(name) || this.bundles.has(name.toLowerCase())
      || !!this.grafts?.bundles.has(name.toLowerCase()));
  }
  get(name) {
    if (!name) return undefined;
    return this.level?.get(name) ?? this.bundles.get(name.toLowerCase())
      ?? this.grafts?.bundles.get(name.toLowerCase());
  }
  /** Every bundle a play can find: the level's, then the mod's it does not
   *  shadow, then the grafts' neither does. */
  *all() {
    const level = this.level?.bundles ?? new Map();
    yield* level.values();
    for (const [key, bundle] of this.bundles) if (!level.has(key)) yield bundle;
    for (const [key, bundle] of this.grafts?.bundles ?? []) {
      if (!level.has(key) && !this.bundles.has(key)) yield bundle;
    }
  }
  get names() { return [...this.all()].map(b => b.name); }
}

/**
 * Live bundles and their particles.
 *
 * `scene` is the world the particles live in. They are parented to one
 * group under it, `root`, and a pooled particle stays there hidden between
 * lives: `scene.add` and `scene.remove` per particle (an `indexOf`, a
 * `splice` and two events each, 20-30 times a frame under a Thompson) was
 * the churn, and the group's matrix walk skips what is hidden so the pool
 * costs nothing while parked (features/mesh-viewer-performance, rule 4).
 * `camera` is what sprites face and what the emitters' `lodDistance` is
 * measured from.
 */
export class EffectPlayer {
  constructor({ scene, camera, library = null, gravity = GRAVITY,
                onMaterial = null, onMesh = null, onSound = null,
                onSoundStop = null, hasSound = null, onObject = null,
                waterLevel = null, firstPerson = false } = {}) {
    this.scene = scene;
    // The level's water plane, asked per spawn (`moveToWaterSurface`).
    this.waterLevel = waterLevel;
    this.camera = camera;
    // Called with `(bundleName, [x, y, z], { follow, token })` the instant a
    // bundle is played, before anything is looked up in the geometry
    // library. Before the library, deliberately: nine of the thirteen
    // bundles that bake no geometry at all are the `e_Collision_*` family,
    // which is sound and nothing else — a round hitting a man, a grenade
    // bouncing off concrete, metal debris landing, two hulls grinding.
    // Hanging the sound off a successful geometry lookup would silence
    // exactly those. `follow`, present for an `attach`ed play, is a callback
    // returning the attached object's current world point, so a looping
    // sound can track it. `token` identifies this specific play to
    // `onSoundStop`, called from the handle `play()` returns — what ties a
    // looping sound to the lifetime of the visual effect that started it.
    this.onSound = onSound;
    this.onSoundStop = onSoundStop;
    // `hasSound(name)`: whether `onSound` knows the name. `playSound` asks it
    // before it builds anything, since most rounds carry no flight loop.
    this.hasSound = hasSound;
    this.root = new THREE.Group();
    this.root.name = 'effects';
    // Local mod: drawn after the occlusion (map.html `drawLateFx`), so the
    // ground's shading behind a cloud does not show through it.
    this.root.userData.lateFx = true;
    // The group never moves, so it never forces its children, and only the
    // live particles are composed each frame — a hidden pooled mesh is not
    // even visited. (three r169 walks and recomposes every child otherwise;
    // map.html's freezeStatics has the arithmetic.)
    this.root.matrixAutoUpdate = false;
    this.root.updateMatrixWorld = function (force) {
      for (const child of this.children) {
        if (child.visible) child.updateMatrixWorld(force);
      }
    };
    scene.add(this.root);
    // Where particles are drawn. The first is the world; `#worldOf` adds one
    // for any other scene a bundle is played in (the first-person weapon's
    // near pass), so a casing thrown from the rifle in the player's hands is
    // a particle like any other and not a parked mesh (EMT-6, EMT-12).
    this.worlds = [{ scene, root: this.root, key: '', mask: null }];
    this.library = library;
    this.gravity = gravity;
    // The clock the effects run on, against the page's: 1 in play, a round
    // replay's playback rate while one is open (`GunFire.timeScale`), so an
    // explosion or a burning hull's smoke holds with a paused replay.
    this.timeScale = 1;
    this.onMaterial = onMaterial;
    // Called once per newly built mesh particle (decals, stone chips, debris)
    // before its materials are indexed, so the page can rebuild them under
    // its own lighting — the map page binds the engine's MODULATE2X combine
    // there, which is how a `lighting true` decal is lit in the game.
    this.onMesh = onMesh;
    // Called with `(object, spec)` for every object a spawn effect stands up
    // (ledger EMT-10: `isSpawnEffect`, a real object, not a particle), once it
    // is in the scene: the page lights it, hides its collision hulls and
    // starts its own armour tier. Desert Combat's ruined objectives arrive
    // this way.
    this.onObject = onObject;
    this.firstPerson = firstPerson;
    this.runs = [];
    this.particles = [];
    this.decals = [];
    // What spawn effects stood up. They are objects of the world, not of the
    // run that made them: the server destroys them (`removeObject`), or the
    // level goes (`clear()`).
    this.objects = [];
    this.objectRecord = null;
    this.spritePool = new Map();   // material uuid -> Mesh[]
    this.meshPool = new Map();     // template node uuid -> Mesh[]
    // Spent particle records and finished pooled runs, reused rather than
    // rebuilt: a vehicle MG plays two bundles and spawns three particles ten
    // times a second (features/muzzle-effects-parity).
    this.recordPool = [];
    this.runPool = [];
    this.plays = 0;
    this.spawned = 0;
    this.dropped = 0;
    // Particles and runs that threw and were dropped (`#fault`), and the
    // templates that did it, each reported once.
    this.faults = 0;
    this.faulted = new Set();
    this.rand = Math.random;
  }

  has(name) { return !!this.library?.has(name); }

  /**
   * A flying round's own sound script (ledger SND-19: an object's patches
   * start when it is created), following `object` until the handle's
   * `stop()`. `name` is the projectile's template: `BazookaProjectile` loops
   * its rocket motor, a tank shell its whistle. Null when nothing sounds.
   */
  playSound(name, object) {
    if (!this.onSound || !this.onSoundStop || !name || !object) return null;
    if (!this.hasSound?.(name)) return null;
    const at = new THREE.Vector3();
    const follow = () => {
      object.getWorldPosition(at);
      return [at.x, at.y, at.z];
    };
    object.updateWorldMatrix(true, false);
    const token = Symbol(name);
    try { this.onSound(name, follow(), { follow, token }); } catch (_) { return null; }
    return { stop: () => { try { this.onSoundStop(token); } catch (_) {} } };
  }

  /**
   * A bundle's own sound script, triggered where `object` stands by the
   * object that owns it: a gun's casing bundle, once a round (ledger SND-34;
   * `effect-audio.js` `play` has what `owner` buys). `owner` is any record
   * that lives as long as the bundle does; the play's scratch is kept on it,
   * so a held trigger allocates nothing here.
   */
  triggerSound(name, object, owner) {
    if (!this.onSound || !name || !object || !owner) return;
    if (this.hasSound && !this.hasSound(name)) return;
    const play = owner.soundPlay ??= {
      position: [0, 0, 0],
      options: { follow: null, token: null, owner },
    };
    object.updateWorldMatrix(true, false);
    object.getWorldPosition(_soundPos);
    play.position[0] = _soundPos.x;
    play.position[1] = _soundPos.y;
    play.position[2] = _soundPos.z;
    try { this.onSound(name, play.position, play.options); } catch (_) {}
  }

  /**
   * Start a bundle.
   *
   * `position`/`normal` stand it up on a surface the way the engine's
   * `playCollisionEffect` does. `attach` instead hangs it off an object —
   * `{ object, velocity }` — and the run follows that object's transform each
   * frame, its emitters inheriting `velocity()` when they `addEmitterSpeed`.
   * Returns a handle with `stop()`; a stopped run spawns nothing more and
   * ends when its particles have.
   */
  play(name, { position = null, normal = null, attach = null, speed = 0,
                view = null, silent = false, pooled = false, skip = null } = {}) {
    // Sound first, and independent of the geometry library: see `onSound`.
    // An `attach`ed bundle (a wreck's fire, in practice — vanilla's trail
    // bundles carry no script of their own) has no `position`, so it is given
    // one here from the object it rides on: the same world point the picture
    // stands up on below, read once now and — for a loop — again every frame
    // `follow()` is called, so the sound tracks a moving attachment instead
    // of freezing at the point it started.
    let soundPosition = position;
    let follow = null;
    // `silent` skips the sound half altogether, closures and all.
    if (attach?.object && !silent) {
      attach.object.updateWorldMatrix(true, false);
      attach.object.getWorldPosition(_soundPos);
      if (!soundPosition) soundPosition = [_soundPos.x, _soundPos.y, _soundPos.z];
      const object = attach.object;
      follow = () => {
        object.getWorldPosition(_soundPos);
        return [_soundPos.x, _soundPos.y, _soundPos.z];
      };
    }
    // A token per call, so the handle this returns can silence exactly the
    // voice its own play claimed — never another bundle's turn on the same
    // pooled script. Minted even for a bundle this call never geometry-plays
    // (the `e_Collision_*` family is sound and nothing else), which is why
    // this is threaded through both early returns below rather than only the
    // final one.
    const token = (this.onSound && soundPosition && !silent) ? Symbol(name) : null;
    if (token) {
      try { this.onSound(name, soundPosition, { follow, token }); } catch (_) {}
    }
    const stopSound = token == null ? noop : () => {
      if (this.onSoundStop) {
        try { this.onSoundStop(token); } catch (_) {}
      }
    };

    const bundle = this.library?.get(name);
    if (!bundle) return token != null ? { run: null, stop: stopSound } : null;
    // `pooled`: the caller keeps no handle (a gun's muzzle bundle, played
    // every shot and left to end on its own), so the run, its emitter slots
    // and their clocks go back to `runPool` when it ends and are reused. A
    // caller that may `stop()` later gets a fresh run, because a handle to a
    // recycled run would stop whatever play reused it.
    const run = (pooled && this.runPool.pop()) || {
      origin: new THREE.Vector3(),
      quaternion: new THREE.Quaternion(),
      emitters: [],
      slots: [],
      velocity: [0, 0, 0],
    };
    run.name = bundle.name;
    run.attach = attach;
    run.speed = speed;
    run.emitters.length = 0;
    run.alive = true;
    run.stopped = false;
    run.age = 0;
    run.pooled = pooled;
    run.world = this.#worldOf(attach?.object);
    if (attach?.object) {
      attach.object.getWorldPosition(run.origin);
      attach.object.getWorldQuaternion(run.quaternion);
    } else {
      if (!position) return token != null ? { run: null, stop: stopSound } : null;
      run.origin.set(position[0], position[1], position[2]);
      const basis = basisFromNormal(normal || [0, 1, 0]) || basisFromNormal([0, 1, 0]);
      frameQuaternion(basis, run.quaternion);
    }
    const distance = this.camera ? this.camera.getWorldPosition(_camPos).distanceTo(run.origin) : 0;
    // `view` pins the observer for this one play: a gun's muzzle bundle is
    // seen from the seat only by the man in it (round-launch.js
    // `flashView`), whatever the page's own camera is doing.
    const seen = view ?? (this.firstPerson ? 'first' : 'third');
    for (const emitter of bundle.emitters) {
      const spec = emitter.spec;
      // Local mod: an emitter the caller draws its own way (`skip`, a RegExp
      // on the emitter's template: smoke-ribbon.js takes a rocket's smoke).
      if (skip && skip.test(spec?.template ?? emitter.node?.name ?? '')) continue;
      // A spawn effect is the server's (EMT-10): lnxded's `Emitter::handleUpdate`
      // runs only those and asks for no camera, and the object it makes goes
      // to every client. Where this one looks from cannot stop it, so neither
      // the view nor `lodDistance` (375 m on Desert Combat's ruins) does.
      const spawns = spec.particle?.kind === 'object';
      if (!spawns && spec.view && spec.view !== seen) continue;
      // Local mod (features/sw-jet-exhaust): a bundle hung on an object
      // keeps its far looping emitters and holds them while out of range
      // (`advance`); a far one-shot is dropped as before, not fired late.
      // Asked once at the start, a damage tier on a hull parked more than
      // `lodDistance` from the player's spawn never ran at all: Peenemunde's
      // Natters, AW52 and Goblins stand 650-720 m from the Allied base, and
      // their exhaust (`lodDistance 500`) was never seen even flown.
      if (!spawns && spec.lodDistance && distance > spec.lodDistance && !(attach?.object && spec.looping)) continue;
      if (spec.startProbability != null && this.rand() > spec.startProbability) continue;
      if (pooled) {
        let slot = run.slots[run.emitters.length];
        if (!slot) {
          slot = { template: null, spec: null, clock: null };
          run.slots.push(slot);
        }
        slot.template = emitter;
        slot.spec = spec;
        if (slot.clock) slot.clock.reset(spec, this.rand);
        else slot.clock = new EmitterClock(spec, this.rand);
        run.emitters.push(slot);
        continue;
      }
      run.emitters.push({
        template: emitter,
        spec,
        clock: new EmitterClock(spec, this.rand),
      });
    }
    if (!run.emitters.length) {
      if (pooled) this.runPool.push(run);
      return token != null ? { run: null, stop: stopSound } : null;
    }
    this.runs.push(run);
    this.plays++;
    if (pooled) return null;
    return {
      run,
      stop: () => {
        run.stopped = true;
        for (const e of run.emitters) e.clock.stopped = true;
        stopSound();
      },
    };
  }

  /** Whether a bundle hung on `object` can be played as particles: it is in
   *  a scene, this player's or any other being drawn. */
  hosts(object) {
    return !!sceneOf(object);
  }

  /**
   * The world `object`'s particles are drawn in: the scene it hangs in.
   *
   * A particle is an object of the world, and it leaves its emitter the
   * moment it is born, so it is parented to a group at the scene's root and
   * moves in world coordinates. The player's own scene is the first world;
   * any other scene gets one the first time a bundle is played in it, with
   * the layers of the object that played it, because a pass that draws a
   * scene of its own (`arms-rig.js`'s near pass) sees only its own layer. An
   * object in no scene, and a play with no object, use the first. Which
   * particles of a run are drawn there is `#acquire`'s rule.
   */
  #worldOf(object) {
    const scene = object ? sceneOf(object) : null;
    if (!scene || scene === this.scene) return this.worlds[0];
    for (const world of this.worlds) if (world.scene === scene) return world;
    const root = new THREE.Group();
    root.name = 'effects';
    root.matrixAutoUpdate = false;
    const world = { scene, root, key: `@${this.worlds.length}`, mask: object.layers.mask,
                    view: new THREE.Matrix4() };
    // A scene of its own is one the camera carries: the first-person rig
    // hangs off the camera's matrix as it stands when the pass is drawn, and
    // the page moves the camera between the simulation and the draw (the
    // weapon's shake is put on the drawn view alone, a followed replay places
    // the camera last). The particles were placed against the camera of
    // `advance`, so the group carries them across that same move: the flash
    // stays on the muzzle the pass draws, and a casing starts at its port.
    const camera = this.camera;
    root.updateMatrixWorld = function () {
      if (camera) {
        camera.updateWorldMatrix(true, false);
        this.matrixWorld.multiplyMatrices(camera.matrixWorld, world.view);
      }
      for (const child of this.children) {
        if (child.visible) child.updateMatrixWorld(true);
      }
    };
    this.#sight(world);
    scene.add(root);
    this.worlds.push(world);
    return world;
  }

  /** Note where the camera stands for `world`, as `advance` leaves it. */
  #sight(world) {
    if (!this.camera) return;
    this.camera.updateWorldMatrix(true, false);
    world.view.copy(this.camera.matrixWorld).invert();
  }

  /** Take one object a spawn effect stood up out of the world: the server
   *  destroyed it (HP-19, HP-20). */
  removeObject(object) {
    const at = this.objects.indexOf(object);
    if (at < 0) return false;
    this.objects.splice(at, 1);
    object.removeFromParent();
    return true;
  }

  /** Put every run and particle away. Call on a level change. */
  clear() {
    for (const p of this.particles) this.#recycle(p);
    this.particles.length = 0;
    this.decals.length = 0;
    for (const run of this.runs) if (run.pooled) this.#retire(run);
    this.runs.length = 0;
    for (const object of this.objects) object.removeFromParent();
    this.objects.length = 0;
  }

  /**
   * Drop every pooled mesh, materials and all. For a level change: the map
   * page rebuilds a mesh particle's materials under each level's lighting
   * (`onMesh`), so a pool warmed for one level would light the next level's
   * decals with the wrong sun. Geometries and textures are the library's
   * and stay.
   */
  flush() {
    this.clear();
    for (const pool of [...this.spritePool.values(), ...this.meshPool.values()]) {
      for (const mesh of pool) {
        mesh.removeFromParent();
        for (const m of mesh.userData.materials ?? [mesh.material]) m.dispose();
      }
    }
    this.spritePool.clear();
    this.meshPool.clear();
  }

  /**
   * One pooled mesh for every pool the library's emitters draw from (a
   * sprite's source material, a mesh particle's template), built and parked,
   * so every material a burst can need exists before the first shot. The
   * page then compiles and uploads them while the level is still loading: a
   * program linked in the middle of a burst is a stall of unknown
   * length — three's first-use shader check blocks the frame on the link,
   * and on an Iris Xe under system GL the perf harness watched one block for
   * 8 s and take the WebGL context with it (features/mesh-viewer-performance,
   * rule 6). Returns the materials.
   *
   * Each mesh is built from what a spawn hands `#acquire`: the emitter's
   * `particle` block (`spawnParticle`), which is where the kind, the blend
   * and the fade live — the emitter spec around it carries none of the
   * three. Warmed from the emitter spec, every sprite went down the mesh path
   * into a pool no sprite spawn draws from, and every decal was built opaque:
   * no fade, no polygon offset, and a decal alive while that mesh was out of
   * the pool missed it, built the real transparent material and linked that
   * program mid-burst.
   */
  warm() {
    const materials = new Set();
    if (!this.library) return materials;
    for (const bundle of this.library.all()) {
      for (const template of bundle.emitters) {
        const spec = template.spec;
        // A spawn effect's object is a model, not a pooled particle.
        if (spec.particle?.kind === 'object') continue;
        // The bundle-level `spec` is the *emitter's* own object; `kind`,
        // `numAnimationFrames`, `alphaOverTime` and every other per-particle
        // field live one level down, under `.particle`
        // (`bf42/effects.py`'s `emitter_spec`/`particle_spec`). Building the
        // probe from `spec` itself — `kind: spec.kind`, always `undefined` —
        // used to make every template look like a mesh here regardless of
        // what it really was: a sprite's material never took the sprite
        // branch below, so it was never pooled or compiled as one
        // (build-f4.md's finding — every sprite effect still paid a
        // mid-burst compile, the exact stall rule 6 exists to prevent), and
        // a *mesh* particle that fades (`p.spec.alphaOverTime`, a decal)
        // built its one-time transparent/depthWrite/polygonOffset material
        // setup from the same wrong, always-`undefined` field — so the
        // pooled mesh every real decal then reused for its whole life was
        // never fading, either. Both are the one bug: build the probe from
        // the particle spec, exactly the shape `spawnParticle` returns.
        const particle = spec.particle;
        if (!particle) continue;
        const mesh = this.#acquire({ template, spec }, { kind: particle.kind, spec: particle });
        if (!mesh) continue;
        mesh.visible = false;
        const pool = particle.kind === 'sprite' ? this.spritePool : this.meshPool;
        pool.get(mesh.userData.poolKey)?.push(mesh);
        for (const m of mesh.userData.materials ?? [mesh.material]) materials.add(m);
      }
    }
    return materials;
  }

  stats() {
    return {
      runs: this.runs.length,
      particles: this.particles.length,
      decals: this.decals.length,
      plays: this.plays,
      spawned: this.spawned,
      dropped: this.dropped,
      faults: this.faults,
      bundles: this.library?.bundles.size ?? 0,
      levelBundles: this.library?.level?.bundles.size ?? 0,
      objects: this.objects.length,
    };
  }

  /** A particle or a run threw: it is dropped, and the frame goes on.
   *  An effect is a nicety; one bad template (ledger EMT-9's empty ramp point
   *  was the first) must not take the rest of the page's frame with it. */
  #fault(name, error) {
    this.faults++;
    const key = name ?? 'unnamed';
    if (this.faulted.has(key)) return;
    this.faulted.add(key);
    console.warn(`effects: dropped ${key}: ${error?.message ?? error}`);
  }

  advance(dt) {
    dt *= this.timeScale ?? 1;
    let active = false;
    for (let i = this.runs.length - 1; i >= 0; i--) {
      const run = this.runs[i];
      run.age += dt;
      let velocity = null;
      if (run.attach?.object) {
        const obj = run.attach.object;
        obj.updateWorldMatrix(true, false);
        (run.previous ??= new THREE.Vector3()).copy(run.origin);
        obj.getWorldPosition(run.origin);
        obj.getWorldQuaternion(run.quaternion);
        const v = run.attach.velocity?.();
        if (v) {
          velocity = run.velocity ??= [0, 0, 0];
          velocity[0] = v.x; velocity[1] = v.y; velocity[2] = v.z;
        } else if (dt > 0) {
          // No velocity handed in: the object's own motion since last frame.
          // A vehicle's damage tier rides an anchor on the hull, and every
          // plane's fire and smoke emitters declare `addEmitterSpeed`. Left
          // at rest they were strewn 80 m behind a Zero at 100 m/s (0.8 s
          // particle life) instead of licking round its cowling. A jump
          // faster than any vehicle flies is a respawn or a teleport, not
          // motion. Written into the run's own array: a pooled muzzle run
          // allocates nothing per frame.
          //
          // Local mod: over the time since the anchor last MOVED, not one
          // frame. A hull placed on the world's 30 Hz steps sits still for
          // the frames between and then jumps a whole step in one: divided
          // by one frame that read as several times the plane's speed (and
          // the frames between as zero), so the flames born on a jump shot
          // out ahead of the nose (the owner, 2026-11-18: "when a plane is
          // on fire, the flames go forwards, not backwards"). A still frame
          // keeps the last velocity; a smoothly moving anchor reads as before.
          run.stillFor = (run.stillFor ?? 0) + dt;
          const moved = run.origin.x !== run.previous.x || run.origin.y !== run.previous.y
            || run.origin.z !== run.previous.z;
          if (moved) {
            const span = run.stillFor;
            run.stillFor = 0;
            const dx = (run.origin.x - run.previous.x) / span;
            const dy = (run.origin.y - run.previous.y) / span;
            const dz = (run.origin.z - run.previous.z) / span;
            if (Math.hypot(dx, dy, dz) < ATTACH_MAX_DERIVED_SPEED) {
              velocity = run.velocity ??= [0, 0, 0];
              velocity[0] = dx; velocity[1] = dy; velocity[2] = dz;
            }
          } else if (run.stillFor < 0.25) {
            // Between two steps: the motion the last one measured.
            velocity = run.velocity ?? null;
          } else if (run.velocity) {
            // Really at rest.
            velocity = run.velocity;
            velocity[0] = velocity[1] = velocity[2] = 0;
          }
        }
        run.speed = velocity ? Math.hypot(velocity[0], velocity[1], velocity[2]) : 0;
      }
      let running = false;
      // An attached run's looping emitters past their `lodDistance` wait, alive.
      const far = run.attach?.object && this.camera
        ? this.camera.getWorldPosition(_camPos).distanceTo(run.origin) : 0;
      // Local mod (features/sw-jet-exhaust): `attach.active`, when given, says
      // whether the run burns now; while it says no its looping emitters wait
      // too, and what they already put out burns down on its own life. A jet's
      // exhaust is its engine's, and the engine runs while a pilot sits in it.
      const idle = run.attach?.active ? !run.attach.active() : false;
      try {
        for (const emitter of run.emitters) {
          const lod = emitter.spec.lodDistance;
          if ((idle || (lod && far > lod)) && emitter.spec.looping && emitter.spec.particle?.kind !== 'object') {
            if (!emitter.clock.done && !emitter.clock.stopped) running = true;
            continue;
          }
          const count = emitter.clock.step(dt * (emitter.template.pace ?? 1), run.speed);
          if (!emitter.clock.done && !emitter.clock.stopped) running = true;
          for (let n = 0; n < count; n++) this.#spawn(run, emitter, velocity);
        }
      } catch (error) {
        this.#fault(run.name, error);
        running = false;
      }
      if (!running) {
        this.runs.splice(i, 1);
        if (run.pooled) this.#retire(run);
      } else {
        active = true;
      }
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      let alive = false;
      try {
        if (p.anchor) this.#follow(p);
        alive = integrateParticle(p, dt * (p.pace ?? 1), this.gravity);
        if (alive) this.#draw(p);
      } catch (error) {
        this.#fault(p.spec?.template, error);
        alive = false;
      }
      if (!alive) {
        this.#recycle(p);
        this.particles.splice(i, 1);
        continue;
      }
      active = true;
    }
    for (let i = 1; i < this.worlds.length; i++) this.#sight(this.worlds[i]);
    return active;
  }

  #spawn(run, emitter, emitterVelocity) {
    if (emitter.spec.particle?.kind === 'object') {
      this.#spawnObject(run, emitter, emitterVelocity);
      return;
    }
    if (this.particles.length >= MAX_PARTICLES) { this.dropped++; return; }
    // The emitter's own frame: the bundle's, then its authored placement.
    _q.copy(run.quaternion).multiply(emitter.template.quaternion);
    _pos.copy(emitter.template.position).applyQuaternion(run.quaternion).add(run.origin);
    const basis = quaternionFrame(_q, _frame);
    _origin[0] = _pos.x; _origin[1] = _pos.y; _origin[2] = _pos.z;
    const p = spawnParticleInto(this.recordPool.pop() ?? newParticleRecord(),
                                emitter.spec, basis, _origin, emitterVelocity, this.rand);
    // `moveToWaterSurface 1` (EmitterTemplate +0x4dd): the particle starts
    // on the water plane. `Em_RichoWaterImpact`'s ring is placed 1 m under
    // its hit (`relativePositionInUp -1`) and the flag lifts it back; left
    // under, it showed through the water a metre nearer than the splash.
    if (emitter.spec.moveToWaterSurface) {
      const water = this.waterLevel?.();
      if (Number.isFinite(water)) p.position[1] = water;
    }
    p.tumbleRates = null;
    p.mesh = this.#acquire(emitter, p, run.world);
    if (!p.mesh) { this.dropped++; this.recordPool.push(p); return; }
    p.emitter = emitter;
    p.decal = p.kind === 'mesh' && !p.spec.debris && p.ttl >= 5 && !!p.spec.alphaOverTime;
    if (p.decal) {
      // The engine's decal ring: past the lid, the oldest hole goes first.
      while (this.decals.length >= MAX_DECALS) {
        const old = this.decals.shift();
        old.age = old.ttl;   // dies on its next integrate
      }
      this.decals.push(p);
    }
    if (p.kind === 'mesh') {
      frameQuaternion(p.frame, p.mesh.quaternion);
      // The rest orientation the tumble turns about, kept on the pooled mesh
      // rather than allocated per spawn.
      const base = p.mesh.userData.baseQuaternion ??= new THREE.Quaternion();
      p.baseQuaternion = base.copy(p.mesh.quaternion);
      p.tumble = 0;
    }
    // `addChild 1` on the emitter: the particle is hung on the object that
    // plays the bundle rather than left in the world. Every muzzle-flash mesh
    // and most of the tank flares declare it (features/muzzle-effects-parity),
    // and it is why a halftrack's flash stays on the barrel at 15 m/s instead
    // of being left a metre behind by its own 0.07 s of life. The anchor is
    // kept on the pooled mesh, like the tumble's base, so a spawn allocates
    // nothing for it.
    p.anchor = null;
    if (emitter.spec.addChild && run.attach?.object) {
      const ud = p.mesh.userData;
      p.anchor = run.attach.object;
      (ud.anchorPos ??= new THREE.Vector3()).copy(run.origin);
      (ud.anchorQuat ??= new THREE.Quaternion()).copy(run.quaternion);
    }
    p.pace = emitter.template.pace ?? 1;
    this.particles.push(p);
    this.spawned++;
    this.#draw(p);
  }

  /**
   * A spawn effect's one "particle": its template as an object of the world
   * (ledger EMT-10). `Emitter::handleUpdate` (lnxded 0x081e3200) hands the
   * template, the spawn point and `getRotation` of the spawn matrix to
   * `GameServer::spawnObject` (0x08132440), which creates it on every
   * client. So the object stands where a particle of this emitter would have
   * been born, in the same rolled frame (`spawnParticleInto`: EMT-3, EMT-4),
   * and takes no speed — the call has no velocity to give it. The bake hangs
   * the object's tree under the emitter node; each spawn is a clone of it,
   * sharing its geometry and materials, and it stays until the server
   * destroys it (`removeObject`: its time to live after death, the round's
   * end; HP-19, HP-20, EMT-11) or the level goes (`clear()`).
   */
  #spawnObject(run, emitter, emitterVelocity) {
    const source = emitter.template.node.children[0];
    if (!source) { this.dropped++; return; }
    _q.copy(run.quaternion).multiply(emitter.template.quaternion);
    _pos.copy(emitter.template.position).applyQuaternion(run.quaternion).add(run.origin);
    const basis = quaternionFrame(_q, _frame);
    _origin[0] = _pos.x; _origin[1] = _pos.y; _origin[2] = _pos.z;
    const at = spawnParticleInto(this.objectRecord ??= newParticleRecord(),
                                 emitter.spec, basis, _origin, emitterVelocity, this.rand);
    const object = source.clone(true);
    object.visible = true;
    object.position.set(at.position[0], at.position[1], at.position[2]);
    frameQuaternion(at.frame, object.quaternion);
    object.userData = { ...object.userData, spawnedBy: run.name };
    this.scene.add(object);
    object.updateMatrixWorld(true);
    this.objects.push(object);
    this.spawned++;
    try {
      this.onObject?.(object, emitter.spec);
    } catch (error) {
      this.#fault(emitter.spec.particle.template, error);
    }
  }

  /**
   * A pooled mesh for `p`, built on a miss, parented in `world` and on its
   * layers. A pool belongs to one world: its key carries the world's.
   *
   * Only a MESH particle follows its emitter into another world. The game
   * draws a first-person weapon's parts with a field of view of their own,
   * and an emitter under one hands that angle to the mesh of each particle
   * it spawns (EMT-12), so the casing is drawn in the same pass as the rifle
   * it left. A sprite has no such angle to take (only a StandardMesh and an
   * AnimatedMesh implement it): it is drawn with the world, where it stands.
   */
  #acquire(emitter, p, world = this.worlds[0]) {
    const template = emitter.template.node;
    if (p.kind === 'sprite') {
      world = this.worlds[0];
      const source = template.isMesh ? template : template.children.find(c => c.isMesh);
      if (!source) return null;
      // A flipbook (SPR-6) needs its own UV rect per live instance, so it
      // gets its own pool and its own cloned geometry; every other sprite
      // keeps sharing the template's, exactly as before. Keyed apart from a
      // plain sprite on the same texture so a pool never mixes shared and
      // private geometry even if two templates happen to name one texture.
      const animated = p.spec.numAnimationFrames > 1;
      // The blend pair is part of the key: the exporter shares one material
      // per texture, and a pooled mesh keeps the blend it was built with.
      // `e_muzs1_I` is a rocket's smoke at SrcAlpha/InvSrcAlpha and a burning
      // plane's at One/InvSrcAlpha, and a puff that took the plane's mesh
      // drew its whole quad: a trail of squares.
      const key = `${source.material.uuid}:${p.spec.srcBlendMode ?? ''}:${p.spec.destBlendMode ?? ''}`
        + `:${p.spec.blend ?? ''}${animated ? ':anim' : ''}${world.key}`;
      let pool = this.spritePool.get(key);
      if (!pool) { pool = []; this.spritePool.set(key, pool); }
      let mesh = pool.pop();
      if (!mesh) {
        const material = source.material.clone();
        // Local mod: the template's own colour, for a particle with no colour
        // curve. The pool is keyed by the shared material, not the template,
        // so a mesh another template's ramp left black (`e_FlakBig`'s flash
        // ends at 0, 0, 0 on `e_MuzzAssult_o`) was handed to a gun's
        // `em_1P_MuzzHeavy`, which sets no colour, and every mounted MG's
        // flash drew black: additive, so not at all (the owner's report).
        material.userData.baseColor = material.color.clone();
        material.transparent = true;
        material.depthWrite = false;
        material.side = THREE.DoubleSide;
        material.forceSinglePass = true;
        // SPR-5 (verify-r8.md, corrected): srcBlendMode/destBlendMode are
        // the engine's own D3DBLEND ordinals (R8-1/R8-2 — an unset word
        // falls back to `geom::ParticleSystemTemplate`'s ctor default,
        // R8-8, which `bf42/effects.py` already applies before this ever
        // sees the spec), not just the `add`/`alpha` binary
        // `bake_effect_library` (bf42/assemble.py, not this track's file)
        // still keys its own baked material setup on. CustomBlending with
        // the matching WebGL factors reproduces every pair the data
        // actually uses — including a template that pairs a non-default
        // srcBlendMode with `destBlendMode BMOne`, which the boolean this
        // replaces could not tell apart from ordinary additive.
        const src = D3D_BLEND_FACTOR[p.spec.srcBlendMode];
        const dest = D3D_BLEND_FACTOR[p.spec.destBlendMode];
        if (src && dest) {
          material.blending = THREE.CustomBlending;
          material.blendSrc = src;
          material.blendDst = dest;
          material.blendEquation = THREE.AddEquation;
          // Local mod (2026-11-30): dust is laid over the frame, not added to
          // it. A round into a sandbag (`e_richoSandbag`) throws two dozen
          // `e_muzs1_I` puffs whose data adds them (`_WSmoke` SrcAlpha/One,
          // `_smoke` SrcAlpha/DestAlpha, and the frame's alpha is 1), and lit
          // or not, a burst's puffs summed to a white ball on Berlin (the
          // owner, 2026-11-30: "the super light sandbag hit effect, looks like
          // a glow"). As a haze they thicken where they stack instead.
          // `?dustadd=1` keeps the data's blend.
          if (DUST_SPRITE.test(String(p.spec.texture ?? source.material.map?.name ?? ''))
              && (dest === THREE.OneFactor || dest === THREE.DstAlphaFactor) && !DUST_ADDITIVE) {
            material.blendDst = THREE.OneMinusSrcAlphaFactor;
          }
          // Local mod: a sprite that adds its colour unweighted (src ONE)
          // must not be fogged toward the fog's colour, or its black, clear
          // corners turn grey and its whole quad shows (the owner's play
          // test: a burning halftrack's smoke in squares, under the post
          // chain's height fog). combat-light.js fogs it by its blend.
          if (src === THREE.OneFactor) {
            material.defines = { ...(material.defines ?? {}), BF_FOG_ONE: dest === THREE.OneFactor ? 1 : 2 };
            material.needsUpdate = true;
          }
          // Local mod (gfx-lab.js): a sprite added onto the frame (dest ONE,
          // whatever its source factor: a muzzle flash, a flame) is light,
          // not a lit surface, so the lighting test leaves it whole. Only the
          // src ONE ones had a mark (BF_FOG_ONE), and a flash blended
          // src-alpha onto ONE was shaded like a wall: dark at moonlight
          // (the owner: "the muzzle flare also look a bit dark").
          // Local mod (2026-11-29): a puff of dust or smoke the data blends
          // additively is still dust, not light: it takes the scene's light
          // and shade like the world round it (`DUST_SPRITE`). As light, the
          // sand a round throws off a sandbag (`e_richoSandbag`'s
          // `e_muzs1_I`, SrcAlpha/One) glowed white on a dim level (the
          // owner: "the sand from the sandbags are lighting up or are
          // ignoring lighting rules of the map? Sometimes it's very bright!").
          const dust = DUST_SPRITE.test(String(p.spec.texture ?? source.material.map?.name ?? ''));
          if (dest === THREE.OneFactor && !dust) {
            material.defines = { ...(material.defines ?? {}), BF_GFX_EMIT: 1 };
            material.needsUpdate = true;
          }
        } else if (p.spec.blend === 'add' || material.userData?.additive) {
          // Fallback for a spec built without the ordinals (a hand-written
          // test spec, or one baked before this change) — the coarse label
          // is still exactly right for the common additive case.
          material.blending = THREE.AdditiveBlending;
          material.defines = { ...(material.defines ?? {}), BF_GFX_EMIT: 1 };
          material.needsUpdate = true;
        }
        this.onMaterial?.(material);
        const geometry = animated ? source.geometry.clone() : source.geometry;
        mesh = new THREE.Mesh(geometry, material);
        // Local mod: light (a sprite added onto the frame, dest ONE: a flame
        // flipbook, a flash) draws after the alpha-blended smoke and dust of
        // the same and every other effect. By distance alone, a blast's 10 to
        // 30 m smoke quad sorted over its 6 m fireball and buried the flames
        // in a pale ball (the owner: "just a big white/yellow blurry orb");
        // fire seen through its own smoke glows over it.
        if (material.blending === THREE.AdditiveBlending
            || (material.blending === THREE.CustomBlending && material.blendDst === THREE.OneFactor)) {
          mesh.renderOrder = EFFECT_LIGHT_ORDER;
        }
        mesh.userData.poolKey = key;
        mesh.frustumCulled = EFFECT_CULL.on;
        if (world.mask != null) mesh.layers.mask = world.mask;
        world.root.add(mesh);
      }
      mesh.visible = true;
      return mesh;
    }
    const key = `${template.uuid}${world.key}`;
    let pool = this.meshPool.get(key);
    if (!pool) { pool = []; this.meshPool.set(key, pool); }
    let mesh = pool.pop();
    if (!mesh) {
      mesh = template.clone();
      const fades = !!p.spec.alphaOverTime;
      // A particle owns its materials — opacity is per particle — but the
      // clone shares the template's. The page's lighting pass may replace
      // them wholesale (the map page rebuilds every lit material under its
      // own combine), so it runs first, and only a material it left shared
      // with the template is cloned; cloning ahead of it built a material
      // per part per pool miss that was thrown away unrendered.
      const shared = new Set();
      template.traverse(part => {
        if (part.isMesh) for (const m of [part.material].flat()) shared.add(m);
      });
      mesh.traverse(part => { if (part.isMesh) part.frustumCulled = EFFECT_CULL.on; });
      this.onMesh?.(mesh);
      mesh.userData.poolKey = key;
      mesh.userData.materials = [];
      mesh.traverse(part => {
        if (!part.isMesh) return;
        const own = [part.material].flat().map(m => (shared.has(m) ? m.clone() : m));
        part.material = own.length === 1 ? own[0] : own;
        for (const c of own) {
          if (fades) {
            // `IStandardMesh::setAlpha` on the engine's side; here the
            // material's opacity, under the decal's own alphaTest 0.5. Lifted
            // 1 mm by the data, which a 30 m depth buffer cannot resolve, so
            // the offset does the lift's job on the GPU.
            c.transparent = true;
            c.depthWrite = false;
            c.polygonOffset = true;
            c.polygonOffsetFactor = -2;
            c.polygonOffsetUnits = -2;
          }
          if (c.userData?.additive) {
            c.blending = THREE.AdditiveBlending;
            c.transparent = true;
            c.depthWrite = false;
            // Unlit flash meshes still pass through the global fog chunks.
            // Like additive sprites, their emitted light must bypass the sun
            // shadow lookup; otherwise turning away from the sun speckles it.
            c.defines = { ...c.defines, BF_GFX_EMIT: 1 };
            c.needsUpdate = true;
            // The `.rs` alpha test the engine applies on top of the additive
            // blend: `MuzzHeavy_m1` is `blendDest one` AND `alphaTestRef
            // 0.7`, so only the flame's hard core is drawn, not the soft
            // halo around it. `extract_effects.py` carries it for this
            // library only (`Assembler.additive_alpha_test`).
            if (c.userData.alphaTest > 0) c.alphaTest = c.userData.alphaTest;
          }
          this.onMaterial?.(c);
          mesh.userData.materials.push(c);
        }
      });
      if (world.mask != null) mesh.traverse(part => { part.layers.mask = world.mask; });
      world.root.add(mesh);
    }
    mesh.visible = true;
    return mesh;
  }

  /**
   * Carry a child particle (`addChild`) with its anchor: whatever the anchor
   * moved and turned since the last frame, the particle's position, velocity
   * and (for a mesh) orientation move and turn with it. Its own motion stays
   * the ordinary world-space integration on top.
   */
  #follow(p) {
    const obj = p.anchor;
    const ud = p.mesh.userData;
    obj.updateWorldMatrix(true, false);
    obj.matrixWorld.decompose(_anchorPos, _anchorQuat, _anchorScale);
    _turn.copy(ud.anchorQuat).invert().premultiply(_anchorQuat);
    const pos = p.position;
    _carry.set(pos[0], pos[1], pos[2]).sub(ud.anchorPos)
      .applyQuaternion(_turn).add(_anchorPos);
    pos[0] = _carry.x; pos[1] = _carry.y; pos[2] = _carry.z;
    const v = p.velocity;
    _carry.set(v[0], v[1], v[2]).applyQuaternion(_turn);
    v[0] = _carry.x; v[1] = _carry.y; v[2] = _carry.z;
    if (p.kind === 'mesh') {
      p.baseQuaternion.premultiply(_turn);
      p.mesh.quaternion.premultiply(_turn);
    }
    ud.anchorPos.copy(_anchorPos);
    ud.anchorQuat.copy(_anchorQuat);
  }

  #recycle(p) {
    const mesh = p.mesh;
    if (!mesh) return;
    mesh.visible = false;   // parked in `root`, out of the walk and the draw
    const pool = p.kind === 'sprite' ? this.spritePool : this.meshPool;
    pool.get(mesh.userData.poolKey)?.push(mesh);
    if (p.decal) {
      const at = this.decals.indexOf(p);
      if (at >= 0) this.decals.splice(at, 1);
    }
    p.mesh = null;
    p.anchor = null;
    p.emitter = null;
    this.recordPool.push(p);
  }

  /** A pooled run is over: its slots let go of what they pointed at and it
   *  waits in `runPool` for the next pooled play. */
  #retire(run) {
    run.attach = null;
    run.emitters.length = 0;
    // A reused run measures its next anchor afresh (`advance`).
    run.stillFor = 0;
    if (run.velocity) run.velocity[0] = run.velocity[1] = run.velocity[2] = 0;
    this.runPool.push(run);
  }

  #draw(p) {
    // `look`, its `scale` and its `color` are `effects-core`'s module scratch
    // and are valid only until the next `evalParticleInto` — the same contract
    // `hud.js`'s `SEAT_DOT_AT` carries. Everything below reads them inside this
    // call and keeps none of them; `evalParticle` is still there for a caller
    // that wants its own object.
    const look = evalParticleInto(p);
    const mesh = p.mesh;
    mesh.position.set(p.position[0], p.position[1], p.position[2]);
    // A sprite's `size` is a HALF-extent: the client's quad builder
    // (`FUN_0062d300`, fed by the update at 0x0060a860 that writes
    // `size x sizeOverTime` and its xy-ratio product to particle +0x68/+0x64)
    // puts the four corners at +-w, +-h around the centre. The baked quad is
    // a unit square (+-0.5), so it is scaled by twice that. At 1x every smoke,
    // fire and dust sprite drew at a quarter of its area: a burning plane's
    // trail read as a dotted line of small grey puffs.
    const span = p.kind === 'sprite' ? SPRITE_QUAD_SPAN : 1;
    mesh.scale.set(Math.max(look.scale[0] * span, 1e-4), Math.max(look.scale[1] * span, 1e-4),
                   Math.max(look.scale[2], 1e-4));
    if (p.kind === 'sprite') {
      mesh.quaternion.copy(this.camera.quaternion);
      if (look.rotation) {
        _spin.setFromAxisAngle(_axis.set(0, 0, 1), look.rotation * DEG);
        mesh.quaternion.multiply(_spin);
      }
      const material = mesh.material;
      // `colorRGBAOverTime` is the vertex colour D3D modulated the texture by
      // in gamma space (client `draw` 0x0060a0e0 packs it straight into the
      // quad's diffuse). three.js reads a bare `setRGB` as LINEAR and encodes
      // it on output, which lifted every mid-tone: a plane's smoke ramp of
      // 145/255 drew at 0.78 grey instead of 0.57, and its 24/255 tail was a
      // light haze instead of black.
      if (look.color) {
        material.color.setRGB(look.color[0], look.color[1], look.color[2], THREE.SRGBColorSpace);
      } else if (material.userData.baseColor) {
        material.color.copy(material.userData.baseColor);
      }
      material.opacity = look.opacity;
      if (p.spec.numAnimationFrames > 1) {
        // The spec is the shared template's `particle` object (one per
        // emitter, not per particle), so caching the grid there costs
        // nothing extra on the frames this doesn't change.
        const grid = p.spec._atlasGrid ??= atlasGrid(p.spec.numAnimationFrames);
        const idx = frameIndex(p);
        writeAtlasUv(mesh.geometry, idx % grid.columns, Math.floor(idx / grid.columns), grid.cell);
      }
    } else {
      const rot = p.emitter.spec.rotationalSpeed;
      if (rot && (rot.dof || rot.up || rot.right)) {
        // Tumbling debris: `rotationalSpeedIn*` are degrees per second about
        // the particle's own frame axes, sampled once at spawn.
        if (!p.tumbleRates) {
          p.tumbleRates = [
            rot.right ? sampleCrdLocal(rot.right, this.rand) : 0,
            rot.up ? sampleCrdLocal(rot.up, this.rand) : 0,
            rot.dof ? sampleCrdLocal(rot.dof, this.rand) : 0,
          ];
        }
        const [rx, ry, rz] = p.tumbleRates;
        mesh.quaternion.copy(p.baseQuaternion);
        if (rx) mesh.quaternion.multiply(_spin.setFromAxisAngle(_axis.set(1, 0, 0), rx * p.age * DEG));
        if (ry) mesh.quaternion.multiply(_spin.setFromAxisAngle(_axis.set(0, 1, 0), ry * p.age * DEG));
        if (rz) mesh.quaternion.multiply(_spin.setFromAxisAngle(_axis.set(0, 0, 1), rz * p.age * DEG));
      }
      // Local mod (features/sw-jet-exhaust): a faded mesh on a `transparent
      // true` additive shader is blended with alpha reference 0 within its
      // `alphaLodDistance` (100 m) of the camera and cut at its `.rs`
      // `alphaTestRef` only past it (ledger DL-12). Secret Weapons' jet beams
      // (`e_JetFire_m1.rs`: `transparent true`, `blendSrc sourceAlpha`,
      // `blendDest one`, `alphaTestRef 0.7`) ramp their alpha 0 to 0.2, so
      // cut at 0.7 everywhere the AW52's, Ho 229's, Goblin's and Natter's
      // exhaust and the rocket pack's burn drew nothing; blended, each
      // particle adds a fifth of its flame and the stack of them glows.
      // A mesh with no ramp (a muzzle flash's core) keeps its cut as before.
      let near = false;
      if (p.spec.alphaOverTime && this.camera) {
        near = this.camera.getWorldPosition(_camPos).distanceToSquared(mesh.position)
          <= ALPHA_LOD_DISTANCE * ALPHA_LOD_DISTANCE;
      }
      for (const material of mesh.userData.materials) {
        if (!material.transparent) continue;
        material.opacity = look.opacity;
        const cut = material.userData?.additive ? material.userData.alphaTest : 0;
        if (cut > 0 && p.spec.alphaOverTime) material.alphaTest = near ? 0 : cut;
      }
    }
  }
}

/**
 * Local mod: particles whose authored curves read badly here, by particle
 * template (lower case), and what replaces them.
 *
 * - `Fx_richoWaterBase`, the base of a round's splash in water (`e_RichoWater`):
 *   `alphaOverTime 0/1|50/0.2|100/1` over a 2 s life while it grows to 4x.
 *   Within 100 m the alpha cut is lifted (DL-12, below), so the fade back to
 *   full drew a second, bigger splash a second after the first (the owner:
 *   "there are now two splash effects, 0.5-1 second apart ... maybe combine
 *   them"). It now fades out over its life as it grows: one splash, the ring
 *   and the spray with it. The machine guns' heavy splash
 *   (`Fx_richoWaterHeavyBase`, `e_RichoWaterHeavy`) has the same curve, cut
 *   at 31 %, and gets the same fix, as do its pace and its spray below (the
 *   owner, 2026-11-13: "all maps have same shooting at water effect as El
 *   Alamein"). Retail cuts it at its alpha test (IMP-4) and so
 *   shows a gap and a return; that is not kept.
 */
/**
 * Local mod: bundles played faster than authored, by bundle name (lower
 * case): one number for the whole bundle, or one per emitter template
 * (lower case) with `default` for the rest. An emitter's clock and every
 * particle it spawns (motion, gravity, growth and fade) run at that many
 * times real time, so each part keeps its shape and just plays quicker.
 *
 * - `e_RichoWater`, a round's splash in water. Its 2 s base read slow (the
 *   owner: "the water splash is super slow, probably have to be sped up 3x
 *   or 2x"), then "the splash should be slightly faster, and the ripples be
 *   slower, maybe half the speed": the base and the spray at 3x (0.67 s),
 *   the ring on the water (`Em_RichoWaterImpact`) at 1.25x (0.64 s).
 */
/**
 * Local mod: emitters left out of every bundle that carries them, by emitter
 * template (lower case).
 *
 * - `Em_RichoWaterSprite`, the spray of a round's splash in water: its
 *   sprites leave the surface at 2 m/s, fall at once under sprite gravity
 *   and sink 4 m under the water while they fade, seen through the clear
 *   water as a third splash going down (the owner: "can't that be disabled?
 *   we don't need the third effect"). The column and the ring stay.
 */
const DROPPED_EMITTERS = new Set(['em_richowatersprite', 'em_richowaterheavysprite']);

const BUNDLE_PACE = {
  e_richowater: { default: 3, em_richowaterimpact: 1.25 },
  e_richowaterheavy: { default: 3, em_richowaterheavyimpact: 1.25 },
};

/** Local mod: the draw order of an effect's light sprites, after the smoke. */
const EFFECT_LIGHT_ORDER = 2;

const PARTICLE_TUNES = {
  fx_richowaterbase: { alphaOverTime: [[0, 1], [45, 0.75], [100, 0]] },
  fx_richowaterheavybase: { alphaOverTime: [[0, 1], [45, 0.75], [100, 0]] },
  // `Fx_ShellAir`, a plane gun's casing (gun-groups.js): no drag, so with
  // the plane's whole speed (`addEmitterSpeed`) it kept pace and fell straight
  // down under the wing (the owner: "make the casings fall backwards more when
  // the plane is in motion"). Slowed toward still air at 3/s: at 100 m/s one
  // is 25 m behind after half a second and 70 m at the end of its 1 s life,
  // falling at about 10 m/s.
  fx_shellair: { dragRate: 3 },
  // Local mod: the blasts (the owner: "I remember them being more detailed
  // than just a big white/yellow blurry orb"). Nothing in a blast is missing;
  // two of its layers are weighted wrong for this renderer:
  // - the fireball, a 16-frame flame flipbook (`e_explAni06`, 4x4), fades in
  //   to only 92/255 and is added in linear light, where the 2002 game added
  //   in the screen's own sRGB values: over sunlit sand it was all but
  //   invisible. Raised to about 210/255 at its height, the flames show.
  // - the flash (`e_fire4`, a 16 px glow) is 11 m across for a whole second
  //   on a shell's blast, and the page's bloom (which the game never had)
  //   spread it into a glowing orb that hid the fireball. A short 0.25 s
  //   pop, 6 m (the fireball's own size) and at about 60 % of its strength
  //   now, so the fire, the dirt and the smoke behind it read.
  fx_explani01: { colorRGBAOverTime: [[0, 255, 255, 255, 0], [30, 255, 255, 255, 210], [65, 255, 255, 255, 140], [100, 0, 0, 0, 0]] },
  fx_explani02: { colorRGBAOverTime: [[0, 255, 255, 255, 0], [30, 255, 255, 255, 210], [65, 255, 255, 255, 140], [100, 0, 0, 0, 0]] },
  fx_explbombbig: { colorRGBAOverTime: [[0, 255, 255, 255, 0], [30, 255, 255, 255, 210], [65, 255, 255, 255, 140], [100, 0, 0, 0, 0]] },
  fx_explbombsmall: { colorRGBAOverTime: [[0, 255, 255, 255, 0], [30, 255, 255, 255, 210], [65, 255, 255, 255, 140], [100, 0, 0, 0, 0]] },
  fx_explgranade: { colorRGBAOverTime: [[0, 255, 255, 255, 0], [30, 255, 255, 255, 230], [65, 255, 255, 255, 140], [100, 0, 0, 0, 0]] },
  fx_expl_core: { colorRGBAOverTime: [[0, 255, 255, 255, 230], [71, 150, 140, 130, 210], [100, 0, 0, 0, 0]] },
  fx_explani01_flash: { size: ['n', 6, 0, 0], timeToLive: ['n', 0.25, 0, 0], colorRGBAOverTime: [[0, 254, 232, 156, 150], [60, 255, 240, 170, 80], [100, 255, 255, 128, 0]] },
  fx_explani02_flash: { size: ['n', 6, 0, 0], timeToLive: ['n', 0.25, 0, 0], colorRGBAOverTime: [[0, 254, 232, 156, 150], [60, 255, 240, 170, 80], [100, 255, 255, 128, 0]] },
  fx_expl_flash: { size: ['n', 6, 0, 0], timeToLive: ['n', 0.25, 0, 0], colorRGBAOverTime: [[0, 255, 255, 234, 150], [100, 0, 0, 0, 0]] },
  fx_expl_dirt_flash: { timeToLive: ['n', 0.3, 0, 0] },
  // The same flash on the smaller and the bigger blasts swells to many
  // times its fireball and stays for seconds: a grenade's 0.6 m to 7 m for up
  // to 3.6 s, a bomb's 2 to 3 m to 20 to 30 m for up to 4 s. Each a short
  // pop now, about its own fire's size.
  fx_explgranade_flash: { timeToLive: ['n', 0.2, 0, 0], sizeOverTime: [[0, 1.4], [8, 4], [100, 4]] },
  fx_explbombsmall_flash: { timeToLive: ['n', 0.35, 0, 0], sizeOverTime: [[0, 1.4], [4, 4], [100, 5]] },
  fx_explbombbig_flash: { timeToLive: ['n', 0.35, 0, 0], sizeOverTime: [[0, 1.4], [4, 4], [100, 5]] },
  // The bombs' and the boat shells' white-hot core: 20 a second, 8 m, full
  // alpha, stacked into one solid disc under the bloom.
  fx_explboatarmor_flash: { size: ['n', 4.5, 0, 0], colorRGBAOverTime: [[0, 255, 224, 159, 90], [49, 255, 240, 180, 50], [100, 255, 255, 128, 0]] },
  fx_explbazooka_flash: { timeToLive: ['n', 0.25, 0, 0] },
  fx_explgas_flash: { timeToLive: ['n', 0.4, 0, 0], sizeOverTime: [[0, 0.5], [3, 5], [100, 6]] },
};

/** `alphaLodDistance`'s default (m): within it a transparent material's alpha
 *  reference is 0 (ledger DL-12). */
const ALPHA_LOD_DISTANCE = 100;

// `effects-core`'s sampler, re-exported under a local name so the tumble
// rates above can draw from the same distributions.
import { sampleCrd as sampleCrdLocal } from './effects-core.js';
