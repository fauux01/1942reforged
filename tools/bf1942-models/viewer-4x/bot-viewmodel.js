// Local mod (features/spectator-mode): a followed bot's weapon in first
// person, as the player's own is drawn (the owner, 2026-11-30: "can you get
// the fov to be the same as the Player? the guns seems very stretched ...
// world and first person hands and weapons you are holding might be
// different fov").
//
// The player sees the world through his field of view (`soldier.js` `VIEW`)
// and his arms and weapon through the weapon's own, narrower, first-person
// lens (`set1pFov`), in a pass of their own over the frame (hand-weapon.js
// `renderViewmodel`). The bot's own third-person body seen from its eyes was
// that body at the world's lens: a stretched gun. So, as the round replay
// does for the man it follows (replay-viewmodel.js): the page's arms rig
// (arms-rig.js, `<Soldier>__<Weapon>.fp.glb`, his side's sleeves) for the
// weapon in the bot's hands, posed from what the bot does (idle, a fire clip
// at each of its shots, the reload while it reloads), drawn over the frame
// through the weapon's lens. The bot's own body is kept out of the world's
// pass meanwhile (spectator.js).

import * as THREE from './vendor/three.module.js';
import { muzzleFx } from './muzzle-fx.js';
import { weaponKind, isFirearm } from './tracers.js';
import { adsWanted, applyAds, applyMuzzleTune } from './ads.js';
import { createArmsRig } from './arms-rig.js';
import { stanceClip } from './stance-clips.js';
import { FOV_DEG as FOOT_FOV } from './soldier.js';

const KEEP_RIGS = 4;
const RETRY_AFTER = 10000;
const lower = s => String(s ?? '').toLowerCase();

