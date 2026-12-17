// The scene half of vehicle damage: which placed object owns which Armor, a
// damage tier's smoke and fire hung on the hull, the wreck (its model, the
// crew it kills, the linger and the fade), and the fresh vehicle its spawner
// puts back on the pad. Lifted out of map.html (features/vehicle-instance-
// refactor Part 2); `vehicle-damage.js` stays the simulation.

import * as THREE from './vendor/three.module.js';
import { idleFirePose, idleFireState } from './idle-vehicle.js';
import { restoreLoadedRounds } from './loaded-rounds.js';
import { deathTier } from './vehicle-damage.js';
import { spawnerWindow } from './game-modes.js';
import { AIRBORNE_MARGIN } from './airborne.js';
import { restoreLift } from './world-vehicle-tick.js';
import { resetToRest } from './rest-pose.js';
import { modelFileStem } from './model-file.js';
import { loadFirst, poseBases } from './pose-bases.js';
import { swapModelFile } from './level-swaps.js';
import { wearPagePaint } from './level-skin.js';
import { AbandonClock, calcSpawnDelay } from './deployables.js';
import { spawnHoldOf } from './spawned-craft.js';
import { restPropellers } from './engine-spin.js';
import { CHARACTER_HEIGHT } from './soldier-pose.js';
import { CONTRAIL, PLANE_SMOKE, WINGTIP, noise1 } from './smoke-ribbon.js';

export { afterDeath, afterDeathOpacity } from './after-death.js';
import { afterDeath, afterDeathOpacity } from './after-death.js';

/**
 * Built once by the page, where this code used to sit. `page` hands in
 * what it reads of the rest of the page, as getters (a binding the page
 * reassigns is read live):
 * `bindDynamicShading`, `bust`, `clearHitIndicator`, `collider`,
 * `cutVehicleAudio`, `detachSeatCorpse`, `dieInSeat`, `dieInWreck`, `effects`, `exitPoseManned`, `extras`,
 * `fireStates`, `freezeVehicle`, `groundHeight`, `isCollision`, `leaveSeat`, `loader`, `markPilot`,
 * `maxPlayers`, `MODELS_BASE`, `noteHullKiller`, `occupancy`, `optOnFoot`, `placeCamera`,
 * `resetMobileControls`, `respawnVehicleBody`, `retireVehicleBody`,
 * `soldier`, `soldierArmor`, `soldierDead`, `standUp`, `useLens`,
 * `vehicleDamage`, `vehiclePads`, `vehicles`, `world`.
 */
