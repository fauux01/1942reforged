// The bots' bodies on the page (lifted out of map.html, features/vehicle-
// instance-refactor Part 2): the same pose-pair + gait-rig treatment remote
// players get (netcode-render.js), one THREE.Group per bot with a cloned
// skinned mesh and an AnimationMixer, drawn where the bot's controller is,
// interpolated between world ticks like the local body.
//
// The body is the engine's two half-body machines (`soldier-actions.js`):
// the legs play the gait, the stance transitions between standing, crouching
// and lying (the dive, the long way down through the crouch, getting up), and
// the torso the same transitions' upper halves, the fire on every round and
// the reload while the magazine goes in, each state entered with the engine's
// morph from wherever the bones stood (features/bot-body-animation).
//
// He wears his side's uniform and his kit: the level's soldier template for
// his team (`kit-loadout.js` `soldierTemplateFor`: British on El Alamein's
// Allied side, Japanese on Wake's Axis) holding his kit's primary, with the
// kit's helmet and packs on his bones (`soldier-dress.js`) -- on foot, in his
// seat and as a corpse.
//
// A seated bot is drawn in his seat the way the human's own seat draws him
// (`seat-body.js`, shared with `seat-pose.js`): the seat's pose glb, at the
// SeatObject, hands on the wheel or the gun by the seat's IK, and only where
// the seat reaches a SeatObject (`seatBody`). A tank driver is not drawn and cannot be shot;
// a jeep's passengers and a bare MG's gunner are and can.
//
// A dead bot leaves a corpse. The killing blow picks the engine's death
// (`soldier-death.js`) and the body plays it and holds its last frame for the
// soldier template's `timeToLiveAfterDeath`, whether or not the bot has been
// put back on a flag in the meantime -- the engine's corpse is its own object
// and so is this one. A man killed in his seat slumps where he sat: the seat's
// legs, `Ub_DieInVehicle` over the top.
//
// Beside the gait, three whole-body states the engine enters by name: the
// swim (`swim.js`), a blast's knockback (`knockback.js`) and the parachute
// (`parachute.js`), whose open chute draws the canopy over him.

import * as THREE from './vendor/three.module.js';
import { clone as skeletonClone } from './vendor/utils/SkeletonUtils.js';
import {
  FAMILY_CLIPS, recordedAction, recordedClip, recordedGait, recordedStanceEntry, remoteClipFamily, resolveRemoteGait,
} from './remote-gait.js';
import { leanOnto } from './soldier-lean.js';
import { createSeatBodies, seatAnchor } from './seat-body.js';
import { BOT_BODY_HEIGHT } from './bot-referee.js';
import { PARA_CLIPS, PARA_FALLING } from './parachute.js';
import { DIE_CLIPS, corpseSeconds, deathFamily, resolveDeathFamily } from './soldier-death.js';
import { createRagdoll, ragdollSlot, RAGDOLL, sinkSpeed } from './ragdoll.js';
import { createFlinch, flinchPart } from './hit-flinch.js';

/** Local mod: ragdoll deaths on the page (ragdoll.js); `?ragdoll=0` keeps
 *  the engine's death clips for every body. */
const RAGDOLLS_ON = typeof location === 'undefined' || new URLSearchParams(location.search).get('ragdoll') !== '0';
/** The deaths a ragdoll plays: a man on his feet, crouched or lying, not one
 *  swimming, under a canopy or falling with one (their clips stay). */
/** Local mod: a dead bot's body lies at least this long (s), whatever the
 *  soldier template's `timeToLiveAfterDeath` (the owner: a minute). Round 10
 *  of features/bot-performance-plan: 45, the owner's "we can reduce the time
 *  a body/parts are rendered"; at rest they are batched (rest-batch.js). */
const CORPSE_MIN_SECONDS = 45;
/** Local mod (big battles, 2026-11-17): a corpse out of the camera's view is not
 *  drawn, and once it has fallen (`CORPSE_SETTLE_SECONDS`) its clip or ragdoll
 *  is not stepped while out of view: its pose holds where it lies. A minute of
 *  corpses in a 64-bot fight on Berlin was about sixty bodies, each nine or ten
 *  meshes drawn twice (the view and the sun's shadow) and animated every frame
 *  wherever they lay. Past `CORPSE_SHADOW_RANGE` metres a corpse casts no
 *  shadow (a few pixels in the fog). */
const CORPSE_SETTLE_SECONDS = 4;
/** Local mod (round 13): a ragdoll body asleep this long dead is batched
 *  (rest-batch.js), once it is seen not to move. */
const CORPSE_BATCH_DOLL_SECONDS = 2;
/** `?corpsecull=0` (or `__corpseCull.on = false` with `?shots`) draws, shadows
 *  and steps every corpse as before, for an A/B. */
export const CORPSE_CULL = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('corpsecull') !== '0',
};
if (typeof window !== 'undefined' && new URLSearchParams(location.search).has('shots')) window.__corpseCull = CORPSE_CULL;
/** Local mod (round 9): 20 (was 45). A heavy Berlin fight's corpses were
 *  about 32 of the sun's draws a frame (the owner's `drawsBy`); a body lying
 *  flat casts a shadow a few pixels wide past 20 m. */
const CORPSE_SHADOW_RANGE = 20;
/** Local mod (features/bot-performance-plan, round 8): a corpse past
 *  `BOT_MERGE.range` is drawn merged as the living man was (bot-merge.js,
 *  his own merge, kept from life: one draw instead of about fourteen).
 *  `?corpsemerge=0` draws every corpse on its parts as before. */
/** Local mod (features/benchmark-63-bots): a body baked whole into the rest
 *  batch is taken out of the scene's walks (hidden, its rig's matrices left
 *  as they lie) until it leaves the batch; one with parts the batch cannot
 *  take (see-through ones) is culled by view as an unbatched body is. A
 *  batched body skipped the cull and stayed shown since its bake: on Berlin
 *  with 63 bots about 28 bodies of 130-145 nodes each (the kit gear doubled
 *  a man's nodes), 44 % of the nodes the renderer walked twice a frame.
 *  `?resthide=0` leaves them shown. */
export const REST_HIDE = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('resthide') !== '0',
};
/** Local mod (features/benchmark-63-bots): a rig under a hidden group (a
 *  dead man waiting to respawn, a man drawn in his seat by the seat) skips
 *  the per-frame matrix pass, as a rig hidden itself does (`lodMatrices`).
 *  three.js walks every child's matrices whatever its visibility: with 63
 *  bots about 17 such rigs of 140-170 nodes each, half the full-rig pass.
 *  `?hiddenrigs=0` keeps them updated. */
export const HIDDEN_RIGS = {
  skip: typeof location === 'undefined' || new URLSearchParams(location.search).get('hiddenrigs') !== '0',
};
const CORPSE_MERGE = typeof location === 'undefined' || new URLSearchParams(location.search).get('corpsemerge') !== '0';
/** Local mod (round 8): a corpse at rest (its ragdoll asleep, not falling or
 *  thrown, `CORPSE_REST_SECONDS` dead) is no longer stepped, in view or out:
 *  its clip's last frame holds, as nothing writes its bones again. The death
 *  clips and falls are over well before. `?corpsestill=0` steps every corpse
 *  in view as before (`__corpseStill.on` with `?shots`). */
export const CORPSE_STILL = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('corpsestill') !== '0',
};
if (typeof window !== 'undefined' && new URLSearchParams(location.search).has('shots')) window.__corpseStill = CORPSE_STILL;
const CORPSE_REST_SECONDS = 6;
/** Local mod (features/bot-performance-plan, round 6): past this many metres
 *  from the camera a live man casts no sun shadow either, whole or merged.
 *  Every man in view cast one out to the edge of the sun's 120 m square, each
 *  part a skinned draw with its skeleton uploaded: about 100 of a 64-bot
 *  shadow pass's 290 draws on Anzio, for shadows a few pixels long. `?botshadow=`
 *  sets the range in metres, `?botshadow=0` keeps every man casting. */
const BOT_SHADOW_RANGE = (() => {
  const v = typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get('botshadow')) : NaN;
  return Number.isFinite(v) && v >= 0 ? v : 50;
})();
/** Local mod (features/bot-performance-plan, round 7): between this many
 *  metres and `BOT_SHADOW_RANGE` a man's sun shadow is his body's alone, not
 *  his face, hands, helmet, packs and weapon as well: they lie inside the
 *  body's outline or are a line a pixel wide, and each is a draw of its own
 *  (about 193 of a 411-draw shadow pass on Anzio were the men, 128 of them
 *  skinned). `?botshadowdetail=` sets it (metres). */
const BOT_SHADOW_DETAIL = (() => {
  const v = typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get('botshadowdetail')) : NaN;
  return Number.isFinite(v) && v >= 0 ? v : 15;
})();
const CORPSE_CULL_RADIUS = 3;
const RAGDOLL_FAMILIES = /^(die(Chest|Back)(Stand|Crouch)|dieLie|dieHead|dieSlow|explosion)/i;
import { SWIM_CLIPS, switchFamily } from './swim.js';
import { EXPLOSION_CLIPS, EXPLOSION_DEATHS, HELD_HIDES_WEAPON, canopyClipFor } from './knockback.js';
import { canopyNext, canopyPosition } from './soldier-body.js';
import { rigCapsules } from './rig-capsules.js';
import { DEFAULT_MORPH, FAMILY_HALVES, MORPH_CUT, MorphBlend, SoldierActions, stateInfo } from './soldier-actions.js';
import { gaitRate } from './soldier-locomotion.js';
import { FootPlant, groundCaster } from './foot-plant.js';
import { LegTwist, TWIST_GAITS, chooseGaitWay, moveFrame, twistTarget } from './leg-twist.js';
import { trackNodes } from './clip-nodes.js';
import { TORSO_ROOT_BONE, aimOfPitch, bendTorso, makeAimBend, stanceBends, unbendTorso } from './replay-gait.js';
import { MG42_HOLD, holdMg42, reloadShare, restMg42Drum } from './mg42-hold.js';
import { PPSH_HOLD, holdPpsh, releasePpsh } from './ppsh-hold.js';
import { updateGear } from './kit-extras.js';

import { weaponNodeOf, wornSlots } from './soldier-dress.js';
import { showSling, slingPrimary } from './slung-weapon.js';
import { createPoseComposer, findBone } from './pose-compose.js';
import { outfitCandidates } from './kit-graft.js';
import { byName } from './model-file.js';
import { wearPagePaint } from './level-skin.js';
import { createBotMerge, BOT_MERGE } from './bot-merge.js';
import { createBotCrowd, BOT_CROWD } from './bot-crowd.js';
import { GFX, GFX_LOOK, SHADOW_ONLY_LAYER } from './gfx-lab.js';
import { deckUnder, deckRide, stepDeckRide } from './deck-ride.js';

/** Local mod: metres from the camera within which a seated bot's hands are
 *  pinned to his controls (`repinSeatBodies`); farther, the seat clip's own
 *  grip, a few centimetres off, is drawn. */
const SEAT_IK_RANGE = 50;

/** Local mod: play's own bots bend their torso to their look pitch (`aimOfPitch`). */
export const BOT_AIM_BEND = { on: true };

/** The sphere a live body on foot is culled by, about a point this far over
 *  his feet and this wide: any pose of the rig fits (a prone man's boots are
 *  1.2 m from his root, a raised rifle 1 m up), with a margin for the frame
 *  the camera moves before the cull is read again. */
const BOT_CULL_UP = 1.0;
const BOT_CULL_RADIUS = 3.5;
const _cullFrustum = new THREE.Frustum();
/** Local mod (features/performance-60fps): a seated man's cull sphere, a
 *  little wider than one on foot's: his seat moves with a fast hull (a plane
 *  at 100 m/s, about 2 m a frame) before the next cull. */
const SEAT_CULL_RADIUS = 5;
/** Local mod (features/performance-60fps): a man on foot out of the view but
 *  this near (m) is drawn into the sun's shadow map alone (gfx-lab.js
 *  `SHADOW_ONLY_LAYER`), so the man just behind you still throws his shadow
 *  past you. The view's cull took his shadow with his body. `?botbehindshadow=0`
 *  leaves him undrawn. */
const BEHIND_SHADOW_RANGE = typeof location !== 'undefined'
  && new URLSearchParams(location.search).get('botbehindshadow') === '0' ? 0 : 15;
/** `?seatcull=0` (or `__seatCull.on = false` with `?shots`) draws every
 *  seated man at any range again, for an A/B. */
export const SEAT_CULL = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('seatcull') !== '0',
};
if (typeof window !== 'undefined' && typeof location !== 'undefined' && new URLSearchParams(location.search).has('shots')) window.__seatCull = SEAT_CULL;
/** The unzoomed vertical field of view the bots' ranges were tuned at
 *  (OPTIONS > VIDEO > FIELD OF VIEW's default, video-settings.js). */
const LOD_FOV = 57;
/** Distance squared, scaled down while the view is zoomed (a scope, a tank's
 *  sight, binoculars): a man 200 m off through 4x reads as 50 m. Never
 *  scaled up, so a wide field of view leaves the ranges as they were. */
export function zoomScale2(cam) {
  const fov = Number(cam?.fov);
  if (!(fov > 0) || fov >= LOD_FOV) return 1;
  const k = Math.tan((fov * Math.PI) / 360) / Math.tan((LOD_FOV * Math.PI) / 360);
  return k * k;
}
/** Local mod: no bot body is drawn farther than this (m) from the camera. */
const BOT_DRAW_RANGE = 600;
/** Local mod (60 fps): past this many metres a man's small rigid parts
 *  (a trigger, a bolt, a magazine: `DETAIL_TRIS` triangles or fewer) are not
 *  drawn. Each is a draw call of its own, about 13 us of the frame on this
 *  page's WebGL, and under a pixel or two at that range. Taken off the
 *  camera's layer, not hidden: the reload and grip code show and hide
 *  those parts by `visible`. */
const DETAIL_RANGE = 30;
/** Local mod (60 fps): the far men's one-call meshes (bot-merge.js). */
const botMerge = createBotMerge();
if (typeof window !== 'undefined' && typeof location !== 'undefined' && new URLSearchParams(location.search).has('shots')) window.__botMerge = () => botMerge.stats();
const DETAIL_TRIS = 64;
const DETAIL_LAYER = 30;
/** Local mod (60 fps): past this many metres a man in sight is animated
 *  every other frame when frames come faster than 45 a second, so his pose
 *  changes 30 times a second, the world's tick rate, while his position still
 *  moves every frame. 15 (was 40): the merged men (bot-merge.js) start there,
 *  and 40 left a busy fight's frames a millisecond over 60 fps. */
const ANIM_HALF_RANGE = 15;
// Local mod (foot-plant.js): the gaits whose feet are planted, and how near.
const PLANT_GAITS = new Set(['stand', 'walk', 'run', 'crouch', 'crouchwalk']);
const PLANT_RANGE = 40;
let plantCollider = null, plantGround = null;
const plantCaster = c => (c === plantCollider ? plantGround
  : (plantCollider = c, plantGround = groundCaster(c)));
/** Local mod: a body killed more than this far above the ground falls to it. */
const CORPSE_FALL_MIN = 1.5;
/** Metres above the ground a lying body may rest (a kerb, its own clip's
 *  hips) before the corpse clock drops it. */
const CORPSE_REST_GAP = 0.35;
/** A thrown body moved further than this in one step was respawned. */
const CORPSE_THROW_JUMP = 12;
/** Seconds a thrown body may hang unmoving before it counts as landed. */
const CORPSE_THROW_STALL = 0.4;

/** Put a rig's small rigid parts on or off the camera's layer by range. The
 *  parts are listed again at each change (a man's weapon can change between
 *  two), and a part taken off is always put back from its own saved mask. */
function detailLod(vis) {
  const scene = vis.rig.scene;
  const d2 = vis._camD2 ?? 0;
  const was = !!scene.__detailFar;
  // A little hysteresis so a man at the edge does not flicker.
  const far = was ? d2 > (DETAIL_RANGE - 3) ** 2 : d2 > DETAIL_RANGE * DETAIL_RANGE;
  if (far === was) return;
  scene.__detailFar = far;
  for (const o of scene.__details ?? []) {
    if (o.__layerMask !== undefined) { o.layers.mask = o.__layerMask; o.__layerMask = undefined; }
  }
  scene.__details = [];
  if (!far) return;
  scene.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh || !o.geometry) return;
    const n = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position?.count ?? 0) / 3;
    if (n > 0 && n <= DETAIL_TRIS) {
      o.__layerMask = o.layers.mask;
      o.layers.set(DETAIL_LAYER);
      scene.__details.push(o);
    }
  });
}
/** Metres past the fog's far edge a man is still drawn. */
const BOT_FOG_SLACK = 5;
/** Local mod: the bones a hatch hides (a half-body seat's hit capsules leave them out). */
const LOWER_BODY = /Thigh|Calf|Foot|Toe|Pelvis/i;
const _cullMatrix = new THREE.Matrix4();
const _cullSphere = new THREE.Sphere();
const _yawEuler = new THREE.Euler(0, 0, 0, 'YXZ');
/** The gait families a recorded `*Backward` state plays backwards: the ones
 *  that move (`remote-gait.js` `recordedGait`). */
const MOVING_FAMILIES = new Set(['walk', 'run', 'crouchwalk', 'crawl']);
/**
 * Built once by the page, where this code used to sit. `page` hands in
 * what it reads of the rest of the page, as getters (a binding the page
 * reassigns is read live):
 * `bindDynamicShading`, `bots`, `bust`, `disposeFootBodyScene`,
 * `footBodyClips`, `footBodyLoader`, `footStateMachine`, `MODELS_BASE`,
 * `presentAlpha`, `scene`, `soldierBody`, `soldierDress`,
 * `soldierTemplateFor`, `vehicles`, `world`.
 */