export function createBotViewmodel(ctx) {
  const warmups = {};
  const arms = createArmsRig({
    get camera() { return ctx.camera(); },
    get loader() { return ctx.loader(); },
    get MODELS_BASE() { return ctx.modelsBase(); },
    get currentDir() { return ctx.levelDir?.() ?? ''; },
    bust: () => ctx.bust?.() ?? '',
    isCollision: obj => (ctx.isCollision ? ctx.isCollision(obj)
      : Boolean(obj.userData?.collision || /collision/i.test(obj.name || ''))),
    warmSubtree: (root, cam, target) => ctx.warmSubtree?.(root, cam, target) ?? Promise.resolve(),
    bindDynamicShading: root => ctx.bindDynamicShading?.(root),
    warmups,
    optPilot: { checked: false },
    aircraft: null,
    car: null,
    soldier: null,
    weaponToken: 0,
  });
  const rigs = new Map();
  let lastEntry = null;
  let clock = 0;
  let shown = null;    // { entry, bot }
  let lastShots = null, lastBot = null;

  function rigFor(weapon, soldier) {
    const file = arms.viewmodelRigFor(weapon, soldier);
    const key = lower(file ?? `bare:${weapon}`);
    let entry = rigs.get(key);
    if (entry?.status === 'failed' && Date.now() - entry.failedAt > RETRY_AFTER) { rigs.delete(key); entry = null; }
    if (!entry) {
      entry = { key, weapon, soldier, status: 'loading', used: 0 };
      rigs.set(key, entry);
      load(entry);
    }
    entry.used = ++clock;
    trim(entry);
    return entry;
  }

  async function load(entry) {
    try {
      const fetched = await arms.fetchRig(entry.weapon, entry.soldier);
      if (rigs.get(entry.key) !== entry) return;
      if (!fetched) { entry.status = 'failed'; entry.failedAt = Date.now(); return; }
      warmups.rig = null;
      entry.name = entry.weapon;
      entry.rigFile = fetched.rigFile;
      Object.assign(entry, arms.mountRig(fetched.gltf, fetched.fp, entry.weapon, 0));
      entry.rig.visible = false;
      // Its baked muzzle flash, smoke and shell emitters are the page's gun
      // machinery's to show at a shot (hand-weapon.js); here they stay out of
      // sight (they drew as a standing white blob at the muzzle).
      entry.rig.traverse(o => {
        const kind = o.userData?.templateKind ?? '';
        if (o.userData?.effect || /Particle|Emitter|EffectBundle/i.test(kind)
            || /^(e|em)_|muzz|flash|smoke|shell/i.test(o.name || "")) o.visible = false;
      });
      entry.has = name => Object.hasOwn(entry.actions ?? {}, name);
      entry.status = 'warming';
      (warmups.rig ?? Promise.resolve()).catch(() => {}).then(() => {
        // mountRig also restores visibility when its asynchronous warmup ends.
        entry.rig.visible = false;
        if (entry.status === 'warming') entry.status = 'ready';
      });
    } catch (error) {
      entry.status = 'failed';
      entry.failedAt = Date.now();
      console.warn(`spectator: the ${entry.weapon} in first person is left out`, error);
    }
  }

  function trim(keep) {
    if (rigs.size <= KEEP_RIGS) return;
    const old = [...rigs.values()].filter(e => e !== keep).sort((a, b) => a.used - b.used);
    while (rigs.size > KEEP_RIGS && old.length) {
      const e = old.shift();
      if (e.rig) e.rig.parent?.remove(e.rig);
      rigs.delete(e.key);
    }
  }

  /** One clip by role on `entry`, faded in over the others. */
  function play(entry, role, { restart = false, once = false } = {}) {
    const name = stanceClip(role, 'stand', entry.has);
    const action = name && entry.actions?.[name];
    if (!action) return;
    if (entry.current === action && !restart) return;
    if (once) { action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; }
    action.reset().setEffectiveWeight(1).play();
    if (entry.current && entry.current !== action) entry.current.crossFadeTo(action, 0.12, false);
    entry.current = action;
    entry.role = role;
  }

  return {
    /** Each frame while a bot is watched from its eyes: `weapon` in its
     *  hands, its `soldier` template, `vis` its body (shots, reloading).
     *  False while its rig is not ready (the body shows meanwhile). */
    update(bot, weapon, soldier, vis, dt) {
      if (shown) shown.entry.rig.visible = false;
      shown = null;
      if (!weapon || !soldier) return false;
      const entry = rigFor(weapon, soldier);
      if (entry.status !== 'ready' || !entry.rig) return false;
      if (lastBot !== bot || lastEntry !== entry) {
        if (entry.muzzleFx) entry.muzzleFx.age = 1;
        lastEntry = entry;
        lastBot = bot;
        lastShots = vis?.shots ?? 0;
        entry.mixer?.stopAllAction();
        entry.current = entry.role = null;
        entry.phase = 0;
      }
      const speed = Math.min(7, vis?.lastSpeed || 0);
      const sighted = !!bot.aimDownSights && !vis?.reloading;
      const gait = sighted || speed < 0.35 ? 'idle' : speed > 3.5 ? 'run' : 'walk';
      const shots = vis?.shots ?? 0;
      if (vis?.reloading) {
        if (entry.role !== 'reload') play(entry, 'reload', { once: true });
      } else if (shots !== lastShots) {
        play(entry, 'fire', { restart: true, once: true });
      } else if (!entry.current || entry.role !== 'fire' || !entry.current.isRunning()) {
        play(entry, gait);
      }
      const fired = shots !== lastShots && isFirearm(weapon);
      lastShots = shots;
      entry.mixer?.update(dt);
      entry.rig.position.set(entry.viewHip?.x ?? 0, entry.viewHip?.y ?? 0, entry.viewHip?.z ?? 0);
      // Keep the baked gait and add a small distance-driven stride.
      entry.phase = ((entry.phase ?? 0) + speed * dt * 2.4) % (2 * Math.PI);
      const stride = sighted ? 0 : Math.min(1, speed / 5);
      entry.rig.position.x += Math.sin(entry.phase) * 0.005 * stride;
      entry.rig.position.y += Math.cos(entry.phase * 2) * 0.003 * stride;
      applyAds(entry, adsWanted(entry, sighted));
      applyMuzzleTune(entry);
      if (fired) muzzleFx.shot(entry, weaponKind(weapon), weapon, sighted);
      muzzleFx.frame(entry, dt, arms.vmCamera);
      entry.rig.visible = true;
      shown = { entry, bot };
      return true;
    },
    hide() {
      if (shown) muzzleFx.frame(null, 0, arms.vmCamera);
      lastBot = lastEntry = null;
      for (const e of rigs.values()) if (e.rig) e.rig.visible = false;
      shown = null;
    },
    get showing() { return !!shown; },
    /** The near pass over the frame just drawn (replay-viewmodel.js
     *  `render`): cleared depth, the weapon's own first-person lens. */
    render() {
      const entry = shown?.entry;
      const renderer = ctx.renderer?.();
      if (!entry?.rig?.visible || !renderer) return;
      const { vmScene, vmCamera, vmHemi, vmSun } = arms;
      const cam = ctx.camera();
      vmScene.fog = ctx.scene?.()?.fog ?? null;
      const { hemi, sun } = ctx.lights?.() ?? {};
      if (hemi) {
        vmHemi.color.copy(hemi.color); vmHemi.groundColor.copy(hemi.groundColor);
        vmHemi.intensity = hemi.intensity; vmHemi.position.copy(hemi.position);
      }
      if (sun) { vmSun.color.copy(sun.color); vmSun.intensity = sun.intensity; vmSun.position.copy(sun.position); }
      vmCamera.matrixWorld.copy(cam.matrixWorld);
      vmCamera.matrixWorldInverse.copy(cam.matrixWorld).invert();
      vmCamera.fov = entry.fov1p ? (entry.fov1p * 180) / Math.PI : FOOT_FOV;
      vmCamera.aspect = cam.aspect;
      vmCamera.near = 0.1;
      vmCamera.far = cam.far;
      vmCamera.updateProjectionMatrix();
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      try {
        renderer.clearDepth();
        renderer.render(vmScene, vmCamera);
      } finally { renderer.autoClear = autoClear; }
    },
  };
}
