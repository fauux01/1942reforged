// The human's own body on foot, for the third-person views and the canopy:
// the kit's soldier with the gait families and the stance clips, the
// parachute canopy, drawn at the interpolated feet. Lifted out of map.html
// (features/vehicle-instance-refactor Part 2); `soldier-body.js` stays the
// clip rules.

import { RocketFlames, packNodeOf } from './rocket-flame.js';
import { holdMg42, reloadShare } from './mg42-hold.js';
import { PPSH_HOLD, holdPpsh } from './ppsh-hold.js';
import { updateGear } from './kit-extras.js';
import * as THREE from './vendor/three.module.js';
import { GLTFLoader } from './glb-loader.js';
import { shareTextures } from './shared-textures.js';
import { clone as skeletonClone } from './vendor/utils/SkeletonUtils.js';
import { rigCapsules } from './rig-capsules.js';
import { fixCanopyNormals } from './canopy-normals.js';
import { BODY_CLIPS, BODY_DEATHS, BODY_ONCE, BODY_HIDES_WEAPON, bodyClipFamily, canopyClip, canopyNext, canopyPosition } from './soldier-body.js';
import { climbBodyOffset } from './ladder-climb.js';
import { LegTwist, TWIST_GAITS, moveFrame, twistTarget } from './leg-twist.js';
import { EXPLOSION_CLIPS } from './knockback.js';
import { MorphBlend, STANCE_ENTRY, bundleClips, stanceEntryKey, stateMorph } from './soldier-actions.js';
import { gaitRate } from './soldier-locomotion.js';
import { FootPlant, groundCaster } from './foot-plant.js';

import { trackNodes } from './clip-nodes.js';
import { createSoldierDress, undress, weaponNodeOf } from './soldier-dress.js';
import { showSling, slingPrimary } from './slung-weapon.js';
import { swimMorphSeconds, switchFamily } from './swim.js';
import { leanOnto } from './soldier-lean.js';
import { poseBases } from './pose-bases.js';
import { createPoseComposer, findBone, ungraft } from './pose-compose.js';
import { TORSO_ROOT_BONE, aimOfPitch, bendTorso, makeAimBend, stanceBends, unbendTorso } from './replay-gait.js';
import { byName } from './model-file.js';
import { wearPagePaint } from './level-skin.js';
import { GFX, GFX_LOOK, SHADOW_ONLY_LAYER } from './gfx-lab.js';
import { BURN_CLIPS } from './burning.js';

/** Local mod: the families whose feet are planted (`foot-plant.js`). */
const PLANT_FAMILIES = new Set(['stand', 'walk', 'run', 'crouch', 'crouchwalk']);

/**
 * Built once by the page, where this code used to sit. `page` hands in
 * what it reads of the rest of the page, as getters (a binding the page
 * reassigns is read live):
 * `bindDynamicShading`, `bust`, `currentDir`, `currentKit`, `deathFamily`,
 * `deathYaw`, `deployKit`, `deployTeamId`, `footFeetCur`, `footFeetPrev`, `footView`,
 * `footView3p`, `kitLoadout`, `MODELS_BASE`, `optOnFoot`, `optPilot`,
 * `presentAlpha`, `scene`, `soldier`, `soldierDead`.
 */
// Local mod: how far into the gun's fire clip the aim holds its torso (0 the
// clip's first frame, 1 its last), `stepFootAim`.
export const AIM_HOLD = 0;

/** Local mod: the third-person body bends its torso to the view's pitch (`stepFootBend`). */
export const FOOT_AIM_BEND = { on: true };