export function createBotVisuals(page) {
  const botBodies = {};
  /** Local mod (bot-crowd.js): the far men on foot, posed now and then and drawn together. */
  const crowd = createBotCrowd();
  botBodies.crowdStats = () => crowd.stats();

  // --- bot rendering -------------------------------------------------------------
  // Bots get the same pose-pair + gait-rig treatment as remote players
  // (netcode-render.js). Each bot is a THREE.Group with a cloned skinned mesh
  // and an AnimationMixer, positioned at the bot controller's position.

  /** Every death a bot's body can play: `soldier-death.js`'s, and the swim
   *  death `handleDamage` takes first for a man in the water (`0x08270c63`,
   *  `Lb_DieSwim` / `Ub_DieSwim`, baked into `swim.gait.glb`); and the states
   *  a dead man comes to rest in out of the air: a blast's landing
   *  (`knockback.js`, `explosion.gait.glb`) and the canopy's
   *  (`Lb_ParachuteDeadHitGround`, `parachute.gait.glb`). */
  const CORPSE_CLIPS = Object.freeze({
    ...DIE_CLIPS, swimDie: SWIM_CLIPS.swimDie,
    ...EXPLOSION_DEATHS, parachuteDeadLanded: PARA_CLIPS.deadLanded,
  });

  /** The whole-body pairs a blast or the parachute holds a live body in, by
   *  the family the still rig binds them as. Left out: the glide, whose torso
   *  is the weapon's own aim, which that rig does not have; and the landings
   *  a dead man comes to rest in, which are corpses (`CORPSE_CLIPS`). */
  const HELD_CLIPS = Object.freeze({
    ...Object.fromEntries(Object.entries(EXPLOSION_CLIPS)
      .filter(([, pair]) => !Object.values(EXPLOSION_DEATHS).includes(pair))),
    parachuteFall: PARA_CLIPS.falling, parachuteOpen: PARA_CLIPS.open,
    parachuteLanded: PARA_CLIPS.landed, parachuteDie: PARA_CLIPS.dead,
  });
  const HELD_FAMILY = new Map(Object.entries(HELD_CLIPS).map(([family, pair]) => [pair.lower, family]));

  // The templates the bots wore before they wore the level's: the fallback
  // for a maps tree whose `_shared/loadouts.json` does not know the level, and
  // for a level template with no pose glb for the kit's weapon.
  const BOT_SOLDIER = { 1: 'GermanSoldier', 2: 'USMarineSoldier' };
  const BOT_WEAPON = 'Colt';
  /** Tenths of a second a laid body's death is run on before it is shown:
   *  past the end of every death clip, so it is drawn lying (`layCorpse`). */
  const CORPSE_SETTLE_STEPS = 60;


  /** Bot poses: the split tree's recipe + rig + weapon where the tree has
   *  them, the monolithic `.pose.glb` where it does not (`pose-compose.js`).
   *  The composer caches, and the rigs and weapons behind it are cached for
   *  the whole page, so the cache that used to live here is gone. */
  const botPoses = createPoseComposer({
    loader: () => page.footBodyLoader,
    modelsBase: () => page.MODELS_BASE,
    bust: () => page.bust(),
    shade: node => page.bindDynamicShading(node),
  });

  /** The root group all bot visuals hang off. Added to scene in show(). */
  botBodies.botRoot = null;
  /** Bot visuals: create the root group now that `scene` exists. Every level
   *  load asks (`show()`); the first one builds it and the rest keep it. */
  botBodies.ensureRoot = () => {
    if (!botBodies.botRoot) {
      botBodies.botRoot = new THREE.Group();
      botBodies.botRoot.name = 'bot-renderers';
      page.scene.add(botBodies.botRoot);
    }
  };

  /** Per-bot visual state: { group, rig, want, lastSpeed } */
  const botVisuals = new Map();

  async function botPosePair(soldierName, weapon) {
    return botPoses.pose(soldierName, weapon);
  }

  /**
   * The bot's gait clips: exactly the set the local and remote bodies bind
   * (`footBodyClips`), so a bot's legs play the same baked walk/run/crouch/crawl
   * clips a human's do.
   *
   * This used to read the manifest as `manifest[weapon].lower`. That is not its
   * shape — it is `{ lower, grips: { grip: file }, weaponGrip: { weapon: grip } }`
   * — so the lookup fell to `manifest[Object.keys(manifest)[0]]`, a string, whose
   * `.lower` is `undefined`. The loader then fetched `poses/undefined`, both
   * halves came back empty, and `buildBotGaitRig` bound only the static poses:
   * every bot slid across the level in the standing pose with its legs still.
   * `footBodyClips` is the resolution the foot body and the remote renderer
   * already share (`foot-gait.js`).
   */
  async function botGaitClips(weapon) {
    return page.footBodyClips(weapon);
  }

  /**
   * The soldier template a bot of `team` wears on this level: the level's own
   * `game.setTeamSkin` (`kit-loadout.js` `soldierTemplateFor`, which falls
   * back by nation where the loadouts do not know the level), else the
   * template the bots always wore.
   */
  function soldierFor(team) {
    return page.soldierTemplateFor?.({ team }) ?? BOT_SOLDIER[team] ?? BOT_SOLDIER[2];
  }

  // --- the two half-bodies ---------------------------------------------------

  /**
   * The engine's body: one action per baked clip, two halves with a current
   * action each and the engine's morph over their own bones, and the
   * `SoldierActions` machine choosing what each half plays. `weapon` is the
   * one welded into the hand, whose own rate a grip's clip is scaled to
   * (`gaits.json` `stateMachine.weaponSpeeds`). Null when the tree carries no
   * stance halves (`stand.lower` / `stand.upper`), which `buildStillRig`
   * then draws the way the bots always were.
   */
  function buildHalfBodyRig(scene, clips, weapon, stateMachine) {
    const clipsByName = new Map(clips.map(c => [c.name, c]));
    const standLower = clipsByName.get(FAMILY_HALVES.stand.lower);
    const standUpper = clipsByName.get(FAMILY_HALVES.stand.upper);
    if (!standLower || !standUpper) return null;
    const mixer = new THREE.AnimationMixer(scene);
    const speeds = byName(stateMachine?.weaponSpeeds, weapon) ?? {};
    const clipless = stateMachine?.clipless ?? {};

    /** A clip's time scale for this weapon: its baked length times the rate
     *  the weapon's own state plays it at. */
    const timeScale = name => {
      const clip = clipsByName.get(name);
      const speed = speeds[name] ?? clip?.userData?.speed;
      return clip && Number.isFinite(speed) && speed !== 0 && clip.duration > 0
        ? clip.duration * Math.abs(speed) : 1;
    };
    // A weapon whose own state hands over to something else than its grip's
    // bake does (`gaits.json` `stateMachine.weaponThen`: the PTRD's fire
    // returns to the pose where the Enfield's goes on to the bolt).
    const thens = byName(stateMachine?.weaponThen, weapon) ?? {};
    const infoCache = new Map();
    const info = name => {
      const base = stateInfo(clipsByName.get(name), name, clipless);
      const then = thens[name];
      if (then === undefined || !base) return base;
      if (!infoCache.has(name)) infoCache.set(name, { ...base, then });
      return infoCache.get(name);
    };

    const actions = new Map();
    for (const clip of clips) {
      if (actions.has(clip.name)) continue;
      const a = mixer.clipAction(clip);
      const loops = info(clip.name)?.loop ?? /\.(lower|upper)$/.test(clip.name);
      if (loops) a.setLoop(THREE.LoopRepeat, Infinity);
      else { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      a.play();
      a.setEffectiveWeight(0);
      a.paused = true;
      actions.set(clip.name, a);
    }

    const halves = {
      lower: { action: null, blend: new MorphBlend(trackNodes(scene, standLower)) },
      upper: { action: null, blend: new MorphBlend(trackNodes(scene, standUpper)) },
    };
    // A clip only some of the grip's weapons have a state for (a knife's
    // swing, a bayonet's thrust: `extras.states[name].weapons`,
    // `extract_pose.py` `SWING_ACTIONS` / `ALT_ACTIONS`). FHSW's 81 weapons
    // on the knife grip share one bundle, and only those whose fire hub
    // hands to a swing with a clip are listed; the rest play none.
    const held = String(weapon ?? '').toLowerCase();
    const mayPlay = name => {
      const only = clipsByName.get(name)?.userData?.weapons;
      return !Array.isArray(only) || only.some(w => String(w).toLowerCase() === held);
    };
    const anim = new SoldierActions({
      has: name => actions.has(name) && mayPlay(name),
      info,
      duration: name => {
        const clip = clipsByName.get(name);
        return clip ? clip.duration / timeScale(name) : 0;
      },
    });

    /** Switch a half to `name`: the old action out, the new one from its
     *  first frame (or `time`) at the weapon's rate -- backwards for a gait
     *  turned round (`reverse`) -- the morph started from the bones as they
     *  stand. */
    function enter(halfName, name, morph, reverse = false, time = null) {
      const half = halves[halfName];
      const next = actions.get(name);
      if (!next) return;
      half.blend.enter(morph);
      if (half.action && half.action !== next) {
        half.action.setEffectiveWeight(0);
        half.action.paused = true;
      }
      next.reset();
      next.paused = false;
      next.timeScale = timeScale(name) * (reverse ? -1 : 1);
      next.baseScale = next.timeScale;   // the state's own rate, before `gaitRate`
      if (Number.isFinite(time)) next.time = time;
      next.setEffectiveWeight(1);
      next.play();
      half.action = next;
    }

    /** One frame: the mixer's pose back on the bones a morph drew over
     *  (`MorphBlend.restore`), the machine's entries, the mixer, the morph. */
    function step(input, dt) {
      halves.lower.blend.restore();
      halves.upper.blend.restore();
      // A state entered part-way in (`e.at`, a replay's late body) starts its
      // clip there: the machine's seconds times the clip's rate.
      for (const e of anim.update(input, dt)) {
        enter(e.half, e.name, e.morph, e.reverse, e.at > 0 ? e.at * timeScale(e.name) : null);
      }
      mixer.update(dt);
      halves.lower.blend.update(dt);
      halves.upper.blend.update(dt);
    }

    /**
     * Go on from `old`, the body this one replaces when the item in his
     * hands changes (`followHeld`): its bones where it last drew them, its
     * two machines where they stood, each half in the same state at the same
     * time. Built from nothing instead, a body starts on its skeleton's rest
     * pose and its machines on `Lb_Stand` / `Ub_StandAim`, and morphs from
     * there to whatever he is doing: a man who draws his knife in the air or
     * on the run stood bolt upright for the length of the morph (8t224pppqe
     * at 27.30, `replay-bodies.js` `hold`).
     *
     * The legs' clips are the same for every grip (`lower.gait.glb`), so the
     * lower half goes on exactly where it was, its morph included. The torso
     * changes grip, and is carried from the old grip's pose to the new one's
     * at `AnimationState`'s default morph, a fifth of a second; where the
     * recording has him drawing (`Ub_StandRaiseWeapon<W>`, `setMorphFactor
     * 10000`) and the new grip's bundle carries the draw, the next step cuts
     * the torso to it (`SoldierActions.followRecorded`).
     */
    function adopt(old) {
      if (old?.kind !== 'halves' || !old.anim) return;
      const bones = new Map();
      old.scene.traverse(node => { if (node.isBone) bones.set(node.name, node); });
      scene.traverse(node => {
        const from = node.isBone ? bones.get(node.name) : null;
        if (!from) return;
        node.quaternion.copy(from.quaternion);
        node.position.copy(from.position);
      });
      const was = old.anim;
      for (const key of ['stance', 'family', 'reverse', 'trigger', 'dead', 'swim',
                         'held', 'heldUpper', 'heldStowed']) anim[key] = was[key];
      // The recorded states the old body took: the new one goes on in them
      // rather than entering them again. Its own grip's torso state (the
      // draw of the item it holds) is not among them, since the old body
      // could not take it, and is entered on its next step.
      anim.recorded = { ...was.recorded };
      for (const halfName of ['lower', 'upper']) {
        const from = was[halfName];
        const to = anim[halfName];
        Object.assign(to, from);
        if (!from.name || !actions.has(from.name) || !anim.rig.has(from.name)) {
          // Nothing of that state on this grip (the old weapon's fire): the
          // half takes its base on the next step, from the bones as they are.
          to.name = null;
          continue;
        }
        if (!from.base && Number.isFinite(from.duration) && from.duration > 0) {
          to.duration = anim.rig.duration(from.name);
          // The new grip's state loops or not on its own data (an automatic's
          // fire loops, the knife's swing that replaces it does not).
          to.loop = !!anim.info(from.name)?.loop;
        }
        // A lower half still morphing goes on at its own rate from where it
        // stands; one at rest is the same clip at the same time, a cut.
        const blend = old.halves[halfName].blend;
        const morph = halfName === 'upper' ? DEFAULT_MORPH
          : blend.w < 1 ? blend.rate : MORPH_CUT;
        // The lower clip is the same file on both bodies, so its own time
        // carries. The torso's is the new grip's clip of the state, at that
        // grip's rate: an action in progress (a stab, a reload) goes on as
        // far into the state as the old body was, not at the old clip's time.
        const time = halfName === 'upper' && !from.base
          ? from.time * timeScale(from.name)
          : old.halves[halfName].action?.time ?? null;
        enter(halfName, from.name, morph, !!from.reverse, time);
      }
      // What the old body could not carry -- the torso in an action of the
      // item it did not hold -- the recording still says: the next step
      // resumes it (`SoldierActions.resumeRecorded`).
      anim.resumePending = true;
    }

    return {
      kind: 'halves', scene, mixer, actions, halves, anim, step, adopt, weapon,
      families: Object.fromEntries(Object.entries(FAMILY_HALVES)
        .filter(([, h]) => actions.has(h.lower) && actions.has(h.upper))
        .map(([family, h]) => [family, [actions.get(h.lower), actions.get(h.upper)]])),
      hasDeath: family => !!CORPSE_CLIPS[family]
        && actions.has(CORPSE_CLIPS[family].lower) && actions.has(CORPSE_CLIPS[family].upper),
    };
  }

  /**
   * The body as the bots were drawn before the stance halves were baked:
   * whole-body families switched at full weight, the static poses of the
   * pose glb for standing, crouching and lying. What a tree with no gait
   * bundles (a mod's) still gets.
   */
  function buildStillRig(scene, poseClips, gaitClips) {
    const mixer = new THREE.AnimationMixer(scene);
    const action = (name, clips, once = false) => {
      const clip = THREE.AnimationClip.findByName(clips, name);
      if (!clip) return null;
      const a = mixer.clipAction(clip);
      if (once) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      else a.setLoop(THREE.LoopRepeat, Infinity);
      a.play();
      a.setEffectiveWeight(0);
      a.paused = true;
      return a;
    };
    const families = {};
    for (const [family, spec] of Object.entries(FAMILY_CLIPS)) {
      if (spec.pose) {
        const a = action(spec.pose, poseClips);
        if (a) families[family] = [a];
        continue;
      }
      const lower = action(spec.lower, gaitClips);
      const upper = action(spec.upper, gaitClips);
      if (lower && upper) families[family] = [lower, upper];
    }
    // The deaths, one-shots that hold their last frame.
    for (const [family, spec] of Object.entries(CORPSE_CLIPS)) {
      const lower = action(spec.lower, gaitClips, true);
      const upper = action(spec.upper, gaitClips, true);
      if (lower && upper) families[family] = [lower, upper];
    }
    // The swim states, whole-body pairs (`swim.gait.glb`): the entry and the
    // exit play once and hold, the float and the strokes loop.
    for (const [family, spec] of Object.entries(SWIM_CLIPS)) {
      if (families[family]) continue;
      const once = family === 'swimStart' || family === 'swimEnd';
      const lower = action(spec.lower, gaitClips, once);
      const upper = action(spec.upper, gaitClips, once);
      if (lower && upper) families[family] = [lower, upper];
    }
    // A blast's states and the parachute's (`explosion.gait.glb`,
    // `parachute.gait.glb`): the flights and the fall loop, the rest play
    // once and hold (`c_AsmLooping` / `c_AsmPlayOnce`).
    for (const [family, spec] of Object.entries(HELD_CLIPS)) {
      if (families[family]) continue;
      const once = !['flyForward', 'flyBackward', 'parachuteFall'].includes(family);
      const lower = action(spec.lower, gaitClips, once);
      const upper = action(spec.upper, gaitClips, once);
      if (lower && upper) families[family] = [lower, upper];
    }
    const rig = { kind: 'still', scene, mixer, families, want: null,
                  hasDeath: family => !!families[family] };
    rig.step = ({ family }, dt) => {
      if (family && family !== rig.want) {
        const was = rig.want;
        rig.want = family;
        switchFamily(rig.families, was, family);
      }
      mixer.update(dt);
    };
    return rig;
  }

  /** Put `want` on at full weight from its first frame and everything else at
   *  zero -- the still rig's whole switch. */
  function playFamily(rig, want) {
    for (const [family, actions] of Object.entries(rig.families)) {
      for (const a of actions) {
        a.setEffectiveWeight(family === want ? 1 : 0);
        if (family === want) {
          a.paused = false;
          a.reset();
          a.play();
        }
      }
    }
  }

  /** The clip family for a bot's live speed and stance: the engine's own speed
   *  bands (`remote-gait.js`), resolved against the families the rig actually
   *  bound, with the same fallback chain a remote soldier gets. */
  function botClipFamily(speed, stance, bound) {
    return remoteClipFamily(speed, {
      crouch: stance === 'crouch',
      prone: stance === 'prone',
    }, bound);
  }

  async function ensureBotVisual(bot) {
    const team = page.world?.player(bot.playerId)?.team ?? 2;
    let vis = botVisuals.get(bot.playerId);
    if (vis) return vis;

    const group = new THREE.Group();
    group.name = `bot ${bot.name}`;
    group.visible = false;
    botBodies.botRoot.add(group);

    // `feetPrev`/`feetCur` and the yaw pair are the bot's pose at the last two
    // world-tick boundaries (`capturePresentationTick`), which is what the frame
    // blends between: a raw tick position drawn at a display rate above 30 Hz
    // is a man stepping four times a metre, and it read as blur.
    vis = {
      bot, group, rig: null, want: null, lastSpeed: 0, lastPos: null,
      feetPrev: { x: 0, y: 0, z: 0 }, feetCur: { x: 0, y: 0, z: 0 },
      yawPrev: 0, yawCur: 0, snapped: false,
      // A recorded player (replay-bodies.js) wears the soldier template the
      // recording named; a bot, his side's on this level.
      soldierName: bot.soldierTemplate ?? soldierFor(team), weapon: null, kit: bot.kit ?? null,
      clips: [], seat: null, seatLoading: null,
      // The stance the last world tick left, and the changes since the frame
      // last looked (`captureBotPresentationTick`).
      stanceTick: null, stanceEvents: [], reloading: false, reloadLeft: 0, shots: 0,
      // The canopy over him while his chute is open (`syncCanopy`), and the
      // whole-body pair the last frame held him in.
      canopy: null, held: null,
    };
    vis.levelSoldier = vis.soldierName;
    vis.team = team;
    botVisuals.set(bot.playerId, vis);
    askCanopy();

    const built = await buildHeld(vis, bot, drawnWeaponOf(bot));
    if (!built || botVisuals.get(bot.playerId) !== vis) return vis;
    wear(vis, bot, built);
    return vis;
  }

  /**
   * The item `bot` has in his hands: the weapon his last fire or heal plan
   * changed to (`bot.heldWeapon`: `BBPFireInfantery::createPlanInternal`
   * 0x085a74e0 builds a `BAPAChangeWeapon` to the weapon `BBFire` chose),
   * else his kit's primary. A replayed man's `kitPrimary` is the item his
   * recording says he holds (`replay-bodies.js hold`).
   */
  function drawnWeaponOf(bot) {
    // Local mod: a sniper's binoculars are not one of his weapons (soldier-brain.js `glass`).
    if (bot._brain?.glass) return 'Binoculars';
    return bot.heldWeapon ?? bot.kitPrimary ?? BOT_WEAPON;
  }

  /**
   * A body holding `held`: the level's soldier holding it; the old template
   * for a pair the tree has no pose for; the pistol last, as it always was.
   * Null when nothing loads or the visual was replaced on the way.
   */
  async function buildHeld(vis, bot, held) {
    const tries = outfitCandidates({
      levelSoldier: vis.levelSoldier, fallbackSoldier: BOT_SOLDIER[vis.team] ?? BOT_SOLDIER[2],
      primary: held ?? BOT_WEAPON, pistol: BOT_WEAPON,
    });
    let pair = null, soldierName = null, weapon = null;
    for (const [soldier, item] of tries) {
      pair = await botPosePair(soldier, item);
      if (pair) { soldierName = soldier; weapon = item; break; }
    }
    if (!pair || botVisuals.get(bot.playerId) !== vis) return null;
    const [gaits, stateMachine] = await Promise.all([
      botGaitClips(weapon),
      page.footStateMachine?.() ?? null,
    ]);
    if (botVisuals.get(bot.playerId) !== vis) return null;
    const scene = skeletonClone(pair.scene);
    page.bindDynamicShading(scene);
    const rig = buildHalfBodyRig(scene, gaits, weapon, stateMachine)
      ?? buildStillRig(scene, pair.animations, gaits);
    rig.weaponNode = weaponNodeOf(scene, pair.weaponName ?? weapon, weapon);
    return { asked: held, soldierName, weapon, scene, rig, gaits };
  }

  /**
   * Fetch, without building a body, what `buildHeld` would load for a man
   * wearing `soldier` (or his side's template) holding `held`: the first pose
   * pair of its candidates that loads, and that weapon's gait clips. Both
   * loaders cache for the page, so the body built later from them is built
   * without waiting on the network (`replay-bodies.js` `warmKits`).
   */
  botBodies.warmHeld = async (soldier, team, held) => {
    const tries = outfitCandidates({
      levelSoldier: soldier ?? soldierFor(team), fallbackSoldier: BOT_SOLDIER[team] ?? BOT_SOLDIER[2],
      primary: held ?? BOT_WEAPON, pistol: BOT_WEAPON,
    });
    for (const [who, item] of tries) {
      if (!await botPosePair(who, item)) continue;
      await Promise.all([botGaitClips(item), page.footStateMachine?.() ?? null]);
      return item;
    }
    return null;
  };

  /** Put a built body on `vis`, in place of the one it wore. */
  function wear(vis, bot, built) {
    const old = vis.rig?.scene ?? null;
    if (old && vis.rig) {
      built.rig.adopt?.(vis.rig);
      // A live man draws the new item (ledger ANIM-15); a replayed one's
      // recording names the draw itself (`followRecorded`).
      if (bot.recordedLower === undefined) built.rig.anim?.raise();
    }
    if (old) {
      vis.group.remove(old);
      page.disposeFootBodyScene(old);
    }
    vis.group.add(built.scene);
    vis.soldierName = built.soldierName;
    vis.rig = built.rig;
    vis.weapon = built.weapon;
    vis.asked = built.asked;
    vis.clips = built.gaits;
    vis.kit = bot.kit ?? vis.kit;
    // The kit on his bones, and on nobody else's if he is gone by then.
    const scene = built.scene;
    // Local mod: kept, so the level's load can wait for the kit as well as
    // the body (map.html `botsLoaded`): online a helmet and packs arrive
    // seconds after the man (the owner, 2026-11-19, on 1942reforged.com).
    vis.dressed = Promise.resolve(page.soldierDress?.dress(scene, vis.kit, () => vis.rig?.scene === scene))
      .catch(err => console.warn(`bot kit for ${bot.name}:`, err));
    // Local mod (features/slung-primary): his kit's primary on his back while
    // he holds anything else. A replayed man's `kitPrimary` is the item in his
    // hands; his kit's own is `slingPrimary` (`replay-bodies.js`).
    slingPrimary({ root: scene, poses: botPoses, soldier: built.soldierName,
                   held: built.asked ?? built.weapon, primary: bot.slingPrimary ?? bot.kitPrimary,
                   current: () => vis.rig?.scene === scene,
                   shade: node => page.bindDynamicShading(node) })
      .catch(err => console.warn(`bot sling for ${bot.name}:`, err));
  }

  /**
   * The body follows the item in his hands: a bot whose fire behaviour
   * changed to his knife holds the knife, so its swing (`Ub_Fire` on the
   * knife grip, `extract_pose.py SWING_ACTIONS`) and a bayonet's thrust
   * (`Ub_AltFire`) play on the grip that has them. The old body stays drawn
   * until the new one has loaded.
   */
  function followHeld(vis, bot) {
    // A replayed man has no plans: `replay-bodies.js hold` names the item his
    // recording says he holds (and holds the swap while the timeline is
    // dragged, `swapDeferred`); a bot with neither is never swapped.
    if (bot.heldWeapon === undefined || bot.swapDeferred || vis.agony) return;
    const want = drawnWeaponOf(bot);
    if (!vis.rig || vis.swapping || !want || !vis.asked) return;
    // A kit taken off the ground (`replay-bodies.js bindKit`) changes what he
    // wears as well as what he holds: the new body is dressed in it.
    const kit = bot.kit ?? vis.kit;
    if (want.toLowerCase() === vis.asked.toLowerCase() && kit === vis.kit) return;
    vis.swapping = want;
    buildHeld(vis, bot, want).then(built => {
      vis.swapping = null;
      if (botVisuals.get(bot.playerId) !== vis) {
        if (built) page.disposeFootBodyScene(built.scene);
        return;
      }
      // Nothing to hold it in: he keeps the body he has, and is not asked
      // again for the same item.
      if (!built) { vis.asked = want; return; }
      wear(vis, bot, built);
    }, err => {
      vis.swapping = null;
      console.warn(`bot weapon for ${bot.name}:`, err);
    });
  }

  // --- seated ---------------------------------------------------------------

  /** Seated bodies (`seat-body.js`): the seat's pose glb, the arm IK, the
   *  slump. The same loader draws remote players in their seats. */
  const seatBodies = createSeatBodies({
    pose: (soldierName, pose) => botPoses.seat(soldierName, pose),
    shade: scene => page.bindDynamicShading(scene),
    get parent() { return botBodies.botRoot; },
    dispose: scene => page.disposeFootBodyScene(scene),
    get dresser() { return page.soldierDress ?? null; },
  });

  /** The seat `bot` holds, as `{ seat, anchor, rootId }`, or null. */
  function seatOfBot(bot) {
    // Local mod (airlift.js): a bot in a C-47's cabin sits on its bench, in
    // the C-47's own passenger pose.
    const bench = page.world?.airlift?.seatOf?.(bot.playerId);
    if (bench) return bench;
    const handle = page.vehicles?.seatOf(bot.playerId);
    if (!handle) return null;
    const seat = handle.seatInfo(handle.seatId);
    const anchor = seatAnchor(seat);
    return anchor ? { seat, anchor, rootId: handle.rootId } : null;
  }

  const disposeSeat = seat => seatBodies.dispose(seat);

  /** Local mod (features/performance-60fps): a seated body's parts under one
   *  group of their own, `seat.draw`, so the body can go undrawn while
   *  `seat.scene.visible` keeps meaning "he is drawn in his seat" to its
   *  readers (hits, the spectator). Every seated man was drawn and walked
   *  every frame at any range and behind the camera: on Wake with 64 bots
   *  about 23 men in boats and planes, 3,400 of the 3,500 nodes the bots
   *  drew. */
  function wrapSeatDraw(seat) {
    const draw = new THREE.Group();
    draw.name = 'seat-draw';
    while (seat.scene.children.length) draw.add(seat.scene.children[0]);
    seat.scene.add(draw);
    seat.draw = draw;
    lodMatrices(draw);
  }

  /** Whether a seated body is drawn: in the view (last frame's frustum,
   *  `updateBots`) and within the draw range, as a man on foot. */
  function seatInSight(seat, view) {
    if (!view) return true;
    const p = seat.scene.position;
    _cullSphere.center.set(p.x, p.y + BOT_CULL_UP, p.z);
    _cullSphere.radius = SEAT_CULL_RADIUS;
    const cam = page.camera.position;
    const dx = p.x - cam.x, dz = p.z - cam.z;
    const shown = dx * dx + dz * dz < view.drawRange * view.drawRange && _cullFrustum.intersectsSphere(_cullSphere);
    _cullSphere.radius = BOT_CULL_RADIUS;
    return shown;
  }

  /** The seated body for the bot's seat this frame, loading it on a change of
   *  seat. False while there is none to draw (yet). `view`: the frame's
   *  `{ drawRange }` when the frustum is set, else null (draw him). */
  function syncSeated(vis, bot, dt, view = null) {
    const held = seatOfBot(bot);
    if (!held) { disposeSeat(vis.seat); vis.seat = null; return false; }
    if (vis.seat?.anchor !== held.anchor) {
      disposeSeat(vis.seat);
      vis.seat = null;
      if (vis.seatLoading !== held.anchor) {
        vis.seatLoading = held.anchor;
        seatBodies.load(vis.soldierName, held.seat,
                        { dieClips: vis.clips, rootId: held.rootId, kit: vis.kit }).then(seat => {
          const still = seatOfBot(bot);
          if (!seat) return;
          if (vis.seatLoading !== held.anchor || still?.anchor !== held.anchor
              || botVisuals.get(bot.playerId) !== vis) { disposeSeat(seat); return; }
          vis.seat = seat;
          vis.seatLoading = null;
          // Local mod (60 fps): vehicle-detail.js culls a seated body's parts
          // too small to see, as it does a hull's.
          if (seat.scene) { seat.scene.userData.seatBody = true; wrapSeatDraw(seat); }
        });
      }
      return false;
    }
    vis.seat.scene.visible = true;
    // Local mod (features/performance-60fps): out of sight, his parts are not
    // drawn or walked (`wrapSeatDraw`) and his pose steps every fourth frame,
    // as a man on foot out of sight; he is put on his seat every frame, so
    // his stand-in and his hit capsules (`capsulesOf`) stay where he is.
    const shown = !SEAT_CULL.on || !vis.seat.draw || seatInSight(vis.seat, view);
    if (vis.seat.draw) vis.seat.draw.visible = shown;
    vis._seatAnimDt = (vis._seatAnimDt ?? 0) + dt;
    vis._seatAnimN = (vis._seatAnimN ?? 0) + 1;
    // Local mod (bot-crowd.js): in sight but far, ten times a second; a seated man hardly moves on his seat.
    const eye = page.camera?.position, at = vis.seat.scene.position;
    const farSeat = shown && BOT_CROWD.on && !!view && vis._seatAnimDt < BOT_CROWD.far
      && ((at.x - eye.x) ** 2 + (at.z - eye.z) ** 2) * _look.zoom2 > BOT_CROWD.nearRange * BOT_CROWD.nearRange;
    const animate = shown ? !farSeat : vis._seatAnimN >= 4;
    // The arms are pinned by `repinSeatBodies`, which every drawn seat gets
    // later this frame.
    seatBodies.step(vis.seat, vis._seatAnimDt, BOT_BODY_HEIGHT, { ik: false, animate });
    if (animate) { vis._seatAnimDt = 0; vis._seatAnimN = 0; }
    if (!shown) return true;
    // Local mod (round 7, features/bot-performance-plan): a seated man's sun
    // shadow by the same ranges as a man on foot, and never more than his
    // body's: most of it falls inside his hull's. Every seated man used to
    // cast whole, his gear a draw each, at any range (a Priest's crew alone
    // was dozens of the shadow pass's draws).
    const cam = page.camera?.position;
    const sp = vis.seat.scene.matrixWorld?.elements;
    const d2 = cam && sp ? (sp[12] - cam.x) ** 2 + (sp[14] - cam.z) ** 2 : 0;
    const casts = !(BOT_SHADOW_RANGE > 0) || d2 < BOT_SHADOW_RANGE * BOT_SHADOW_RANGE;
    vis._seatCastCheck = ((vis._seatCastCheck ?? Math.floor(Math.random() * 30)) + 1) % 30;
    castShadows(vis.seat.scene, casts ? 'body' : false, vis._seatCastCheck === 0);
    return true;
  }

  /**
   * Seated bodies back on their seats once the frame's presentation has
   * moved the hulls. `updateBotVisuals` runs in the world step, with every
   * hull on its tick's pose; `localLook.present` then draws them between
   * ticks, a tick's travel back. A body left where the step put it rides
   * that far ahead of its hull -- a Stuka's rear gunner a couple of metres
   * forward, through the pilot's eyes.
   */
  function repinSeatBodies() {
    const cam = page.camera?.position;
    const r2 = SEAT_IK_RANGE * SEAT_IK_RANGE;
    for (const vis of botVisuals.values()) {
      if (!vis.seat?.scene.visible || vis.seat.draw?.visible === false) continue;
      // Local mod: hands pinned to the wheel or the gun only where they can
      // be seen; past `SEAT_IK_RANGE` the seat clip's own grip stands.
      const p = vis.seat.scene.position;
      const ik = !cam || (p.x - cam.x) ** 2 + (p.y - cam.y) ** 2 + (p.z - cam.z) ** 2 < r2;
      seatBodies.repin(vis.seat, { ik });
    }
  }

  /**
   * Where a seated bot's stand-in body is (`referee.bodyAt`), in the
   * `{ x, y, z }`-at-the-feet form a man on foot is: null when his seat draws
   * nobody -- or half of him, whose torso is down a hatch -- and `undefined`
   * for anyone this does not draw seated, which leaves them on their soldier.
   */
  /**
   * A live bot's hit capsules this frame (`rig-capsules.js`): the seat's body
   * when he is drawn in one, his own on foot. Null for a bot not drawn -- the
   * referee then falls back to the stand-in sphere -- and for half a body down
   * a hatch, which `seatedBodyAt` keeps out of reach too.
   */
  botBodies.capsulesOf = playerId => {
    const vis = botVisuals.get(playerId);
    if (!vis) return null;
    if (vis._tier > 0 && !vis.bot?.vehicle) {
      // Local mod (bot-crowd.js): his bones alone, on his group where it stands now, once a frame.
      if (vis._bonesAt !== crowdFrame) {
        vis._bonesAt = crowdFrame;
        vis.group.updateWorldMatrix(true, false);
        updateBoneTree(vis.rig.scene);
      }
    } else freshMatrices(vis.rig?.scene);
    const table = page.soldierBody?.collisionBones;
    if (vis.bot?.vehicle) {
      if (!vis.seat || !vis.seat.scene.visible) return null;
      // An undrawn seated body's parts skip the matrix pass (`wrapSeatDraw`):
      // brought up to date here, on his seat as it stands now.
      if (vis.seat.draw?.__staleMatrices) {
        vis.seat.scene.updateWorldMatrix(true, false);
        freshMatrices(vis.seat.draw);
      }
      // Local mod: a man standing in a hatch (a tank's MG, half his body
      // drawn) is hit where he shows: the upper body's capsules. He was out
      // of reach altogether, and a sniper could not kill a gunner standing
      // still on a tank. A round's line test against the hull still stops
      // one that would have to pass through the armour.
      if (vis.seat.halfBody) return rigCapsules(vis.seat.scene, (table ?? []).filter(e => !LOWER_BODY.test(e.bone ?? '')));
      return rigCapsules(vis.seat.scene, table);
    }
    if (!vis.rig || !vis.group.visible) return null;
    return rigCapsules(vis.rig.scene, table);
  };

  botBodies.seatedBodyAt = playerId => {
    const vis = botVisuals.get(playerId);
    if (!vis?.bot?.vehicle) return undefined;
    if (!vis.seat) return null;
    return vis.seat.body;
  };

  // --- fire and reload ----------------------------------------------------

  /**
   * A round left `bot`'s weapon (the referee's `onShot`, once per round). The
   * torso plays the fire -- when the weapon firing is the one in his drawn
   * hands; a grenade thrown by a man drawn holding his rifle would swing the
   * rifle.
   */
  botBodies.botFired = bot => {
    const vis = botVisuals.get(bot?.playerId);
    if (!vis?.rig?.anim || bot.vehicle) return;
    const firing = bot.weaponAi?.name ?? null;
    if (firing && vis.weapon && firing.toLowerCase() !== vis.weapon.toLowerCase()) return;
    vis.shots++;
    // A pack's rounds let its torso clip run through (`soldier-actions.js`).
    // Local mod (features/m2-flamethrower): the M2 stays at the hip, no
    // torso fire (`foot-body.js` `stabFootBody`).
    if (!/m2flamethrower/i.test(vis.weapon ?? firing ?? '')) vis.rig.anim.fire({ hold: /medpack|repairpack/i.test(vis.weapon ?? firing ?? '') });
  };

  /**
   * `bot` thrust the bayonet under his rifle or stabbed with his knife's
   * alternate fire: a replayed body's recorded `Ub_AltFire<W>`, or a page
   * bot whose AI weapon fires on `PIAltFire` (bot-referee.js `pressAlt`,
   * XPack1's `No4Bayonet`). The torso's thrust, where the grip of the weapon
   * in his drawn hands has the clip.
   */
  botBodies.botStabbed = bot => {
    const vis = botVisuals.get(bot?.playerId);
    if (!vis?.rig?.anim || bot.vehicle) return false;
    return vis.rig.anim.altFire();
  };

  /**
   * `bot` was hurt and lives: the torso's hit state `name` (`Ub_HitChestStand`
   * and its kin, `gaits/hit.gait.glb`), which `BFSoldier::handleDamage` sets
   * on the upper machine alone (`SoldierActions.hit`). A replayed body's
   * recorded state; nothing on foot in a seat, and nothing in a tree whose
   * gaits carry no hit bundle. `recorded` when `name` is the state the
   * recording has him in. True when the torso took it.
   */
  botBodies.botHit = (bot, name, { recorded = false } = {}) => {
    const vis = botVisuals.get(bot?.playerId);
    if (!vis?.rig?.anim || bot.vehicle) return false;
    return vis.rig.anim.hit(name, { recorded });
  };

  /**
   * The trigger is held on a weapon whose rounds nobody sees: a replayed
   * wrench or medic's pack, where the recorded torso state is all there is
   * of its fire. The torso's fire starts whenever it is not already playing
   * one -- the engine enters a one-shot fire state again on every round
   * while the trigger stays down, and an automatic's loop just runs on.
   */
  botBodies.botFireHeld = bot => {
    const vis = botVisuals.get(bot?.playerId);
    if (vis?.rig?.anim?.upper?.action === 'fire') return;
    botBodies.botFired(bot);
  };

  /**
   * A reload began, as a replayed body's recording has it (the torso's own
   * reload state): the torso's reload for the weapon in his drawn hands,
   * unless it is reloading already -- a bolt-action's fire hands straight
   * over to its bolt.
   */
  botBodies.botReloaded = bot => {
    const vis = botVisuals.get(bot?.playerId);
    if (!vis?.rig?.anim || bot.vehicle) return;
    const held = bot.weaponAi?.name ?? null;
    if (held && vis.weapon && held.toLowerCase() !== vis.weapon.toLowerCase()) return;
    if (vis.rig.anim.upper.action === 'reload') return;
    vis.rig.anim.reload();
  };

  /** The bot's magazine for the weapon in his hands (`bot-referee.js`
   *  `magazineTick`): a reload that has just begun starts the torso's -- the
   *  clock coming off zero, or starting over (a fresh magazine change begun
   *  on the frame the last one ended). */
  function watchReload(vis, bot) {
    const name = bot.weaponAi?.name ?? null;
    const mag = name ? bot._mags?.get?.(name) : null;
    const left = mag && mag.reloadLeft > 0 ? mag.reloadLeft : 0;
    const began = left > 0 && (!vis.reloading || left > vis.reloadLeft + 1e-6);
    if (began && (!vis.weapon || name.toLowerCase() === vis.weapon.toLowerCase())) {
      vis.rig.anim?.reload();
    }
    vis.reloading = left > 0;
    vis.reloadLeft = left;
  }

  // --- corpses ----------------------------------------------------------------

  /** Bodies left behind: `{ name, family, scene, mixer, ttl, anchor, dispose }`.
   *  The human's seated corpse (`seat-pose.js`) joins the same list through
   *  `addCorpse`, so one clock runs every body down. */
  const corpses = [];
  botBodies.addCorpse = corpse => { corpses.push(corpse); };
  /** The scene of the latest body `playerId` left that still lies, or null
   *  (a replay's death cam frames it, replay-bodies.js `pelvisOf`). */
  botBodies.corpseOf = playerId => {
    for (let i = corpses.length - 1; i >= 0; i--) if (corpses[i].name === playerId) return corpses[i].scene;
    return null;
  };
  /** Local mod (features/bot-performance-plan, round 13): the bodies lying
   *  now by why each is not drawn through the rest batch (rest-batch.js), and
   *  how old the ones baked were when they were: the diagnostics report. */
  const batchedAges = [];
  const batchCost = { mergeMax: 0, max: 0, n: 0 };
  /** Each body: where it lies, its deck ride and state (`?shots`). */
  botBodies.corpseList = () => corpses.map(c => ({ name: c.name, age: c.age, at: c.scene?.position.toArray(),
    deck: c.deck === undefined ? 'unasked' : c.deck ? c.deck.node.name : null, moving: c.deck?.moving,
    batched: !!c.batched, doll: c.doll ? (c.doll.asleep ? 'asleep' : 'awake') : null, falling: !!(c.falling && !c.falling.done) }));
  botBodies.corpseStates = () => {
    const out = { total: corpses.length, batched: 0, seated: 0, noBody: 0, young: 0, awake: 0, moving: 0, retry: 0, ready: 0 };
    for (const c of corpses) {
      if (c.batched) { out.batched++; if (c.scene && !c.scene.visible) out.restHidden = (out.restHidden ?? 0) + 1; }
      else if (c.anchor) out.seated++;
      else if (!c.vis || !c.rig) out.noBody++;
      else if ((c.age ?? 0) < (c.doll ? CORPSE_BATCH_DOLL_SECONDS : CORPSE_SETTLE_SECONDS)) out.young++;
      else if (c.doll && !c.doll.asleep) out.awake++;
      else if ((c.falling && !c.falling.done) || c.thrown?.flying || (c.thrown?.fall && !c.thrown.fall.done)) {
        out.moving++;
        if (c.thrown?.flying) out.flying = (out.flying ?? 0) + 1;
        else out.falling = (out.falling ?? 0) + 1;
        if (!c.scene?.visible) out.movingUnseen = (out.movingUnseen ?? 0) + 1;
      }
      else if ((c.age ?? 0) - (c.batchTried ?? -1e9) <= 2) out.retry++;
      else out.ready++;
    }
    const a = [...batchedAges].sort((x, y) => x - y);
    out.bakedAtSeconds = a.length ? { median: +a[a.length >> 1].toFixed(1), p90: +a[Math.floor(a.length * 0.9)].toFixed(1), n: a.length } : null;
    // What a body's batching costs in its frame (ms): the merged mesh built, the bake, the whole of it.
    const rs = page.restBatch?.stats?.();
    out.batchMs = { mergeMax: +batchCost.mergeMax.toFixed(1), bakeMean: rs?.bakeMean ?? null, bakeMax: rs?.bakeMax ?? null, nearMax: +(rs?.nearMax ?? 0).toFixed(1), farMax: +(rs?.farMax ?? 0).toFixed(1), writeMax: +(rs?.writeMax ?? 0).toFixed(1), max: +batchCost.max.toFixed(1), n: batchCost.n };
    return out;
  };
  /** Take one body away now (a replay's recorded DestroyObject for it). */
  botBodies.disposeCorpse = scene => {
    const i = corpses.findIndex(c => c.scene === scene);
    if (i < 0) return;
    corpses[i].dispose();
    corpses.splice(i, 1);
  };

  /**
   * A body laid already lying, by no death this page watched: a replay's seek
   * onto bodies that are down, or a body the recording first scopes in after
   * its man is back (`replay-bodies.js` `lyingBodies`). `spec`: `name` (the
   * corpse list's, as `killBot` names his), `team`, `soldierTemplate`, `kit`,
   * `weapon`; `x`, `y`, `z`, `yaw` (his feet, the renderer's yaw) for a body
   * on the ground, or `seat` (`{ seatInfo, rootId }`) for one left in his
   * seat (DIE-11); `family`, the death to hold, else the one the engine
   * picks for `stance` (or the seat's). The death is held at its clip's end.
   * It lies until `disposeCorpse`, or `ttl` seconds. Returns the body's
   * group at once (empty until its figure has loaded).
   */
  botBodies.layCorpse = (spec = {}) => {
    const team = spec.team ?? 2;
    const group = new THREE.Group();
    group.name = `corpse ${spec.name ?? ''}`;
    botBodies.ensureRoot();
    botBodies.botRoot.add(group);
    const corpse = { name: spec.name, family: null, scene: group, mixer: null,
                     ttl: spec.ttl ?? Infinity, anchor: null, step: () => {}, gone: false,
                     dispose: () => {
                       corpse.gone = true;
                       corpse.release?.();
                       group.parent?.remove(group);
                     } };
    corpses.push(corpse);
    const soldierName = spec.soldierTemplate ?? soldierFor(team);
    const weapon = spec.weapon ?? BOT_WEAPON;
    const family = spec.family ?? deathFamily({ seated: !!spec.seat, stance: spec.stance ?? 'stand' });
    const settle = (step) => { for (let i = 0; i < CORPSE_SETTLE_STEPS; i++) step(0.1); };
    if (spec.seat) {
      Promise.resolve(botGaitClips(weapon)).then(clips => seatBodies.load(soldierName, spec.seat.seatInfo,
        { dieClips: clips ?? [], rootId: spec.seat.rootId ?? null, kit: spec.kit ?? null })).then(sb => {
        if (!sb) return;
        if (corpse.gone) { disposeSeat(sb); return; }
        seatBodies.slump(sb);
        settle(dt => sb.mixer.update(dt));
        sb.scene.visible = true;
        sb.scene.position.set(0, 0, 0);
        sb.scene.quaternion.identity();
        group.add(sb.scene);
        corpse.family = 'dieInVehicle';
        corpse.mixer = sb.mixer;
        corpse.anchor = sb.anchor;
        corpse.step = dt => sb.mixer.update(dt);
        corpse.release = () => disposeSeat(sb);
      }).catch(err => console.warn(`seat corpse ${spec.name}:`, err));
      return group;
    }
    group.position.set(spec.x ?? 0, spec.y ?? 0, spec.z ?? 0);
    _yawEuler.y = spec.yaw ?? 0;
    group.quaternion.setFromEuler(_yawEuler);
    (async () => {
      const tries = outfitCandidates({
        levelSoldier: soldierName, fallbackSoldier: BOT_SOLDIER[team] ?? BOT_SOLDIER[2],
        primary: weapon, pistol: BOT_WEAPON,
      });
      let pair = null, held = null;
      for (const [soldier, item] of tries) {
        pair = await botPosePair(soldier, item);
        if (pair) { held = item; break; }
      }
      if (!pair || corpse.gone) return;
      const [gaits, stateMachine] = await Promise.all([botGaitClips(held), page.footStateMachine?.() ?? null]);
      if (corpse.gone) return;
      const scene = skeletonClone(pair.scene);
      page.bindDynamicShading(scene);
      const rig = buildHalfBodyRig(scene, gaits, held, stateMachine) ?? buildStillRig(scene, pair.animations, gaits);
      const played = resolveDeathFamily(family, f => rig.hasDeath(f));
      if (!played) { page.disposeFootBodyScene(scene); return; }
      if (rig.anim) rig.anim.die(CORPSE_CLIPS[played].lower, CORPSE_CLIPS[played].upper);
      else playFamily(rig, played);
      settle(dt => rig.step({}, dt));
      const weaponNode = weaponNodeOf(scene, pair.weaponName ?? held, held);
      if (weaponNode) weaponNode.visible = false;   // `c_AsmHideWeapon`
      group.add(scene);
      page.soldierDress?.dress(scene, spec.kit ?? null, () => !corpse.gone)
        .catch(err => console.warn(`corpse kit ${spec.name}:`, err));
      corpse.family = played;
      corpse.mixer = rig.mixer;
      corpse.step = dt => rig.step({}, dt);
      corpse.release = () => { rig.mixer.stopAllAction(); page.disposeFootBodyScene(scene); };
    })().catch(err => console.warn(`corpse ${spec.name}:`, err));
    return group;
  };

  /**
   * The bot has just died: pick the engine's death and leave the body playing
   * it. `opts.seated` is whether he died in his seat (`referee.damageLanded`);
   * `opts.family`, a death the engine is known to have chosen (a replay's
   * recorded die state), is played instead of choosing one. `opts.ttl`, the
   * seconds the body lies, in place of the corpse clock (a replay whose
   * recording says when the server destroys it passes Infinity and calls
   * `disposeCorpse`).
   * The bot's own visual is rebuilt for the respawn, so the corpse keeps its
   * full `CORPSE_SECONDS` however soon he is back.
   */
  botBodies.killBot = (bot, opts = {}) => {
    const vis = botVisuals.get(bot.playerId);
    if (!vis) return null;
    // Local mod: killed by his hull's destruction, he goes with it: no body
    // thrown out, no ragdoll, nothing severed (the engine leaves no crew
    // body by a wreck; the owner's landing craft scattered them).
    if (opts.inHull) {
      vis.group.visible = false;
      if (vis.canopy) vis.canopy.scene.visible = false;
      disposeSeat(vis.seat);
      vis.seat = null;
      vis.seatLoading = null;
      return 'dieInVehicle';
    }
    const soldier = page.world?.player(bot.playerId)?.soldier ?? null;
    const family = opts.family ?? deathFamily({
      seated: !!opts.seated,
      parachuteOpen: !!soldier?.chute?.open,
      swimming: !!soldier?.swim?.swimming,
      freeFall: soldier?.chute?.state === PARA_FALLING,
      stance: soldier?.stance ?? bot.stance ?? 'stand',
      hit: page.world?.armorOf(bot.playerId)?.lastHit ?? null,
      yaw: vis.yawCur,
    });
    vis.group.visible = false;
    if (vis.canopy) vis.canopy.scene.visible = false;

    if (family === 'dieInVehicle') {
      const seat = vis.seat;
      vis.seat = null;
      vis.seatLoading = null;
      if (!seat) return family;
      seatBodies.slump(seat);
      if (seat.scene) seat.scene.userData.corpse = true;
      corpses.push({ name: bot.playerId, family, scene: seat.scene, mixer: seat.mixer,
                     ttl: opts.ttl ?? Math.max(CORPSE_MIN_SECONDS, corpseSeconds(page.soldierBody)), anchor: seat.anchor,
                     dispose: () => disposeSeat(seat) });
      return family;
    }

    // Local mod: out of a hull that blew up. His body was last drawn up in the
    // seat, and he floated there; he goes down where the referee put him, on
    // the ground (the exit point can be as high as the hatch).
    let feetY = soldier?.y ?? null;
    // Local mod: a man killed in a plane (or anywhere above the ground) falls
    // to it. The look down used to stop at 80 m, so a pilot shot higher was
    // laid out where he died, in the air (the owner's play test).
    let fall = null;
    // Any man killed above the ground: out of a seat, out of a hull that blew
    // up around him (the death reaches here unseated), off a parachute. A man
    // a blast threw keeps the flight it gave him (`followThrow`).
    const seatedDeath = !!(vis.seat || bot.vehicle || opts.seated);
    if (soldier && Number.isFinite(soldier.y) && !soldier.body?.knockback?.stamped) {
      const ground = groundBelow(soldier.x, soldier.y, soldier.z);
      if (ground !== null && soldier.y - ground > CORPSE_FALL_MIN) {
        fall = { y: soldier.y, vy: Math.min(0, soldier.body?.velocity?.y ?? 0), ground };
        feetY = ground;
        vis.group.position.set(soldier.x, fall.y, soldier.z);
      } else if (seatedDeath) {
        feetY = ground ?? soldier.y;
        vis.group.position.set(soldier.x, feetY, soldier.z);
      }
    }
    disposeSeat(vis.seat);
    vis.seat = null;
    const played = vis.rig ? resolveDeathFamily(family, f => vis.rig.hasDeath(f)) : null;
    if (!played) return family;
    // The body stays where it was drawn, on the heading it fell on; the group
    // goes to the corpse list and the bot gets a fresh one for the respawn.
    // The half-body rig carries the fall in from wherever the bones stood
    // (`setMorphFactor 20` on the die states), the still rig cuts to it.
    const { group, rig } = vis;
    // Local mod: near the camera, with a ragdoll free, the body falls as
    // the blow and the ground take it (ragdoll.js) from the pose he stood in;
    // otherwise the engine's death clip.
    const cam = page.camera;
    const near = !fall && !!cam && group.position.distanceTo(cam.position) < RAGDOLL.range;
    let doll = null;
    if (RAGDOLLS_ON && near && ragdollSlot() && RAGDOLL_FAMILIES.test(played)) {
      // The mixer is no longer stepped, NOT stopped: stopping an action
      // restores its bones' original state, the standing pose, so a man shot
      // lying stood up before he fell (the owner's play test).
      vis.group.visible = true;
      rig.scene.visible = true;
      const v = soldier?.body?.velocity;
      doll = createRagdoll(group, {
        velocity: v ? [v.x, v.y, v.z] : null,
        hit: page.world?.armorOf(bot.playerId)?.lastHit ?? null,
        feetY,
        collider: page.world?.collider ?? null,
      });
    }
    if (!doll) {
      if (rig.anim) rig.anim.die(CORPSE_CLIPS[played].lower, CORPSE_CLIPS[played].upper);
      else playFamily(rig, played);
    }
    if (rig.weaponNode) rig.weaponNode.visible = false;   // `c_AsmHideWeapon`
    showSling(rig.scene, false);   // and the gun on his back (features/slung-primary)
    // Local mod: the wound that killed him takes what it takes off the
    // ragdoll, and the body bleeds where it rests (gore.js).
    page.gore?.death(bot.playerId, { doll, scene: rig.scene, group });
    vis.group.visible = true;
    rig.scene.visible = true;   // a body culled out of the last frame's view falls in view
    // A man the blast that killed him has thrown is still flying: his body is
    // stepped until he respawns, and its `Knockback` takes the corpse through
    // the dead flight to the landing it holds (`knockback.js`, KNOCK-1/2).
    // Local mod (round 14): not a ragdoll's: the ragdoll carries the throw
    // itself and its step never reads this, so the flag stayed up for good and
    // the body counted as in flight all its life: never batched
    // (rest-batch.js), stepped whenever in view (10-16 of the owner's 24-30
    // bodies lying).
    const thrown = { body: soldier?.body ?? null, family: null, flying: !doll && !!soldier?.body?.knockback };
    group.userData.corpse = true;   // draw-count.js counts it as one
    corpses.push({ name: bot.playerId, family: played, scene: group, mixer: rig.mixer, vis, rig, doll,
                   // Not a ragdoll: the corpse clock checks the ground under it
                   // (`settleLoose`), so nothing leaves it in the air.
                   loose: !doll, thrown, falling: fall,
                   step: doll ? dt => doll.step(dt)
                     : fall ? dt => { fallCorpse(fall, group, dt); rig.step({}, dt); }
                     : dt => { followThrow(thrown, group, rig, dt); rig.step({}, dt); },
                   ttl: opts.ttl ?? Math.max(CORPSE_MIN_SECONDS, corpseSeconds(page.soldierBody)), anchor: null,
                   dispose: () => {
                     doll?.release();
                     rig.mixer.stopAllAction();
                     botBodies.botRoot.remove(group);
                     page.disposeFootBodyScene(rig.scene);
                   } });
    removeCanopy(vis);
    botVisuals.delete(bot.playerId);
    ensureBotVisual(bot);
    return played;
  };

  /**
   * Local mod (burning.js, features/m2-flamethrower): a burning man gives up
   * the fight; his body plays the burn agony (`BURN_CLIPS`, the owner's
   * Mixamo clip) until he dies in it, his gun gone from his hands. The
   * seconds the clip runs, or 0 when this body cannot play it (no bundle,
   * the still rig, no body yet): he burns to death on his feet instead.
   */
  /** Local mod (burning.js): the gun a burning man lets go of, falling from
   *  his hands to the ground and lying there `DROPPED_GUN.seconds`. A copy
   *  of the held one (its geometry and materials shared), in the world. */
  const DROPPED_GUN = { seconds: 30, gravity: 9.81, max: 16 };
  const droppedGuns = [];
  function dropGun(node) {
    if (!node || !botBodies.botRoot) return;
    node.updateWorldMatrix(true, false);
    let gun;
    try { gun = node.clone(); } catch { return; }   // the gun just vanishes, as before
    gun.visible = true;
    node.matrixWorld.decompose(gun.position, gun.quaternion, gun.scale);
    botBodies.botRoot.add(gun);
    const g = groundBelow(gun.position.x, gun.position.y, gun.position.z);
    droppedGuns.push({ gun, vy: 0.6, ground: g ?? gun.position.y - 1.2, age: 0, landed: false,
      spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
      rate: 4 + Math.random() * 4 });
    while (droppedGuns.length > DROPPED_GUN.max) botBodies.botRoot.remove(droppedGuns.shift().gun);
  }
  function stepDroppedGuns(dt) {
    for (let i = droppedGuns.length - 1; i >= 0; i--) {
      const d = droppedGuns[i];
      d.age += dt;
      if (d.age > DROPPED_GUN.seconds) { botBodies.botRoot?.remove(d.gun); droppedGuns.splice(i, 1); continue; }
      if (d.landed) continue;
      d.vy -= DROPPED_GUN.gravity * dt;
      d.gun.position.y += d.vy * dt;
      d.gun.rotateOnWorldAxis(d.spin, d.rate * dt);
      if (d.gun.position.y <= d.ground + 0.06) { d.gun.position.y = d.ground + 0.06; d.landed = true; }
    }
  }

  /** His drawn body's scene, alive (burn-body.js chars it). */
  botBodies.bodyScene = playerId => botVisuals.get(playerId)?.rig?.scene ?? null;
  botBodies.agony = (playerId, clips) => {
    const vis = botVisuals.get(playerId);
    const anim = vis?.rig?.anim;
    if (!anim || vis.agony || !anim.rig.has(clips.lower) || !anim.rig.has(clips.upper)) return 0;
    vis.flinch?.undo();
    anim.die(clips.lower, clips.upper);
    vis.agony = true;
    dropGun(vis.rig.weaponNode);
    if (vis.rig.weaponNode) vis.rig.weaponNode.visible = false;
    showSling(vis.rig.scene, false);
    return Math.max(anim.rig.duration(clips.lower), anim.rig.duration(clips.upper));
  };

  /**
   * Local mod (bot-referee.js `BOT_HANDS`): whether `playerId`'s drawn body
   * holds `name` -- its swap to it done, or tried and fallen back (a grenade
   * the tree has no pose for). True with nothing drawn yet to wait on.
   */
  botBodies.holds = (playerId, name) => {
    const vis = botVisuals.get(playerId);
    if (!vis?.rig || !name) return true;
    if (vis.swapping) return false;
    return String(vis.asked ?? '').toLowerCase() === String(name).toLowerCase();
  };

  /**
   * Local mod: a bot who survived a wound flinches (hit-flinch.js): `opts`
   * the referee's (`hit`, `splash`, `raw`), `at` a blast's centre, `maxHp`
   * his full hit points.
   */
  botBodies.flinch = (playerId, opts = {}, at = null, maxHp = 30) => {
    const vis = botVisuals.get(playerId);
    if (!vis?.rig?.scene || vis.seat) return false;
    if (vis.flinchScene !== vis.rig.scene) {
      vis.flinch = createFlinch(vis.rig.scene);
      vis.flinchScene = vis.rig.scene;
    }
    let dir = null;
    if (opts.splash && at) {
      const p = vis.group.position;
      dir = { x: p.x - (at[0] ?? at.x), z: p.z - (at[2] ?? at.z) };
    } else if (opts.hit?.travel) dir = { x: opts.hit.travel[0], z: opts.hit.travel[2] };
    const share = (Number.isFinite(opts.raw) ? opts.raw : 0) / (maxHp > 0 ? maxHp : 30);
    vis.flinch.start(opts.splash ? 'torso' : flinchPart(opts.hit?.bone), dir, share);
    return true;
  };

  /** The still rig's family for an explosion state: its own key, but the two
   *  dead landings are corpses (`CORPSE_CLIPS`, `EXPLOSION_DEATHS`). */
  const STILL_EXPLOSION_FAMILY = Object.freeze({
    landFront: 'explosionLandFront', landBack: 'explosionLandBack',
  });

  /**
   * A corpse a blast has thrown, every frame until his body is put back on a
   * flag: drawn where the body is (it is stepped dead until the respawn, and
   * the push is still in it), in whichever explosion state its `Knockback`
   * holds -- the dead flight, a bounce off a wall, then the landing a corpse
   * holds for the rest of its time (KNOCK-1, KNOCK-2). A push too weak to
   * throw him moves him in his death clip, as the engine's corpse is moved.
   * A respawn resets the machine (`SoldierBody.place`), and the corpse stays
   * where it last lay.
   */
  /** The highest of the terrain and any static under (x, y, z), or null when
   *  there is none at all. Local mod: not the sea, which a body sinks through
   *  to the bed (`fallCorpse`); it lay on the surface as if on land (the
   *  owner, 2026-11-18). */
  function groundBelow(x, y, z) {
    const collider = page.world?.collider;
    if (!collider) return null;
    let ground = collider.heightfield ? collider.heightfield.height(x, z) : collider.surfaceHeight?.(x, z);
    if (!Number.isFinite(ground)) ground = null;
    const below = (collider.castSolid ?? collider.cast)?.call(collider, x, y + 1, z, 0, -1, 0, 4000, -1);
    if (below && Number.isFinite(below.t)) {
      const hitY = y + 1 - below.t;
      if (ground === null || hitY > ground) ground = hitY;
    }
    return ground !== null && ground <= y + 1 ? ground : null;
  }

  /** A dead man dropping to the ground under him: Earth's gravity, the air's
   *  drag on a falling body (about 55 m/s at the most). */
  function fallCorpse(fall, group, dt) {
    if (fall.done) return;
    // Local mod: under water it sinks slowly instead (ragdoll.js
    // `RAGDOLL.water`, the owner, 2026-11-18: "should sink").
    const water = page.world?.collider?.waterLevel;
    if (Number.isFinite(water) && fall.y < water) fall.vy = sinkSpeed(fall.vy, dt);
    else fall.vy = Math.max(fall.vy - 9.81 * dt, -55);
    fall.y += fall.vy * dt;
    if (fall.y <= fall.ground) { fall.y = fall.ground; fall.done = true; }
    group.position.y = fall.y;
  }

  /** Where a thrown corpse's flight ended early (the knockback cleared, or
   *  the body reused for the respawn, or no longer stepped) it was left in
   *  the air, where the flight had got to (the owner, 2026-11-15: "floating
   *  dead bodies"). It drops from there to the ground under it instead. */
  function landThrow(thrown, group) {
    thrown.flying = false;
    const p = group.position;
    const ground = groundBelow(p.x, p.y, p.z);
    if (ground !== null && p.y - ground > CORPSE_REST_GAP) thrown.fall = { y: p.y, vy: 0, ground };
  }

  function followThrow(thrown, group, rig, dt = 0) {
    if (thrown.fall) { fallCorpse(thrown.fall, group, dt); return; }
    if (!thrown.flying) return;
    const body = thrown.body;
    const kb = body?.knockback;
    if (!kb?.stamped) { landThrow(thrown, group); return; }
    const family = kb.family;
    if (family && family !== thrown.family) {
      thrown.family = family;
      const pair = EXPLOSION_CLIPS[family];
      if (rig.anim) rig.anim.die(pair.lower, pair.upper);
      else {
        const still = STILL_EXPLOSION_FAMILY[family] ?? family;
        if (rig.families[still]) playFamily(rig, still);
      }
    }
    const p = body.position, q = body.previous;
    const a = Number.isFinite(page.presentAlpha) ? page.presentAlpha : 1;
    const x = q.x + (p.x - q.x) * a, y = q.y + (p.y - q.y) * a, z = q.z + (p.z - q.z) * a;
    const g = group.position;
    const moved = Math.hypot(x - g.x, y - g.y, z - g.z);
    // The body put somewhere else in one step is the respawn, not the flight:
    // the corpse stays where it was and comes down there.
    if (moved > CORPSE_THROW_JUMP) { landThrow(thrown, group); return; }
    // A flight that has stopped moving in the air has stopped being stepped.
    thrown.still = moved < 1e-4 ? (thrown.still ?? 0) + dt : 0;
    g.set(x, y, z);
    if (thrown.still > CORPSE_THROW_STALL) landThrow(thrown, group);
  }

  /** The corpse clock's net under every body that is not a ragdoll and not in
   *  a seat: twice a second, a body with nothing under it (what it lay on
   *  went away: a hull, a wreck) drops to the ground below. */
  function settleLoose(c, dt) {
    if (!c.loose || c.anchor) return;
    if (c.falling && !c.falling.done) return;
    if (c.thrown?.flying || (c.thrown?.fall && !c.thrown.fall.done)) return;
    c.restCheck = (c.restCheck ?? 0) + dt;
    if (c.restCheck < 0.5) return;
    c.restCheck = 0;
    const p = c.scene.position;
    const ground = groundBelow(p.x, p.y, p.z);
    if (ground === null || p.y - ground <= CORPSE_REST_GAP) return;
    const fall = { y: p.y, vy: 0, ground };
    c.falling = fall;
    const inner = c.step;
    c.step = dt2 => { fallCorpse(fall, c.scene, dt2); if (fall.done) c.step = inner; inner?.(dt2); };
  }

  // --- the canopy ---------------------------------------------------------

  /** The canopy asset once it is in (`page.canopyAsset`, one load for the
   *  page), shared by every body. It is asked for with the first body drawn,
   *  so a man first seen with his chute already opening (a replay joined
   *  under a canopy: `Lb_ParachuteOpen` with no fall before it) has his
   *  canopy on that very frame. */
  let canopyReady = null;
  let canopyAsked = false;
  function askCanopy() {
    if (canopyAsked || !page.canopyAsset) return;
    canopyAsked = true;
    Promise.resolve(page.canopyAsset()).then(asset => { canopyReady = asset ?? null; },
      err => console.warn('bot canopy:', err));
  }

  /** The canopy asset, cloned for one soldier: its opening plays once and
   *  holds, its idle loops, both parked until `syncCanopy` picks one (the
   *  discipline `foot-body.js` keeps for the human's own). */
  function buildCanopy(asset) {
    const scene = skeletonClone(asset.scene);
    page.bindDynamicShading(scene);
    // The asset was painted for the level it loaded on and is kept for the
    // page; this copy wears the level it opens over (`level-skin.js`).
    void wearPagePaint(scene);
    scene.traverse(obj => { if (obj.isSkinnedMesh) obj.frustumCulled = false; });
    const mixer = new THREE.AnimationMixer(scene);
    const actions = {};
    for (const clip of asset.animations ?? []) {
      const a = mixer.clipAction(clip);
      if (clip.name === 'open') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      else a.setLoop(THREE.LoopRepeat, Infinity);
      a.play();
      a.setEffectiveWeight(0);
      a.paused = true;
      actions[clip.name] = a;
    }
    scene.visible = false;
    botBodies.botRoot?.add(scene);
    const attach = Array.isArray(asset.attach) && asset.attach.length === 3 ? asset.attach : [0, 0.3, 0];
    return { scene, mixer, actions, attach, want: null };
  }

  /** A soldier's canopy, gone with his body. The clone shares the cached
   *  asset's geometry, which stays for the next one. */
  function removeCanopy(vis) {
    const c = vis?.canopy;
    if (!c) return;
    c.mixer.stopAllAction();
    botBodies.botRoot?.remove(c.scene);
    vis.canopy = null;
  }

  /**
   * The canopy over a soldier whose chute is open: the `Parachute` child
   * every soldier template carries (`addTemplate Parachute` at `0/0.3/0` in
   * `CommonSoldierData.inc`, `parachute.canopy.glb`), drawn only while the
   * chute is carrying him -- state bit `0x10`, set and cleared by
   * `setIsParachuting` (`0x08276f90`), the page's `Parachute.open` -- and
   * playing its opening while his legs play `Lb_ParachuteOpen`, its idle
   * after (`knockback.js` `canopyClipFor`), each by the state his legs are
   * in, whatever came before. The offset is from his origin, a metre over
   * the feet the body is drawn at (`soldier-body.js` `canopyPosition`, the
   * human's canopy's place too).
   */
  function syncCanopy(vis, bot, held, dt) {
    const soldier = page.world?.player(bot.playerId)?.soldier;
    const clip = canopyNext(canopyClipFor(Boolean(soldier?.chute?.open), held?.lower ?? null),
      vis.canopy?.want ?? null, vis.canopy?.actions?.open);
    if (!vis.canopy) {
      askCanopy();
      if (!clip || !canopyReady) return;
      vis.canopy = buildCanopy(canopyReady);
    }
    const c = vis.canopy;
    c.scene.visible = Boolean(clip) && vis.group.visible;
    if (!clip) {
      c.want = null;
      return;
    }
    const p = vis.group.position;
    canopyPosition(p.x, p.y, p.z, c.attach, c.scene.position);
    c.scene.quaternion.copy(vis.group.quaternion);
    if (clip !== c.want) {
      c.want = clip;
      for (const [name, a] of Object.entries(c.actions)) {
        a.setEffectiveWeight(name === clip ? 1 : 0);
        if (name === clip) { a.paused = false; a.reset(); a.play(); }
      }
    }
    c.mixer.update(dt);
  }

  /** The seat anchors a live occupant holds this frame, whose corpse must go:
   *  a new man in the seat is where the old one slumped. */
  function occupiedAnchors() {
    const held = new Set();
    for (const handle of page.vehicles?.seated?.values?.() ?? []) {
      const anchor = seatAnchor(handle.seatInfo(handle.seatId));
      if (anchor) held.add(anchor);
    }
    return held;
  }

  const inView = node => { for (let n = node; n; n = n.parent) if (!n.visible) return false; return true; };

  /** A body's meshes cast shadows or not, switched only when it changes. */
  /** `on`: true (all of him), false (none) or 'body' (his body's skinned
   *  mesh alone, `BOT_SHADOW_DETAIL`). */
  function castShadows(scene, on, force = false) {
    if (!force && scene.userData.__casts === on) return;
    scene.userData.__casts = on;
    // The body: his largest skinned mesh that casts (or did), with the rest of
    // the mesh it is a primitive of, and his head's largest. Local mod
    // (round 10): the largest alone was one of the body's two primitives
    // (`RussBody_1`, `GerBody`: the jacket), and a man past 15 m on his parts,
    // or in a seat, cast a torso floating above the ground (the owner).
    const body = new Set();
    if (on === 'body') {
      let best = 0, top = null, headBest = 0, head = null;
      const candidates = [];
      scene.traverse(o => {
        if (!o.isSkinnedMesh || !(o.castShadow || o.userData.__castWas)) return;
        candidates.push(o);
        const n = o.geometry?.attributes?.position?.count ?? 0;
        if (n > best) { best = n; top = o; }
        if (/face|head/i.test(o.name) && n > headBest) { headBest = n; head = o; }
      });
      if (top) {
        const stem = s => String(s ?? '').replace(/_\d+$/, '');
        const own = stem(top.name);
        for (const o of candidates) if (stem(o.name) === own && o.parent === top.parent) body.add(o);
        body.add(top);
      }
      if (head) body.add(head);
    }
    // What it cast is remembered as it is switched off, and only a cast:
    // `gfx-lab.js` `flagCasters` flags new meshes a second late, and a flag it
    // sets is never taken back here.
    scene.traverse(o => {
      if (!o.isMesh) return;
      if (on === true || (on === 'body' && body.has(o))) { if (o.userData.__castWas) o.castShadow = true; return; }
      o.userData.__castWas = o.castShadow || !!o.userData.__castWas;
      o.castShadow = false;
    });
  }

  // --- bodies at rest, batched (rest-batch.js) -------------------------------

  /** A cheap fingerprint of a body's nodes as they stand: their places, turns
   *  and scales, which are shown, and how many there are. A gore cut (a bone
   *  shrunk), a stump hung on, a helmet knocked off or a nudge all change it. */
  function restSig(c) {
    let s = 0, n = 0;
    c.scene.traverse(o => {
      n++;
      const p = o.position, q = o.quaternion, k = o.scale;
      s += (p.x + 2 * p.y + 3 * p.z + 5 * q.x + 7 * q.y + 11 * q.z + 13 * q.w + 17 * k.x + 19 * k.y + 23 * k.z) * (1 + (n % 7));
      if (o !== c.scene && !o.visible) s += 1000 * n;
    });
    return s + n * 1e6;
  }

  /** Bake a body at rest into its cell's batch: false if it could not be. */
  function batchCorpse(c) {
    const rb = page.restBatch;
    if (!rb || !c.rig?.scene || !c.vis) return false;
    // Local mod (burn-body.js): a charred body keeps its own black materials
    // and its fire; the batch would draw him on the kit's own.
    if (c.rig.scene.userData.charred) { c.batchTried = c.age; return false; }
    // His parts back from his merge, and every matrix brought up to date.
    botMerge.sync(c.vis, null);
    c.rig.scene.__bonesOnly = false;
    c.scene.updateMatrixWorld(true);
    if (c.rig.scene.__baseUpdateMatrixWorld) { c.rig.scene.__baseUpdateMatrixWorld(true); c.rig.scene.__staleMatrices = false; }
    const parts = [];
    c.scene.traverse(o => {
      if (!o.isMesh) return;
      for (let n = o; n && n !== c.scene; n = n.parent) if (!n.visible) return;
      const m = o.layers.mask;
      if (m !== 1 && m !== 1 << DETAIL_LAYER) return;
      parts.push({ mesh: o, casts: !o.userData?.noCast && (o.castShadow || !!o.userData?.__castWas) });
    });
    c.scene.getWorldPosition(_restAt);
    // Far off he is drawn as his merged mesh is, on his kit's atlas.
    const t0 = performance.now();
    // A dead man's parts seldom match his living merge's (the gun he dropped), so the shape is often built new: up to
    // 12 ms. Built so, the bake waits for his next look (a quarter second), each in a frame of its own.
    let far = c.batchFar?.sig === c.preSig ? c.batchFar.mesh : null;
    if (c.batchFar && !far) c.batchFar.mesh?.skeleton?.dispose();
    c.batchFar = null;
    if (!far) {
      far = botMerge.meshFor(c.vis);
      if (far && performance.now() - t0 > 2) { c.batchFar = { mesh: far, sig: c.preSig }; return 'later'; }
    }
    const t1 = performance.now();
    batchCost.mergeMax = Math.max(batchCost.mergeMax, t1 - t0);
    // The bake in slices, about `BATCH_SLICE_MS` a frame (rest-batch.js `begin`): a body was 1-2 ms, its worst 9-12 ms
    // in one frame. He stays on his own parts, unmerged, until the last slice puts him in the batch.
    const job = rb.begin(c, parts, far, _restAt);
    if (!job) { far?.skeleton?.dispose(); c.batchTried = c.age; return false; }
    c.batchJob = { job, far, parts, sig: c.preSig, t0 };
    return advanceBatch(c);
  }

  /** The next slice of `c`'s bake: 'later' while it runs, then true (in the batch) or false. */
  function advanceBatch(c) {
    const pending = c.batchJob;
    // Moved since it began: what is baked so far is his old pose.
    if (!c.vis || !c.rig?.scene || restSig(c) !== pending.sig) { cancelBatch(c); return false; }
    const r = pending.job.step(BATCH_SLICE_MS);
    if (r === 'more') return 'later';
    c.batchJob = null;
    pending.far?.skeleton?.dispose();
    batchCost.max = Math.max(batchCost.max, performance.now() - pending.t0); batchCost.n++;
    const ok = r === true, parts = pending.parts;
    if (!ok) { c.batchTried = c.age; return false; }
    c.batched = true;
    // Local mod (`REST_HIDE`): every mesh of his baked, or some left to draw.
    c.wholeBaked = page.restBatch.bakedCount(c) >= parts.length;
    if (!c.batchedOnce) { c.batchedOnce = true; batchedAges.push(c.age ?? 0); if (batchedAges.length > 200) batchedAges.shift(); }
    c.batchSig = restSig(c);
    c.batchCheck = Math.random() * 0.25;
    // What could not be baked (nothing, as a rule) still draws.
    c.scene.visible = true;
    if (!c.batchDispose) {
      const dispose = c.dispose;
      c.dispose = () => { page.restBatch?.remove(c, 'corpse gone'); dispose(); };
      c.batchDispose = true;
    }
    return true;
  }
  const _restAt = new THREE.Vector3();
  const BATCH_SLICE_MS = 1.5;
  function cancelBatch(c) {
    const pending = c.batchJob;
    if (!pending) return;
    c.batchJob = null;
    pending.job.cancel();
    pending.far?.skeleton?.dispose();
    c.batchTried = c.age;
  }

  function unbatchCorpse(c, why) {
    page.restBatch?.remove(c, why);
    c.batched = false;
    c.wholeBaked = false;
    restShow(c, true);
    c.batchTried = c.age;
    // Its shadow flags are worked out again (`castShadows`).
    if (c.scene) c.scene.userData.__casts = undefined;
  }

  /** Local mod (`REST_HIDE`): a batched body in or out of the scene's walks. */
  function restShow(c, on) {
    if (c.scene) c.scene.visible = on;
    const rs = c.rig?.scene;
    if (rs && rs.__restFrozen === on) { rs.__restFrozen = !on; if (!on) rs.__staleMatrices = true; }
  }
  /** Each frame for a batched body: hidden when baked whole, culled by view
   *  when parts of it still draw on their own. */
  function restCull(c, frustum, drawRange) {
    if (!REST_HIDE.on || c.anchor || !c.scene || page.restBatch?.drawing === false) { restShow(c, true); return; }
    if (c.wholeBaked) { restShow(c, false); return; }
    let shown = true;
    if (frustum) {
      const p = c.scene.position, cam = page.camera.position;
      const dx = p.x - cam.x, dz = p.z - cam.z;
      _cullSphere.center.set(p.x, p.y + 0.5, p.z);
      _cullSphere.radius = CORPSE_CULL_RADIUS;
      shown = dx * dx + dz * dz < drawRange * drawRange && frustum.intersectsSphere(_cullSphere);
    }
    restShow(c, shown);
  }

  /** Why a batched body no longer lies as it was baked (its ragdoll awake,
   *  falling or thrown, or, four times a second, its nodes changed), or null. */
  function batchHolds(c, dt) {
    if (c.doll && !c.doll.asleep) return 'woke';
    if ((c.falling && !c.falling.done) || c.thrown?.flying || (c.thrown?.fall && !c.thrown.fall.done)) return 'fell';
    c.batchCheck += dt;
    if (c.batchCheck < 0.25) return null;
    c.batchCheck = 0;
    return restSig(c) === c.batchSig ? null : 'changed';
  }

  function stepCorpses(dt) {
    if (!corpses.length) return;
    let bakes = 1;
    const held = occupiedAnchors();
    const cam = page.camera;
    const cull = !!cam?.projectionMatrix;
    const fogFar = page.scene?.fog?.far;
    const drawRange = Number.isFinite(fogFar) && fogFar > 0 ? Math.min(BOT_DRAW_RANGE, fogFar + BOT_FOG_SLACK) : BOT_DRAW_RANGE;
    if (cull) {
      _cullMatrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      _cullFrustum.setFromProjectionMatrix(_cullMatrix);
    }
    for (let i = corpses.length - 1; i >= 0; i--) {
      const c = corpses[i];
      c.ttl -= dt;
      c.age = (c.age ?? 0) + dt;
      // Local mod: nor does a man slumped in a seat outlive the hull he sat in.
      if (c.ttl <= 0 || (c.anchor && (held.has(c.anchor) || !inView(c.anchor)))) {
        c.dispose();
        corpses.splice(i, 1);
        continue;
      }
      if (c.anchor) {
        c.anchor.getWorldPosition(c.scene.position);
        c.anchor.getWorldQuaternion(c.scene.quaternion);
      }
      // Local mod (deck-ride.js): a body on a hull's deck goes with the hull.
      // Asked once, where he fell; a batched body comes out of its cell while
      // the deck moves.
      if (c.deck === undefined && c.scene && !c.anchor) {
        const p = c.scene.position;
        const node = deckUnder(page.world?.collider, p.x, p.y, p.z);
        c.deck = node ? deckRide(node) : null;
      }
      if (c.deck) {
        if (!stepDeckRide(c.deck, c.scene, c.doll, dt)) c.deck = null;
        else if (c.deck.moving === 0 && c.batched) unbatchCorpse(c, 'deck');
      }
      // Local mod (features/bot-performance-plan, round 10): a body at rest is
      // drawn with every other lying in its cell (rest-batch.js); the moment
      // anything about it moves it is taken out and drawn on its parts again.
      if (c.batched) {
        const why = batchHolds(c, dt);
        if (!why) { restCull(c, cull ? _cullFrustum : null, drawRange); settleLoose(c, dt); continue; }
        unbatchCorpse(c, why);
      }
      // Local mod (big battles): out of view, not drawn; settled and out of
      // view, not stepped either. A body in a seat goes with its hull.
      let shown = true;
      let d2 = 0;
      if (cam && c.scene && !c.anchor) {
        const p = c.scene.position;
        const dx = p.x - cam.position.x, dz = p.z - cam.position.z;
        d2 = dx * dx + dz * dz;
      }
      if (!CORPSE_CULL.on && c.scene && !c.anchor) {
        c.scene.visible = true;
        castShadows(c.scene, true);
      } else if (cull && !c.anchor && c.scene) {
        const p = c.scene.position;
        _cullSphere.center.set(p.x, p.y + 0.5, p.z);
        _cullSphere.radius = CORPSE_CULL_RADIUS;
        shown = d2 < drawRange * drawRange && _cullFrustum.intersectsSphere(_cullSphere);
        c.scene.visible = shown;
        castShadows(c.scene, d2 < CORPSE_SHADOW_RANGE * CORPSE_SHADOW_RANGE);
      }
      // Far, the body is drawn merged (`CORPSE_MERGE`); its matrix pass is
      // then its bones' alone, as a living man's.
      if (c.vis && c.rig && !c.anchor && c.scene) {
        c.vis._camD2 = d2;
        const merged = CORPSE_MERGE && shown && !c.batchJob && botMerge.sync(c.vis, c.scene.parent);
        if (!merged) botMerge.sync(c.vis, null);
        c.rig.scene.__bonesOnly = !!merged;
        botMerge.setCasts?.(c.vis, d2 < CORPSE_SHADOW_RANGE * CORPSE_SHADOW_RANGE);
      }
      const resting = CORPSE_STILL.on && !c.anchor && c.age >= CORPSE_REST_SECONDS
        && (!c.doll || c.doll.asleep) && !(c.falling && !c.falling.done)
        && !c.thrown?.flying && !(c.thrown?.fall && !c.thrown.fall.done);
      // Local mod (round 13): batched as soon as it lies still, not at
      // `CORPSE_REST_SECONDS`: every body in the owner's report was baked at
      // exactly 6.0 s, and a burst of deaths was a field of bodies on their
      // parts meanwhile (251 calls a frame). A ragdoll once asleep and
      // `CORPSE_BATCH_DOLL_SECONDS` dead, a body on its clip from
      // `CORPSE_SETTLE_SECONDS` (its fall is over); either only once two looks
      // a quarter second apart find nothing about it moved (`restSig`).
      // A bake under way: one slice a frame, while he lies as he did when it began.
      if (c.batchJob) {
        const moving = (c.doll && !c.doll.asleep) || (c.falling && !c.falling.done) || c.thrown?.flying || (c.thrown?.fall && !c.thrown.fall.done);
        if (moving || c.anchor || (c.deck && c.deck.moving === 0)) cancelBatch(c);
        else if (bakes > 0) { bakes--; if (advanceBatch(c) === true) continue; }
      }
      const batchable = !c.batched && !c.batchJob && page.restBatch && c.vis && !c.anchor && bakes > 0
        && !(c.deck && c.deck.moving < 2)
        && c.age - (c.batchTried ?? -1e9) > 2
        && c.age >= (c.doll ? CORPSE_BATCH_DOLL_SECONDS : CORPSE_SETTLE_SECONDS)
        && (!c.doll || c.doll.asleep) && !(c.falling && !c.falling.done)
        && !c.thrown?.flying && !(c.thrown?.fall && !c.thrown.fall.done);
      if (batchable) {
        c.stillCheck = (c.stillCheck ?? 0) + dt;
        if (c.stillCheck >= 0.25) {
          c.stillCheck = 0;
          const sig = restSig(c);
          // 'later': his merged mesh built this frame, the bake on his next look.
          if (sig === c.preSig) { const done = batchCorpse(c); if (done) { bakes--; if (done === true) continue; } }
          c.preSig = sig;
        }
      }
      // Local mod (round 15): an awake ragdoll is stepped out of view too,
      // until it sleeps (6 s at the most, ragdoll.js `maxSeconds`). Unstepped,
      // its clock stood still: it held its ragdoll slot (a death near the
      // player then fell on its clip) and was never batched, frozen where it
      // was until somebody looked (6 of the owner's 42 bodies lying).
      const dollAwake = !!c.doll && !c.doll.asleep;
      if ((shown || c.age < CORPSE_SETTLE_SECONDS || dollAwake) && !resting) {
        if (c.step) c.step(dt);
        else c.mixer.update(dt);
      }
      settleLoose(c, dt);
      // Local mod: a body that has come apart is taken away, not drawn in
      // strings across the map (the owner's landing boats).
      c.spanCheck = (c.spanCheck ?? 0) + dt;
      if (c.spanCheck > 0.25 && corpseStretched(c)) {
        console.warn('[corpse] a stretched body was removed', c.name, c.family);
        c.dispose();
        corpses.splice(i, 1);
      } else if (c.spanCheck > 0.25) c.spanCheck = 0;
    }
  }

  /** Whether a body's bones lie farther from its first bone than a man is tall.
   *  Read off the bones' world matrices as the last draw left them: walking
   *  each bone's parents up to date (`getWorldPosition`) cost 0.8 % of a
   *  64-bot frame with a field of bodies, for a check that only has to catch
   *  a body pulled apart. */
  const _spanA = new THREE.Vector3(), _spanB = new THREE.Vector3();
  function corpseStretched(c) {
    let first = false, far = false;
    c.scene?.traverse(o => {
      if (far || !o.isBone) return;
      (first ? _spanB : _spanA).setFromMatrixPosition(o.matrixWorld);
      if (!first) { first = true; return; }
      if (!Number.isFinite(_spanB.x) || _spanB.distanceTo(_spanA) > 8) far = true;
    });
    return far;
  }

  /** Local mod (big battles): a rig out of sight skips the scene's per-frame matrix
   *  pass over its fifty-odd bones; whoever needs its bones then (`capsulesOf`, a
   *  shot's hit test) brings them up to date first (`freshMatrices`). */
  function lodMatrices(scene) {
    if (!scene) return;
    if (!scene.__baseUpdateMatrixWorld) {
      scene.__baseUpdateMatrixWorld = scene.updateMatrixWorld;
      scene.updateMatrixWorld = function (force) {
        if (!this.visible || this.__restFrozen || (HIDDEN_RIGS.skip && hiddenAbove(this))) { this.__staleMatrices = true; return; }
        // Local mod (features/bot-performance-plan): a man drawn merged
        // (bot-merge.js) is drawn off his bones alone; his parts are off the
        // camera's layer. Only the bones and what carries them are brought up
        // to date, and the rest is left stale for `freshMatrices`. The parts
        // and their groups were about 2,500 of a 64-bot frame's matrix updates.
        if (this.__bonesOnly) { updateBoneTree(this); this.__staleMatrices = true; return; }
        this.__baseUpdateMatrixWorld(force);
        this.__staleMatrices = false;
      };
    }
  }
  /** Local mod (features/benchmark-63-bots): whether a group above `node` is hidden. */
  function hiddenAbove(node) {
    for (let a = node.parent; a; a = a.parent) if (!a.visible) return true;
    return false;
  }
  /** Local mod: the rig's bones and every node above one, parents first. */
  function boneTreeOf(scene) {
    if (scene.__boneTree) return scene.__boneTree;
    const list = [];
    const visit = node => {
      let carries = !!node.isBone;
      const at = list.length;
      list.push(node);
      for (const child of node.children) if (visit(child)) carries = true;
      if (!carries) list.length = at;   // nothing under it is a bone: drop it and its subtree
      return carries;
    };
    for (const child of scene.children) visit(child);
    scene.__boneTree = list;
    return list;
  }
  function updateBoneTree(scene) {
    if (scene.matrixAutoUpdate) scene.updateMatrix();
    if (scene.parent) scene.matrixWorld.multiplyMatrices(scene.parent.matrixWorld, scene.matrix);
    else scene.matrixWorld.copy(scene.matrix);
    scene.matrixWorldNeedsUpdate = false;
    for (const node of boneTreeOf(scene)) {
      if (node.matrixAutoUpdate) node.updateMatrix();
      node.matrixWorld.multiplyMatrices(node.parent.matrixWorld, node.matrix);
      node.matrixWorldNeedsUpdate = false;
    }
  }
  function freshMatrices(scene) {
    if (!scene?.__staleMatrices) return;
    scene.__baseUpdateMatrixWorld(true);
    scene.__staleMatrices = false;
  }

  function updateBotVisuals(dt) {
    // One merge window for the living and the dead (`botMerge.end` puts a
    // merge nobody synced back on its parts).
    botMerge.begin();
    try {
      // Local mod (round 15): the bodies' and the men's parts of the frame
      // timed apart under `?diag` (`page.perfAdd`, the report's `v:` parts).
      const perf = page.perfAdd;
      const at = perf ? performance.now() : 0;
      stepCorpses(dt);
      if (droppedGuns.length) stepDroppedGuns(dt);
      if (perf) perf('v:corpses', performance.now() - at);
      if (page.bots.length) updateBots(dt);
    } finally { botMerge.end(); }
  }

  /** Whether the sun's shadow map is being drawn (ENHANCED GRAPHICS). */
  function sunShadows() {
    return GFX_LOOK && GFX.enabled !== false && GFX.shadow !== false;
  }

  /** A rig's meshes on the shadow-only layer (`on`), or back on their own.
   *  Switched only on a change; a new body (a weapon swap) starts on its own. */
  function shadowOnlyRig(vis, on, force = false) {
    const scene = vis.rig.scene;
    if (vis._shadowOnlyScene !== scene) { vis._shadowOnlyScene = scene; vis._shadowOnly = false; }
    if (vis._shadowOnly === on && !force) return;
    vis._shadowOnly = on;
    scene.traverse(o => {
      if (!o.isMesh) return;
      // A merge change just set the parts' masks itself (bot-merge.js `showParts`): a saved one is stale.
      if (force && !on) { delete o.userData.__shadowMask; return; }
      if (on) {
        o.userData.__shadowMask = o.layers.mask;
        o.layers.set(SHADOW_ONLY_LAYER);
      } else if (o.userData.__shadowMask !== undefined) {
        o.layers.mask = o.userData.__shadowMask;
        delete o.userData.__shadowMask;
      }
    });
  }

  /** His group where this frame draws him. */
  function placeBody(vis) {
    // This frame's blend of the last two tick poses, the same `presentAlpha`
    // the local body and the driven vehicle draw at (`capturePresentationTick`).
    const fp = vis.feetPrev, fc = vis.feetCur;
    const a = vis.snapped ? page.presentAlpha : 1;
    vis.group.position.set(
      fp.x + (fc.x - fp.x) * a,
      fp.y + (fc.y - fp.y) * a,
      fp.z + (fc.z - fp.z) * a);

    // The body's yaw is the soldier's yaw and nothing else, exactly as the
    // local third-person body is drawn (`footBody.scene.quaternion`, the
    // "three placement facts" comment): the pose glb is built in the page's
    // own forward convention. The baked half turn the remote renderer applies
    // to a wire pose does NOT belong here; with it in, a bot walked to its
    // objective facing the way it had come.
    const dyaw = wrapYaw(vis.yawCur - vis.yawPrev);
    const yaw = vis.yawPrev + dyaw * a;
    const q = vis.group.quaternion;
    _yawEuler.y = yaw;
    q.setFromEuler(_yawEuler);
    leanOnto(vis.group, vis.up);
  }

  const _look = { cull: false, cam: null, drawRange: 0, zoom2: 1, inSight: true, shadowBehind: false };
  /** Whether the camera sees him where `placeBody` put him, and whether he only casts; `_camD2` how near he looks. */
  function lookAt(vis) {
    const { cam, drawRange } = _look;
    _look.inSight = true;
    _look.shadowBehind = false;
    if (!_look.cull) return _look;
    _cullSphere.center.set(vis.group.position.x, vis.group.position.y + BOT_CULL_UP, vis.group.position.z);
    // Local mod (big battles): past BOT_DRAW_RANGE a man is two pixels tall; not
    // drawing him also lets `lodMatrices` skip his bones.
    const ddx = _cullSphere.center.x - cam.position.x, ddz = _cullSphere.center.z - cam.position.z;
    const d2 = ddx * ddx + ddz * ddz;
    _look.inSight = d2 < drawRange * drawRange && _cullFrustum.intersectsSphere(_cullSphere);
    _look.shadowBehind = !_look.inSight && d2 < BEHIND_SHADOW_RANGE * BEHIND_SHADOW_RANGE && sunShadows();
    // Local mod (features/performance-60fps): the ranges that thin a man
    // out (merged, detail, half-rate pose, shadow) go by how big he looks:
    // through a scope or a tank's sight he is as near as he looks.
    vis._camD2 = d2 * _look.zoom2;
    return _look;
  }

  /** Local mod (bot-crowd.js): the seconds between two poses of a man `lookAt` just looked at, 0 for one posed every
   *  frame: near, casting from behind the camera, or not drawable in the crowd. */
  function poseEvery(vis) {
    if (!BOT_CROWD.on || !_look.cull || _look.shadowBehind) return 0;
    if (!_look.inSight) return BOT_CROWD.unseen;
    if (!vis._crowdRec || vis._camD2 <= BOT_MERGE.range * BOT_MERGE.range) return 0;
    return vis._camD2 < BOT_CROWD.nearRange * BOT_CROWD.nearRange ? BOT_CROWD.near : BOT_CROWD.far;
  }
  const inShadowRange = vis => !(BOT_SHADOW_RANGE > 0) || (vis._camD2 ?? 0) < BOT_SHADOW_RANGE * BOT_SHADOW_RANGE;

  /** Local mod (bot-crowd.js): a man whose pose is not due yet: put where he is, drawn blending toward his last pose,
   *  and nothing else done for him. False when he needs the whole update. */
  function holdPose(vis, bot, dt) {
    if (!(vis._tier > 0) || vis._age + dt >= vis._tier || vis._tierScene !== vis.rig.scene) return false;
    if (bot.vehicle || vis.wasDead || vis.seat || vis.canopy?.scene.visible || page.world?.armorOf(bot.playerId)?.destroyed
      || page.world?.airlift?.seatOf?.(bot.playerId)) return false;
    placeBody(vis);
    lookAt(vis);
    if (poseEvery(vis) !== vis._tier) return false;
    vis._owed += dt;
    vis._age += dt;
    vis.rig.scene.__staleMatrices = true;
    if (_look.inSight) {
      botMerge.keep(vis);
      vis.group.updateWorldMatrix(false, false);
      crowd.draw(vis, vis._age / vis._tier, inShadowRange(vis));
    }
    return true;
  }
  let crowdFrame = 0;

  function updateBots(frameDt) {
    crowdFrame++;
    crowd.begin();
    // The camera's frustum as it stood last frame (the cameras are placed
    // after the simulation this runs in); `BOT_CULL_RADIUS` carries the margin.
    // A replay places its camera before it draws (replay.js `update`).
    // The rig's skinned meshes are `frustumCulled = false` (pose-compose.js:
    // a posed body leaves its bind-pose sphere), so without this every bot on
    // the level is drawn every frame -- his skeleton composed, his bone
    // texture uploaded, his meshes drawn -- wherever the camera looks. The
    // body stays animated and `capsulesOf` keeps reading it; only the draw
    // is skipped (features/bot-fight-performance).
    const cam = page.camera;
    const cull = !!cam?.projectionMatrix;
    // Local mod (256 bots): no farther than the fog's far edge, where a man
    // is the fog's own colour against it (Berlin's is well inside 600 m).
    const fogFar = page.scene?.fog?.far;
    const drawRange = Number.isFinite(fogFar) && fogFar > 0 ? Math.min(BOT_DRAW_RANGE, fogFar + BOT_FOG_SLACK) : BOT_DRAW_RANGE;
    if (cull) {
      _cullMatrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      _cullFrustum.setFromProjectionMatrix(_cullMatrix);
      _cullSphere.radius = BOT_CULL_RADIUS;
    }
    Object.assign(_look, { cull, cam, drawRange, zoom2: zoomScale2(cam) });
    // Local mod (round 15): each man's stages timed apart under `?diag`.
    const perf = page.perfAdd;
    let mark = 0;
    const lap = key => { if (!perf) return; const now = performance.now(); perf(key, now - mark); mark = now; };
    for (const bot of page.bots) {
      if (perf) mark = performance.now();
      const vis = botVisuals.get(bot.playerId);
      if (!vis?.rig) continue;
      const pos = bot.getPosition();
      if (pos && Number.isFinite(pos[0]) && holdPose(vis, bot, frameDt)) continue;
      // The time since his last whole update.
      const dt = frameDt + (vis._owed ?? 0);
      vis._owed = 0;
      // A replayed man's torso bend off before anything reads his bones: the
      // mixer, the morph, a swap of body (`followHeld` copies the bones) or his
      // corpse (`replay-gait.js` `unbendTorso`).
      // Local mod: last frame's flinch off first (hit-flinch.js), laid last.
      vis.flinch?.undo();
      if (vis.aimBend) unbendTorso(vis.aimBend.bone, vis.aimBend);

      if (!pos || !Number.isFinite(pos[0])) continue;

      // A downed bot is his corpse until his respawn timer puts him back; a
      // seated one is drawn in his seat, where the seat draws anybody.
      if (page.world?.armorOf(bot.playerId)?.destroyed) {
        // Local mod (features/performance-60fps): his hidden rig out of the
        // frame's matrix walk too (`lodMatrices`, `HIDDEN_RIGS`). It was
        // installed only once a man had been drawn on foot, so a man dead or
        // seated since he loaded had his whole rig walked every frame.
        lodMatrices(vis.rig.scene);
        vis.group.visible = false;
        if (vis.canopy) vis.canopy.scene.visible = false;
        vis.wasDead = true;
        continue;
      }
      // Local mod: back from the dead this frame. The referee respawned him
      // after the world's step, so the tick poses still hold where he died:
      // drawn there, his new body stood up in the idle over his own corpse
      // for a frame before the next tick moved it (the owner's play test, a
      // body that "stands up then lies down"). Both poses go where he is now.
      if (vis.wasDead) {
        vis.wasDead = false;
        const s = page.world?.player(bot.playerId)?.soldier;
        if (s) {
          vis.feetCur.x = vis.feetPrev.x = s.x;
          vis.feetCur.y = vis.feetPrev.y = s.y;
          vis.feetCur.z = vis.feetPrev.z = s.z;
          vis.yawCur = vis.yawPrev = s.yaw ?? vis.yawCur;
          vis.lastPos = null;
        }
      }
      if (bot.vehicle || page.world?.airlift?.seatOf?.(bot.playerId)) {
        lodMatrices(vis.rig.scene);
        vis.group.visible = false;
        if (vis.canopy) vis.canopy.scene.visible = false;
        vis.stanceEvents.length = 0;
        syncSeated(vis, bot, dt, cull ? { drawRange } : null);
        continue;
      }
      if (vis.seat) { disposeSeat(vis.seat); vis.seat = null; }
      vis.seatLoading = null;
      followHeld(vis, bot);

      vis.group.visible = true;
      placeBody(vis);
      const { inSight, shadowBehind } = lookAt(vis);
      vis.rig.scene.visible = inSight || shadowBehind;
      lap('v:place');
      // Local mod (60 fps): past 15 m the man is one draw call (bot-merge.js);
      // nearer, or where he cannot be merged, his small parts go by range.
      vis._merged = false;
      if (vis.rig.scene.visible && !(vis._merged = botMerge.sync(vis, vis.group.parent, botBodies.frameHeavy))) detailLod(vis);
      else if (!vis.rig.scene.visible) botMerge.sync(vis, null);
      // After `detailLod`, which settles his small parts' layers first.
      shadowOnlyRig(vis, shadowBehind, vis._merged !== !!vis._mergedPrev);
      vis._mergedPrev = vis._merged;
      // Local mod (bot-crowd.js): in the crowd instead, where his merge can be; a replayed man is drawn as recorded.
      const mergeRec = vis._merged && bot.recordedLower === undefined && bot.aim === undefined && !(vis.canopy?.scene.visible)
        ? botMerge.recOf(vis) : null;
      vis._crowdRec = mergeRec && crowd.ready(mergeRec, BOT_MERGE.prepare) ? mergeRec : null;
      const wasTier = vis._tier ?? 0;
      vis._tier = bot.recordedLower === undefined && bot.aim === undefined ? poseEvery(vis) : 0;
      vis._tierScene = vis.rig.scene;
      // Merged, his matrix pass is the bones' alone (`lodMatrices`).
      vis.rig.scene.__bonesOnly = !!vis._merged;
      // His sun shadow only within `BOT_SHADOW_RANGE` (switched on a change).
      const camD2 = vis._camD2 ?? 0;
      const casts = inShadowRange(vis);
      // Past `BOT_SHADOW_DETAIL` his body's alone; the merged mesh is one draw already.
      const castWhat = !casts ? false : camD2 < BOT_SHADOW_DETAIL * BOT_SHADOW_DETAIL ? true : 'body';
      // Again every 30th frame whatever the cache says: the lighting pass
      // flags a new mesh to cast a second after it appears.
      vis._castCheck = ((vis._castCheck ?? Math.floor(Math.random() * 30)) + 1) % 30;
      castShadows(vis.rig.scene, castWhat, vis._castCheck === 0);
      botMerge.setCasts?.(vis, casts);

      lap('v:mergeShadow');
      // The gait speed from the drawn position's change, one pole.
      const drawn = vis.group.position;
      if (!vis.lastPos) vis.lastPos = [drawn.x, drawn.y, drawn.z];
      const dx = drawn.x - vis.lastPos[0];
      const dz = drawn.z - vis.lastPos[2];
      const speed = dt > 0 ? Math.hypot(dx, dz) / dt : 0;
      vis.lastSpeed = vis.lastSpeed + (speed - vis.lastSpeed) * Math.min(1, dt * 6);
      // Local mod (leg-twist.js): his motion against his facing, smoothed the
      // same way, for the strafe, the backward gait and the hips' turn.
      if (dt > 0) {
        const k = Math.min(1, dt * 6);
        vis.velX = (vis.velX ?? 0) + (dx / dt - (vis.velX ?? 0)) * k;
        vis.velZ = (vis.velZ ?? 0) + (dz / dt - (vis.velZ ?? 0)) * k;
      }
      const way = moveFrame(vis.velX ?? 0, vis.velZ ?? 0, vis.yawCur ?? 0);
      chooseGaitWay(vis.gaitWay ?? (vis.gaitWay = { backward: false, strafing: false, side: 0 }), way.along, way.side);
      vis.lastPos[0] = drawn.x; vis.lastPos[1] = drawn.y; vis.lastPos[2] = drawn.z;

      // The gait family follows the bot's live speed and stance, the same rule
      // remote soldiers use (`remoteClipFamily`), resolved against what bound.
      // A replayed man's recording names the engine's own lower state, and
      // that is played instead wherever it names a gait (`recordedGait`):
      // the speed is a guess at it, a beat late and unable to say backward.
      const stance = vis.stanceTick ?? bot.stance ?? 'stand';
      const bound = family => !!vis.rig.families[family];
      const recorded = recordedGait(bot.recordedLower);
      const base = recorded ? resolveRemoteGait(recorded.family, bound)
        : botClipFamily(vis.lastSpeed, stance, bound);
      // Local mod: a live bot sidestepping plays the owner's strafe, and one
      // backing off plays the gait backward, as the player's own body does.
      // A replayed man's recording says its own states instead.
      const strafeKey = !recorded && vis.gaitWay.strafing && TWIST_GAITS.has(base)
        ? `strafe.${vis.gaitWay.side >= 0 ? 'right' : 'left'}.${base}` : null;
      const gait = strafeKey && bound(strafeKey) ? strafeKey : base;
      const reverse = (recorded ? Boolean(recorded.reverse) : vis.gaitWay.backward && !strafeKey)
        && MOVING_FAMILIES.has(gait);
      // In the water the swim state holds both halves instead: the bot's own
      // `SwimState` (`swim.js`, run by his soldier's body every tick off his
      // throttle) says which of the engine's five states he is in, and the
      // half-body machine enters it by name (`SoldierActions.followSwim`).
      const swim = swimPairOf(bot);
      const swimWant = swim ? swimFamilyOf(swim, vis.rig) : null;
      // Beside it, a blast's knockback or the parachute: his soldier says
      // which (`explosionClips`, a replayed man's recorded states; `chute`,
      // the `Parachute` every soldier of the page carries, whose own timers
      // run it), and the machine holds his legs in it, and his torso where
      // the state has one (`SoldierActions.followHeld`).
      const heldPair = swimWant ? null : heldPairOf(bot);
      const heldWant = heldPair ? heldFamilyOf(heldPair, vis.rig) : null;
      const held = heldWant ? {
        lower: heldPair.lower, upper: heldPair.upper ?? null,
        stowed: HELD_HIDES_WEAPON.has(heldPair.lower) || heldPair.stowed === true,
      } : null;
      vis.held = held;
      const want = swimWant ?? heldWant ?? gait;
      vis.want = want;
      // `c_AsmHideWeapon`: every lower swim state declares it, every lower
      // explosion state, and the parachute's fall and opening; the pose glb
      // welds the rifle to the hand whatever the clip does.
      if (vis.rig.weaponNode) vis.rig.weaponNode.visible = !swimWant && !held?.stowed && !vis.agony;
      showSling(vis.rig.scene, !swimWant && !held?.stowed && !vis.agony);   // features/slung-primary
      if (vis.rig.anim) {
        // The stance changes the ticks caught, in order: each starts the
        // engine's transition on both halves.
        for (const e of vis.stanceEvents) {
          vis.rig.anim.stanceChanged(e.from, e.to, {
            backward: e.backward,
            family: botClipFamily(0, e.to, family => !!vis.rig.families[family]),
          });
        }
        watchReload(vis, bot);
      }
      vis.stanceEvents.length = 0;
      // A replayed man's recorded states that have a clip of their own (the
      // jumps, the backward run, the draw): each half enters them by name
      // where this body carries them (`SoldierActions.followRecorded`), as
      // far in as the recording has been in them (`recordedLowerAt` /
      // `recordedUpperAt`, `replay-bodies.js`), so a body that loaded late
      // goes in where the recording stands. `action` is the torso action the
      // recording is in, for a body that has just taken over
      // (`SoldierActions.resumeRecorded`).
      const recordedStates = bot.recordedLower === undefined ? null : {
        lower: recordedClip(bot.recordedLower, 'lower'),
        upper: recordedClip(bot.recordedUpper, 'upper', vis.rig.weapon ?? vis.weapon),
        at: { lower: bot.recordedLowerAt ?? 0, upper: bot.recordedUpperAt ?? 0 },
        action: (() => {
          const name = recordedAction(bot.recordedUpper);
          return name ? { name, at: bot.recordedUpperAt ?? 0 } : null;
        })(),
      };
      // Local mod (big battles): a bot out of sight steps his animation every fourth
      // frame, the step taking the time since. One in sight steps every frame,
      // however far (a half-rate gait beyond 150 m read as stutter in a scope).
      vis._animDt = (vis._animDt ?? 0) + dt;
      vis._animN = (vis._animN ?? 0) + 1;
      // Local mod (60 fps): a man in sight past ANIM_HALF_RANGE steps every
      // other frame while frames come faster than 45 a second, so his pose
      // still changes 30 times a second, the world's own tick rate.
      const animEvery = vis._tier > 0 ? 1 : !vis.rig.scene.visible ? 4
        : dt < 1 / 45 && (vis._camD2 ?? 0) > ANIM_HALF_RANGE * ANIM_HALF_RANGE ? 2 : 1;
      // Local mod (60 fps): the half-rate step on the lighter of the two
      // kinds of frame (with a world tick or without, which alternate at 60:
      // the page's `frameBalance` says which this is), not on whichever frame
      // each man's own count lands: their counts run together, so every far
      // man stepped on the same frames. A man is never left more than two.
      const due = animEvery === 2 && botBodies.frameHeavy !== undefined
        ? !botBodies.frameHeavy || vis._animN >= 2
        : vis._animN % animEvery === 0;
      lap('v:gait');
      if (due) {
        vis._animN = 0;
        vis.footPlant?.undo();
        vis.legTwist?.undo();
        const stepDt = vis._animDt;
        vis.rig.step({ stance, family: want, trigger: !!bot.isFiring && !swimWant,
                       swim: swimWant ? swim : null, held, reverse,
                       recorded: recordedStates }, vis._animDt);
        vis._animDt = 0;
        // Local mod (features/soldier-motion-blending): a moving gait at his
        // own speed, so the feet hold the ground; a replayed man keeps the
        // recording's rates.
        if (vis.rig.halves && bot.recordedLower === undefined) {
          for (const half of [vis.rig.halves.lower, vis.rig.halves.upper]) {
            const a = half.action;
            const rate = a && gaitRate(a.getClip().name.split('.')[0], vis.lastSpeed, reverse);
            if (rate != null && a.baseScale !== undefined) a.timeScale = a.baseScale * rate;
          }
        }
        // The hips toward the way he goes, over the pose just stepped
        // (leg-twist.js); a merged far man is one static mesh and takes none.
        if (vis.rig.kind === 'halves' && !vis._merged) {
          const target = TWIST_GAITS.has(gait) && !swimWant && !heldWant
            ? twistTarget(way.along, way.side, vis.gaitWay) : 0;
          (vis.legTwist ??= new LegTwist()).apply(vis.rig.scene, target, stepDt);
          // Local mod (foot-plant.js): his feet on the ground under each, near
          // and in sight, upright on his feet; a replayed man is drawn as retail.
          const collider = page.world?.collider;
          if (collider && bot.recordedLower === undefined && PLANT_GAITS.has(base) && !swimWant && !heldWant && vis.rig.scene.visible
              && !(vis.up?.y < 0.999) && (vis._camD2 ?? Infinity) < PLANT_RANGE * PLANT_RANGE) {
            (vis.footPlant ??= new FootPlant()).apply(vis.rig.scene, plantCaster(collider), vis.group.position.y, stepDt);
          } else vis.footPlant?.rest();
        }
      }
      lap('v:step');
      lodMatrices(vis.rig.scene);
      // A replayed man's recorded aim (`replay-bodies.js` sets `bot.aim`,
      // `aimAt`): his torso turned and bent to it over the pose just drawn, as
      // his rounds and his camera are (`replay-gait.js` `bendTorso`). Play's
      // own bots carry none. Off lying down, swimming and in a blast's or the
      // chute's held pose.
      if (bot.aim !== undefined) {
        if (vis.aimBend?.rig !== vis.rig) {
          const bone = findBone(vis.rig.scene, TORSO_ROOT_BONE);
          vis.aimBend = Object.assign(makeAimBend(), { rig: vis.rig, bone });
        }
        bendTorso(vis.aimBend.bone, vis.aimBend, vis.group, bot.aim,
          Boolean(bot.aim) && stanceBends(stance) && !swimWant && !heldWant && !vis.agony, dt);
      } else if (BOT_AIM_BEND.on && !bot.vehicle && Number.isFinite(bot.pitch)) {
        // Local mod (the owner, 2026-11-14: "does the bots have this
        // ability?"): play's own bots bend to their look pitch the same way,
        // as retail's third-person block bends every soldier (ledger ANIM-5).
        if (vis.aimBend?.rig !== vis.rig) {
          const bone = findBone(vis.rig.scene, TORSO_ROOT_BONE);
          vis.aimBend = Object.assign(makeAimBend(), { rig: vis.rig, bone, live: { pitch: 0, twist: 0 } });
        }
        bendTorso(vis.aimBend.bone, vis.aimBend, vis.group, aimOfPitch(bot.pitch, vis.aimBend.live),
          stanceBends(stance) && !swimWant && !heldWant && !vis.agony, dt);
      }
      // Local mod: a wound's flinch over the pose (hit-flinch.js).
      if (vis.flinch?.active && vis.flinchScene === vis.rig.scene) vis.flinch.apply(dt);
      // Local mod (mg42-hold.js): the carried MG 42's left hand on its bipod,
      // near the camera and in view.
      if (vis.rig.scene.visible && !vis._merged
          && (vis._camD2 ?? 0) < MG42_HOLD.range * MG42_HOLD.range) {
        const mag = bot.weaponAi?.name ? bot._mags?.get?.(bot.weaponAi.name) : null;
        holdMg42(vis.rig.scene, { prone: stance === 'prone', dt,
          reload: reloadShare(mag?.reloadLeft, mag?.reloadTime) });
        // Local mod (ppsh-hold.js): the PPSh-41's left hand under its
        // jacket, let go to the body's own reload clip.
        if (PPSH_HOLD.weapons.includes(bot.weaponAi?.name)) {
          holdPpsh(vis.rig.scene, { dt, letGo: (mag?.reloadLeft ?? 0) > 0 });
        }
        // Local mod (kit-extras.js): his holster, frog, drums, rockets and
        // grenades as his hands and his magazines say.
        updateGear(vis.rig.scene, {
          held: bot.weaponAi?.name ?? null,
          ammo: name => {
            const m = bot._mags?.get?.(name);
            return m ? { rounds: Number.isFinite(m.rounds) ? m.rounds : 0, spare: m.spare ?? 0 } : null;
          },
        });
      } else {
        restMg42Drum(vis.rig.scene);
        // Past it, the carbine's right hand and gun as the clip has them
        // (ppsh-hold.js `releasePpsh`).
        if (PPSH_HOLD.weapons.includes(bot.weaponAi?.name)) releasePpsh(vis.rig.scene);
      }
      syncCanopy(vis, bot, heldPair, dt);
      // Local mod (60 fps): a man drawn merged (bot-merge.js) has his bones
      // posed here, now, and his rig taken out of the frame's walk: three
      // would otherwise visit his seventy-odd bones and parts to draw none of
      // them. The cull above puts the rig back in view next frame.
      if (vis._merged) {
        vis.group.updateMatrixWorld(true);
        vis.rig.scene.visible = false;
        vis.rig.scene.__staleMatrices = false;
      }
      if (vis._tier > 0) {
        vis._bonesAt = -1;
        vis.rig.scene.__staleMatrices = true;
        // First come somewhere into its interval, so the men do not all come due on one frame.
        vis._age = vis._tier !== wasTier ? Math.random() * vis._tier * 0.9 : 0;
        if (vis._crowdRec && inSight) {
          vis._crowdRec.mesh.visible = false;
          crowd.pose(vis, vis._crowdRec);
          crowd.draw(vis, vis._age / vis._tier, casts);
        }
      }
      lap('v:post');
    }
    crowd.end(botBodies.botRoot);
  }

  /** The swim state's clip pair for `bot`'s soldier this tick, or null dry. */
  function swimPairOf(bot) {
    const soldier = page.world?.player(bot.playerId)?.soldier;
    return soldier?.swimClips?.(false) ?? null;
  }

  /** The whole-body pair a blast or the parachute holds `bot`'s soldier in
   *  this tick, `{ lower, upper }` by the engine's state names, or null: a
   *  replayed man's recorded states, else the page's own -- his body's
   *  `Knockback` (`knockback.js`, the flight a blast threw him into, the
   *  survive landing and the get-up), then his `Parachute`. */
  function heldPairOf(bot) {
    const soldier = page.world?.player(bot.playerId)?.soldier;
    return soldier?.explosionClips?.(false) ?? soldier?.body?.knockback?.clips?.()
      ?? soldier?.chute?.clips?.(false) ?? null;
  }

  /** What the rig plays for a held pair, when it can: the lower state's own
   *  name on the half-body rig (its torso's base stays the standing one), the
   *  pair's family on the still rig. Null when the tree has no clip of it (a
   *  tree published before `explosion.gait.glb`), which leaves him on his
   *  gait. */
  function heldFamilyOf(pair, rig) {
    if (rig.kind === 'halves') return rig.actions.has(pair.lower) ? pair.lower : null;
    const family = HELD_FAMILY.get(pair.lower);
    return family && rig.families[family] ? family : null;
  }

  /** The swim family `pair` is, when this rig can draw it; null when it cannot
   *  (a tree published before `swim.gait.glb`), which leaves him on his gait. */
  function swimFamilyOf(pair, rig) {
    const family = Object.keys(SWIM_CLIPS).find(f => SWIM_CLIPS[f].lower === pair.lower);
    if (!family) return null;
    if (rig.kind === 'halves') {
      return rig.actions.has(pair.lower) && rig.actions.has(pair.upper) ? family : null;
    }
    return rig.families[family] ? family : null;
  }

  /** Wrap to [-pi, pi], for the yaw blend between two tick poses. */
  function wrapYaw(a) {
    return Math.atan2(Math.sin(a), Math.cos(a));
  }

  /**
   * Per world tick, from `capturePresentationTick`: every bot's finished tick
   * pose becomes `feetCur`/`yawCur`, and the previous one `feetPrev`/`yawPrev`,
   * so `updateBotVisuals` can blend by the frame's alpha. A bot that has just
   * (re)spawned snaps rather than sliding across the level from its last
   * position.
   *
   * The stance is read here too, at the tick that changed it: `soldier.js`
   * `#applyStance` decides a stand-to-prone is the dive (`setStateSpeed 6`)
   * unless the forward input was negative, and the body's `stateSpeed` still
   * says which on the tick it happened.
   */
  function captureBotPresentationTick(snap) {
    if (!page.bots?.length) return;
    for (const bot of page.bots) {
      const vis = botVisuals.get(bot.playerId);
      if (!vis) continue;
      const s = page.world?.player(bot.playerId)?.soldier;
      if (!s) continue;
      const c = vis.feetCur, p = vis.feetPrev;
      const jump = vis.snapped && Math.hypot(s.x - c.x, s.z - c.z) > 8;
      if (vis.snapped && !snap && !jump) {
        p.x = c.x; p.y = c.y; p.z = c.z;
        vis.yawPrev = vis.yawCur;
      }
      c.x = s.x; c.y = s.y; c.z = s.z;
      vis.yawCur = s.yaw;
      // His lean onto a slope while he lies (`walking-body.js` `up`, PHY-38).
      const u = s.body?.up;
      vis.up = u ? { x: u.x, y: u.y, z: u.z } : null;
      if (!vis.snapped || snap || jump) {
        p.x = c.x; p.y = c.y; p.z = c.z;
        vis.yawPrev = vis.yawCur;
      }
      vis.snapped = true;

      const stance = s.stance ?? 'stand';
      // A replayed man's recorded lower state starts the chain on the tick
      // the engine entered it, the dive told from the plain lie-down by the
      // state itself (`recordedStanceEntry`); the stance flag then only
      // starts one the recording skipped (a 30 Hz row can miss
      // `Lb_StandToCrouch`, a twelfth of a second). The page's bots have no
      // recorded state, and read the flag and their body's `stateSpeed`.
      const lower = bot.recordedLower;
      if (lower !== undefined) {
        if (lower !== vis.recordedLower) {
          const entry = vis.recordedLower !== undefined && !snap && !jump
            ? recordedStanceEntry(lower, vis.recordedLower) : null;
          if (entry) {
            vis.stanceEvents.push({ from: entry.from, to: entry.to, backward: entry.backward });
            vis.recordedPose = entry.to;
          }
          vis.recordedLower = lower;
        }
        if (snap || jump) vis.recordedPose = stance;
      }
      if (vis.stanceTick && stance !== vis.stanceTick && !snap && !jump
          && (lower === undefined || stance !== vis.recordedPose)) {
        const dive = lower === undefined ? (s.body?.stateSpeed ?? 1) > 1
          : !/backward$/i.test(vis.recordedBefore ?? '');
        vis.stanceEvents.push({
          from: vis.stanceTick, to: stance,
          backward: vis.stanceTick === 'stand' && stance === 'prone' && !dive,
        });
        if (lower !== undefined) vis.recordedPose = stance;
      }
      if (lower !== undefined) vis.recordedBefore = lower;
      vis.stanceTick = stance;
    }
  }

  /** One bot's body, gone (his corpses stay): a recorded player who came back
   *  in another kit gets a fresh one from `ensureBotVisual`. */
  function disposeBotVisual(playerId) {
    const vis = botVisuals.get(playerId);
    if (!vis) return;
    botBodies.botRoot?.remove(vis.group);
    if (vis.rig?.scene) page.disposeFootBodyScene(vis.rig.scene);
    disposeSeat(vis.seat);
    removeCanopy(vis);
    botVisuals.delete(playerId);
  }

  function disposeBotVisuals() {
    for (const vis of botVisuals.values()) {
      botBodies.botRoot.remove(vis.group);
      if (vis.rig?.scene) page.disposeFootBodyScene(vis.rig.scene);
      disposeSeat(vis.seat);
      removeCanopy(vis);
    }
    botVisuals.clear();
    disposeCorpses();
  }

  /** Every corpse gone, the living left standing: a round replay's drag
   *  along its timeline moves its men rather than building them again at
   *  every step (replay-bodies.js `jump`). */
  function disposeCorpses() {
    for (const c of corpses) c.dispose();
    corpses.length = 0;
  }

  /** What is drawn, for `window.__botBodies`. */
  function debug() {
    return {
      live: [...botVisuals.values()].map(vis => ({
        id: vis.bot?.playerId ?? null, visible: vis.group.visible, want: vis.want,
        soldier: vis.soldierName, weapon: vis.weapon, kit: vis.kit,
        rig: vis.rig?.kind ?? null,
        lower: vis.rig?.anim?.lower.name ?? null, upper: vis.rig?.anim?.upper.name ?? null,
        legRate: vis.rig?.halves?.lower.action?.timeScale ?? null, speed: vis.lastSpeed, planted: vis.footPlant ? (vis.footPlant.applied ? "on" : "idle") : null,
        held: vis.held, weaponShown: vis.rig?.weaponNode ? vis.rig.weaponNode.visible : null,
        canopy: vis.canopy?.scene.visible ? vis.canopy.want : null,
        stance: vis.stanceTick, shots: vis.shots, reloading: vis.reloading,
        aimBend: vis.aimBend ? { weight: vis.aimBend.weight, worn: vis.aimBend.worn, bone: !!vis.aimBend.bone } : null,
        worn: vis.rig ? wornSlots(vis.rig.scene) : {},
        seated: !!vis.seat, seatVisible: !!vis.seat?.scene.visible,
        seatWorn: vis.seat ? wornSlots(vis.seat.scene) : null,
        seatBody: vis.seat?.body ?? null,
      })),
      corpses: corpses.map(c => ({
        name: c.name, family: c.family, ttl: +c.ttl.toFixed(2), seated: !!c.anchor,
        worn: wornSlots(c.scene),
        at: c.scene.getWorldPosition(new THREE.Vector3()).toArray().map(v => +v.toFixed(2)),
      })),
    };
  }

  Object.assign(botBodies, {
    botVisuals,
    debug,
    captureBotPresentationTick,
    disposeBotVisual,
    disposeBotVisuals,
    disposeCorpses,
    ensureBotVisual,
    warmBotMeshes: () => botMerge.warm(botVisuals),
    updateBotVisuals,
    repinSeatBodies,
  });
  return botBodies;
}