export function createVehicleWrecks(page) {
  const wrecks = {};

  // owner id -> { node, anchors: Map<effectName, Object3D>, handles: [] }, the
  // scene-side bookkeeping a tier change needs to undo.
  const damageVisuals = new Map();
  /** Why a template's wreck glb did not load, per template. A wreck that never
   *  arrives and a wreck that was never asked for look identical in the world. */
  const loadFailures = new Map();

  /**
   * Register every placed object that carries an `armor` extras block. Most of a
   * level has none — a palm and a sandbag have no Armor at all (ARM-3) — so this
   * is a handful of vehicles and stationary guns out of hundreds of objects.
   */
  function registerDamageables(ownerRoots) {
    clearDamageVisuals();
    page.vehicleDamage.clear();
    padsRegistered = page.vehiclePads?.pads ?? null;
    // The world registers its side of every Armored owner (its own
    // `vehicleDamage` set IS this array — same object, see show()) and takes
    // the node + a world position for the water pass, so that pass needs no
    // scene graph. A static root never moves, so its registration pose is
    // enough; a hull's position is refreshed from the body world every tick.
    for (let owner = 0; owner < ownerRoots.length; owner++) {
      registerDamageable(owner, ownerRoots[owner]);
    }
  }

  /** Placed node -> its Armor's owner id, for the pads (`stepPads`). */
  let ownerOfNode = new WeakMap();
  /** The pad list `registerDamageables` last answered for. */
  let padsRegistered = null;

  /**
   * One owner's Armor, if it has one. `spawned`: an object a spawn effect stood
   * up after the load (EMT-10), which no ObjectSpawner made and none will put
   * back; `onRemoved(owner)` is told when its time to live has run out and
   * the server would destroy it (HP-19).
   */
  const regPos = new THREE.Vector3();
  function registerDamageable(owner, node, { spawned = false, onRemoved = null } = {}) {
    const armorExtras = node?.userData?.armor;
    const vehicle = page.world.addDamageable(owner, node, armorExtras, {
      name: node?.name || null,
      position: node ? (() => {
        node.updateWorldMatrix(true, false);
        node.getWorldPosition(regPos);
        return [regPos.x, regPos.y, regPos.z];
      })() : null,
    });
    if (vehicle) {
      damageVisuals.set(owner, {
        node,
        anchors: new Map(),
        handles: [],
        spawnDelay: spawned ? null : spawnDelayForNode(node),
        spawned,
        onRemoved,
      });
      ownerOfNode.set(node, owner);
    }
    return vehicle;
  }

  /** An owner the server has destroyed outright: no wreck, no respawn, no
   *  Armor left to hit (what a spawn effect stood up, HP-19, HP-20). */
  function unregisterDamageable(owner) {
    const visual = damageVisuals.get(owner);
    if (visual) {
      for (const handle of visual.handles) handle.stop?.();
      dropNozzles(visual);
      endEngineSmoke(visual);
      endContrails(visual);
      for (const anchor of visual.anchors.values()) anchor.parent?.remove(anchor);
      damageVisuals.delete(owner);
      page.world?.nodeOwners?.delete(visual.node);
    }
    page.world?.positions?.delete(owner);
    page.vehicleDamage?.byOwner?.delete(owner);
  }

  /**
   * Match a placed spawner node to its ObjectSpawner respawn window.
   * Prefer the glb's own `userData.spawner` (stamped at extract); else nearest
   * `objectSpawns` entry in scene.json by vehicle name + position.
   */
  function spawnDelayForNode(node) {
    // `byMode` on the stamp when two modes time one pad differently.
    const stamped = spawnerWindow(node?.userData?.spawner, page.extras?.gameplayMode);
    if (stamped && (Number.isFinite(stamped.minSpawnDelay)
                    || Number.isFinite(stamped.maxSpawnDelay))) {
      const min = stamped.minSpawnDelay ?? stamped.maxSpawnDelay;
      const max = stamped.maxSpawnDelay ?? min;
      return { min, max };
    }
    const spawns = page.extras?.objectSpawns;
    if (!Array.isArray(spawns) || !spawns.length) return null;
    const want = templateNameOf(node).toLowerCase();
    const pos = node.getWorldPosition(new THREE.Vector3());
    let best = null;
    let bestDist = Infinity;
    for (const spawn of spawns) {
      if ((spawn.vehicle || '').toLowerCase() !== want) continue;
      if (!Number.isFinite(spawn.minSpawnDelay) && !Number.isFinite(spawn.maxSpawnDelay)) {
        continue;
      }
      const [x, y, z] = spawn.position || [];
      const dist = Number.isFinite(x)
        ? Math.hypot(pos.x - x, pos.y - (y || 0), pos.z - z)
        : 0;
      if (dist < bestDist) {
        bestDist = dist;
        best = spawn;
      }
    }
    if (!best) return null;
    const min = best.minSpawnDelay ?? best.maxSpawnDelay;
    const max = best.maxSpawnDelay ?? min;
    return { min, max };
  }

  /** Drop every running tier effect. Call on a level change. */
  function clearDamageVisuals() {
    // The level's flying wrecks go with the level: `damageVisuals` is what
    // holds them (`visual.falling`), and the world would otherwise keep
    // integrating drives whose scene graph is gone.
    page.world.falling.clear();
    for (const visual of damageVisuals.values()) {
      for (const handle of visual.handles) handle.stop?.();
      visual.handles.length = 0;
      dropNozzles(visual);
      endEngineSmoke(visual);
      endContrails(visual);
      for (const anchor of visual.anchors.values()) anchor.parent?.remove(anchor);
      visual.anchors.clear();
    }
    damageVisuals.clear();
    ownerOfNode = new WeakMap();
    abandonClocks = new WeakMap();
  }

  /**
   * An empty node at an `addArmorEffect` offset, parented to the vehicle so the
   * effect rides with it. `EffectPlayer.play`'s `attach` follows an object's world
   * transform and takes no local offset of its own, so the offset has to be a
   * node — which is also what the engine does with these vectors.
   */
  function damageAnchor(visual, name, offset) {
    let anchor = visual.anchors.get(name);
    if (!anchor) {
      anchor = new THREE.Object3D();
      anchor.name = `damage:${name}`;
      visual.node.add(anchor);
      visual.anchors.set(name, anchor);
    }
    anchor.position.set(offset?.[0] || 0, offset?.[1] || 0, offset?.[2] || 0);
    anchor.updateMatrixWorld(true);
    return anchor;
  }

  /**
   * Start a tier's bundles on the object, each where the engine puts it: a
   * child of the object at its authored offset, turned with it and with no
   * turn of its own (ledger ARM-11, `Armor::playEffect` lnxded 0x08172960).
   * An anchor per entry, so two entries of one bundle at two offsets
   * (Clacton's two `e_ScrapAABase` in its death tier) are two effects at two
   * places rather than one anchor moved twice. `key` keeps one tier's anchors
   * apart from another's. Returns the handles.
   *
   * Case is not a concern here even though it looks like one: a Sherman
   * authors `e_scrapmetal` and the bundle bakes as `e_ScrapMetal`, but
   * `EffectLibrary` keys on the lowercased name and `get` lowercases its
   * argument — the same case-insensitivity the console language itself has
   * (ledger HP-4, RFA-1).
   */
  function playTier(visual, vehicle, tier, key) {
    const handles = [];
    const entries = (vehicle?.effects ?? []).filter(e => e.hp === tier.threshold);
    // Local mod (features/plane-smoke-contrails): an aircraft's engine smoke
    // is one black trail an engine (`setEngineSmoke`), not the puffs.
    const air = PLANE_SMOKE.on && isAir(visual) && !!page.vehicles?.env?.guns?.planeSmoke;
    if (air) setEngineSmoke(visual, entries.filter(e => ENGINE_SMOKE.test(e.effect)).map(e => e.offset));
    entries.forEach((entry, i) => {
      if (air && ENGINE_SMOKE.test(entry.effect)) return;
      // The moving fireball owns the airborne blast. Keep the scrap effects.
      if (tier.threshold === 0 && /^e_ExplGas$/i.test(entry.effect) && fallingDriveFor(visual.node)) return;
      const anchor = damageAnchor(visual, `${key}#${i}`, entry.offset);
      // `damage:` keeps it out of `placeWreck`'s hide pass.
      anchor.name = `damage:${entry.effect}`;
      const attach = { object: anchor };
      if (JET_EXHAUST.test(entry.effect)) {
        attach.active = () => engineRuns(visual);
        addNozzles(visual, anchor, entry.effect);
      }
      const handle = page.effects.play(entry.effect, { attach });
      if (handle) handles.push(handle);
    });
    return handles;
  }

  // Local mod (features/plane-smoke-contrails): an aircraft's engine smoke
  // and its contrails. The engines are where its armour puts the engine
  // smoke (`em_<plane>Damage`, `em_PlaneDamage`, at each engine: one on a
  // Bf 109's nose, four on a B-17's wings), over every tier.
  const ENGINE_SMOKE = /^em_.*damage$/i;
  /** Offsets closer than this (m) are one engine (the two puffs of a pair). */
  const ENGINE_MERGE = 1.2;
  /** Metres behind the engine a contrail starts (the hull's +z is aft). */
  const CONTRAIL_AFT = 1.5;

  function isAir(visual) {
    const flown = page.vehicles?.instanceOf?.(visual.node) ?? page.vehicles?.lastFlightOf?.(visual.node) ?? null;
    return (flown?.rootKind ?? flown?.kind) === 'air';
  }

  /** The distinct places in `offsets` (one an engine). */
  function engineSpots(offsets) {
    const out = [];
    for (const o of offsets) {
      const v = new THREE.Vector3(o?.[0] || 0, o?.[1] || 0, o?.[2] || 0);
      if (!out.some(u => u.distanceTo(v) < ENGINE_MERGE)) out.push(v);
    }
    return out;
  }

  const _engineAt = new THREE.Vector3();
  /** A node on the hull at `at`, for a trail to follow. */
  function engineNode(visual, at, tag) {
    const node = new THREE.Object3D();
    node.name = `damage:${tag}`;
    node.position.copy(at);
    visual.node.add(node);
    node.updateWorldMatrix(true, false);
    return node;
  }

  /** The black trails for the engines at `offsets` (this tier's): those
   *  already smoking go on, the rest start, any no longer listed end (their
   *  smoke stays out its 10 s). */
  function setEngineSmoke(visual, offsets) {
    const smoke = page.vehicles?.env?.guns?.planeSmoke;
    if (!smoke) return;
    const want = engineSpots(offsets);
    const keep = [];
    for (const e of visual.engineSmoke ?? []) {
      if (e.trail?.live && want.some(v => v.distanceTo(e.at) < ENGINE_MERGE)) keep.push(e);
      else { smoke.end(e.trail); e.node.parent?.remove(e.node); }
    }
    for (const v of want) {
      if (keep.some(e => e.at.distanceTo(v) < ENGINE_MERGE)) continue;
      const node = engineNode(visual, v, 'engine smoke');
      const trail = smoke.start(node.getWorldPosition(_engineAt).clone(), { follow: node });
      if (trail) keep.push({ at: v, node, trail });
      else node.parent?.remove(node);
    }
    visual.engineSmoke = keep.length ? keep : null;
  }

  function endEngineSmoke(visual) {
    if (visual.engineSmoke) setEngineSmoke(visual, []);
  }

  /** The sea's height (m), or 0 where the level has none. */
  function seaLevel() {
    const w = page.collider?.waterLevel;
    return Number.isFinite(w) ? w : 0;
  }

  /** A point's share of a contrail: nothing at `CONTRAIL.from` m over the
   *  sea, all of it at `CONTRAIL.full`, eased between. */
  function contrailWeight(sea) {
    return p => {
      const t = Math.min(1, Math.max(0, (p.y - sea - CONTRAIL.from) / (CONTRAIL.full - CONTRAIL.from)));
      return t * t * (3 - 2 * t);
    };
  }

  /** Each tick, an aircraft with engines: its contrails on while the engine
   *  runs over `CONTRAIL.from` m above the sea, off below `CONTRAIL.stop`. */
  function stepContrails(visual) {
    const trails = page.vehicles?.env?.guns?.contrails;
    if (!trails || !CONTRAIL.on) return;
    if (!visual.contrails && !engineRuns(visual)) return;
    if (!isAir(visual)) { endContrails(visual); return; }
    visual.node.updateWorldMatrix(true, false);
    const sea = seaLevel();
    const height = visual.node.getWorldPosition(_engineAt).y - sea;
    // An engine that smokes lays its black trail, not a contrail.
    const clean = visual.engines.filter(at => !visual.engineSmoke?.some(e => e.at.distanceTo(at) < ENGINE_MERGE));
    if (visual.contrails && visual.contrailCount !== clean.length) endContrails(visual);
    const on = clean.length > 0 && engineRuns(visual)
      && (visual.contrails ? height > CONTRAIL.stop : height > CONTRAIL.from);
    if (on && !visual.contrails) {
      const weight = contrailWeight(sea);
      visual.contrailCount = clean.length;
      visual.contrails = clean.map(at => {
        const node = engineNode(visual, new THREE.Vector3(at.x, at.y, at.z + CONTRAIL_AFT), 'contrail');
        return { node, trail: trails.start(node.getWorldPosition(_engineAt).clone(), { follow: node, weight }) };
      });
    } else if (!on && visual.contrails) {
      endContrails(visual);
    }
  }

  function endContrails(visual) {
    const trails = page.vehicles?.env?.guns?.contrails;
    for (const c of visual.contrails ?? []) { trails?.end(c.trail); c.node.parent?.remove(c.node); }
    visual.contrails = null;
  }

  // Local mod (features/plane-wingtip-vapour): the white lines off the
  // wingtips in a hard turn (`WINGTIP`).
  const G = 9.81;
  const _tipV = new THREE.Vector3(), _tipM = new THREE.Matrix4();

  /** The wingtips in the hull's own frame, where each line leaves the wing: of the drawn vertices within 3 % of the
   *  span's ends on each side, the mean of those in the aft third of that tip's chord (a tip vortex rolls off the
   *  trailing edge, not the middle of the tip). `aft` is +1 or -1, the hull's own z toward its tail. Hidden meshes
   *  (another LOD, the cockpit, the wreck) are skipped. Null for a hull with no span. */
  function wingtipSpots(node, aft) {
    node.updateWorldMatrix(true, true);
    const inv = _tipM.copy(node.matrixWorld).invert();
    const pts = [];
    let span = 0;
    node.traverse(o => {
      const pos = o.isMesh && !o.isInstancedMesh && o.geometry?.attributes?.position;
      if (!pos || o.userData?.damageFx) return;
      for (let a = o; a && a !== node; a = a.parent) if (!a.visible) return;
      const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      for (let i = 0; i < pos.count; i += Math.max(1, Math.floor(pos.count / 4000))) {
        _tipV.fromBufferAttribute(pos, i).applyMatrix4(m);
        pts.push(_tipV.x, _tipV.y, _tipV.z);
        span = Math.max(span, Math.abs(_tipV.x));
      }
    });
    if (span < 2) return null;
    const side = sign => {
      const tip = [];
      for (let i = 0; i < pts.length; i += 3) if (pts[i] * sign >= span * 0.97) tip.push(i);
      if (!tip.length) return null;
      let lo = Infinity, hi = -Infinity;
      for (const i of tip) { lo = Math.min(lo, pts[i + 2] * aft); hi = Math.max(hi, pts[i + 2] * aft); }
      const at = new THREE.Vector3(); let n = 0;
      for (const i of tip) {
        if (pts[i + 2] * aft < hi - (hi - lo) / 3) continue;
        at.x += pts[i]; at.y += pts[i + 1]; at.z += pts[i + 2]; n++;
      }
      return n ? at.divideScalar(n) : null;
    };
    const l = side(-1), r = side(1);
    return l && r ? [l, r] : null;
  }

  const _tipW = [new THREE.Vector3(), new THREE.Vector3()], _cgW = new THREE.Vector3(), _upW = new THREE.Vector3();
  const _velL = new THREE.Vector3(), _rotM = new THREE.Matrix4();

  /** Each tick, a flown aircraft: its load from how fast its velocity turns (gravity added, as a pilot feels it), and
   *  a line from each wingtip whose own load passes `WINGTIP.onset`, weighted by its share up to `full`. Each wing has
   *  its own: a wing rolling down meets the air at a steeper angle and lifts more than the one rolling up
   *  (`WINGTIP.roll`), and the air's dampness differs a little at each tip from moment to moment (`WINGTIP.humid`), so
   *  a marginal pull, or a rolling one, shows on one wing only (the owner, 2026-12-14). */
  function stepWingtips(visual, dt) {
    const trails = page.vehicles?.env?.guns?.wingtips;
    if (!trails || !WINGTIP.on || !(dt > 0)) return;
    const v = engineRuns(visual) && isAir(visual) ? page.vehicles?.instanceOf?.(visual.node)?.drive?.state?.velocity : null;
    const w = visual.wing ??= { prev: null, span: 0, load: 1, share: 0, shares: [0, 0], factor: [1, 1], under: [0, 0],
      tips: undefined, lines: [null, null], tipPrev: null, seed: Math.random() * 100, clock: 0 };
    w.clock += dt;
    const speed = v && Number.isFinite(v.x) ? Math.hypot(v.x, v.y, v.z) : 0;
    if (speed > 0) {
      // The load over at least 50 ms, not one frame: the velocity moves only on physics steps, so per frame it read
      // 1 g between steps and two or three times the load on them (more at 120 Hz or with frame pacing), and a hard
      // turn's spikes passed the old 40 g teleport cut and were thrown away: the owner's hardest turns drew nothing.
      w.span += dt;
      if (w.tips === undefined && speed >= WINGTIP.minSpeed) {
        // Which way the hull's z runs to its tail, from its flight: forward is along the velocity.
        visual.node.updateWorldMatrix(true, false);
        _velL.set(v.x, v.y, v.z).applyMatrix4(_rotM.extractRotation(visual.node.matrixWorld).invert());
        w.tips = wingtipSpots(visual.node, _velL.z > 0 ? -1 : 1);
      }
      if (!w.prev) { (w.prev = new THREE.Vector3()).set(v.x, v.y, v.z); w.span = 0; w.tipPrev = null; }
      else if (w.span >= 0.05) {
        const dx = v.x - w.prev.x, dy = v.y - w.prev.y, dz = v.z - w.prev.z;
        // A respawn or a teleport is a jump in velocity no turn makes in the window.
        const jump = Math.hypot(dx, dy, dz) >= 30;
        if (!jump) {
          const g = Math.hypot(dx / w.span, dy / w.span + G, dz / w.span) / G;
          w.load += (g - w.load) * Math.min(1, w.span / 0.15);
        }
        // Each tip's speed up or down through the air, from the roll: its move less the hull's, along the hull's up.
        if (w.tips) {
          const m = visual.node.matrixWorld;
          visual.node.getWorldPosition(_cgW);
          _upW.set(0, 1, 0).transformDirection(m);
          for (let i = 0; i < 2; i++) _tipW[i].copy(w.tips[i]).applyMatrix4(m);
          if (w.tipPrev && !jump) {
            for (let i = 0; i < 2; i++) {
              const up = (_tipW[i].x - w.tipPrev[i].x - (_cgW.x - w.tipPrev[2].x)) * _upW.x
                + (_tipW[i].y - w.tipPrev[i].y - (_cgW.y - w.tipPrev[2].y)) * _upW.y
                + (_tipW[i].z - w.tipPrev[i].z - (_cgW.z - w.tipPrev[2].z)) * _upW.z;
              // Down through the air is a steeper angle of attack (radians, small), so more lift on that wing.
              const f = Math.min(2, Math.max(0.2, 1 - WINGTIP.roll * (up / w.span) / speed));
              w.factor[i] += (f - w.factor[i]) * Math.min(1, w.span / 0.15);
            }
          }
          w.tipPrev ??= [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
          w.tipPrev[0].copy(_tipW[0]); w.tipPrev[1].copy(_tipW[1]); w.tipPrev[2].copy(_cgW);
        }
        w.prev.set(v.x, v.y, v.z);
        w.span = 0;
      }
    } else { w.prev = null; w.load = 1; w.tipPrev = null; w.factor[0] = w.factor[1] = 1; }
    w.share = 0;
    for (let i = 0; i < 2; i++) {
      let share = 0;
      if (speed >= WINGTIP.minSpeed) {
        const load = 1 + (w.load - 1) * w.factor[i];
        const onset = WINGTIP.onset * (1 + WINGTIP.humid * (noise1(w.clock * 0.15 + w.seed + i * 37) * 2 - 1));
        share = Math.min(1, Math.max(0, (load - onset) / (WINGTIP.full - onset)));
      }
      w.shares[i] = share;
      w.share = Math.max(w.share, share);
      w.under[i] = share > 0 ? 0 : w.under[i] + dt;
      const line = w.lines[i];
      // A line whose trail the pool gave to someone else is no longer this wing's.
      if (line && line.trail?.gen !== line.gen) { line.node.parent?.remove(line.node); w.lines[i] = null; }
      if (share > 0 && !w.lines[i] && w.tips) {
        const node = engineNode(visual, w.tips[i], 'wingtip');
        const weight = () => WINGTIP.weight0 + (1 - WINGTIP.weight0) * w.shares[i];  // faint in a gentle pull
        const trail = trails.start(node.getWorldPosition(_engineAt).clone(), { follow: node, weight });
        w.lines[i] = { node, trail, gen: trail?.gen };
      } else if (w.lines[i] && w.under[i] > WINGTIP.hold) {
        endWingtip(visual, i);
      }
    }
  }

  function endWingtip(visual, i) {
    const line = visual.wing?.lines?.[i];
    if (!line) return;
    if (line.trail?.gen === line.gen) page.vehicles?.env?.guns?.wingtips?.end(line.trail);
    line.node.parent?.remove(line.node);
    visual.wing.lines[i] = null;
  }

  function endWingtips(visual) {
    endWingtip(visual, 0);
    endWingtip(visual, 1);
  }

  // Local mod (features/sw-jet-exhaust). Secret Weapons' jets author their
  // exhaust as an armour effect at full hit points (`e_JetBeam`,
  // `e_JetBeamho229`, `e_jetbeamgoblin`), so retail burns it on a parked,
  // empty jet; the owner: "check if a jet plane is off, it shouldnt show the
  // flame like this". Here the beam burns only while a pilot sits in the jet
  // (`EffectPlayer` `attach.active`), and each of its nozzles (the bundle's
  // emitters) trails smoke while it does (`smoke-ribbon.js` `JET_SMOKE`), which
  // retail has none of at full health.
  const JET_EXHAUST = /^e_jetbeam/i;

  /** Whether the hull's engine runs: someone holds its root seat. */
  function engineRuns(visual) {
    return !visual.wrecked && page.vehicles?.driverOf?.(visual.node) != null;
  }

  /** An empty node at each emitter of the bundle `name` on `anchor`, for the
   *  smoke to follow: where the bundle's particles are born. */
  function addNozzles(visual, anchor, name) {
    const bundle = page.effects.library?.get(name);
    for (const emitter of bundle?.emitters ?? []) {
      const nozzle = new THREE.Object3D();
      nozzle.name = `damage:nozzle:${name}`;
      if (emitter.position) nozzle.position.copy(emitter.position);
      anchor.add(nozzle);
      (visual.nozzles ??= []).push(nozzle);
    }
  }

  /** Each tick: start the nozzles' smoke as the engine starts, end it as it
   *  stops. */
  function stepJetSmoke(visual) {
    const smoke = page.vehicles?.env?.guns?.jetSmoke;
    if (!smoke || !visual.nozzles?.length) return;
    const on = engineRuns(visual);
    if (on && !visual.smokeTrails) {
      visual.smokeTrails = visual.nozzles.map(nozzle => {
        nozzle.updateWorldMatrix(true, false);
        return smoke.start(nozzle.getWorldPosition(new THREE.Vector3()), { follow: nozzle });
      });
    } else if (!on && visual.smokeTrails) {
      endJetSmoke(visual);
    }
  }

  function endJetSmoke(visual) {
    const smoke = page.vehicles?.env?.guns?.jetSmoke;
    for (const trail of visual.smokeTrails ?? []) smoke?.end(trail);
    visual.smokeTrails = null;
  }

  function dropNozzles(visual) {
    endJetSmoke(visual);
    for (const nozzle of visual.nozzles ?? []) nozzle.parent?.remove(nozzle);
    visual.nozzles = null;
  }

  /**
   * Start the tier's bundles on this vehicle, having stopped whatever ran
   * before. The death tier comes through here too: `VehicleDamage.update`
   * hands it over as the tier change that comes with the death, as
   * `playEffect` swaps the living tier for `getEffect(0)` (or `-1` in water).
   * Its frame is what a spawn effect stands its object up in: Desert Combat's
   * ruined control tower takes the tower's heading from here.
   */
  function showDamageTier(vehicle, tier) {
    const visual = damageVisuals.get(vehicle.owner);
    if (!visual) return;
    for (const handle of visual.handles) handle.stop?.();
    visual.handles.length = 0;
    visual.pendingTier = null;
    dropNozzles(visual);
    // Which tier burns now: `landWreck` reads it so a hull killed in the
    // water, whose death tier was already the splash, does not splash twice.
    visual.shownTier = tier?.threshold ?? null;
    if (!tier) { endEngineSmoke(visual); return; }
    // Local mod (features/sw-jet-exhaust): a tier picked before the effect
    // library has loaded is kept and played once it has (`stepWrecks`).
    // `play` answers a missing bundle with a sound-only handle and never
    // tries again, and a full-health tier is picked once, on the level's
    // first tick: Secret Weapons' jets author their exhaust there (the Ho
    // 229's `e_JetBeamho229` at 60 of 60), and with 64 bots the level's first
    // tick came before `effects.glb` did, so no jet ever showed its flame.
    if (!page.effects.library) {
      visual.pendingTier = { vehicle, tier };
      return;
    }
    visual.handles.push(...playTier(visual, vehicle, tier, 'tier'));
  }

  // How long a wreck lies there, and how it goes, is its template's own
  // after-death clock (ledger HP-19, `afterDeath` below): 10 s with a fade
  // from 8 s where the template writes nothing, which is the ~10 s a live
  // round capture measured (features/round-replay-capture/README.md).

  // How far off its own ride height a plane has to be before its death is a
  // fall rather than a wreck in place, and how close back to it the fall has to
  // come before the crash. Both are framing around the flight model's own floor
  // clamp (`Aircraft.integrate` settles a hull at `floor + groundClearance`):
  // the first keeps a plane taxiing or parked on a strip from being read as
  // airborne, the second is the contact that ends the fall.   [HOUSE RULE]
  const LANDING_MARGIN = 0.25;   // metres
  const DECK_PROBE = 0.5;        // metres over a hull's origin the deck ray starts
  const LANDING_SPEED = 1.5;     // m/s: quiet enough to be down
  const LANDING_HOLD = 1.0;      // seconds of stillness that mean it

  // Local mod: a plane that comes down on the sea goes under. Water gives a
  // hull no impulse (ledger PHY-16: `checkVsTerrain` meets the heightfield,
  // and below the water level only marks the part `setUnderWater`), and an
  // aircraft carries no FloatingBundle, so retail's plane passes through the
  // surface and is slowed by its box drag, which the depth multiplies by up to
  // 25 (physics.md section 3), until it reaches the bed. The page used to stop
  // the wreck at `max(ground, water)` and freeze it there, a wreck lying on
  // the sea as on a field (the owner: "it crashes into the water like it was
  // ground"). Here it sinks: the entry takes most of its speed, the water the
  // rest, it settles to `SINK.speed` nose down and rests on the bed, or goes
  // out of sight first; its after-death clock (HP-19) still removes it.
  // [HOUSE RULE: the drag is framed, not the box law, which is still open.]
  const SINK = {
    minDepth: 1.5,     // m of water under the surface for a wreck to sink, not land
    entry: 0.35,       // of its speed a hull keeps through the surface
    drag: 2.5,         // 1/s, the speed it loses under water
    speed: 3,          // m/s, the steady sink
    settle: 2,         // 1/s, how fast it comes to that sink
    pitch: 0.6,        // rad of nose-down it turns through, at...
    pitchRate: 0.35,   // ...rad/s
    rest: 0.6,         // m over the bed it comes to rest
  };
  const _sinkPos = new THREE.Vector3();

  /** The sea bed under `(x, z)`, or NaN where the level has no heightfield. */
  function bedUnder(x, z) {
    const hf = page.collider?.heightfield;
    return typeof hf?.height === 'function' ? hf.height(x, z) : NaN;
  }

  /** Whether `node`, an aircraft's hull at `y`, is at the sea with water
   *  under it deep enough to go into: the start of a sink, or null. */
  function sinkStart(node, velocity = null) {
    const water = page.collider?.waterLevel;
    if (!Number.isFinite(water)) return null;
    const inst = page.vehicles?.instanceOf?.(node);
    const last = page.vehicles?.lastFlightOf?.(node) ?? null;
    if ((inst?.rootKind ?? last?.kind) !== 'air') return null;
    const drive = inst?.drive ?? last?.drive ?? null;
    node.updateWorldMatrix(true, false);
    node.getWorldPosition(_sinkPos);
    const ride = drive?.spec?.groundClearance ?? 1.2;
    if (_sinkPos.y > water + ride + AIRBORNE_MARGIN) return null;
    const bed = bedUnder(_sinkPos.x, _sinkPos.z);
    if (!Number.isFinite(bed) || water - bed < SINK.minDepth) return null;
    const v = velocity ?? drive?.state?.velocity ?? null;
    return {
      velocity: new THREE.Vector3(v?.x ?? 0, v?.y ?? 0, v?.z ?? 0).multiplyScalar(SINK.entry),
      turned: 0,
      water,
    };
  }

  /** Start `visual`'s hull sinking (`sinkStart`'s record). It is not frozen
   *  with the scenery until it rests (`level-statics.js` skips a node marked
   *  `fallingWreck`). */
  function startSink(visual, sink) {
    visual.sinking = sink;
    visual.node.userData.fallingWreck = true;
  }

  /** One step of the sink: true while it goes on. */
  function stepSink(visual, dt) {
    const sink = visual.sinking;
    const node = visual.node;
    const v = sink.velocity;
    const keep = Math.exp(-SINK.drag * dt);
    v.x *= keep;
    v.z *= keep;
    v.y += (-SINK.speed - v.y) * (1 - Math.exp(-SINK.settle * dt));
    node.updateWorldMatrix(true, false);
    node.getWorldPosition(_sinkPos);
    _sinkPos.addScaledVector(v, dt);
    const bed = bedUnder(_sinkPos.x, _sinkPos.z);
    const resting = Number.isFinite(bed) && _sinkPos.y <= bed + SINK.rest;
    if (resting) _sinkPos.y = bed + SINK.rest;
    if (node.parent) node.parent.worldToLocal(_sinkPos);
    node.position.copy(_sinkPos);
    // Nose down as it goes (glTF forward is -Z: a turn about -X).
    if (sink.turned < SINK.pitch) {
      const turn = Math.min(SINK.pitchRate * dt, SINK.pitch - sink.turned);
      node.rotateX(-turn);
      sink.turned += turn;
    }
    node.updateMatrixWorld(true);
    if (!resting) return true;
    visual.sinking = null;
    delete node.userData.fallingWreck;
    page.freezeVehicle(node);
    return false;
  }

  // Local mod (features/plane-wrecks-and-streaks): a plane that hits the
  // ground fast does not stop dead. The owner, 2026-11-18: "when I crash a
  // plane even in high speed the wreck is completely static, while in
  // reality the wreckage of the plane would travel further and maybe even
  // spin around ... it doesn't need to bounce". The wreck keeps the speed it
  // had along the ground and slides on, slowing (a flat friction and a drag
  // on the speed), turning about the vertical as it goes, on the terrain.
  // It stops at a wall, on the water (where it sinks as before), or when the
  // speed is gone; then it is frozen with the scenery and its collision is
  // put where it stopped (`hull-bodies.js` `republishHull`).
  const WRECK_SLIDE = {
    /** m/s along the ground: slower than this it stops where it is. */
    minSpeed: 8,
    /** m/s^2 the ground takes off whatever the speed, and 1/s of the speed on top. */
    friction: 10, drag: 1.65,
    /** rad/s of turn per m/s at the start, and at most. */
    spinPerSpeed: 0.03, maxSpin: 2.4,
    /** s at most, and m looked ahead for a wall. */
    maxTime: 6, reach: 3,
    /** below this speed it has stopped (m/s). */
    rest: 0.5,
    /** m/s^2 down a slope, and the steepest rise (m per m) it slides up. */
    gravity: 9.81, maxGrade: 0.5,
  };
  const _slidePos = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);

  /** A slide for `node` at `velocity` (the hull's `{x, y, z}`, m/s), or null:
   *  a plane only, fast enough along the ground, and not over water. */
  function slideStart(node, velocity) {
    if (!velocity) return null;
    const inst = page.vehicles?.instanceOf?.(node);
    const last = page.vehicles?.lastFlightOf?.(node) ?? null;
    if ((inst?.rootKind ?? last?.kind) !== 'air') return null;
    const vx = Number(velocity.x) || 0, vz = Number(velocity.z) || 0;
    const speed = Math.hypot(vx, vz);
    if (!(speed >= WRECK_SLIDE.minSpeed)) return null;
    node.updateWorldMatrix(true, false);
    node.getWorldPosition(_slidePos);
    const ground = page.groundHeight ? page.groundHeight(_slidePos.x, _slidePos.z) : NaN;
    const water = page.collider?.waterLevel;
    if (Number.isFinite(water) && Number.isFinite(ground) && water > ground) return null;
    const spin = Math.min(WRECK_SLIDE.maxSpin, speed * WRECK_SLIDE.spinPerSpeed) * (Math.random() < 0.5 ? -1 : 1);
    return {
      vx, vz, speed0: speed, spin0: spin, age: 0,
      // Its height over the ground where it came down, kept as it slides.
      lift: Number.isFinite(ground) ? Math.max(0, _slidePos.y - ground) : 0,
    };
  }

  function startSlide(visual, slide) {
    visual.sliding = slide;
    // Not frozen with the scenery while it moves (`level-statics.js`).
    visual.node.userData.fallingWreck = true;
  }

  /** One step of the slide: true while it goes on. */
  function stepSlide(visual, owner, dt) {
    const s = visual.sliding;
    const node = visual.node;
    s.age += dt;
    let speed = Math.hypot(s.vx, s.vz);
    const next = Math.max(0, speed - (WRECK_SLIDE.friction + WRECK_SLIDE.drag * speed) * dt);
    if (speed > 0) { s.vx *= next / speed; s.vz *= next / speed; }
    speed = next;
    node.updateWorldMatrix(true, false);
    node.getWorldPosition(_slidePos);
    let stop = speed < WRECK_SLIDE.rest || s.age > WRECK_SLIDE.maxTime;
    if (!stop && speed > 0) {
      // A wall ahead stops it where it is.
      const dx = s.vx / speed, dz = s.vz / speed;
      const hit = page.collider?.cast?.(_slidePos.x, _slidePos.y + 1, _slidePos.z, dx, 0, dz,
        speed * dt + WRECK_SLIDE.reach, owner);
      if (hit && hit.kind && hit.kind !== 'terrain' && hit.kind !== 'water') stop = true;
    }
    if (!stop) {
      const before = page.groundHeight ? page.groundHeight(_slidePos.x, _slidePos.z) : NaN;
      _slidePos.x += s.vx * dt;
      _slidePos.z += s.vz * dt;
      const ground = page.groundHeight ? page.groundHeight(_slidePos.x, _slidePos.z) : NaN;
      const water = page.collider?.waterLevel;
      // The slope: uphill takes speed, downhill gives it back (never more
      // than it came down with), so a wreck does not climb a hillside.
      if (Number.isFinite(before) && Number.isFinite(ground) && speed > 0) {
        // A bank steeper than `maxGrade` ahead: it digs in there.
        if ((ground - before) > WRECK_SLIDE.maxGrade * speed * dt) stop = true;
        const v2 = speed * speed - 2 * WRECK_SLIDE.gravity * (ground - before);
        const v = v2 > 0 ? Math.min(Math.sqrt(v2), s.speed0) : 0;
        s.vx *= v / speed; s.vz *= v / speed;
        speed = v;
        if (v < WRECK_SLIDE.rest) stop = true;
      }
      if (stop) {
        // Stopped by the slope: where it was.
      } else if (Number.isFinite(water) && Number.isFinite(ground) && water > ground) {
        stop = true;   // to the water's edge; it sinks there
      } else {
        if (Number.isFinite(ground)) _slidePos.y = ground + s.lift;
        const at = _slidePos.clone();
        if (node.parent) node.parent.worldToLocal(at);
        node.position.copy(at);
        // Round the vertical, dying away with the speed.
        node.rotateOnWorldAxis(_up, s.spin0 * (speed / s.speed0) * dt);
        node.updateMatrix();
        THREE.Object3D.prototype.updateMatrixWorld.call(node, true);
      }
    }
    if (!stop) return true;
    visual.sliding = null;
    delete node.userData.fallingWreck;
    page.republishHull?.(owner);
    const sink = sinkStart(node, { x: s.vx, y: 0, z: s.vz });
    if (sink) startSink(visual, sink);
    else page.freezeVehicle(node);
    return false;
  }

  // Wreck glbs, by level and template name, shared across every vehicle of
  // that type.
  const wreckModels = new Map();
  // Each model tree's `models.json`, by base, read once: template (lower
  // case) -> its catalogue entry.
  const catalogues = new Map();

  function catalogue(base) {
    if (!catalogues.has(base)) {
      catalogues.set(base, fetch(`${base}/models.json${page.bust?.() ?? ''}`)
        .then(response => (response.ok ? response.json() : null))
        .then(list => new Map((Array.isArray(list) ? list : [])
          .filter(entry => entry?.name)
          .map(entry => [String(entry.name).toLowerCase(), entry])))
        .catch(() => new Map()));
    }
    return catalogues.get(base);
  }

  /**
   * Where `template`'s wreck is: the URLs to try in order, none when the
   * game gives it no wreck.
   *
   * A mod inherits every template of the mods under it (`game.addModPath`),
   * so the trees are asked the way the engine resolves a name: the active
   * mod's first, then vanilla's (`poseBases`), and the first catalogue that
   * lists the template decides. XPack1's and XPack2's trees hold only what
   * the pack declares (`extract_all.py --own`), so a Sherman dying on a pack
   * map asked the pack's tree alone, 404'd, and burned out wearing its intact
   * mesh. A catalogue entry with no `wreck` variant is a template with no
   * destroyed alternative (`LodSelectorTemplate.hasDestroyedLod`), and
   * nothing is fetched for it. Among wreck variants the level's own reskin
   * wins, as the replay's does (`replay-assets.js` `modelFile`).
   *
   * A template no catalogue lists is still probed in each tree, when its
   * placed node draws anything (`drawn`): vanilla's Battle of Britain Ju88A
   * has its wreck glbs but predates the catalogue that lists level-declared
   * templates. One that draws nothing has no LodObject to be destroyed in:
   * Desert Combat's Operation Bragg groups its Talil airbase spawns under
   * armoured, meshless `UST`/`IST`/`USK`/`ISK`, and each of their deaths
   * asked two trees for a wreck that exists in neither.
   */
  async function wreckUrls(template, { drawn = true } = {}) {
    return variantUrls(template, 'wreck', { drawn });
  }

  /**
   * Where `template`'s intact model is, the same way: what a pad loads for
   * the side its level did not bake (`level-statics.js` `loadPadVariants`).
   */
  async function modelUrls(template) {
    // Local mod (level-swaps.js): a swapped-in hull in this level's own
    // paint (El Alamein's desert Bf 110), its own model first.
    const paint = swapModelFile(page.extras?.level, template, page.params ?? undefined);
    const own = await variantUrls(template, 'complex');
    if (!paint) return own;
    const bust = page.bust?.() ?? '';
    return [...poseBases(page.MODELS_BASE).map(base => `${base}/${paint}${bust}`), ...own];
  }

  async function variantUrls(template, configuration, { drawn = true } = {}) {
    const key = String(template || '').toLowerCase();
    if (!key) return [];
    const level = String(page.extras?.level ?? '').toLowerCase();
    const bases = poseBases(page.MODELS_BASE);
    const bust = page.bust?.() ?? '';
    for (const base of bases) {
      const entry = (await catalogue(base)).get(key);
      if (!entry) continue;
      const found = (entry.variants || []).filter(variant =>
        variant?.glb && variant.configuration === configuration && !variant.firstPerson);
      const pick = found.find(variant => String(variant.level ?? '').toLowerCase() === level)
        ?? found.find(variant => !variant.level)
        ?? found[0];
      if (pick) return [`${base}/${pick.glb}${bust}`];
      if (configuration === 'complex' && entry.glb) return [`${base}/${entry.glb}${bust}`];
      return [];
    }
    if (!drawn) return [];
    const suffix = configuration === 'complex' ? '' : `.${configuration}`;
    return bases.map(base => `${base}/${modelFileStem(template)}${suffix}.glb${bust}`);
  }

  /**
   * Whether a placed node draws anything a wreck could stand in for: a mesh
   * of its OWN template. A bundle that only carries other objects' meshes has
   * no LodObject to be destroyed in (`hasDestroyedLod`): FH Omaha's `Oma_arty`
   * is a meshless control object whose children are `Oma_arty_bomb` shells,
   * each its own template, and its spawner expires one every 45 s. Asked for
   * `Oma_arty.wreck.glb` in two trees each time (404 x 2), for ever.
   * A node whose extras name no template is the owning template's (a
   * `Ju88A`'s `lodJu88A` carries `control: Ju88A`; collision hulls carry none).
   */
  function drawsMesh(node) {
    const own = String(node?.userData?.control ?? node?.name ?? '').replace(/_\d+$/, '').toLowerCase();
    let found = false;
    const walk = obj => {
      if (found) return;
      const control = obj !== node && obj.userData?.control
        ? String(obj.userData.control).replace(/_\d+$/, '').toLowerCase() : own;
      if (control !== own) return;      // another template's subtree
      if (obj.isMesh && !page.isCollision?.(obj)) { found = true; return; }
      for (const child of obj.children ?? []) walk(child);
    };
    if (node) walk(node);
    return found;
  }

  /**
   * The template name behind a placed node. GLTFLoader suffixes duplicate names,
   * so Wake's three Shermans arrive as `Sherman`, `Sherman_1` and `Sherman_2` and
   * all three want `Sherman.wreck.glb`.
   */
  function templateNameOf(node) {
    // Prefer the control tag: GLTFLoader suffixes duplicate scene names
    // (`Sherman_1`), while `userData.control` stays the template the wreck URL
    // was published under. The tag is the template's own name and is taken
    // whole: `T-34_1942`, `He111_50` and `lct_mk5_22` are templates (83 of
    // FHSW's end in `_<digits>`), and with the suffix cut a dead T-34_1942
    // wore the T-34's wreck and its pad found no `objectSpawns` row to time it.
    const control = node?.userData?.control;
    return control ? String(control) : String(node?.name ?? '').replace(/_\d+$/, '');
  }

  /**
   * A vehicle just died: put its wreck in the same place and start the
   * linger-then-fade.
   *
   * The wreck is a glb of its own (`models/<Template>.wreck.glb`) — the same file
   * `replay.js` fetches — not an alternative inside the level scene, which ships
   * only the `complex` configuration. The live mesh stays visible until the
   * wreck is parented (or the load fails), so a slow fetch never blanks the pad.
   * Parked vehicles are frozen for perf — anything added under them must call
   * `updateMatrixWorld(true)` or the wreck draws at the identity.
   */
  async function wreckVehicle(vehicle) {
    const visual = damageVisuals.get(vehicle.owner);
    if (!visual?.node || visual.wrecked) return;
    // Read before the crew dies: the seat is emptied and the drive released the
    // moment `killOccupantInWreck` has run, and the fall needs the drive.
    const drive = fallingDriveFor(visual.node);
    // Local mod: a plane that dies on the ground at speed (it flew into it)
    // slides on (`WRECK_SLIDE`): its speed, read while the drive still has it.
    const groundDrive = drive ? null
      : (page.vehicles?.instanceOf?.(visual.node)?.drive ?? page.vehicles?.lastFlightOf?.(visual.node)?.drive ?? null);
    const groundVelocity = groundDrive?.state?.velocity
      ? { x: groundDrive.state.velocity.x, y: groundDrive.state.velocity.y, z: groundDrive.state.velocity.z } : null;
    // A hull coasting on with nobody aboard (`World.coastHull`) is the
    // wreck's from here: in the air the wreck list steps it, on the ground
    // nothing does.
    page.world.stopCoasting?.(page.vehicles?.lastFlightOf?.(visual.node)?.drive ?? null);
    visual.wrecked = true;
    visual.latched = false;
    visual.wreckAge = 0;
    visual.landingQuiet = 0;
    visual.hidden = [];

    visual.node.updateWorldMatrix(true, false);
    visual.node.getWorldPosition(wreckDeathPos);
    const flown = page.vehicles?.instanceOf?.(visual.node) ?? page.vehicles?.lastFlightOf?.(visual.node) ?? null;
    const plane = (flown?.rootKind ?? flown?.kind) === 'air';
    // Local mod (blast-fx.js, features/blast-effects): what it was picks its
    // blast's tier and its wreck's fire.
    const burnHow = { plane, air: !!drive, kind: flown?.rootKind ?? flown?.kind ?? null, name: templateNameOf(visual.node),
      velocity: plane ? (drive?.state.velocity ?? groundVelocity) : null,
      water: plane && !drive && (visual.shownTier === -1 || !!sinkStart(visual.node)) };
    page.hullBurst?.(wreckDeathPos.clone().setY(wreckDeathPos.y + 1), burnHow);
    // Local mod: and its blast hurts the men round it (vehicle-hits.js
    // `hullDeathBlast`), from the hull's origin as the engine measures.
    // `burnHow` says what it was: a stationary MG has no blast to hurt with.
    if (!drive) page.hullDeathBlast?.(vehicle, wreckDeathPos, vehicle.lastHitPlayer ?? null, burnHow);
    // The death tier is already burning: every caller has just handed it to
    // `showDamageTier` as the tier change the death came with. Playing it
    // again here doubled every death explosion, and stood a spawn effect's
    // object (a ruined objective, a raft) up twice. A hull with no death tier
    // gets the stand-in, on the ground's normal.
    if (!drive && !deathTier(vehicle.effects, { inWater: false })) {
      page.effects.play('e_ExplGas', { position: [wreckDeathPos.x, wreckDeathPos.y, wreckDeathPos.z], normal: [0, 1, 0] });
    }

    // Whoever was in it dies with it, and that has to happen HERE — before the
    // seat is torn down below — because this is the one place a vehicle dies,
    // whatever killed it (a shell, the burn-down, drowning, the combat area).
    killOccupantInWreck(visual.node, vehicle.killedBy);
    // A plane shot down in the air does not stop where it was hit. It keeps its
    // body, gets no input, and comes down under the flight model it already had;
    // the crash — the wreck model, the second explosion, the linger and the fade
    // — runs where it lands, on a clock that starts with the impact (`landWreck`).
    if (drive) {
      visual.falling = drive;
      visual.fallingOwner = vehicle.owner;
      drive.fallingWreck = true;
      visual.node.userData.fallingWreck = true;
      page.world.falling.add(drive);
      void placeWreck(visual, vehicle);
      visual.wreckFire = page.wreckFire?.(visual.node, wreckDeathPos, burnHow) ?? null;
      visual.burnHow = burnHow;
      return;
    }
    // Local mod (blast-fx.js): the wreck burns, flames and a column of black
    // smoke, for a while; its fuel burns on a little after the wreck is gone
    // (`clearWreck`).
    visual.wreckFire?.kill?.();
    visual.wreckFire = burnHow.water ? null : page.wreckFire?.(visual.node, wreckDeathPos, burnHow) ?? null;
    // Local mod: a plane killed on the sea goes under (`SINK`).
    const sink = sinkStart(visual.node);
    const slide = sink ? null : slideStart(visual.node, groundVelocity);
    page.retireVehicleBody(vehicle.owner);
    if (sink) startSink(visual, sink);
    else if (slide) startSlide(visual, slide);
    await placeWreck(visual, vehicle);
  }

  /**
   * The drive of a plane that was destroyed in the AIR, or null for anything
   * else — a tank on a ridge, a plane burning on its pad, a hull with nobody in
   * it at all.
   *
   * The drive comes from the seat registry while someone holds a seat, and from
   * the registry's record of the hull's last flight when the crew is already
   * gone — which is every crew the player did not kill himself. An AI pilot's
   * death is handled by the referee a tick before the wreck pass reads the hull
   * (`bot-referee.js` `damageLanded` -> `leaveVehicle`), and the instance is
   * dropped with him; without that record the drive was simply absent and the
   * wreck stayed where the hull was killed instead of coming down.
   *
   * The height test then separates a plane that was taxiing (its origin sits at
   * its own ride height over the strip) from one with air under it, with a
   * margin so a hull still on its wheels is never mistaken for one in flight.
   */
  function fallingDriveFor(node) {
    const inst = page.vehicles?.instanceOf?.(node);
    const last = page.vehicles?.lastFlightOf?.(node) ?? null;
    const drive = inst?.drive ?? last?.drive ?? null;
    const kind = inst?.rootKind ?? last?.kind ?? null;
    if (!drive || kind !== 'air') return null;
    const ride = drive.spec?.groundClearance ?? 1.2;
    node.updateWorldMatrix(true, false);
    const y = node.matrixWorld.elements[13];
    return y - surfaceUnder(node.matrixWorld.elements[12], node.matrixWorld.elements[14], y, drive)
      > ride + AIRBORNE_MARGIN ? drive : null;
  }

  /** The ground or the water under `(x, z)`, whichever is higher, and with a
   *  `drive` and its height `fromY` the deck its wheels stand on as well: a
   *  carrier's flight deck is the floor of a plane parked on it
   *  (`hull-bodies.js` `aircraftOnShipDecks`), and is neither the terrain nor
   *  the sea. Without it a B6N killed on the Shokaku's deck read 13 m in the
   *  air, was dropped as a falling wreck at the wreck list's minimum sink and
   *  went through the deck into the sea (FHSWEurope operation_a, 2026-10-28).
   *  The deck query reaches only a few metres down (`SHIP_DECK_REACH`). */
  function surfaceUnder(x, z, fromY = NaN, drive = null) {
    const ground = page.groundHeight ? page.groundHeight(x, z) : -Infinity;
    const water = page.collider?.waterLevel;
    const under = Number.isFinite(water) ? Math.max(ground, water) : ground;
    if (!Number.isFinite(fromY) || typeof drive?.groundHeight !== 'function') return under;
    const deck = drive.groundHeight(x, z, fromY + DECK_PROBE);
    return Number.isFinite(deck) && deck > under && deck <= fromY + DECK_PROBE ? deck : under;
  }

  /** Is the falling wreck down?
   *
   * Two ways to be down, because a hull can be held up by something the
   * heightfield does not describe. The first is the flight model's own floor:
   * `Aircraft.integrate` clamps a hull to `floor + groundClearance` and a drop
   * onto terrain or sea settles at exactly its ride height, where this catches
   * it. The second is coming to rest. A carrier deck, a building, another hull
   * are floors to `hull-bodies.js`'s rigid-body world and nothing at all to the
   * flight model, which under a wreck on the Shokaku's deck reports no contact
   * and a `grounded` of false; what gives the crash away there is that a hull
   * nobody flies and nobody thrusts has stopped. It takes a moment of stillness
   * to mean it, because a vertical climb's stall passes through zero on its way
   * back down and a crash fired there would leave a wreck in the air — the
   * thing this whole path exists to stop. */
  function hasLanded(visual, dt) {
    const drive = visual.falling;
    const s = drive?.state;
    if (!s?.position) return true;
    const ride = drive.spec?.groundClearance ?? 1.2;
    if (s.position.y - surfaceUnder(s.position.x, s.position.z, s.position.y, drive) <= ride + LANDING_MARGIN) return true;
    const speed = Math.hypot(s.velocity.x, s.velocity.y, s.velocity.z);
    visual.landingQuiet = speed <= LANDING_SPEED ? (visual.landingQuiet ?? 0) + dt : 0;
    return visual.landingQuiet >= LANDING_HOLD;
  }

  /**
   * The plane has met the ground (or the water): the crash happens here.
   *
   * The wreck's clock restarts on impact. It has been running since the kill,
   * but nothing on it happens while the hull is in the air (a flying wreck has
   * no linger and no fade to give), so a fall that outlasts the linger would
   * otherwise arrive with the clock already expired: the fade would run on the
   * next tick, before the wreck model's glb is back from the loader, and remove
   * a wreck that had not been placed yet -- the crash site showing the intact
   * mesh's last state instead of a wreck. Starting the crash's own clock here
   * gives the wreck the whole linger wherever it came down, which is what
   * "interact with the ground and then fade out" means.
   *
   * What follows is the impact: the second explosion at the point it came down,
   * the wreck model in place of the flying one, the body retired so the hull is
   * scenery, and the node frozen again with the rest of the level.
   */
  function landWreck(owner, visual) {
    const drive = visual.falling;
    // Local mod: down on the sea, it goes under with what is left of its
    // speed (`SINK`), read before the drive is put back.
    const sink = drive ? sinkStart(visual.node, drive.state?.velocity) : null;
    visual.falling = null;
    visual.wreckAge = 0;
    if (drive) {
      drive.fallingWreck = false;
      page.world.falling.delete(drive);
    }
    delete visual.node.userData.fallingWreck;
    visual.node.updateWorldMatrix(true, false);
    visual.node.getWorldPosition(wreckDeathPos);
    const vehicle = page.vehicleDamage.get(owner);
    const water = page.collider?.waterLevel;
    const inWater = !!sink || (Number.isFinite(water) && wreckDeathPos.y <= water + (drive?.spec?.groundClearance ?? 1.2) + LANDING_MARGIN
      && bedUnder(wreckDeathPos.x, wreckDeathPos.z) < water);
    const impact = { ...visual.burnHow, air: false, water: inWater, velocity: drive?.state?.velocity };
    visual.wreckFire?.kill?.();
    visual.wreckFire = null;
    const at = wreckDeathPos.clone();
    if (inWater) at.y = water;
    page.hullBurst?.(at, impact);
    if (vehicle) page.hullDeathBlast?.(vehicle, at, vehicle.killedBy ?? vehicle.lastHitPlayer ?? null, impact);
    if (inWater) {
      const splash = deathTier(vehicle?.effects, { inWater: true });
      if (splash?.threshold === -1) visual.handles.push(...playTier(visual, vehicle, splash, 'crash'));
    } else {
      // One local impact report. The shared blast pass draws the fuel.
      page.effects.play('e_ExplGas', { position: at.toArray(), normal: [0, 1, 0] });
      visual.wreckFire = page.wreckFire?.(visual.node, at, impact) ?? null;
    }
    visual.burnHow = null;
    // The wreck has stopped moving: its drive is not a wreck's any more, and a
    // hull the spawner puts back on the pad has to be able to fly.
    // Local mod: a fast one slides on along the ground (`WRECK_SLIDE`); read
    // before the drive is put back.
    const slide = !sink && drive ? slideStart(visual.node, drive.state?.velocity) : null;
    restoreLift(drive);
    page.retireVehicleBody(owner);
    // Back with the level's frozen scenery: the hull is where it came down, and
    // nothing is going to move it again until its spawner puts a fresh one on
    // the pad. A hull on the sea sinks first, and is frozen on the bed.
    if (sink) startSink(visual, sink);
    else if (slide) startSlide(visual, slide);
    else page.freezeVehicle(visual.node);
    placeWreck(visual, vehicle);
  }

  /**
   * Put the wreck model where the hull stands now and hide the live mesh under
   * it. The body has already been retired by both callers: this is the scene
   * half only, and it is the same code for a crash on the ground at the kill
   * and one that flew first.
   */
  async function placeWreck(visual, vehicle) {
    // Placed already: a plane shot down in the air wears its wreck from the
    // kill, and lands in it.
    if (visual.wreck || visual.wreckPlacing) return;
    visual.wreckPlacing = true;
    try { await placeWreckModel(visual, vehicle); } finally { visual.wreckPlacing = false; }
  }

  async function placeWreckModel(visual, vehicle) {
    const template = templateNameOf(visual.node);
    try {
      // Per level as well as per template: the wreck picked is the level's
      // own reskin where it has one.
      const cacheKey = `${String(page.extras?.level ?? '').toLowerCase()}|${template}`;
      if (!wreckModels.has(cacheKey)) {
        wreckModels.set(cacheKey, wreckUrls(template, { drawn: drawsMesh(visual.node) })
          .then(urls => (urls.length ? loadFirst(page.loader, urls) : null))
          // The level's own paint (`level-skin.js`, ledger LOAD-3): a winter
          // level's pad vehicles burn out in their snow coat.
          .then(async g => {
            if (g?.scene) await wearPagePaint(g.scene);
            return g?.scene ?? null;
          }, () => null));
      }
      const scene = await wreckModels.get(cacheKey);
      // The vehicle may have been cleared (level change) while the glb was in
      // flight, and `damageVisuals` is rebuilt per level — so re-check.
      // Or the pad cleared the wreck and stood a fresh hull up meanwhile, or
      // its time to live ran out while the glb was in flight.
      if (!scene || damageVisuals.get(vehicle?.owner) !== visual || !visual.wrecked || visual.removed) return;
      const wreck = scene.clone(true);
      wreck.name = `wreck:${template}`;
      // Wreck GLBs ship the same armour-region collision hulls as the live
      // model. The models page shows those behind a checkbox; the map always
      // hides them (see `indexScene`). This load path never hit that walk.
      wreck.traverse(obj => {
        if (page.isCollision(obj)) obj.visible = false;
      });
      // `Object3D.clone` shares materials with the source, so every wreck of a
      // type would fade together — and the source is cached for the next one.
      // Own them here, once, rather than trying to un-share them mid-fade.
      wreck.traverse(obj => {
        if (!obj.material) return;
        obj.material = Array.isArray(obj.material)
          ? obj.material.map(m => m.clone()) : obj.material.clone();
      });
      page.bindDynamicShading(wreck);
      // Hide the intact mesh only once the wreck is ready to replace it.
      for (const child of visual.node.children) {
        if (child.name?.startsWith('damage:')) continue;
        if (child.visible) { child.visible = false; visual.hidden.push(child); }
      }
      visual.node.add(wreck);
      visual.wreck = wreck;
      // Frozen parked vehicles opt out of the per-frame matrix walk; force one
      // recompute so the wreck inherits the spawn pose (same contract as
      // `damageAnchor`).
      visual.node.updateMatrixWorld(true);
    } catch (error) {
      // No wreck for this template: leave the live mesh up for the linger/fade
      // rather than blanking the pad. Keep the reason: the hull then sits where
      // it came down wearing its intact mesh, which looks like the wreck path
      // never ran at all, and the two are only told apart from the console.
      loadFailures.set(template, String(error?.message ?? error).slice(0, 300));
    }
  }

  /** Scratch for `killOccupantInWreck`'s world reads. */
  const wreckDeathPos = new THREE.Vector3();
  const wreckDeathQuat = new THREE.Quaternion();
  const wreckDeathFwd = new THREE.Vector3();

  /**
   * The hull the player is sitting in just exploded, so the player dies with it.
   *
   * Retail's shape, and the reason this is not simply "you cannot drive a wreck":
   * a destroyed `PlayerControlObject` kills its occupants, the client opens the
   * spawn screen on local death (`hitpoints-and-damage.md` §7, `FUN_004933d0` →
   * `SpawnScreenStuff::setVisible(true)`), and between the two there is the beat
   * the player spends watching the thing he was driving burn. HP-15's input gate
   * — the part this page already had — is what happens to a wreck *nobody* is in.
   *
   * Three steps, in this order:
   *
   *   1. read the hull's live pose, because the death cam frames the wreck and
   *      the body is left beside it rather than back where he climbed in;
   *   2. empty the seat (`leaveSeat`, which covers a jeep, a tank, a plane
   *      and a bare manned gun alike);
   *   3. put the suspended on-foot body down at the exit point, kill its Armor
   *      and latch the death cam. From there `onFoot()` owns the rest — the same
   *      countdown and the same `openDeploy()` a death on foot runs through.
   *
   * A free-fly pilot (the debug checkbox, no soldier waiting) has no life to
   * lose: the seat still empties, and the camera goes back to the flythrough.
   */
  function killOccupantInWreck(node, killer = null) {
    if (!page.occupancy || page.occupancy.root !== node || page.soldierDead) return;
    // The Wasserfall's rocket: its pilot is put out before the kill and goes
    // back to the launcher (`guided-rocket.js`, ledger CAM-4).
    if (page.spareGuidedCrew?.(node)) return;
    // The hull's killer is his (`vehicle-damage.js` `killedBy`): the message
    // log names him when the death latches.
    page.noteHullKiller?.(killer);
    // A wreck cuts off its engine audio immediately -- crash effect plays,
    // engine stops. That hull's only: disposing the whole rack here silenced
    // every bot-crewed hull on the map until its crew next changed seats.
    page.cutVehicleAudio(node);
    page.clearHitIndicator();
    node.updateWorldMatrix(true, false);
    node.getWorldPosition(wreckDeathPos);
    node.getWorldQuaternion(wreckDeathQuat);
    wreckDeathFwd.set(0, 0, -1).applyQuaternion(wreckDeathQuat);
    // The hull's own facing, in the soldier's convention (forward is
    // `(sin yaw, 0, cos yaw)`), so the death cam sits behind the wreck's tail.
    const hullYaw = Math.atan2(wreckDeathFwd.x, wreckDeathFwd.z);
    const exit = page.exitPoseManned(page.occupancy);
    page.leaveSeat();
    page.markPilot(false);
    page.resetMobileControls();
    if (!(page.optOnFoot.checked && page.soldier)) {
      page.placeCamera();
      return;
    }
    page.soldier.collider = page.collider;
    page.soldier.spawn(exit.x, exit.y, exit.z, hullYaw);
    page.standUp();
    page.useLens('foot');
    // The rig stays holstered (`enterVehicle` hid it): retail's vehicle death
    // cam is an overhead shot of the wreck with no first-person weapon in it,
    // and the near pass is gated on `soldierDead` besides. `spawnAtFlag`
    // raises it again with the fresh body.
    // The wreck, not the corpse, is what this shot is of.
    page.dieInWreck({ x: wreckDeathPos.x, y: wreckDeathPos.y, z: wreckDeathPos.z, yaw: hullYaw });
  }

  /**
   * The human killed in his seat by a round, with the hull still whole
   * (`BFSoldier::handleDamage`'s first branch: a soldier with a parent plays
   * `Ub_DieInVehicle` and stays where he sat). Checked once a frame while
   * seated; the wreck path above owns a hull that died.
   *
   *   1. the seat's drawn body becomes the corpse, slumping where it sat;
   *   2. the seat empties, so the next man can take it (and the corpse, which
   *      `bot-visuals.js` clears when anyone sits there, goes with him);
   *   3. the suspended on-foot body is put down, out of sight, at the exit
   *      point and the death cam floats over the corpse. `onFoot()` owns the
   *      rest -- the same countdown and deploy screen as any other death.
   *
   * A seat that draws nobody (a tank driver's) cannot be shot, so this does not
   * reach one; if HP went some other way, the camera frames the seat itself.
   */
  function killOccupantInSeat() {
    if (!page.occupancy) return false;
    // A dead man still holding the seat: the death has been latched by some
    // other path (the on-foot camera's, a wreck's half-run flow) and nothing
    // emptied the seat. A corpse holds no seat in any camera, so it goes,
    // and the weapon with it.
    if (page.soldierDead) {
      page.leaveSeat();
      page.markPilot(false);
      page.resetMobileControls();
      return true;
    }
    if (!page.soldierArmor?.destroyed) return false;
    const occupancy = page.occupancy;
    // No audio call: the hull is whole and may still be crewed, and
    // `leaveSeat` below drops his claim on it (`vehicle-audio.js`), which
    // plays the shut-down tail only when he was the last one aboard.
    page.clearHitIndicator();
    const seatNode = occupancy.seatInfo?.(occupancy.activeSeatId)?.node ?? occupancy.root;
    seatNode.updateWorldMatrix(true, false);
    seatNode.getWorldQuaternion(wreckDeathQuat);
    wreckDeathFwd.set(0, 0, -1).applyQuaternion(wreckDeathQuat);
    const yaw = Math.atan2(wreckDeathFwd.x, wreckDeathFwd.z);
    const corpse = page.detachSeatCorpse()
      ?? (() => { seatNode.getWorldPosition(wreckDeathPos); return { ...wreckDeathPos }; })();
    const exit = page.exitPoseManned(occupancy);
    page.leaveSeat();
    page.markPilot(false);
    page.resetMobileControls();
    if (!(page.optOnFoot.checked && page.soldier)) {
      page.placeCamera();
      return true;
    }
    page.soldier.collider = page.collider;
    page.soldier.spawn(exit.x, exit.y, exit.z, yaw);
    page.standUp();
    page.useLens('foot');
    page.dieInSeat({ x: corpse.x, y: corpse.y + 1, z: corpse.z, yaw });
    return true;
  }

  /**
   * Advance the linger-and-fade of every wreck, and remove one once it has gone.
   * Called from `stepVehicleDamage`, so it runs on the same clock as the burn.
   *
   * When the wreck is gone the pad must be walkable again — the collision index
   * still holds the vehicle's baked hull at the spawn pose — and a respawn timer
   * (ObjectSpawner Min/MaxSpawnDelay) starts so a fresh vehicle returns later.
   */
  function stepWrecks(dt) {
    // A room's server clears its wrecks and stands its hulls (`server/
    // room-pads.mjs`); here the wreck only lingers and fades until its row.
    const remote = !!page.vehiclePads?.remotePads;
    for (const [owner, visual] of damageVisuals) {
      if (visual.pendingTier && page.effects.library) {
        const { vehicle, tier } = visual.pendingTier;
        showDamageTier(vehicle, tier);
      }
      if (visual.nozzles) stepJetSmoke(visual);
      // Local mod (features/plane-smoke-contrails): an aircraft's engines, for
      // its contrails, from every tier's engine smoke (a hull at full health
      // shows no tier, so not from `showDamageTier`). Whether it flies is
      // asked each tick: on the level's first tick it is not yet known.
      if (visual.engines === undefined) {
        const vehicle = page.vehicleDamage.get(owner);
        const spots = engineSpots((vehicle?.effects ?? []).filter(e => ENGINE_SMOKE.test(e.effect)).map(e => e.offset));
        visual.engines = spots.length ? spots : null;
      }
      if (visual.engines && !visual.wrecked) stepContrails(visual);
      if (!visual.wrecked) stepWingtips(visual, dt); else if (visual.wing) endWingtips(visual);
      if (visual.respawnIn != null && !remote) {
        visual.respawnIn -= dt;
        if (visual.respawnIn <= 0) respawnVehicle(owner);
        continue;
      }
      if (!visual.wrecked || visual.removed) continue;
      // `handleUpdate` latches the death for one tick (`+0x100`) before its
      // clock runs (HP-19), so what the death tier started gets an update
      // first: a spawn effect stands its object up before a time to live of 0
      // takes the dead one away.
      if (!visual.latched) { visual.latched = true; continue; }
      visual.wreckAge += dt;
      // A plane that died in the air is still flying: its crash waits for the
      // ground, and nothing on this clock runs until it gets there — no linger,
      // no fade, the intact mesh the whole way down. The crash restarts the
      // clock (`landWreck`), so a fall longer than the linger still leaves the
      // wreck its own full linger at the crash site.
      if (visual.falling && !hasLanded(visual, dt)) continue;
      if (visual.falling) { landWreck(owner, visual); continue; }
      if (visual.sinking) stepSink(visual, dt);
      if (visual.sliding) stepSlide(visual, owner, dt);
      const clock = visual.clock ??= afterDeath(visual.node?.userData?.armor);
      // `stayAsDestroyed`: nothing removes it.
      if (clock.stay) continue;
      // Local mod (features/carrier-sinking): a ship going down stays, opaque,
      // until she is under; a fade's see-through hull and a removal afloat
      // (her deck crew and aircraft dropping into the sea) are what it replaces.
      if (stillSinking(visual)) continue;
      const opacity = afterDeathOpacity(clock, visual.wreckAge);
      if (opacity < 1) {
        if (visual.wreck) fadeNode(visual.wreck, opacity);
        else {
          // No wreck GLB: fade the intact mesh that stayed visible instead.
          for (const child of visual.node.children) {
            if (child.name?.startsWith('damage:')) continue;
            fadeNode(child, opacity);
          }
        }
      }
      if (visual.wreckAge < clock.ttl || remote) continue;
      // Gone: drop the wreck and open the pad for walking. A pad's own hull is
      // its pad's to bring back (`stepPads`, whose delay has been running since
      // the hull went critical); a node no pad names keeps its own clock.
      // `resetWhenRemoved` puts its hit points back where it stands, and what a
      // spawn effect stood up has no spawner and leaves the world (HP-19).
      clearWreck(owner, visual);
      if (clock.reset) visual.respawnIn = 0;
      else if (visual.spawned) visual.onRemoved?.(owner);
      else if (!page.vehiclePads?.padOf?.(visual.node)) visual.respawnIn = spawnDelayFor(visual);
    }
    stepPads(dt);
  }

  /** The wreck goes from the world: its model, its effects and its
   *  collision. The node stays, hidden, for its pad to stand up again. */
  function clearWreck(owner, visual) {
    visual.removed = true;
    // Local mod (blast-fx.js): the wreck goes, its spilt fuel burns down.
    visual.wreckFire?.stop?.();
    visual.wreckFire = null;
    visual.sinking = null;
    visual.sliding = null;
    if (visual.wreck) { visual.node.remove(visual.wreck); visual.wreck = null; }
    for (const child of visual.hidden) child.visible = false;
    // Whatever of it still draws goes with it: a time to live of 0 removes
    // the object before any fade, and before its wreck model has loaded.
    for (const child of visual.node.children) {
      if (child.name?.startsWith('damage:') || !child.visible) continue;
      child.visible = false;
      visual.hidden.push(child);
    }
    for (const handle of visual.handles) handle.stop?.();
    visual.handles.length = 0;
    dropNozzles(visual);
    endContrails(visual);
    // A hull the body world had moved is answered through the moved-owner
    // path, which ignores the disabled flag; drop that too or the faded wreck
    // stays solid.
    page.collider?.clearMovedOwner?.(owner, { enable: false });
    page.collider?.statics?.disableOwner?.(owner);
  }

  /**
   * The end of a round takes every hull off the field (`clearWorld`
   * 0x081578f0, ledger ROUND-10): the server destroys each root
   * PlayerControlObject outright, intact or burning, and leaves no wreck. The
   * node stays, hidden and with no collision, for its pad to stand a fresh one
   * up (`padWorld.alive` answers no, so the pad's slot is free; the pads keep
   * running through EndGame as `ObjectSpawner::handleFrameUpdate`, which asks
   * no game status, does). A node no pad names comes back at the restart
   * (`restartHulls`). The crew must be out first: the page kills everyone on
   * the same tick. Only a PlayerControlObject goes (every armoured root the
   * trees place is one), and what a spawn effect stood up (`spawned`) is its
   * own module's to remove (HP-20).
   */
  function clearWorld() {
    // A room's server clears its own field (ROUND-11): its `vehicleGone` rows
    // take each hull here (`remoteGone`).
    if (page.vehiclePads?.remotePads) return;
    for (const [owner, visual] of damageVisuals) {
      if (!clearsAtRoundEnd(visual)) continue;
      if (visual.removed) continue;
      if (visual.falling) {
        visual.falling.fallingWreck = false;
        page.world.falling.delete(visual.falling);
        visual.falling = null;
      }
      visual.sinking = null;
      visual.sliding = null;
      delete visual.node.userData.fallingWreck;
      if (visual.wrecked) {
        clearWreck(owner, visual);
        continue;
      }
      visual.cleared = true;
      visual.removed = true;
      visual.respawnIn = null;
      for (const handle of visual.handles) handle.stop?.();
      visual.handles.length = 0;
      const vehicle = page.vehicleDamage.get(owner);
      if (vehicle) showDamageTier(vehicle, null);
      visual.node.visible = false;
      // `vehicleSpawnActive` reads it, so the visibility pass keeps it hidden.
      visual.node.userData.cleared = true;
      page.retireVehicleBody(owner);
      page.collider?.clearMovedOwner?.(owner, { enable: false });
      page.collider?.statics?.disableOwner?.(owner);
    }
  }

  /** The restart's own pass for the hulls no pad names: each comes back on
   *  its spot at once (`restartMap` has reloaded the level's objects). The
   *  pads' hulls are their pads' (`level-statics.js` `restartVehiclePads`). */
  function restartHulls() {
    if (page.vehiclePads?.remotePads) return;
    for (const [owner, visual] of damageVisuals) {
      if (!clearsAtRoundEnd(visual) || page.vehiclePads?.padOf?.(visual.node)) continue;
      if (visual.removed) respawnVehicle(owner);
    }
  }

  function clearsAtRoundEnd(visual) {
    if (visual.spawned) return false;
    const kind = visual.node?.userData?.templateKind;
    return !kind || kind === 'PlayerControlObject';
  }

  /** The server the next delay is drawn for: every player in the world, bots
   *  included, against the page's slot count (`calcSpawnDelay`, SPAWN-10). */
  function serverCounts() {
    return { players: page.world?.players?.size ?? 0, maxPlayers: page.maxPlayers ?? 0 };
  }

  /** Seconds until a fresh vehicle replaces a node no pad entry names: its
   *  stamped window, drawn as the engine draws a pad's (SPAWN-10). */
  function spawnDelayFor(visual) {
    const d = visual.spawnDelay;
    if (d) {
      const min = Number.isFinite(d.min) ? d.min : 30;
      const max = Number.isFinite(d.max) ? d.max : min;
      const { players, maxPlayers } = serverCounts();
      return calcSpawnDelay(min, max, players, maxPlayers);
    }
    // Maps extracted before objectSpawns landed: a mid-range house rule.
    return 40;
  }

  // What the pads (`level-statics.js` `stepVehiclePads`) ask of the hulls on
  // them. A node with no Armor never dies.
  const padWorld = {
    players: 0,
    maxPlayers: 0,
    alive(node) {
      const owner = ownerOfNode.get(node);
      return owner == null || !damageVisuals.get(owner)?.removed;
    },
    // `isDestroyed`, not the critical burn before it: a burning hull still
    // holds its pad (SPAWN-11).
    destroyed(node) {
      const owner = ownerOfNode.get(node);
      if (owner == null) return false;
      return !!(damageVisuals.get(owner)?.wrecked || page.vehicleDamage.get(owner)?.destroyed);
    },
    position(node) {
      node.updateWorldMatrix(true, false);
      const e = node.matrixWorld.elements;
      return [e[12], e[13], e[14]];
    },
    destroy(node) {
      const owner = ownerOfNode.get(node);
      const visual = owner == null ? null : damageVisuals.get(owner);
      // A wreck still burning on the pad is replaced, not waited out
      // (`ObjectSpawner::handleFrameUpdate`, SPAWN-11). One still in the air
      // has not come down on the pad.
      if (!visual?.wrecked || visual.removed || visual.falling) return;
      if (stillSinking(visual)) return;
      clearWreck(owner, visual);
    },
    spawn(node) {
      const owner = ownerOfNode.get(node);
      if (owner == null) return true;
      return respawnVehicle(owner);
    },
  };

  /** Local mod: a ship whose wreck is still going down with some of her
   *  above the water (`hull-bodies.js` `hullStillAfloat`), for at most
   *  `SINK_HOLD` seconds of wreck age. */
  function stillSinking(visual) {
    return visual.wreckAge < SINK_HOLD && page.hullStillAfloat?.(visual.node) === true;
  }
  const SINK_HOLD = 240;

  function stepPads(dt) {
    if (!page.vehiclePads?.stepVehiclePads) return;
    // The pads are the level's from its `indexScene`, and this side's answers
    // are the level's from `registerDamageables`, which runs after it: a frame
    // between the two (a level loading) would draw the first delays for a
    // world nobody has joined yet.
    if (page.vehiclePads.pads && page.vehiclePads.pads !== padsRegistered) return;
    stepAbandoned(dt);
    Object.assign(padWorld, serverCounts());
    page.vehiclePads.stepVehiclePads(dt, padWorld);
  }

  // node -> AbandonClock: the countdown `spawnObject` arms on every vehicle
  // a pad stands up (ledger SPAWN-13), dropped with the hull it timed.
  let abandonClocks = new WeakMap();

  /** Every live soldier on foot, at his origin (feet plus a metre): the
   *  clock's "near" test walks every alive player whose object is a soldier. */
  function footOrigins() {
    const out = [];
    const world = page.world;
    for (const [id, player] of world?.players ?? []) {
      const s = player?.soldier;
      if (!s || world.armorOf?.(id)?.destroyed || page.vehicles?.seatOf?.(id)) continue;
      out.push([s.x, s.y + CHARACTER_HEIGHT, s.z]);
    }
    return out;
  }

  /**
   * The abandoned hulls' clocks (`PlayerControlObject::handleFrameUpdate`,
   * SPAWN-13): a pad's hull standing farther than its spawner's `Distance`
   * from the pad, with nobody in it and no soldier on foot within its
   * bounding radius, counts down `TimeToLive` and then loses `damageWhenLost`
   * a second, into its own critical burn. Only a scene that carries the words
   * (`objectSpawns[].timeToLive`, the exporter since 2026-10-06) arms them; an
   * older one keeps hulls that never time out, as before. The out-of-world
   * bill after it (SPAWN-20) is not modelled.
   */
  function stepAbandoned(dt) {
    if (!(dt > 0)) return;
    const pads = page.vehiclePads?.pads ?? [];
    stepAbandonedCraft(dt, pads);
    if (!pads.length) return;
    let feet = null;
    for (const record of pads) {
      const spec = record.spawn;
      if (!Number.isFinite(spec?.timeToLive)) continue;
      // A carried spawner is where its static's arm has it now (FHR-10).
      record.spawnerAt?.();
      for (const node of record.live) {
        const owner = ownerOfNode.get(node);
        const visual = owner == null ? null : damageVisuals.get(owner);
        const vehicle = owner == null ? null : page.vehicleDamage.get(owner);
        if (!visual || !vehicle || visual.wrecked || vehicle.destroyed) continue;
        let clock = abandonClocks.get(node);
        if (!clock) {
          clock = new AbandonClock({
            timeToLive: spec.timeToLive,
            distance: Number.isFinite(spec.distance) ? spec.distance : 100,
            damageWhenLost: Number.isFinite(spec.damageWhenLost) ? spec.damageWhenLost : 1,
          });
          abandonClocks.set(node, clock);
        }
        const at = padWorld.position(node);
        // A craft its spawner still holds is at the spawner (the hold puts
        // it there every frame, SPAWN-24): `Distance 0` never times it out.
        const spawnerDistance = record.instances && spawnHoldOf(node)?.released === false
          ? 0 : Math.hypot(at[0] - record.at[0], at[1] - record.at[1], at[2] - record.at[2]);
        const inst = page.vehicles?.instanceOf?.(node);
        const occupied = !!(inst && !inst.empty);
        // Only a far, empty hull needs the soldiers looked for.
        let soldierNear = false;
        if (spawnerDistance > clock.distance && !occupied) {
          feet ??= footOrigins();
          const r = node.userData?.cullRadius ?? 0;
          soldierNear = feet.some(o =>
            (o[0] - at[0]) ** 2 + (o[1] - at[1]) ** 2 + (o[2] - at[2]) ** 2 < r * r);
        }
        const loss = clock.step(dt, { spawnerAlive: true, spawnerDistance, soldierNear, occupied });
        if (loss > 0) vehicle.damage(loss, null);
      }
    }
  }

  /**
   * Local mod: a ship's own craft (its landing boats) has a spawner too, but no
   * pad record, so one left on a beach never ran out and its ship never launched
   * another: after the first wave the Japanese swam (the owner). The same clock,
   * measured from where the craft started.
   */
  function stepAbandonedCraft(dt, pads) {
    let padded = null;
    for (const [owner, visual] of damageVisuals) {
      const spec = visual.node?.userData?.heldSpawner;
      if (!Number.isFinite(spec?.timeToLive) || visual.wrecked || visual.removed) continue;
      if (spawnHoldOf(visual.node)?.released === false) continue;
      padded ??= new Set(pads.flatMap(r => [...(r.live ?? [])]));
      if (padded.has(visual.node)) continue;
      const vehicle = page.vehicleDamage.get(owner);
      if (!vehicle || vehicle.destroyed) continue;
      let clock = abandonClocks.get(visual.node);
      if (!clock) {
        clock = new AbandonClock({
          timeToLive: spec.timeToLive,
          distance: Number.isFinite(spec.distance) ? spec.distance : 100,
          damageWhenLost: Number.isFinite(spec.damageWhenLost) ? spec.damageWhenLost : 1,
        });
        abandonClocks.set(visual.node, clock);
        visual.launchedAt = padWorld.position(visual.node).slice();
      }
      const at = padWorld.position(visual.node);
      const from = visual.launchedAt;
      const spawnerDistance = Math.hypot(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
      const inst = page.vehicles?.instanceOf?.(visual.node);
      const loss = clock.step(dt, { spawnerAlive: true, spawnerDistance, soldierNear: false, occupied: !!(inst && !inst.empty) });
      if (loss > 0) vehicle.damage(loss, null);
    }
  }

  /**
   * Restore a pad: full HP, live mesh, collision back on. The vehicle sits at
   * its original spawn pose — the engine replaces the object at the
   * ObjectSpawner, it does not drag a wreck home. Returns whether it stands.
   */
  function respawnVehicle(owner) {
    const visual = damageVisuals.get(owner);
    const vehicle = page.vehicleDamage.get(owner);
    if (!visual) return false;
    // A wreck still lying where it came down is the same node: it clears first.
    if (visual.wrecked && !visual.removed) return false;
    // Someone is still sitting in the empty pad — wait a beat rather than
    // materialising a hull around them.
    if (page.vehicles.instanceOf(visual.node)) {
      if (!page.vehiclePads?.padOf?.(visual.node)) visual.respawnIn = 1;
      return false;
    }
    visual.respawnIn = null;
    visual.wrecked = false;
    visual.latched = false;
    // A fresh hull: `spawnObject` arms its clock anew.
    abandonClocks.delete(visual.node);
    visual.removed = false;
    visual.wreckAge = 0;
    // A hull the end of a round took off the field (`clearWorld`) is shown
    // again; the rest of the reset below is the same as a wreck's.
    if (visual.cleared) {
      visual.cleared = false;
      delete visual.node.userData.cleared;
      visual.node.visible = true;
    }
    // A pad that came back while its last hull was still falling: the fall is
    // over, and the fresh hull on it is a parked vehicle again.
    if (visual.falling) {
      visual.falling.fallingWreck = false;
      page.world.falling.delete(visual.falling);
      visual.falling = null;
    }
    visual.sinking = null;
    visual.sliding = null;
    delete visual.node.userData.fallingWreck;
    if (visual.wreck) {
      visual.node.remove(visual.wreck);
      visual.wreck = null;
    }
    for (const child of visual.hidden ?? []) {
      child.visible = true;
      // No-wreck fallthrough fades these in place; undo that, and only that.
      // Keying the undo on `opacity < 1` also caught every material that is
      // translucent by design: the muzzle flash and smoke emitters live in
      // this subtree, their `colorOverTime` leaves opacity below 1 after a
      // shot, and forcing them opaque drew every later puff as a black box
      // (shared material, so every hull of the type).
      child.traverse(obj => {
        if (!obj.material) return;
        const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const material of materials) {
          const before = material.userData.preFade;
          if (!before) continue;
          material.opacity = before.opacity;
          material.transparent = before.transparent;
          material.depthWrite = before.depthWrite;
          delete material.userData.preFade;
        }
      });
    }
    visual.hidden = [];
    // A fresh object off the ObjectSpawner, not the one that burned. The hull
    // that just came back on was hidden mid-burst — `wreckVehicle` turns the
    // intact mesh off with every lit muzzle flash still flagged visible under
    // it, and the loop above turns the whole subtree back on — so without this
    // a Spitfire crashed with the trigger down respawns firing. Its guns are
    // new too: a full magazine, a cold barrel and no reload running, which is
    // the one moment a vehicle's ammunition is allowed to reset (stepping out
    // and back in is the same object and keeps what it spent).
    idleFirePose(visual.node);
    idleFireState(visual.node, [page.fireStates, page.world?.fireStates]);
    restoreLoadedRounds(visual.node);
    const lastFlight = page.vehicles?.lastFlightOf?.(visual.node) ?? null;
    restoreLift(lastFlight?.drive ?? null);
    // A fresh object: the dead one's drive goes with it. A plane shot down
    // with a bot at the stick went back on the coasting list when the dead
    // pilot was taken out of it (`leave` after `wreckVehicle` stopped the
    // coast), and the next crew was handed that drive: gear up, on its belly
    // on the pad, taking damage until it was left and parked again.
    if (lastFlight) {
      page.world?.stopCoasting?.(lastFlight.drive);
      page.vehicles.forgetFlight?.(visual.node);
    }
    // Its moving parts as the level placed them (the gear down).
    resetToRest(visual.node);
    restPropellers(visual.node);
    vehicle?.reset();
    if (vehicle) showDamageTier(vehicle, null);
    page.collider?.statics?.enableOwner?.(owner);
    visual.node.updateMatrixWorld(true);
    page.respawnVehicleBody(owner);
    return true;
  }

  /** Fade a subtree. Its materials are this wreck's own — see `wreckVehicle`. */
  function fadeNode(root, opacity) {
    root.traverse(obj => {
      if (!obj.material) return;
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const material of materials) {
        // What `respawnVehicle` puts back, taken before the first fade step.
        material.userData.preFade ??= {
          opacity: material.opacity,
          transparent: material.transparent,
          depthWrite: material.depthWrite,
        };
        material.transparent = true;
        material.opacity = opacity;
        // An opaque wreck still writes depth; a fading one must not, or it punches
        // a hole in whatever is behind it.
        material.depthWrite = opacity > 0.99;
      }
    });
  }

  /** What the wreck path knows about every damaged hull, for a live check:
   *  whether it is still in the air, what it is carrying, and why nothing is. */
  function wreckState() {
    const out = [];
    for (const [owner, visual] of damageVisuals) {
      const template = templateNameOf(visual.node);
      const position = visual.falling?.state?.position ?? null;
      out.push({
        owner,
        template,
        node: visual.node?.name ?? null,
        falling: !!visual.falling,
        agl: position ? Math.round((position.y - surfaceUnder(position.x, position.z)) * 10) / 10 : null,
        speed: position
          ? Math.round(Math.hypot(
            visual.falling.state.velocity.x,
            visual.falling.state.velocity.y,
            visual.falling.state.velocity.z) * 10) / 10
          : null,
        wrecked: !!visual.wrecked,
        wreckAge: Math.round((visual.wreckAge ?? 0) * 10) / 10,
        wreckNode: visual.wreck?.name ?? null,
        hidden: (visual.hidden ?? []).length,
        loadFailure: loadFailures.get(template) ?? null,
      });
    }
    return out;
  }

  /** The Armor of a placed hull, or null: what an ObjectiveMode target is
   *  watched through (`objectives.js`). */
  function damageOfNode(node) {
    const owner = node ? ownerOfNode.get(node) : null;
    return owner == null ? null : page.vehicleDamage.get(owner) ?? null;
  }

  /** A room's server stood this hull up fresh on its pad (`padSpawn`): the
   *  page's own respawn, the wreck of the last one cleared first. */
  function remoteStand(owner) {
    const visual = damageVisuals.get(owner);
    if (!visual) return false;
    if (visual.wrecked && !visual.removed) clearWreck(owner, visual);
    return respawnVehicle(owner);
  }

  /** A room's server took this hull out of the world (`vehicleGone`): its
   *  wreck, if it has one, goes now; an intact one is held off the field by
   *  the pads' live set (`level-statics.js` `setRemoteLive`). */
  function remoteGone(owner) {
    const visual = damageVisuals.get(owner);
    if (!visual) return;
    if (visual.wrecked && !visual.removed) clearWreck(owner, visual);
    else {
      page.collider?.clearMovedOwner?.(owner, { enable: false });
      page.collider?.statics?.disableOwner?.(owner);
    }
  }

  Object.assign(wrecks, {
    clearWorld,
    damageOfNode,
    remoteStand,
    remoteGone,
    damageVisuals,
    restartHulls,
    loadFailures,
    modelUrls,
    padWorld,
    wreckState,
    registerDamageable,
    registerDamageables,
    unregisterDamageable,
    showDamageTier,
    killOccupantInSeat,
    stepWrecks,
    templateNameOf,
    wreckUrls,
    drawsMesh,
    wreckVehicle,
  });
  return wrecks;
}