export function createFootBody(page) {
  const footBodies = {};

  // --- the third-person body ---------------------------------------------------
  //
  // The local player's own soldier, drawn in the world. Until this existed the
  // page drew him as a first-person arms rig parented to the camera and nothing
  // else: every external view framed an empty point in space, and so the external
  // views were gated off.
  //
  // The assets are the pose pipeline's, and they already existed for the
  // remotes -- `<Soldier>__<Weapon>.pose.glb` is the body, head, hands and the
  // welded weapon, and the shared sidecars under `poses/gaits/` carry the clips,
  // now seven locomotion families as lower/upper pairs plus the parachute's
  // eleven. `soldier-body.js` picks the family; the two halves are played at full
  // weight together because the engine runs two state machines over disjoint bone
  // sets (11 lower bones, 44 upper), which is the same reason the seat poses play
  // `seat.lower` and `seat.upper` together.
  //
  // Three placement facts, all of them read rather than chosen:
  //
  //  * `soldier.y` is the FEET (`Soldier.spawn`: "place the soldier's feet"), and
  //    a pose glb's root is the skeleton root at the same place, which is why
  //    `netcode-render.js` puts a remote's group straight at his snapshot
  //    position.
  //  * the body's own yaw is the drawn view yaw and NOTHING else. The remote
  //    renderer multiplies a remote's quaternion by a baked half turn
  //    (`SOLDIER_YAW_FLIP`) and this path must not: driven on Wake with the flip
  //    in, the chase view showed the man's FACE -- the camera sits behind him at
  //    `-forward * R` and he had been turned to meet it. The pose export's root
  //    already carries the pitch that stands the bind pose up
  //    (`quat_from_ypr(0, -90, 0)`), and the page's own forward convention,
  //    `(sin yaw, 0, cos yaw)`, is the one that rig is built in.
  //  * the canopy hangs at the soldier template's own `addTemplate Parachute`
  //    offset, which every vanilla soldier writes as `0/0.3/0` and which rides
  //    out in the canopy bundle's `extras.attach` rather than being written here.
  //
  // The rig is hidden whenever the camera is inside the man (`CVMInside`), which
  // is everywhere but under a canopy with C pressed -- drawing a head from the
  // inside is a mouthful of neck.
  const footBodyLoader = shareTextures(new GLTFLoader());
  footBodies.footBody = null;        // { scene, mixer, families, want, soldier, weapon }
  footBodies.footCanopy = null;      // { scene, mixer, actions, attach, want }
  footBodies.footBodyToken = 0;      // which load is still the current one
  // `window.__footBodyHide(true)`: keep the body and the canopy out of the frame
  // so a headless check can read the same pixels with and without them.
  footBodies.footBodyForceHidden = false;
  /** Local mod: his corpse is a copy lying where he fell (player-corpse.js):
   *  the figure stays out of the frame until he is up again. */
  footBodies.corpseTaken = false;
  /** Keep the body and the canopy out of the frame (`__footBodyHide`). */
  footBodies.forceHide = on => {
    footBodies.footBodyForceHidden = !!on;
    if (footBodies.footBody) footBodies.footBody.scene.visible = footBodies.footBody.scene.visible && !on;
    if (footBodies.footCanopy) footBodies.footCanopy.scene.visible = footBodies.footCanopy.scene.visible && !on;
    return footBodies.footBodyForceHidden;
  };
  const footBodyCache = new Map();
  const footBundleCache = new Map();
  /** Where a pose comes from: the split tree's recipe + rig + weapon when the
   *  tree has them, the monolithic `.pose.glb` when it does not
   *  (`pose-compose.js`). One composer per module is cheap — the rigs and the
   *  weapons are cached across the whole page — so this is not shared. */
  const footPoses = createPoseComposer({
    loader: footBodyLoader,
    modelsBase: () => page.MODELS_BASE,
    bust: () => page.bust(),
    shade: node => page.bindDynamicShading(node),
  });
  footBodies.footPoses = footPoses;
  footBodies.footGaitsManifest = null;
  /** `gaits.json`'s `soldierBody` -- the hit capsules and the corpse time --
   *  once the manifest is in; null before, and on a tree that predates it. */
  footBodies.soldierBody = null;
  const footBodyQuat = new THREE.Quaternion();
  const footBodyEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  /** The model root whose `gaits.json` answered: its bundles are read from
   *  the same root (`footBundle`, the canopy). */
  footBodies.gaitsBase = null;

  function footGaits() {
    if (!footBodies.footGaitsManifest) {
      // The mod's own gait tree, then vanilla's (`pose-bases.js`): a mod
      // extracted before its tree carried bundles still walks.
      footBodies.footGaitsManifest = (async () => {
        for (const base of poseBases(page.MODELS_BASE)) {
          try {
            const r = await fetch(`${base}/poses/gaits/gaits.json${page.bust()}`);
            if (!r.ok) continue;
            const json = await r.json();
            footBodies.gaitsBase = base;
            footBodies.soldierBody = json?.soldierBody ?? null;
            return json;
          } catch { /* the next root */ }
        }
        return null;
      })();
    }
    return footBodies.footGaitsManifest;
  }

  /** One shared clip sidecar's animations, by its path relative to `poses/`.
   *  Each clip carries its state as `clip.userData` (`soldier-actions.js`
   *  `bundleClips`: the rate, loop, morph factor and follow-on state the
   *  bundle's `extras.states` gives it), so whoever binds the clip has it. */
  function footBundle(relative) {
    if (!relative) return Promise.resolve([]);
    if (!footBundleCache.has(relative)) {
      // Local mod: a bundle the mod's tree lacks falls back to vanilla's, as
      // the poses do (`pose-bases.js`). The page's own strafes
      // (`STRAFE_BUNDLE`) were made for vanilla's tree alone, so on a Road to
      // Rome or Secret Weapons level the player's body had no sideways legs
      // (the owner, 2026-11-13: "the improved animation movements aren't
      // included in the expansion packs right?").
      const own = `${footBodies.gaitsBase ?? page.MODELS_BASE}/poses/${relative}${page.bust()}`;
      const vanilla = `models/poses/${relative}${page.bust()}`;
      footBundleCache.set(relative, footBodyLoader.loadAsync(own)
        .catch(error => (own === vanilla ? Promise.reject(error) : footBodyLoader.loadAsync(vanilla)))
        .then(bundleClips, () => []));
    }
    return footBundleCache.get(relative);
  }

  /** `gaits.json` `stateMachine`: the torso transitions with no clip of their
   *  own, and the weapons whose rate differs from their grip's bake. Null on a
   *  tree that predates it. */
  async function footStateMachine() {
    return (await footGaits())?.stateMachine ?? null;
  }

  /** `gaits.json` `triggerShakes`: the soldier's camera-shake trigger
   *  states (`CstHitShake` -> `HitShake`, ...) with the tree's own shake
   *  blocks (`extract_pose.py` `trigger_shakes`). Null on a tree that
   *  predates them, and a view then shakes for none of them. */
  async function footTriggerShakes() {
    return (await footGaits())?.triggerShakes ?? null;
  }

  /** Every clip the body can play: the grip's upper half, the shared lower half,
   *  and the parachute bundle. A bundle that is not in the tree contributes
   *  nothing and `soldier-body.js`'s chains fall back past it. */
  async function footBodyClips(weapon) {
    const manifest = await footGaits();
    if (!manifest) return [];
    // A blast's knockback (`knockback.js`), from `DieHit/`: this body's own
    // (`syncFootBody`), the bots' and a replay's. Asked for now so its fetch
    // runs beside the others rather than after them.
    const blastLoad = footBundle(manifest.explosion);
    // Case-blind (`byName`): FHSW's kits say `Mp40`, its gaits `MP40`.
    const grip = byName(manifest.weaponGrip, weapon) ?? weapon;
    let upper = await footBundle(byName(manifest.grips, grip));
    if (!upper.length && manifest.grips?.Colt) {
      // The same fallback the remote renderer takes: a weapon whose grip has no
      // bundle borrows the pistol's rather than sliding along unanimated.
      upper = await footBundle(manifest.grips.Colt);
    }
    const lower = await footBundle(manifest.lower);
    const chute = await footBundle(manifest.parachute);
    // The swim bundle is weapon-independent like the parachute's -- every swim
    // state names a clip under `animations/3P_NoWeapon/`, because every one of them
    // declares `c_AsmHideWeapon`.
    const swim = await footBundle(manifest.swim);
    // The ladder's strokes and idles (`gaits/climb.gait.glb`), weapon-independent.
    const climb = manifest.climb ? await footBundle(manifest.climb) : [];
    // The deaths, weapon-independent too: `DieHit/LowerBody/`,
    // `DieHit/3p/EmptyHands/` and `Vehicle/`.
    const die = await footBundle(manifest.die);
    // The torso's flinch when he is hurt and lives (`Ub_HitChestStand` and
    // its kin, `SoldierActions.hit`), from `DieHit/3P/EmptyHands/` too. A
    // tree baked before `gaits/hit.gait.glb` has no key, and the torso then
    // keeps its aim through a hit.
    const hit = await footBundle(manifest.hit);
    const blast = await blastLoad;
    // Local mod: the strafes, Mixamo's retargeted onto the biped's legs
    // (`STRAFE_FAMILIES`). A tree without the file strafes on the forward clip.
    const strafe = await footBundle(STRAFE_BUNDLE);
    // Local mod (burning.js): the burn agony, the owner's Mixamo clip on the
    // whole body. A tree without the file burns men to death standing.
    const burn = await footBundle(BURN_CLIPS.bundle);
    return [...lower, ...upper, ...chute, ...swim, ...climb, ...die, ...hit, ...blast, ...strafe, ...burn];
  }

  /** The death bundle's clips (`gaits/die.gait.glb`), for a body that is not
   *  this one -- the human's seat, whose slump is `Ub_DieInVehicle`. */
  async function dieClips() {
    const manifest = await footGaits();
    return footBundle(manifest?.die);
  }

  function footPosePair(soldierName, weapon, statesFrom = null) {
    return footPoses.pose(soldierName, weapon, statesFrom);
  }

  function footCanopyAsset() {
    if (!footBodyCache.has('__canopy')) {
      footBodyCache.set('__canopy', footGaits().then(manifest => {
        if (!manifest?.canopy) return null;
        return footBodyLoader
          .loadAsync(`${footBodies.gaitsBase ?? page.MODELS_BASE}/poses/${manifest.canopy}${page.bust()}`)
          .then(async gltf => {
            gltf.scene.traverse(obj => {
              if (obj.isSkinnedMesh) obj.frustumCulled = false;
            });
            // Local mod: the outer and inner shells' own normals
            // (`canopy-normals.js`), for every copy of the canopy.
            fixCanopyNormals(gltf.scene);
            // The level's paint over the canopy (`level-skin.js`), on the
            // materials every soldier's copy shares.
            await wearPagePaint(gltf.scene);
            // Document-level extras land on `gltf.userData`, the same place the
            // arms rig reads its armoury block from.
            const doc = (Object.keys(gltf.userData ?? {}).length
              ? gltf.userData : null) ?? gltf.parser?.json?.extras ?? {};
            const attach = doc.attach ?? manifest.canopyAttach;
            return {
              scene: gltf.scene,
              animations: gltf.animations ?? [],
              // The `Parachute` child's own `setPosition`, read out of the
              // bundle. The literal is the last resort: every vanilla soldier
              // writes `0/0.3/0`, and a tree published before the bundle carried
              // the offset has nothing else to say.
              attach: (Array.isArray(attach) && attach.length === 3)
                ? attach : [0, 0.3, 0],
            };
          }, () => null);
      }, () => null));
    }
    return footBodyCache.get('__canopy');
  }

  /** One mixer over the pose rig, with an action per half per family. Actions are
   *  parked at weight 0 and switched by `syncFootBody`, the same discipline the
   *  remote renderer uses; a one-shot (`BODY_ONCE`: the four `c_AsmPlayOnce`
   *  parachute states) clamps at its last frame instead of looping, and the
   *  engine's own `addTransitionWhenDone` — which `parachute.js` already runs —
   *  is what moves it on. */
  function buildFootBodyRig(scene, clips, weapon = null) {
    const mixer = new THREE.AnimationMixer(scene);
    const action = (name, once) => {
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
    for (const [family, spec] of Object.entries(BODY_CLIPS)) {
      const once = BODY_ONCE.has(family);
      const lower = action(spec.lower, once);
      const upper = action(spec.upper, once);
      // A family counts only when both halves resolved, which is the pose
      // pipeline's own rule: half a body is worse than the family before it.
      if (lower && upper) families[family] = [lower, upper];
    }
    // The stance changes (`STANCE_CHAINS`): one-shots, each torso the grip's
    // own transition or the pose it goes to.
    for (const [lowerName, fallback] of Object.entries(STANCE_CHAINS)) {
      const lower = action(lowerName, true);
      const upper = action(`Ub_${lowerName.slice(3)}`, true) ?? action(fallback, false);
      if (lower && upper) families[`chain.${lowerName}`] = [lower, upper];
    }
    // The game's jumps (`AnimationStatesJump.con`): one-shots that hold their
    // last frame in the air. A grip with no jump torso of its own jumps with
    // the gait's.
    for (const [family, [lowerName, upperName, fallback]] of Object.entries(JUMP_FAMILIES)) {
      const lower = action(lowerName, true);
      const upper = action(upperName, true) ?? action(fallback, false);
      if (lower && upper) families[family] = [lower, upper];
    }
    // Local mod: a strafe's legs under the torso of the gait he is in, so the
    // game's own aim and hands stay on his weapon (`STRAFE_FAMILIES`).
    for (const [family, [lowerName, upperName]] of Object.entries(STRAFE_FAMILIES)) {
      const lower = action(lowerName, false);
      const upper = action(upperName, false);
      if (lower && upper) families[family] = [lower, upper];
    }
    // A blast's states (`knockback.js`), by `blastFamily`'s key: the two
    // flights loop (`c_AsmLooping`), the landings, bounces and get-ups play
    // once and hold, and `Knockback`'s own clocks move him on.
    for (const [family, spec] of Object.entries(EXPLOSION_CLIPS)) {
      const once = family !== 'flyForward' && family !== 'flyBackward';
      const lower = action(spec.lower, once);
      const upper = action(spec.upper, once);
      if (lower && upper) families[blastFamily(family)] = [lower, upper];
    }
    // The alternate fire's thrust (`Ub_AltFire`, `Ub_LieAltFire`: the grip
    // bundle's, `extract_pose.py` `ALT_ACTIONS`), a one-shot over the torso
    // only. Null for a grip with none.
    const stabs = { stand: action('Ub_AltFire', true), prone: action('Ub_LieAltFire', true) };
    // A knife's own swing (`Ub_Fire`, `Ub_LieFire` where the bundle bakes
    // them from the fire hub's first swing, `SWING_ACTIONS`): the clip names
    // the weapons whose hub hands to a swing the game has, and only those
    // swing. A gun's fire carries no such list and is not played here.
    const held = String(weapon ?? '').toLowerCase();
    const swing = name => {
      const only = THREE.AnimationClip.findByName(clips, name)?.userData?.weapons;
      return Array.isArray(only) && only.some(w => String(w).toLowerCase() === held)
        ? action(name, true) : null;
    };
    const swings = { stand: swing('Ub_Fire'), prone: swing('Ub_LieFire') };
    // A gun's own fire and its magazine change, for the chase view on foot
    // (`features/soldier-third-person-camera`): the grip bundle's `Ub_Fire` /
    // `Ub_LieFire` where it names no weapons (a knife's swing does, and is
    // `swings` above), and `Ub_StandReload` / `Ub_LieReload`, the two states
    // `soldier-actions.js` `reload` plays on a bot. The engine declares no
    // crouched fire or reload state, so a crouched man plays the standing one.
    const gun = name => {
      const clip = THREE.AnimationClip.findByName(clips, name);
      return clip && !Array.isArray(clip.userData?.weapons) ? action(name, true) : null;
    };
    const fires = { stand: gun('Ub_Fire'), prone: gun('Ub_LieFire') };
    const reloads = { stand: action('Ub_StandReload', true), prone: action('Ub_LieReload', true) };
    // The draw when the item in his hands changes (ledger ANIM-15), one per
    // pose, at the state's own rate as the bots play it (`bot-visuals.js`
    // `timeScale`): the clip's length times its speed, 1/1.6 s.
    const raises = {};
    for (const [pose, name] of [['stand', 'Ub_StandRaiseWeapon'], ['crouch', 'Ub_CrouchRaiseWeapon'], ['prone', 'Ub_LieRaiseWeapon']]) {
      const a = action(name, true);
      const speed = Math.abs(a?.getClip().userData?.speed ?? 0);
      if (a && speed > 0) a.timeScale = a.getClip().duration * speed;
      raises[pose] = a;
    }
    // Local mod: the aim (the owner, 2026-11-13: "when a soldier shoots he
    // always puts his gun up to his face"). While the weapon is zoomed the
    // torso holds the gun's own fire clip at `AIM_HOLD` of its length, the
    // stock at the cheek, over whatever the legs do; a round fired from it
    // plays the clip through and comes back to the hold. A clone of the
    // clip, because the mixer keeps one action per clip and the fire's
    // one-shot is that one. Standing and crouched only: prone, the lie aim
    // already lies along the sights.
    const fireClip = fires.stand?.getClip();
    let aim = null;
    if (fireClip) {
      const copy = fireClip.clone();
      copy.name = `${fireClip.name}.aim`;
      aim = mixer.clipAction(copy);
      aim.setLoop(THREE.LoopOnce, 1);
      aim.clampWhenFinished = true;
      aim.play();
      aim.time = copy.duration * AIM_HOLD;
      aim.paused = true;
      aim.setEffectiveWeight(0);
    }
    return { mixer, families, stabs, swings, fires, reloads, raises, aim };
  }

  /**
   * The weapon's alternate fire went off (`hand-fire.js` `stepAltFire`): the
   * torso thrusts, over whatever the legs are doing, for the clip's length.
   * The engine's state cuts in (`setMorphFactor 10000`) and hands back to the
   * pose. False when this body's grip has no such clip, or he is not drawn
   * holding a weapon. `kind` 'swing' is a knife's primary fire instead
   * (`beginHandFire`), from `swings`.
   */
  function stabFootBody(kind = 'alt') {
    const body = footBodies.footBody;
    if (!body || page.soldierDead || BODY_HIDES_WEAPON.has(body.want)) return false;
    // 'fire' is a gun's round, 'reload' its magazine change (`fires`,
    // `reloads` above). A round fired while the last one's torso is still
    // playing leaves it running, so an automatic's burst reads as one recoil
    // rather than restarting the clip ten times a second.
    const set = kind === 'swing' ? body.swings
      : kind === 'fire' ? body.fires
        : kind === 'reload' ? body.reloads
          : kind === 'raise' ? body.raises : body.stabs;
    // Only the draw has a crouched clip; the rest play the standing one crouched.
    const stance = page.soldier?.stance;
    const action = set?.[stance] ?? set?.[stance === 'prone' ? 'prone' : 'stand'];
    if (!action) return false;
    // Local mod (features/m2-flamethrower): the M2 is held at the hip
    // (ppsh-hold.js `carry`); the Thompson's torso fire, the gun put up to
    // the cheek and restarted each second, threw it down at every restart.
    if (kind === 'fire' && page.handWeapon?.group?.stats?.projectile?.flameGel) return true;
    if (kind === 'fire' && body.stab?.action === action && body.stab.left > 0) return true;
    // A reload is not cut short by the round that emptied the magazine.
    if (kind === 'fire' && body.stab?.kind === 'reload' && body.stab.left > 0) return false;
    if (body.stab) body.stab.action.setEffectiveWeight(0);
    // The torso into the one-shot at its own morph: a round's 4, a reload's
    // cut (`setMorphFactor 10000`), a thrust's cut.
    body.halves?.upper.enter(stateMorph(action.getClip().userData));
    action.reset();
    action.paused = false;
    action.setEffectiveWeight(1);
    action.play();
    body.stab = { action, kind, left: action.getClip().duration / Math.abs(action.timeScale || 1) };
    return true;
  }

  /** The thrust's frame: the family's torso is out while it plays, and back
   *  when the clip is over or the body leaves the aim (a death, a blast, the
   *  water). After the family switch, which sets every weight itself. */
  function stepFootStab(body, dt, want, interrupted) {
    const stab = body.stab;
    if (!stab) return;
    stab.left -= dt;
    const torso = body.families[want]?.[1];
    if (stab.left <= 0 || interrupted) {
      stab.action.setEffectiveWeight(0);
      stab.action.paused = true;
      torso?.setEffectiveWeight(1);
      // Back into the family's torso at its own morph.
      if (torso) body.halves?.upper.enter(stateMorph(torso.getClip().userData));
      body.stab = null;
    } else {
      torso?.setEffectiveWeight(0);
    }
  }

  // Local mod (the owner, 2026-11-14: "when i look up and down in 3rd person
  // view the player just looks straight ahead"): the torso bent to the view's
  // pitch over the pose the clips drew, as retail's third-person block bends
  // every soldier to his aim (ledger ANIM-5) and as the replay and the live
  // remotes already draw it (`replay-gait.js` `bendTorso`). Not lying down,
  // swimming, dead, thrown by a blast or with the weapon put away.
  const footAim = { pitch: 0, twist: 0 };
  function stepFootBend(body, want, dead, blasted, dt) {
    const scene = body.scene;
    if (footBodies.aimBend?.scene !== scene) {
      footBodies.aimBend = Object.assign(makeAimBend(),
        { scene, bone: findBone(scene, TORSO_ROOT_BONE) });
    }
    const on = FOOT_AIM_BEND.on && !dead && !blasted && stanceBends(page.soldier.stance)
      && !want.startsWith('swim') && !BODY_HIDES_WEAPON.has(want) && !BODY_DEATHS.has(want);
    bendTorso(footBodies.aimBend.bone, footBodies.aimBend, scene,
      aimOfPitch(page.footView.pitch, footAim), on, dt);
  }

  /** The aim's frame (`aim` above): while `aiming` and no one-shot is
   *  playing, the held fire pose in place of the family's torso, morphed in
   *  and out at the fire clip's own rate. After `stepFootStab`, which hands
   *  the torso back when a round's clip ends. */
  function stepFootAim(body, want, aiming) {
    const aim = body.aim;
    if (!aim) return;
    const torso = body.families[want]?.[1];
    const on = aiming && !body.stab;
    if (on) {
      torso?.setEffectiveWeight(0);
      if (!body.aiming) body.halves?.upper.enter(stateMorph(aim.getClip().userData));
      aim.setEffectiveWeight(1);
    } else {
      aim.setEffectiveWeight(0);
      // Out of the aim with nothing else on the torso: back to the family's.
      if (body.aiming && !body.stab && torso) {
        torso.setEffectiveWeight(1);
        body.halves?.upper.enter(stateMorph(torso.getClip().userData));
      }
    }
    body.aiming = on || (aiming && !!body.stab);
  }

  /** The rig's key for an explosion state, kept apart from `BODY_CLIPS`'. */
  function blastFamily(family) { return `blast.${family}`; }

  function disposeFootBodyScene(root) {
    // The kit's worn parts are clones of the dresser's cache, sharing its
    // geometry and textures with every other wearer: off first, then free
    // only what is the figure's own. The grafted weapon is the same story --
    // its meshes and materials belong to the page's cached weapon glb.
    undress(root);
    ungraft(root);
    // The figure is the same story again. What a `skeletonClone` owns is its
    // skeleton (one per source skin, bone texture and all); its geometry is
    // the cached pose's, and its materials' textures too (the page's shading
    // makes each body new materials over the cache's maps), shared with every
    // other body cloned from the pose. The materials hold no GPU memory, only
    // a program the next body asks for again. Freeing them freed what every
    // other soldier was still drawing with: a round replay lets every body go
    // at a seek, and the frames after it uploaded 150 textures and 700 buffers
    // again and linked a program (60-80 ms frames against 21-26 ms,
    // features/replay-performance); in play each corpse did it as it went.
    root.traverse(obj => obj.skeleton?.dispose?.());
  }

  function disposeHeld(held) {
    if (held.mixer) {
      held.mixer.stopAllAction();
      held.mixer.uncacheRoot(held.mixer.getRoot());
    }
    held.scene.parent?.remove(held.scene);
    // The scenes are `skeletonClone`s of a cached original, so their GPU
    // resources are their own and the cache's stay for the next life.
    disposeFootBodyScene(held.scene);
  }

  // The bodies built this level, one per weapon held (and the pose a graft wears), kept when the hands change: each
  // weapon switch built a new one, its clone, shading and rig, and a new canopy beside it (features/webgpu-renderer,
  // 2026-12-14). Taken out of the scene while another is held. Keyed to the level, whose light the shading bakes in.
  const bodyCache = [];
  const BODY_CACHE_MAX = 6;
  const cachedBody = (soldierName, weapon, statesFrom) => bodyCache.find(b => b.dir === page.currentDir
    && b.soldier === soldierName && b.weapon === weapon && (!b.graftOf || b.graftOf === statesFrom));

  /** The body in hand put aside (kept in `bodyCache`), and what another level built given back. */
  function parkFootBody() {
    footBodies.footBody?.scene.parent?.remove(footBodies.footBody.scene);
    footBodies.footBody = null;
    for (let i = bodyCache.length - 1; i >= 0; i--) {
      if (bodyCache[i].dir !== page.currentDir) disposeHeld(bodyCache.splice(i, 1)[0]);
    }
    if (footBodies.footCanopy && footBodies.footCanopy.dir !== page.currentDir) {
      disposeHeld(footBodies.footCanopy);
      footBodies.footCanopy = null;
    }
  }

  /** `held` in hand, kept in the cache; the oldest kept beyond the cap freed. */
  function holdFootBody(held) {
    footBodies.footBody = held;
    const at = bodyCache.indexOf(held);
    if (at >= 0) bodyCache.splice(at, 1);
    bodyCache.push(held);
    while (bodyCache.length > BODY_CACHE_MAX) disposeHeld(bodyCache.shift());
    if (held.scene.parent !== page.scene) page.scene.add(held.scene);
  }

  // What the soldiers the page draws wear (`soldier-dress.js`): one dresser,
  // one cache of kit parts, for this body and the bots' and the seats'.
  footBodies.soldierDress = createSoldierDress({
    loader: footBodyLoader,
    bases: () => [...new Set([page.MODELS_BASE, 'models'])],
    bust: () => page.bust(),
    shade: node => page.bindDynamicShading(node),
    level: () => page.currentDir,
  });

  /** The kit this body wears (`kit-loadout.js` `currentKit`: the one he
   *  picked up off the ground, else the deploy row's), or null. */
  function footKit() {
    if (page.currentKit) return page.currentKit(page.deployTeamId) ?? null;
    return page.kitLoadout?.(page.deployTeamId, page.deployKit)?.kit ?? null;
  }

  /** Hang the deploy kit's parts on the body, and change them when the kit
   *  changes under a body that stays (a new kit with the same weapon). The
   *  corpse under the death cam wears them too: it is the same scene. */
  function dressFootBody() {
    const held = footBodies.footBody;
    if (!held) return;
    const kit = footKit();
    if (held.kit === kit) return;
    undress(held.scene);
    held.kit = kit;
    if (!kit) return;
    footBodies.soldierDress.dress(held.scene, kit,
      () => footBodies.footBody === held && held.kit === kit)
      .catch(err => console.warn('3P body kit:', err));
  }

  /** Local mod (features/slung-primary): the kit's `primary` on the body's
   *  back while it holds anything else, on with the body that holds the new
   *  item and off with the one that holds the primary again. */
  function slingFootBody(held, primary) {
    if (!held) return;
    held.primary = primary;
    slingPrimary({ root: held.scene, poses: footPoses, soldier: held.soldier, held: held.weapon,
                   primary, current: () => footBodies.footBody === held && held.primary === primary,
                   shade: node => page.bindDynamicShading(node) })
      .catch(err => console.warn('3P body sling:', err));
  }

  /** (Re)build the third-person body for `soldierName` holding `weapon`.
   *
   * Called wherever the weapon in hand changes, because the pose glb carries the
   * welded weapon — swapping to the knife has to change the body, not just the
   * arms rig. A repeat call for the pair already loaded is a no-op, so a respawn
   * with the same kit costs nothing. */
  async function ensureFootBody(soldierName, weapon, statesFrom = null, primary = null) {
    if (!soldierName || !weapon) return null;
    // A body that held something else draws this one once it is on (ANIM-15).
    const drew = footBodies.footBody?.weapon;
    const raise = () => { if (drew && drew !== weapon) stabFootBody('raise'); };
    // `statesFrom` is the weapon held before this one: the pose a graft (a
    // weapon the state machine never names) is drawn in (`pose-compose.js`).
    const held = footBodies.footBody;
    if (held && held.soldier === soldierName && held.weapon === weapon
        && (!held.graftOf || held.graftOf === statesFrom)) {
      // The body already holds this weapon, so a load still in flight for
      // another one is stale: without the bump it lands on the token it was
      // given and swaps the body to it. Raising the rifle and the knife again
      // in one tick left the knife in hand and the rifle on the body (FHX-15).
      ++footBodies.footBodyToken;
      dressFootBody();
      slingFootBody(held, primary);
      return footBodies.footBody;
    }
    const kept = cachedBody(soldierName, weapon, statesFrom);
    if (kept) {
      ++footBodies.footBodyToken; // a load in flight for another weapon is stale
      parkFootBody();
      // A one-shot it was parked in (a draw cut short) lets go of the torso.
      kept.stab?.action.setEffectiveWeight(0);
      Object.assign(kept, { aiming: false, stab: null, want: null });
      holdFootBody(kept);
      raise();
      dressFootBody();
      slingFootBody(kept, primary);
      return kept;
    }
    const mine = ++footBodies.footBodyToken;
    const [pair, weaponClips, canopy] = await Promise.all([
      footPosePair(soldierName, weapon, statesFrom),
      footBodyClips(weapon),
      footCanopyAsset(),
    ]);
    // A graft's upper half plays the grip of the pose it wears.
    const clips = pair?.graftOf ? await footBodyClips(pair.graftOf) : weaponClips;
    if (mine !== footBodies.footBodyToken) return null;
    if (!pair) return null;
    parkFootBody();
    const body = skeletonClone(pair.scene);
    page.bindDynamicShading(body);
    const rig = buildFootBodyRig(body, [...pair.animations, ...clips], weapon);
    body.visible = false;
    page.scene.add(body);
    // The welded weapon, so the swim states can stow it. The pose export names
    // that subtree after the weapon template and records the name in
    // `extras.weapon`, so this is read out of the file rather than guessed.
    const weaponNode = weaponNodeOf(body, pair.weaponName ?? weapon, weapon);
    // Each half eases from the bones as they stand into a new state at its
    // morph rate (ledger ANIM-4, ANIM-20: `w += dt x morph`, the bones slerped
    // from where they are), as the bots' bodies do (`bot-visuals.js`). Every
    // switch on the player's own body used to be a cut, so the chase view
    // snapped between stand, walk, run, aim and fire (the owner, 2026-11-13).
    const standHalves = rig.families.stand ?? Object.values(rig.families)[0] ?? [];
    const halves = {
      lower: new MorphBlend(trackNodes(body, standHalves[0]?.getClip()).filter(Boolean)),
      upper: new MorphBlend(trackNodes(body, standHalves[1]?.getClip()).filter(Boolean)),
    };
    holdFootBody({ scene: body, mixer: rig.mixer, families: rig.families, halves,
                 stabs: rig.stabs, swings: rig.swings, fires: rig.fires, reloads: rig.reloads, raises: rig.raises, aim: rig.aim, aiming: false, stab: null, want: null, soldier: soldierName, weapon, weaponNode, kit: null,
                 graftOf: pair.graftOf ?? null, dir: page.currentDir });
    raise();
    dressFootBody();
    slingFootBody(footBodies.footBody, primary);
    // One canopy a level, kept across weapon switches (`parkFootBody` gives back another level's).
    if (canopy && !footBodies.footCanopy) {
      const chute = skeletonClone(canopy.scene);
      page.bindDynamicShading(chute);
      // The asset was painted for the level it loaded on and is kept for the
      // page; this copy wears the level it opens over (`level-skin.js`).
      void wearPagePaint(chute);
      const mixer = new THREE.AnimationMixer(chute);
      const actions = {};
      for (const clip of canopy.animations) {
        const a = mixer.clipAction(clip);
        const once = clip.name === 'open';
        if (once) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
        else a.setLoop(THREE.LoopRepeat, Infinity);
        a.play();
        a.setEffectiveWeight(0);
        a.paused = true;
        actions[clip.name] = a;
      }
      chute.visible = false;
      page.scene.add(chute);
      footBodies.footCanopy = { scene: chute, mixer, actions, attach: canopy.attach,
                     want: null, dir: page.currentDir };
    }
    return footBodies.footBody;
  }

  /** One display frame of the third-person body: place it, pick its clips, tick
   *  its mixers. Runs whether or not the body is on screen, so that stepping into
   *  a chase view does not catch a rig frozen where it was last visible. */
  /** Local mod: the strafes (the owner, 2026-11-13: "see if you can combine
   *  these animations with the existing animations ... combine the top and
   *  bottom half of the soldier"). The game has no sideways legs (its
   *  `Lb_StrafeLeft` plays the forward run); these are Mixamo strafes rigged
   *  on the owner's T-pose of this soldier and retargeted onto the biped's
   *  legs (`models/poses/gaits/strafe.gait.glb`, features/
   *  soldier-third-person-camera), each under the torso of the gait he is
   *  in. The crouched left is the right mirrored. Keyed `strafe.<side>.<gait>`. */
  const STRAFE_BUNDLE = 'gaits/strafe.gait.glb';
  const STRAFE_FAMILIES = {
    'strafe.right.walk': ['strafeRight.lower', 'walk.upper'],
    'strafe.left.walk': ['strafeLeft.lower', 'walk.upper'],
    'strafe.right.run': ['strafeRight.lower', 'run.upper'],
    'strafe.left.run': ['strafeLeft.lower', 'run.upper'],
    'strafe.right.crouchwalk': ['crouchStrafeRight.lower', 'crouchwalk.upper'],
    'strafe.left.crouchwalk': ['crouchStrafeLeft.lower', 'crouchwalk.upper'],
  };
  /** Local mod: the jumps on the human's own body (the owner, 2026-11-13:
   *  "is there a dedicated jumping animation?"). The game has them and the
   *  bots play them (`soldier-actions.js`); his body kept its gait in the air.
   *  `jump.stand` from a near stand, `jump.run` moving, `jump.back` backing
   *  off (`Lb_RunJumpBackward`, baked reversed, under the run's jump torso).
   *  Keyed as families: [lower, upper, the upper when the grip has none]. */
  const JUMP_FAMILIES = {
    'jump.stand': ['Lb_StandJump', 'Ub_StandJump', 'stand.upper'],
    'jump.run': ['Lb_RunJump', 'Ub_RunJump', 'run.upper'],
    'jump.back': ['Lb_RunJumpBackward', 'Ub_RunJump', 'run.upper'],
  };
  /** Local mod: the stance changes on the human's own body, as the bots'
   *  (`soldier-actions.js` `stanceChanged`, `STANCE_ENTRY`): standing to
   *  prone is the dive, `Lb_RunStandToLie`, unless he is backing off (ledger
   *  PHY-8; the owner, 2026-11-13: "a running jump to prone animation ...
   *  should be wired to the player too"); each one-shot hands to its `then`
   *  where that is another of these (`Lb_StandToLie` -> `Lb_CrouchToLie`,
   *  `Lb_LieToStand` -> `Lb_CrouchToStand`). His body morphed straight from
   *  pose to pose. Each lower state with the torso to use where the grip has
   *  no transition of its own. */
  const STANCE_CHAINS = {
    Lb_StandToCrouch: 'crouch.upper', Lb_CrouchToStand: 'stand.upper',
    Lb_StandToLie: 'lie.upper', Lb_CrouchToLie: 'lie.upper', Lb_RunStandToLie: 'lie.upper',
    Lb_LieToCrouch: 'crouch.upper', Lb_LieToStand: 'stand.upper',
  };

  /** Horizontal speed (m/s) above which a jump is the running one. */
  const JUMP_RUN_SPEED = 1.0;
  /** The least time (s) a jump holds before a landing hands back to the gait. */
  const JUMP_MIN_SECONDS = 0.2;

  /** Sideways speed over forward speed that starts a strafe, and that ends one. */
  const STRAFE_IN = 1.2;
  const STRAFE_OUT = 0.8;
  /** The slowest sideways step that strafes (m/s), and the legs' rate range. */
  const STRAFE_MIN_SPEED = 0.3;
  const STRAFE_RATE = [0.4, 2.5];

  /** The gaits that play backwards when he backs off, and the speeds along
   *  his facing (m/s) that turn the clip round and back again. */
  const REVERSIBLE_FAMILIES = new Set(['walk', 'run', 'crouchwalk', 'crawl']);
  const BACKWARD_SPEED = 0.5;
  // Back to the forward clip once he is no longer backing off: a sideways
  // step (along about 0) plays forward, as the game's strafe does.
  const FORWARD_SPEED = -0.1;

  function syncFootBody(dt) {
    if (!footBodies.footBody || !page.soldier) return;
    // Under the death cam too. The death cam parks over the corpse and pitches
    // down onto it (`DEATH_CAM.foot`), and the corpse plays the death the engine
    // chose on the blow (`soldier-death.js`, `localPlayer.deathFamily`): chest or
    // back by the round's direction, a head shot, the slow fall, the crouched
    // and prone ones, the swim and the chute's. The arms rig stays out of that
    // frame on its own (`hand-weapon.js` gates the near pass on `soldierDead`).
    // `footView3p.firstPerson` stays true while dead, and the death cam is an
    // external view whatever it says, so a corpse ignores it. A death whose
    // clips did not bind draws nobody, as before: a corpse standing to
    // attention is the thing this replaces.
    const dead = !!page.soldierDead;
    // A blast's flight and landing outrank the rest, alive or dead: his legs
    // are in the state his body's `Knockback` holds (`knockback.js`), and a
    // man the blast killed flies dead and holds the landing as his corpse.
    const thrown = page.soldier.body?.knockback?.family ?? null;
    const blastWant = thrown && footBodies.footBody.families[blastFamily(thrown)]
      ? blastFamily(thrown) : null;
    let want = blastWant ?? bodyClipFamily({
      gait: page.soldier.gait,
      stance: page.soldier.stance,
      // The pack's flight is the glide's clip under the pack's own name
      // (`rocket-pack.js` `ROCKETEERING_ALIAS`): the parachute's family.
      parachute: page.soldier.chute?.clips(dead) ?? page.soldier.rocketClips?.(dead) ?? null,
      swim: page.soldier.swimClips?.(dead) ?? null,
      climb: page.soldier.climbClips?.(dead) ?? null,
      death: dead ? page.deathFamily : null,
    }, family => !!footBodies.footBody.families[family]);
    const visible = page.optOnFoot.checked && !page.optPilot.checked
      && (dead ? (BODY_DEATHS.has(want) || !!blastWant) : !page.footView3p.firstPerson)
      && !footBodies.footBodyForceHidden && !footBodies.corpseTaken;
    // `soldier.y` is the feet and so is the pose rig's root; the body's yaw is
    // the soldier's plus the half turn the export bakes in. The position is this
    // frame's blend between the last two tick boundaries, the same `presentAlpha`
    // the drawn eye uses -- a raw tick position under an interpolated camera is a
    // man juddering inside his own chase view.
    const bx = page.footFeetPrev.x + (page.footFeetCur.x - page.footFeetPrev.x) * page.presentAlpha;
    const by = page.footFeetPrev.y + (page.footFeetCur.y - page.footFeetPrev.y) * page.presentAlpha;
    const bz = page.footFeetPrev.z + (page.footFeetCur.z - page.footFeetPrev.z) * page.presentAlpha;
    // ...plus a server correction still being drawn in, as the eye takes it
    // (local-look.js `footOffset`), so the man and his camera never part.
    const off = page.footOffset;
    footBodies.footBody.scene.position.set(bx + (off?.x ?? 0), by + (off?.y ?? 0), bz + (off?.z ?? 0));
    // On a ladder, drawn centred on it and off its rungs (`ladder-climb.js`
    // `climbBodyOffset`): the climb itself is where the engine holds him.
    const onLadder = !dead ? climbBodyOffset(page.soldier.climb) : null;
    if (onLadder) footBodies.footBody.scene.position.add(onLadder);
    // The view angles are not blended anywhere on this path (see the
    // render-interpolation block beside `footLookPending`): the drawn view is
    // predicted forward from the pending mouse counts, and the body turns with
    // the drawn view, not with the tick's.
    // A corpse keeps the heading it fell on while the death cam's look turns.
    // On a ladder the body keeps facing it, whatever way he looks
    // (`ladder-climb.js` `faceYaw`); the view stays free.
    const ladderYaw = !dead && page.soldier.climb?.active ? page.soldier.climb.faceYaw : null;
    footBodyEuler.set(0, dead ? page.deathYaw : ladderYaw ?? page.footView.yaw, 0);
    footBodyQuat.setFromEuler(footBodyEuler);
    footBodies.footBody.scene.quaternion.copy(footBodyQuat);
    // Lying on a slope, leaned onto it as the server draws him (PHY-38).
    if (!dead) leanOnto(footBodies.footBody.scene, page.soldier.body?.up);
    // The lighting test (`?gfx=1`): in first person the body you cannot see
    // still casts your shadow. Its meshes go on a layer only the sun's shadow
    // camera draws, every frame while it lasts (a weapon or kit swapped in
    // first person brings new meshes), and back to their own when the view
    // goes third person, or the man dies or boards.
    const ownShadow = !visible && GFX_LOOK && GFX.ownShadow && !dead && !blastWant
      && page.optOnFoot.checked && !page.optPilot.checked && page.footView3p.firstPerson
      && !footBodies.footBodyForceHidden && !footBodies.corpseTaken;
    shadowOnly(footBodies.footBody, ownShadow);
    footBodies.footBody.scene.visible = visible || ownShadow;
    // `c_AsmHideWeapon`: every lower swim state declares it and
    // `BFSoldier::enableItem` obeys it (`0x082784af`), so a swimming soldier's
    // weapon is put away. The clips are from `animations/3P_NoWeapon/` and leave
    // his hands empty; the pose glb welds the rifle to the bones regardless, so
    // the renderer has to hide that subtree itself.
    if (footBodies.footBody.weaponNode) {
      // Every explosion state's legs declare `c_AsmHideWeapon` too.
      footBodies.footBody.weaponNode.visible = !BODY_HIDES_WEAPON.has(want) && !blastWant;
    }
    // The gun on his back goes with it (features/slung-primary).
    showSling(footBodies.footBody.scene, !BODY_HIDES_WEAPON.has(want) && !blastWant);

    // The family was resolved above the visibility gate, because a corpse is
    // drawn only when its death bound. The order inside `bodyFamily` is the
    // engine's: the death, the parachute's whole-body pair, the swim's, the gait.
    // Into and out of the water the switch is the swim states' own morph
    // (`swim.js` `switchFamily`); every other switch is the cut it was.
    const halves = footBodies.footBody.halves;
    // The mixer's own pose back on the bones a morph drew over, before
    // anything switches (`MorphBlend.restore`).
    halves?.lower.restore();
    halves?.upper.restore();
    // Moving backwards, a gait plays its clip backwards, both halves, as the
    // game's `*Backward` states do (`Lb_WalkBackward` the walk at -0.7,
    // `Lb_CrouchBackward` and `Lb_LieBackward` their forward clips at -1 and
    // -0.8, `Lb_RunBackward` -1.6) and as the bots' bodies do
    // (`soldier-actions.js` `reverse`): the owner, 2026-11-13, "add the
    // backward walk and run". Read off his velocity against his facing, with
    // a little hysteresis; a sideways step keeps the forward clip, which is
    // what the game's strafe states play (`Lb_StrafeLeft` is the run at 1.6).
    const body = footBodies.footBody;
    const vel = page.soldier.body?.velocity;
    let side = 0;
    if (vel && !dead) {
      const along = vel.x * Math.sin(page.soldier.yaw) + vel.z * Math.cos(page.soldier.yaw);
      if (along < -BACKWARD_SPEED) body.backward = true;
      else if (along > FORWARD_SPEED) body.backward = false;
      // Sideways, positive to his right. Facing +Z (yaw 0) his right is -X,
      // so right is (-cos yaw, 0, sin yaw): D strafes right, A left.
      side = -vel.x * Math.cos(page.soldier.yaw) + vel.z * Math.sin(page.soldier.yaw);
      const lateral = Math.abs(side), forward = Math.abs(along);
      if (lateral > STRAFE_MIN_SPEED && lateral > STRAFE_IN * forward) body.strafing = true;
      else if (lateral < STRAFE_MIN_SPEED * 0.7 || lateral < STRAFE_OUT * forward) body.strafing = false;
    } else body.strafing = false;
    if (body.strafing && !blastWant) {
      const key = `strafe.${side >= 0 ? 'right' : 'left'}.${want}`;
      if (body.families[key]) want = key;
    }
    // A jump: entered on the tick the walking body jumped (`jumpTicks` moved),
    // held through the air, handed back once he is down again. A death, a
    // blast, the water or a stance other than standing ends it.
    const ticks = page.soldier.body?.jumpTicks ?? 0;
    const standing = page.soldier.stance === 'stand' && !dead && !blastWant
      && !BODY_HIDES_WEAPON.has(want) && !BODY_DEATHS.has(want);
    if (ticks !== body.jumpTicksSeen) {
      if (body.jumpTicksSeen !== undefined && standing && vel) {
        const along = vel.x * Math.sin(page.soldier.yaw) + vel.z * Math.cos(page.soldier.yaw);
        const speed = Math.hypot(vel.x, vel.z);
        const key = speed < JUMP_RUN_SPEED ? 'jump.stand' : along < -BACKWARD_SPEED ? 'jump.back' : 'jump.run';
        if (body.families[key]) {
          // Again straight off a landing: the one-shot starts over.
          if (body.jump?.family === key && body.want === key) body.want = null;
          body.jump = { family: key, t: 0 };
        }
      }
      body.jumpTicksSeen = ticks;
    }
    if (body.jump) {
      body.jump.t += dt;
      const landed = page.soldier.grounded && body.jump.t > JUMP_MIN_SECONDS;
      if (!standing || landed) body.jump = null;
      else want = body.jump.family;
    }
    // A stance change: its chain from the stance he left, entered on the tick
    // it changed and followed one-shot to one-shot. A death, a blast or the
    // water ends it.
    const stance = page.soldier.stance;
    const chainable = !dead && !blastWant && !BODY_HIDES_WEAPON.has(want) && !BODY_DEATHS.has(want);
    if (stance !== body.stanceSeen) {
      const entry = body.stanceSeen && chainable
        ? STANCE_ENTRY[stanceEntryKey(body.stanceSeen, stance, !!body.backward)] : null;
      if (entry && body.families[`chain.${entry.lower}`]) {
        if (body.want === `chain.${entry.lower}`) body.want = null;
        body.chain = { name: entry.lower, t: 0 };
        body.jump = null;
      } else body.chain = null;
      body.stanceSeen = stance;
    }
    if (body.chain && !chainable) body.chain = null;
    if (body.chain) {
      body.chain.t += dt;
      const legs = body.families[`chain.${body.chain.name}`][0];
      if (body.chain.t >= legs.getClip().duration) {
        const next = legs.getClip().userData?.then;
        body.chain = next && body.families[`chain.${next}`] ? { name: next, t: 0 } : null;
      }
      if (body.chain) want = `chain.${body.chain.name}`;
    }
    const reversed = !!body.backward && REVERSIBLE_FAMILIES.has(want);
    const turned = reversed !== !!body.reversed && want === body.want;
    if (want !== footBodies.footBody.want) {
      const was = footBodies.footBody.want;
      footBodies.footBody.want = want;
      // Into and out of the water the swim states fade themselves; every other
      // switch morphs each half from where its bones stand, at the new
      // state's rate. A first state (nothing before it) goes straight on.
      if (was && halves && !swimMorphSeconds(was, want)) {
        const [lower, upper] = footBodies.footBody.families[want] ?? [];
        if (lower) halves.lower.enter(stateMorph(lower.getClip().userData));
        if (upper && !footBodies.footBody.stab) halves.upper.enter(stateMorph(upper.getClip().userData));
      }
      switchFamily(footBodies.footBody.families, was, want);
    }
    if (body.reversed !== reversed || turned) {
      // Turning round is entering a state of its own, at its morph.
      const pair = body.families[want] ?? [];
      if (turned && halves) {
        if (pair[0]) halves.lower.enter(stateMorph(pair[0].getClip().userData));
        if (pair[1] && !body.stab) halves.upper.enter(stateMorph(pair[1].getClip().userData));
      }
      for (const a of pair) if (a) a.timeScale = Math.abs(a.timeScale || 1) * (reversed ? -1 : 1);
      body.reversed = reversed;
    } else if (want !== body.lastTimed) {
      // A new family's clips at the sign this frame wants.
      for (const a of body.families[want] ?? []) if (a) a.timeScale = Math.abs(a.timeScale || 1) * (reversed ? -1 : 1);
    }
    body.lastTimed = want;
    // Local mod (features/soldier-motion-blending): a moving gait at his own
    // speed over the gait's, so the feet hold the ground as he speeds up and slows.
    const rate = gaitRate(want, vel ? Math.hypot(vel.x, vel.z) : 0, reversed);
    if (rate != null) for (const a of body.families[want]) if (a) a.timeScale = rate * (reversed ? -1 : 1);
    // A strafe's legs at his sideways speed over the clip's own, so the feet
    // hold the ground (the clip's `metersPerSecond`, measured off its planted
    // feet when it was retargeted).
    if (want.startsWith('strafe.')) {
      const legs = body.families[want]?.[0];
      const own = Math.abs(legs?.getClip().userData?.metersPerSecond ?? 0);
      if (legs && own > 0) {
        legs.timeScale = Math.min(STRAFE_RATE[1], Math.max(STRAFE_RATE[0], Math.abs(side) / own));
      }
    }
    stepFootStab(footBodies.footBody, dt, want,
      dead || !!blastWant || BODY_HIDES_WEAPON.has(want));
    stepFootAim(footBodies.footBody, want, !dead && !blastWant && !BODY_HIDES_WEAPON.has(want)
      && !BODY_DEATHS.has(want) && page.soldier.stance !== 'prone' && !!page.handWeapon?.aimed);
    // Last frame's aim bend off before the mixer reads the torso (`unbendTorso`).
    const bend = footBodies.aimBend?.scene === footBodies.footBody.scene ? footBodies.aimBend : null;
    if (bend) unbendTorso(bend.bone, bend);
    // Last frame's hip turn off too, before the mixer and the morphs read the legs.
    const twist = body.legTwist ?? (body.legTwist = new LegTwist());
    const plant = body.footPlant ?? (body.footPlant = new FootPlant());
    plant.undo();
    twist.undo();
    footBodies.footBody.mixer.update(dt);
    halves?.lower.update(dt);
    halves?.upper.update(dt);
    stepFootBend(footBodies.footBody, want, dead, !!blastWant, dt);
    // Local mod (leg-twist.js): moving at an angle, the gait's legs turn
    // toward the way he goes; the torso stays on his aim.
    let twistTo = 0;
    if (vel && !dead && !blastWant && TWIST_GAITS.has(want)) {
      const { along, side: across } = moveFrame(vel.x, vel.z, page.soldier.yaw);
      twistTo = twistTarget(along, across, { backward: !!body.backward, strafing: !!body.strafing });
    }
    twist.apply(footBodies.footBody.scene, twistTo, dt);
    // Local mod (foot-plant.js): his feet on the ground under each, upright on his feet.
    if (!dead && !blastWant && PLANT_FAMILIES.has(want) && page.soldier.grounded
        && !(page.soldier.body?.up?.y < 0.999)) {
      const collider = page.collider;
      if (collider && footBodies.plantCollider !== collider) {
        footBodies.plantCollider = collider;
        footBodies.plantGround = groundCaster(collider);
      }
      plant.apply(footBodies.footBody.scene, collider ? footBodies.plantGround : null,
        footBodies.footBody.scene.position.y, dt);
    } else plant.rest();
    // Local mod (mg42-hold.js): the carried MG 42's left hand on its bipod,
    // over the bend and the twist.
    holdMg42(footBodies.footBody.scene, { prone: page.soldier.stance === 'prone', dt,
      reload: reloadShare(page.handWeapon?.reload, (page.handWeapon?.reloadTicks ?? 0) / 30) });
    // Local mod (ppsh-hold.js): the PPSh-41's left hand under its jacket,
    // let go to the body's own reload clip.
    if (PPSH_HOLD.weapons.includes(page.handWeapon?.name)) {
      holdPpsh(footBodies.footBody.scene, { dt, letGo: (page.handWeapon?.reload ?? 0) > 0 });
    }
    // Local mod (kit-extras.js): the P38 out of its holster and the knife
    // out of its frog while drawn; drums, rockets and grenades as they go.
    updateGear(footBodies.footBody.scene, {
      held: page.handWeapon?.name ?? null,
      ammo: name => {
        const e = page.kitAmmo?.peek?.(name);
        return e ? { rounds: Number.isFinite(e.rounds) ? e.rounds : 0, spare: e.mags ?? 0 } : null;
      },
    });

    // A worn rocket pack burns while the part says so (`rocket-pack.js`), on
    // the part's own node of this figure.
    if (page.effects) {
      footBodies.rocketFlames ??= new RocketFlames(page.effects);
      const burning = !dead && !!page.soldier.pack?.burning;
      const node = burning || footBodies.rocketFlames.flames.has('local')
        ? packNodeOf(footBodies.footBody.scene) : null;
      if (node) footBodies.rocketFlames.set('local', node, burning && visible);
      else footBodies.rocketFlames.clear('local');
    }

    if (footBodies.footCanopy) {
      const clip = canopyNext(canopyClip(want), footBodies.footCanopy.want,
        footBodies.footCanopy.actions.open);
      canopyPosition(bx, by, bz, footBodies.footCanopy.attach, footBodies.footCanopy.scene.position);
      footBodies.footCanopy.scene.quaternion.copy(footBodyQuat);
      // Local mod: the canopy is there in first person too, overhead, where
      // the body is not drawn (the owner: "model the parachute").
      footBodies.footCanopy.scene.visible = !!clip && (visible || (page.optOnFoot.checked && !page.optPilot.checked
        && !dead && !footBodies.footBodyForceHidden && !footBodies.corpseTaken));
      if (clip !== footBodies.footCanopy.want) {
        footBodies.footCanopy.want = clip;
        for (const [name, a] of Object.entries(footBodies.footCanopy.actions)) {
          a.setEffectiveWeight(name === clip ? 1 : 0);
          if (name === clip) { a.paused = false; a.reset(); a.play(); }
        }
      }
      footBodies.footCanopy.mixer.update(dt);
    }
  }

  /** Put the body's meshes on the shadow-only layer (`on`), or give them back
   *  the layers they had. */
  function shadowOnly(body, on) {
    if (!on && !body.shadowOnly) return;
    body.scene.traverse(o => {
      if (!(o.isMesh || o.isSkinnedMesh)) return;
      if (on) {
        if (o.userData.ownShadowMask === undefined) {
          o.userData.ownShadowMask = o.layers.mask;
          o.layers.set(SHADOW_ONLY_LAYER);
        }
      } else if (o.userData.ownShadowMask !== undefined) {
        o.layers.mask = o.userData.ownShadowMask;
        delete o.userData.ownShadowMask;
      }
    });
    body.shadowOnly = on;
  }

  /** The human's own body's hit capsules on foot (`rig-capsules.js`), or null
   *  while it has none to offer. */
  function footCapsules() {
    const body = footBodies.footBody;
    if (!body || page.soldierDead) return null;
    return rigCapsules(body.scene, footBodies.soldierBody?.collisionBones);
  }

  Object.assign(footBodies, {
    // The canopy asset, for the bots' and a replay's bodies too
    // (`bot-visuals.js` `syncCanopy`): one load for the page.
    canopyAsset: footCanopyAsset,
    dieClips,
    disposeFootBodyScene,
    footCapsules,
    ensureFootBody,
    footBodyClips,
    footBodyLoader,
    footStateMachine,
    footTriggerShakes,
    stabFootBody,
    syncFootBody,
  });
  return footBodies;
}
