// Local mod: aiming down the sights (features/modern-movement).
//
// The owner: "I also want to get aiming down the sight like BF2." And after
// the first try: "You gotta find the right alignment for each gun probably?
// most if not all are incorrect."
//
// Retail's right button already zooms every rifle, SMG and pistol: the world
// field of view narrows to the weapon's `zoomFov`, the arms' to its
// `soldierZoomFov`, and the rig eases to its authored zoom position
// (`hand-fire.js`). That position is not the sights on the screen's centre:
// the gun leans in and keeps the hip's angle and cant. Here, while a weapon
// without a scope is zoomed, the rig is turned and moved so that:
//
//   - the gun stands upright: its own up (the grip node's +y, which every
//     vanilla first-person gun is modelled along, barrel down -z) is the
//     screen's up, no cant;
//   - its sight line, the front post's tip to the rear sight, both on the
//     gun's centreline, runs straight down the view;
//   - the post's tip sits on the screen's centre (`ADS.tune` can move it per
//     gun).
//
// The sights are read off the gun's own meshes in the grip's frame (the
// flash and shell emitters, the trigger and the magazine left out): the
// front post is the highest point on the centreline in the front of the gun,
// the rear sight the point the line from the post back over the gun's top
// (stock left out) rests on, so nothing of the gun stands above the line the
// eye looks along. The crosshair goes, and the spread tightens
// (`ADS.spread`). Scoped rifles and binoculars keep retail's zoom, which
// hides the rig behind the scope. `?ads=0` takes it away.

import * as THREE from './vendor/three.module.js';
import { PIP, pipSights } from './pip-scope.js';
import { FOCUS } from './ads-focus.js';
import { muzzleEmitterOf, muzzlePointOf } from './viewmodel-muzzle.js';
import { TANK_GUNS } from './ballistics.js';

/**
 * Local mod (the owner, 2026-11-24; features/tank-sight, "Launcher sights"):
 * under `?tankguns=1` the bazooka and the Panzerschreck aim down their own
 * iron sights too, the owner having found the drawn frame beside the model's
 * own sight "not very realistic". Neither launcher's sight is its own mesh
 * (both are in the `...Complex` body), so the two points are named here, in
 * the grip's frame (barrel down -z, up +y), read off the first-person
 * models (`BritishSoldier__<weapon>.fp.glb`, every soldier's the same rig):
 *
 *   Bazooka (the owner's M1, `weapon-graft.js`): on the tube's left, the
 *     rear peep's hole (3.2 mm across the radius) at x -0.0578, y 0.1456,
 *     z 0.11, the front sight a frame at z -0.491 with bars at y 0.104,
 *     0.056 and 0.001. The line runs from the peep parallel to the bore, so
 *     the bars sit 3.96, 8.48 and 13.53 deg under it: the rocket's 95, 201
 *     and 315 m. The eye is 12 mm behind the peep (the hole then shows 14.9
 *     deg either way, the 300 m bar inside it) and the weapon is drawn in
 *     the world's own perspective while aimed (`trueSight`,
 *     `hand-weapon.js`), so the bars read true.
 *   Panzerschreck: on the tube's left, the rear sight an open frame at
 *     z -0.231 (window x -0.053..-0.017, y 0.023..0.071) and the front sight
 *     at the muzzle, z -0.613, a small frame whose bar between its two
 *     windows (x about -0.047, y 0.068) is the mark.
 *
 * The range marks over them are `launcher-sight.js`'s.
 */
export const LAUNCHER_ADS = {
  on: TANK_GUNS.on,
  sights: [
    [/^bazooka/i, { front: [-0.0578, 0.1456, -0.491], rear: [-0.0578, 0.1456, 0.11], eye: 0.012, trueSight: true }],
    // The Panzerschreck keeps retail's zoom for now (the owner, 2026-11-24:
    // "German bazooka isn't ready either, so don't do ADS, just do the
    // original zoom"). Its sight, read off the model, for when it is:
    //   front [-0.047, 0.068, -0.613], rear [-0.047, 0.068, -0.231].
    // (The bazooka's row above.)
    // The Panzerfaust (local mod, features/panzerfaust, `graft_panzerfaust.py`):
    // the real one was aimed through a hole in its flip-up leaf over the top
    // of the warhead's rim. The leaf stands at z -0.26 (y 0.071..0.179), the
    // warhead's top at (0, 0.085, -0.585); the line starts level from the rim
    // and each range step lifts it through one of the leaf's windows (`steps`).
    [/^panzerfaust/i, { front: [0, 0.085, -0.585], rear: [0, 0.085, -0.26], eye: 0.15, trueSight: true }],
  ],
};
/**
 * The range steps (the owner, 2026-11-24: "3 steps to adjust the distance
 * you're aiming ... 3 different ADS points"): each step its own sight line,
 * set by the owner with the tuner, so the bar for that range sits on the
 * screen's centre, and the rocket is laid that much high
 * (`launcher-sight.js`, `hand-aim.js` `HAND_AIM_LIFT`). Up and down arrow,
 * aimed. The first is where it starts.
 */
LAUNCHER_ADS.steps = [
  [/^bazooka/i, [
    { range: 15, tune: { notch: -0.03675, rearX: -0.00075, up: 0.037, right: -0.001, eye: 0.08 } },
    { range: 100, tune: { notch: -0.0435, rearX: -0.00075, up: 0.0385, right: -0.001, eye: 0.08 } },
    { range: 200, tune: { notch: -0.04975, rearX: -0.00075, up: 0.0385, right: -0.001, eye: 0.08 } },
  ]],
  // The Panzerfaust 60's leaf had holes for 30, 60 and 80 m (TM-E 30-451).
  // The owner's leaf (z -0.26) has three windows, each with a V tip at its
  // foot (y 0.071, 0.114, 0.149), which do not stand at those heights over
  // the warhead's rim (0.085, 0.325 m ahead): the lowest is under it. So
  // each step's line has the rocket's own lift for its range (45 m/s,
  // `ballistics.js`: 4.30, 8.86, 12.15 deg; `notch` = -0.325 tan) and runs
  // through a window: 30 m on the middle window's V tip (the rim 0.85 deg
  // under the centre), 60 m on the top window's V tip (2.3 deg under), 80 m
  // through the top window's middle with the rim on the centre. `up` moves
  // the line's point at the rim to the centre (0.085 - its height). `focus`
  // 0.35: the sharp/soft split (ads-focus.js) in front of the warhead, whose
  // back end is half way from the leaf to the rim; at the default 0.6 the
  // split cut through it and slid across it with the sway, a flicker.
  [/^panzerfaust/i, [
    { range: 30, tune: { notch: 0.01135, up: 0.0007, eye: 0.15, focus: 0.35 } },
    { range: 60, tune: { notch: -0.0317, up: 0.0006, eye: 0.16, focus: 0.35 } },
    { range: 80, tune: { notch: -0.0645, up: 0, eye: 0.15, focus: 0.35 } },
  ]],
];

/** `hw`'s range steps, or null. */
export function launcherSteps(hw) {
  if (!LAUNCHER_ADS.on) return null;
  return LAUNCHER_ADS.steps.find(([re]) => re.test(hw?.name ?? ''))?.[1] ?? null;
}

/** `hw`'s range step now, `{ range, tune, index, count }`, or null. */
export function launcherStep(hw) {
  const steps = launcherSteps(hw);
  if (!steps) return null;
  const index = Math.max(0, Math.min(steps.length - 1, hw.rangeStep ?? 0));
  return { ...steps[index], index, count: steps.length };
}

function launcherSights(name) {
  if (!LAUNCHER_ADS.on) return null;
  return LAUNCHER_ADS.sights.find(([re]) => re.test(name ?? ''))?.[1] ?? null;
}

export const ADS = {
  on: typeof location !== 'undefined' && new URLSearchParams(location.search).get('ads') !== '0',
  /** The spread's share while aiming (deviation.js's stored total times this). */
  spread: 0.55,
  /** The recoil's share while aiming (`adsTune` per gun). */
  recoil: 0.55,
  /** Share of the remaining way per frame, as the zoom position's ease. */
  ease: 0.25,
  /** How fast the correction follows the arms' animation (share per frame). */
  follow: 0.35,
  /** The front post is looked for in this front share of the gun's length. */
  frontBand: 0.6,
  /** Steepest sight line (deg) the front-most post may have to be the post. */
  maxSlope: 3,
  /** The post's own guard ears are this close behind it (m): not the rear. */
  earGap: 0.03,
  /** The rear sight is at least this share of the gun's length behind the post. */
  rearGap: 0.25,
  /** The rear sight no further back than this share from the muzzle (the stock is behind). */
  rearLimit: 0.72,
  /** Seconds a scope stays up after its shot before the bolt takes it down. */
  scopeHold: 0.5,
  /** `unZoomBetweenFireTime` for a scoped rifle whose script leaves it out:
   *  Battlefield Vietnam's M91 has the line commented out (`rem ...
   *  unZoomBetweenFireTime 2`), so it stayed scoped through the bolt; the
   *  value DICE wrote, as the No4Sniper's 3 (the owner, 2026-11-16: "go out
   *  of scope mode like the no4 sniper"). */
  unzoomFor: { m91: 2 },
  /** Bolt-action rifles that come off their iron sights for the bolt. */
  boltRifle: /^(k98|no4|kar98|mosin|m91iron|springfield|m1903|enfield|arisaka|type ?99rifle)$/i,
  /** A rig that carries the owner's `ADS_Anchor` (graft_ads_glb.py): the
   *  sight line is the anchor's facing, the rear-sight point this far ahead
   *  of it (m), and the gun's built-in `eye` the same, so the eye starts at
   *  the anchor and the tuner moves it from there. */
  anchorReach: 0.2,
  /** How far the rear sight is from the eye (m, in the near pass's frame).
   *  That pass draws through a narrow field (the arms' 27 degrees times the
   *  weapon's `soldierZoomFov`, 16-24 degrees aimed), so 0.32 m here looks
   *  like a hand's breadth would through a 70-degree view. */
  eye: 0.32,
  /** Weapons that keep retail's zoom: the launchers, whose sights stand off
   *  the side of the tube (the tube's own line puts it across the eye). */
  skip: /bazooka|panzers?c?hreck|panzerfaust|piat/i,
  /** A gun shorter than this (m) is a pistol, its rear sight at the back. */
  pistolLength: 0.4,
  /** Nearest the rear sight is to the post (m). */
  rearMin: 0.08,
  /** How far off the centreline a sight point may be (m). */
  centreline: 0.012,
  /** Half the width of a front post's blade (m). */
  postWidth: 0.003,
  /** The rear sight's notch (m): the line runs this far under the rear
   *  sight's top. 0: the post's tip level with the rear sight's shoulders,
   *  the owner's "get the two sights line up vertically perfectly" (the
   *  -2.5 mm before it left the post standing over the rear sight, the
   *  +2.5 mm before that hid it). */
  notch: 0,
  /**
   * Per arms rig (`hw.rigFile`, e.g. `GermanSoldier__Sg44`, or the weapon's
   * name): `{ up, right }` move the post's tip on the screen (m at the post,
   * + up / + right), `pitch` tips the sight line (radians, + muzzle up),
   * `back` pushes the gun away from the eye (m), `eye` replaces `ADS.eye`,
   * `notch` replaces `ADS.notch` (+ is the rear sight seen higher), `rearX`
   * moves the line's point at the rear sight across (m; + is the rear sight
   * seen further left), `post` is the post tip's height in the
   * grip's frame where a hood stands over it, `centreRear` runs the line
   * through the middle of the rear sight across, not along the post's own
   * line.
   */
  tune: {
    // The Soviet engineer's unscoped M91 (features/m91-sniper): its sight
    // line is the owner's `ADS_Anchor`, so no notch below it. The eye 0.36 m
    // behind the rear-sight point, 16 cm behind the anchor: the owner's
    // `?adstune=1` reading, 2026-11-16.
    M91Iron: { notch: 0, eye: 0.36 },
    // Hooded front sights: the ring's top is the highest point at the front,
    // and the post inside it stands lower (grip-frame y, read off the mesh):
    // MP40 0.046; K98 hood 0.0751, post a 2.8 mm blade to 0.0653; StG 44
    // ring 0.1278, post a 1.4 mm blade to 0.1228. `centreRear` where the rear
    // sight's notch is not centred on the post.
    //
    // Every row is the owner's own, set with the tuner (`?adstune=1`) on
    // 2026-11-08; flash/sight updates merged from the owner on 2026-11-16.
    Mp40: { post: 0.046, notch: 0.0077, up: -0.0075, eye: 0.37, flash: [0, -0.01, -0.01] },
    K98: { post: 0.0653, notch: 0.00055, up: -0.0005, eye: 0.39 },
    Sg44: { post: 0.1228, centreRear: true, notch: 0.0005, eye: 0.38, flash: [0, 0.01, 0.545] },
    // The pistols further out (the owner: "slightly adjusted pistols as they
    // were too close").
    WalterP38: { centreRear: true, notch: 0.00125, rearX: -0.00155, up: -0.0005, right: -0.0018, eye: 0.8, flash: [0, 0, -0.015] },
    Colt: { eye: 0.94, flash: [0, 0.01, -0.015] },
    // The owner's numbers for Battlefield Vietnam's TT33, the Soviet
    // classes' Tokarev TT-33 (kit-swaps.js, 2026-11-17).
    TT33: { notch: 0.0005, eye: 0.7, flash: [0, 0.015, -0.065] },
    // The owner's, set with the tuner on 2026-11-18 for the reworked MP18
    // (features/ads-model-edits).
    Mp18: { centreRear: true, notch: 0.001, rearX: -0.00035, up: -0.0005, right: 0, eye: 0.75, flash: [0.015, -0.01, -0.035] },
    DP: { notch: 0.00025, eye: 0.49, flash: [0, -0.005, 0.62] },
    // The owner's, set with the tuner on 2026-11-13.
    No4: { notch: 0.00045, rearX: 0.0001, up: 0, right: 0, eye: 0.18 },
    // The owner's, set with the tuner on 2026-11-18 for the reworked BAR and
    // its raised ladder sight (bar-1918-ads-3, features/ads-model-edits).
    Bar1918: { notch: -0.00475, rearX: -0.00075, up: -0.0005, right: -0.003, eye: 0.31, flash: [0.005, 0, 0.52] },
    // The owner's, set with the tuner on 2026-11-23 for the patch 1.6 Johnson
    // and its reworked two-aperture sight (features/patch-1-6-content).
    JohnsonLMG: { notch: -0.0115, rearX: 0, up: 0.0065, right: -0.0025, eye: 0.31 },
    Thompson: { notch: 0.014, eye: 0.54, flash: [0.005, -0.005, -0.015] },
    // The M2's stream starts here in first person (flame-stream.js reads the
    // 1P emitter under this bundle): the owner's tuner reading, 2026-12-09.
    M2Flamethrower: { flash: [0.01, -0.01, 0.435] },
    M1Garand: { notch: 0.01575, up: -0.0095, eye: 0.36, rearX: 0.00025, right: 0, flash: [-0.01, 0, 0.02] },
    // The owner's, set with the tuner on 2026-12-04 for the owner's M1 Carbine
    // (`graft_m1carbine.py`, features/m1-carbine).
    M1Carbine: { notch: 0.00125, up: 0.0005, right: 0, eye: 0.18, flash: [0, 0, 0.6] },
    // The owner's, set with the tuner on 2026-12-08 for the M3 Grease Gun
    // (`graft_m3greasegun.py`, features/m3-grease-gun).
    M3GreaseGun: { notch: 0.009, eye: 0.36, flash: [0.01, -0.01, 0.01] },
    // The owner's, set with the tuner on 2026-12-08 for the PPSh-41 rebuilt
    // from the Sketchfab model (features/ppsh41, "The new model").
    PPSh41: { notch: -0.00525, up: 0.0085, eye: 0.43, flash: [0.015, -0.015, -0.025] },
    // `focus`: how far along from the rear sight to the detected post the sharp
    // part starts (default 0.6). The finder takes this gun's muzzle (z -0.626)
    // for the post; the real post stands at z -0.39, which 0.6 left blurred.
    Type99: { notch: 0.0815, rearX: -0.01025, up: -0.0115, right: 0.0105, eye: 1.12, focus: 0.43, flash: [0, 0, 0.66] },
    Type5: { notch: 0.00125, rearX: -0.00025, up: -0.0005, eye: 0.31 },
    // The expansion packs' own guns, the owner's, set with the tuner on
    // 2026-11-12 (features/expansion-pack-installers). The owner updated
    // flash placements and the Gewehr42 eye distance on 2026-11-16.
    Breda: { notch: 0.03925, rearX: 0.00075, up: 0, eye: 0.3 },
    Stengun: { notch: 0.00475, rearX: 0.00025, up: 0, right: 0, eye: 0.39 },
    BrenLMG: { notch: 0.04575, rearX: -0.004, up: 0.0015, right: 0.0075, eye: 0.66, flash: [0.01, -0.015, 0.04] },
    Gewehr42: { notch: 0, rearX: -0.00025, up: 0, right: 0, eye: 0.29, flash: [-0.005, -0.02, 0.59] },
    Gewehr43_zf4: { flash: [-0.005, -0.005, 0.615] },
    Shotgun: { notch: -0.00375, up: -0.0005, eye: 0.34 },
    K98RifleGrenade: { notch: -0.01475, up: -0.0155, eye: 0.76 },
  },
};

const _inv = new THREE.Matrix4();
const _rel = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _f = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _qa = new THREE.Quaternion();
const _qg = new THREE.Quaternion();
const _qr = new THREE.Quaternion();
const _q = new THREE.Quaternion();
const _qk = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _post = new THREE.Vector3();
const _scl = new THREE.Vector3();

/** Whether `hw` aims down its sights while `zoomed`. */
/** Local mod: how a gun behaves down its sights, by name: its share of the
 *  hip's spread and recoil, of its fire clip's view shake (`shake`) and of the
 *  movement that clip gives the gun in the hands (`kick`). The StG 44 kicks up
 *  without coming back (no `goBack`), at 0.3 a round nine times a second, and
 *  its fire state shakes the view five times the MP40's (0.25 degrees against
 *  0.05, and 5 cm in and out against 1 cm): fine from the hip, a fire hose
 *  through the sights (the owner). The MP40 only calms a little. */
/** Local mod: the share of recoil and of spread left by stance, hip or aimed,
 *  every gun, on top of the weapon's own `deviation.mod` (which leaves minDev
 *  alone, and pistols have none). The owner: "encourage the player to lay down
 *  or crouch to shoot". */
export const STANCE_STEADY = { crouch: 0.8, prone: 0.6 };
/** Local mod: a gun's own stance shares over `STANCE_STEADY`. The carried MG
 *  42 is hardly steadier crouched and far steadier lying on its bipod (the
 *  owner, 2026-11-26: "less shaking when you are prone of course. but
 *  standing up and crouch should be very unstable, even when ADS"). */
export const STANCE_STEADY_BY_GUN = [[/mg42lmg/i, { crouch: 0.92, prone: 0.3 }]];
/** The share of recoil and spread `hw`'s gun keeps in `stance`. */
export function stanceSteady(hw, stance) {
  for (const [re, steady] of STANCE_STEADY_BY_GUN) if (re.test(hw?.name ?? '')) return steady[stance] ?? 1;
  return STANCE_STEADY[stance] ?? 1;
}
/** Local mod: standing and firing from the hip is the least steady way to
 *  shoot, and on the move the worst of it (the owner: standing still "helps a
 *  bit, but not much"). `still` is the share of the gun's moving spread
 *  (`setSpeedDev`'s cap) a man standing still keeps; `spread` scales the lot;
 *  `recoil` and `recoilMoving` are the recoil's share still and at a full
 *  moving spread. Only guns that declare a moving spread. */
export const HIP_STAND = { still: 0.4, spread: 1.2, recoil: 1.25, recoilMoving: 1.5 };

/** Firing from the hip, standing: not aimed, not scoped, a gun with a moving spread. */
function hipStanding(hw, stance) {
  return stance === 'stand' && !hw.ads && !hw.zoomed && hw.model?.data?.speed?.[0] > 0;
}
/** How far `hw`'s moving spread is filled, 0 standing still to 1 at its cap. */
function movingShare(hw) {
  const cap = hw.model.data.speed[0] * hw.model.devMod('stand');
  return cap > 0 ? Math.min(1, hw.model.speed / cap) : 0;
}

/** The half-angle (degrees) a round from `hw` may wander, this soldier's
 *  stance and aim counted. The crosshair and the rounds both read it. */
export function spreadOf(hw, stance) {
  let spread = hw.model.stored();
  if (hw.ads) spread *= adsTune(hw.name).spread;
  else if (hipStanding(hw, stance)) {
    const cap = hw.model.data.speed[0] * hw.model.devMod('stand');
    spread = (spread + Math.max(0, HIP_STAND.still * cap - hw.model.speed)) * HIP_STAND.spread;
  }
  // Local mod (move-spread.js): wider on a sprint and in the air, eased in hand-fire.js.
  return spread * stanceSteady(hw, stance) * (1 + (hw.moveSpread ?? 0));
}

/** The share of a shot's recoil `hw` passes on, by stance and aim. */
export function recoilShare(hw, stance) {
  let share = hw.ads ? adsTune(hw.name).recoil : 1;
  if (hipStanding(hw, stance)) {
    share *= HIP_STAND.recoil + (HIP_STAND.recoilMoving - HIP_STAND.recoil) * movingShare(hw);
  }
  return share * stanceSteady(hw, stance);
}

const ADS_DEFAULT = { spread: ADS.spread, recoil: ADS.recoil, shake: 1, kick: 1 };
const ADS_GUNS = [
  [/sg44|stg44|mp44/i, { ...ADS_DEFAULT, spread: 0.35, recoil: 0.3, shake: 0.2, kick: 0.35 }],
  [/mp40/i, { ...ADS_DEFAULT, shake: 0.65, kick: 0.7 }],
  // The carried MG 42 (features/mg42-lmg): down its sights it is hardly
  // calmer, a wild horse aimed or not (the owner).
  [/mg42lmg/i, { ...ADS_DEFAULT, spread: 0.6, recoil: 0.85, shake: 0.85, kick: 0.9 }],
];
export function adsTune(name) {
  for (const [re, tune] of ADS_GUNS) if (re.test(name ?? '')) return tune;
  return ADS_DEFAULT;
}

export function adsWanted(hw, zoomed) {
  return ADS.on && zoomed && hw?.data?.zoom?.fov > 0 && !hw.data.zoom.scope && !!hw.weaponNode
    && (!ADS.skip.test(hw.name ?? '') || !!launcherSights(hw.name));
}

/** The gun's own meshes under the weapon node: its body, in however many
 *  parts the export split it, without the flash and shell emitters, the
 *  trigger and the magazine. */
function gunMeshes(weaponNode) {
  const out = [];
  weaponNode.traverse(obj => {
    if (!obj.isMesh || obj.isSkinnedMesh || !obj.geometry?.attributes?.position) return;
    if (/^e_|^em_|shell|muzz|flash|glow|trigger|maga|mag$|mag_|clip|load|drum|belt|round|bullet/i.test(obj.name)) return;
    out.push(obj);
  });
  return out;
}

/**
 * The gun's sights in the grip's frame: `{ front, rear }` (Vector3s), or
 * null. Fixed geometry, measured once per rig.
 */
function sightsOf(hw) {
  // Local mod (pip-scope.js): the PiP scope's eye anchor, while it is up.
  const pip = pipSights(hw);
  if (pip) return pip;
  const cached = hw.rig.userData.adsSights;
  if (cached !== undefined) return cached;
  const grip = hw.weaponNode;
  // A launcher's named sight (`LAUNCHER_ADS`).
  const named = launcherSights(hw.name);
  if (named) {
    const front = new THREE.Vector3(...named.front), rear = new THREE.Vector3(...named.rear);
    hw.rig.userData.adsSights = { front, rear, rearMiddle: rear.x, launcher: true,
      eye: named.eye ?? null, trueSight: !!named.trueSight };
    return hw.rig.userData.adsSights;
  }
  // The owner's eye reference, grafted into the rig (graft_ads_glb.py): the
  // sight line along its facing, not measured off the mesh. Not a PiP
  // rifle's, which pip-scope.js answers for above.
  const anchor = !hw.rig.userData.pip ? hw.rig.getObjectByName('ADS_Anchor') : null;
  if (anchor && grip) {
    grip.updateMatrixWorld(true);
    anchor.updateMatrixWorld(true);
    _rel.copy(_inv.copy(grip.matrixWorld).invert()).multiply(anchor.matrixWorld);
    const eye = new THREE.Vector3().setFromMatrixPosition(_rel);
    const fwd = new THREE.Vector3(0, 0, -1).transformDirection(_rel);
    const rear = eye.clone().addScaledVector(fwd, ADS.anchorReach);
    const front = eye.clone().addScaledVector(fwd, 0.7);
    hw.rig.userData.adsSights = { front, rear, rearMiddle: rear.x, anchored: true };
    return hw.rig.userData.adsSights;
  }
  const meshes = gunMeshes(grip);
  let sights = null;
  if (meshes.length) {
    grip.updateMatrixWorld(true);
    _inv.copy(grip.matrixWorld).invert();
    const pts = [];
    let zMin = Infinity, zMax = -Infinity;
    for (const mesh of meshes) {
      _rel.copy(_inv).multiply(mesh.matrixWorld);
      const pos = mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        _v.fromBufferAttribute(pos, i).applyMatrix4(_rel);
        pts.push([_v.x, _v.y, _v.z]);
        if (_v.z < zMin) zMin = _v.z;
        if (_v.z > zMax) zMax = _v.z;
      }
    }
    const len = zMax - zMin;
    // The centreline: where the barrel's front is, across.
    let cx = 0, n = 0;
    for (const p of pts) if (p[2] - zMin < 0.05 * len) { cx += p[0]; n++; }
    cx = n ? cx / n : 0;
    // The sight line: a post on the centreline and the line from it back
    // over everything behind it (ahead of the stock), the rear sight being
    // where that line rests. Every high point on the centreline in the front
    // of the gun is a candidate post, and the one whose line is flattest is
    // the gun's: a real sight line runs near level with the bore. The muzzle
    // alone was wrong for the DP (its post stands 0.25 m back, inside guard
    // ears, behind a flash hider) and the MP18 (a lower edge at the muzzle
    // tipped the line 6 degrees up the barrel jacket).
    //   - The post: the centreline within `postWidth` (a blade; the ears
    //     either side stand higher), else `centreline` for a wider one.
    //   - What the line clears: the centreline within `centreline`, the
    //     rear sight's shoulders included, and nothing within `earGap` of
    //     the post (its own ears).
    const rearEnd = zMin + (len < ADS.pistolLength ? 1.01 : ADS.rearLimit) * len;
    const gap = Math.max(ADS.rearMin, ADS.rearGap * len);
    const wide = pts.filter(p => Math.abs(p[0] - cx) <= ADS.centreline && p[2] <= rearEnd);
    let front = null, rear = null, flattest = Infinity;
    for (const width of [ADS.postWidth, ADS.centreline]) {
      // The highest centreline point in each 1 cm slice of the front: the
      // candidate posts.
      const slices = new Map();
      for (const p of pts) {
        if (p[2] - zMin > ADS.frontBand * len || Math.abs(p[0] - cx) > width) continue;
        const k = Math.floor((p[2] - zMin) / 0.01);
        if (!slices.has(k) || p[1] > slices.get(k)[1]) slices.set(k, p);
      }
      // Front to back: the post is the front-most one whose line is near
      // level (`maxSlope`); the flattest of all only if none is. The flattest
      // alone took a point halfway down the MP40, whose real line runs a
      // degree or two down to its rear sight, with the real post standing
      // over it.
      let firstOk = null;
      for (const f of [...slices.values()].sort((a, b) => a[2] - b[2])) {
        let best = -Infinity, at = null;
        for (const p of wide) {
          const back = p[2] - f[2];
          if (back < ADS.earGap) continue;
          const slope = (p[1] - f[1]) / back;
          if (slope > best) { best = slope; at = p; }
        }
        if (!at || at[2] - f[2] < gap) continue;
        // Nothing ahead of the post on its own line stands above it (a point
        // behind the real post is not the post), and nothing of its own sight
        // around it on the centreline stands higher (the DP's sight base, a
        // centimetre ahead of its post, is not the post).
        let blocked = false;
        for (const p of pts) {
          if (Math.abs(p[0] - cx) > width) continue;
          if (Math.abs(p[2] - f[2]) < ADS.earGap) {
            if (p[1] > f[1] + 0.001) { blocked = true; break; }
            continue;
          }
          if (p[2] >= f[2]) continue;
          if (p[1] > f[1] + best * (p[2] - f[2]) + 0.002) { blocked = true; break; }
        }
        if (blocked) continue;
        if (!firstOk && Math.abs(best) <= Math.tan(ADS.maxSlope * Math.PI / 180)) firstOk = [f, at];
        if (Math.abs(best) < flattest) { flattest = Math.abs(best); front = f; rear = at; }
      }
      if (firstOk) [front, rear] = firstOk;
      if (front) break;
    }
    // A hooded front sight (`tune.post`): the post is the blade under the
    // ring at that height, across as well as up. The ring's own middle stood
    // 2.9 mm off the StG 44's blade.
    const tune = tuneOf(hw);
    if (front && tune.post != null) {
      let bx = 0, bz = 0, bn = 0;
      for (const p of pts) {
        if (Math.abs(p[1] - tune.post) > 0.0015 || Math.abs(p[2] - front[2]) > 0.025) continue;
        if (Math.abs(p[0] - cx) > 0.004) continue;
        bx += p[0]; bz += p[2]; bn++;
      }
      if (bn) front = [bx / bn, tune.post, bz / bn];
    }
    if (front && rear && len > 0.1) {
      // Across, the line runs through the post's own middle, not the bore's:
      // the DP's post stands a few mm off its barrel (the owner: "slightly
      // off centre").
      let px = 0, pn = 0;
      for (const p of pts) {
        if (Math.abs(p[1] - front[1]) > 0.004 || Math.abs(p[2] - front[2]) > 0.01) continue;
        // The blade only: its guard ears stand 5 mm and more to the sides.
        if (Math.abs(p[0] - front[0]) > ADS.postWidth) continue;
        px += p[0]; pn++;
      }
      px = tune.post != null ? front[0] : pn ? px / pn : cx;
      // The rear sight's middle across: halfway between the outermost points
      // of its top (its shoulders), for a gun whose notch is not centred on
      // its post (`tune.centreRear`).
      let lo = Infinity, hi = -Infinity;
      for (const p of pts) {
        if (Math.abs(p[2] - rear[2]) > 0.015 || p[1] < rear[1] - 0.006) continue;
        if (Math.abs(p[0] - cx) > 0.02) continue;
        if (p[0] < lo) lo = p[0];
        if (p[0] > hi) hi = p[0];
      }
      sights = {
        front: new THREE.Vector3(px, front[1], front[2]),
        rear: new THREE.Vector3(px, rear[1], rear[2]),
        rearMiddle: Number.isFinite(lo) ? (lo + hi) / 2 : px,
      };
    }
  }
  hw.rig.userData.adsSights = sights;
  return sights;
}

/** Local mod (scope-feel.js): a sniper rifle raised to the eye like an
 *  iron-sighted one. Its sight line is its scope's own axis: the middle of
 *  the mesh named for the scope (`No4Scope`, `K98Scope`), front to back, in
 *  the grip's frame, so `applyAds` lays the tube along the view with its
 *  eyepiece `ADS.eye` from the eye. A rifle whose scope is modelled into its
 *  body (the Gewehr43_zf4) keeps the iron-sight finder's line. Kept where
 *  `sightsOf` keeps its own (`rig.userData.adsSights`). */
export function seedScopeSights(hw) {
  const ud = hw?.rig?.userData;
  if (!ud || ud.adsSights !== undefined || !hw.weaponNode) return;
  let scope = null;
  hw.rig.traverse(o => { if (!scope && o.isMesh && !o.isSkinnedMesh && /scope/i.test(o.name || '')) scope = o; });
  if (!scope?.geometry?.attributes?.position) return;
  const grip = hw.weaponNode;
  grip.updateMatrixWorld(true);
  scope.updateMatrixWorld(true);
  _inv.copy(grip.matrixWorld).invert();
  _rel.copy(_inv).multiply(scope.matrixWorld);
  const pos = scope.geometry.attributes.position;
  const lo = new THREE.Vector3(Infinity, Infinity, Infinity), hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i).applyMatrix4(_rel);
    lo.min(_v); hi.max(_v);
  }
  if (!(hi.z > lo.z)) return;
  const cx = (lo.x + hi.x) / 2, cy = (lo.y + hi.y) / 2;
  ud.adsSights = { front: new THREE.Vector3(cx, cy, lo.z), rear: new THREE.Vector3(cx, cy, hi.z), rearMiddle: cx };
}

/** The tuning row for `hw`, or an empty one. */
function tuneOf(hw) {
  // A launcher's range step is its whole row.
  // The tuner's row for the step (`<weapon>@<range>`, this browser's) over it.
  const step = launcherStep(hw);
  if (step) return { ...step.tune, ...(ADS.tune[`${hw.name}@${step.range}`] ?? {}) };
  return ADS.tune[hw.rigFile] ?? ADS.tune[hw.name] ?? {};
}

/**
 * After the rig is placed at `hw.pos` for the frame (`hand-fire.js`): turn and
 * move it so the sights line up, by the eased share `hw.adsShare`. `want` is
 * whether this frame aims down the sights.
 */
export function applyAds(hw, want) {
  // Not aiming and not easing out of it: the rig is retail's, untouched.
  if (!want && !hw.adsShare) return;
  if (!hw.rig?.quaternion || !hw.weaponNode) return;
  const target = want ? 1 : 0;
  hw.adsShare = (hw.adsShare ?? 0) + (target - (hw.adsShare ?? 0)) * ADS.ease;
  if (hw.adsShare < 0.002) {
    hw.adsShare = 0; hw.rig.quaternion.identity(); hw.adsFix = null; hw.adsFocus = null;
    hw.rig.updateMatrixWorld(true);
    return;
  }
  const sights = sightsOf(hw);
  if (!sights) return;
  if (TUNER.on) tunerSee(hw, want);
  // The PiP scope's anchor is the eye itself: none of the iron sights' tune.
  const tune = sights.eyeAnchor ? {} : tuneOf(hw);
  const front = sights.front;
  // The grip in the rig's frame, with the rig unturned (no feedback from
  // last frame's correction): its rotation and where the post is.
  hw.rig.quaternion.identity();
  hw.rig.updateMatrixWorld(true);
  _m.copy(_inv.copy(hw.rig.matrixWorld).invert()).multiply(hw.weaponNode.matrixWorld);
  _m.decompose(_pos, _qg, _scl);
  // The aim frame in the grip's own space: back along the sight line (+z,
  // as the camera's), up the grip's +y made square to it.
  _z.subVectors(sights.rear, front);
  if (tune.centreRear) _z.x = sights.rearMiddle - front.x;
  // The line's point at the rear sight, moved across (`rearX`, m): the rear
  // sight is seen that far the other way.
  _z.x += tune.rearX ?? 0;
  _z.y -= tune.notch ?? ADS.notch;
  _z.normalize();
  if (tune.pitch) _z.applyAxisAngle(_x.set(1, 0, 0), -tune.pitch);
  _y.set(0, 1, 0).addScaledVector(_z, -_z.y).normalize();
  _x.crossVectors(_y, _z).normalize();
  _rel.makeBasis(_x, _y, _z);
  _qa.setFromRotationMatrix(_rel);
  // The rig's turn that brings that frame onto the camera's.
  _qr.copy(_qg).multiply(_qa).invert();
  // Where the post then is, and the rig's place that puts it on the centre.
  _f.copy(front).applyMatrix4(_m).applyQuaternion(_qr);
  const fx = -_f.x + (tune.right ?? 0), fy = -_f.y + (tune.up ?? 0);
  const fix = hw.adsFix ?? (hw.adsFix = { q: _qr.clone(), x: fx, y: fy });
  fix.q.slerp(_qr, ADS.follow);
  fix.x += (fx - fix.x) * ADS.follow;
  fix.y += (fy - fix.y) * ADS.follow;
  // Closer: the rear sight at `ADS.eye` from the eye (the owner: "the guns
  // have to come closer to the camera ... it's a bit hard to aim atm as the
  // sights are so small").
  _v.copy(sights.rear).applyMatrix4(_m).applyQuaternion(_qr);
  // The PiP scope's anchor: the eye there (`PIP.eyeBack` behind it), its own
  // eye relief to the lens.
  const fz = sights.eyeAnchor ? -(sights.eyeBack ?? PIP.eyeBack) - _v.z
    : -Math.max(sights.launcher ? 0.01 : 0.12, tune.eye ?? sights.eye ?? ADS.eye) - _v.z + (tune.back ?? 0);
  if (fix.z === undefined) fix.z = fz;
  fix.z += (fz - fix.z) * ADS.follow;
  const s = hw.adsShare;
  // `fix` trails the clip by `ADS.follow`, and that lag is the gun's movement
  // on the screen. `kick` is the share of it left: the rest of the way to this
  // frame's exact correction is taken at once.
  const hold = 1 - adsTune(hw.name).kick;
  const qFix = _qk.copy(fix.q).slerp(_qr, hold);
  const xFix = fix.x + (fx - fix.x) * hold;
  const yFix = fix.y + (fy - fix.y) * hold;
  const zFix = fix.z + (fz - fix.z) * hold;
  hw.rig.quaternion.copy(_q.identity().slerp(qFix, s));
  hw.rig.position.x += (xFix - hw.rig.position.x) * s;
  hw.rig.position.y += (yFix - hw.rig.position.y) * s;
  hw.rig.position.z += (zFix - hw.rig.position.z) * s;
  // The eye's focus (ads-focus.js): sharp from 60 % (`tune.focus`) of the way from the rear
  // sight to the post, the rear sight and the hands nearer than that soft;
  // the world's edges soft too (post-fx.js `adsEdge`).
  const rearZ = hw.rig.position.z + _v.z, frontZ = hw.rig.position.z + _f.z;
  hw.adsFocus = {
    split: -(rearZ + (frontZ - rearZ) * (tune.focus ?? 0.6)),
    share: s,
    edge: FOCUS.on ? s * FOCUS.edge : 0,
  };
  // The muzzle's flash, casing and sparks read the gun's matrices before the
  // next render: they must see it where it is drawn, not where it was measured.
  hw.rig.updateMatrixWorld(true);
}

/** The shared flash/spark offset: [right, up, back] in the gun's frame. */
export function muzzleTuneOf(hw) {
  const t = hw ? tuneOf(hw) : {};
  return { flash: Array.isArray(t.flash) ? t.flash : null };
}

/** The rig's muzzle bundles (`e_Muzz*`: the flash, its glow and the 1P
 *  emitter the sparks start from), with their authored places. */
function muzzleBundles(hw) {
  if (hw.muzzleBundles) return hw.muzzleBundles;
  const out = [];
  hw.rig.traverse(o => { if (/^e_Muzz/i.test(o.name)) out.push({ node: o, base: o.position.clone() }); });
  hw.muzzleBundles = out;
  return out;
}

const _muzzleOff = new THREE.Vector3();
/**
 * Every frame, after the rig is posed (`hand-fire.js`): the muzzle bundles
 * at their authored place plus this gun's `flash` offset, which carries the
 * flash and sparks together. Under `?adstune=1` also the panel, and a red
 * dot at their shared initial particle position (including effect offset).
 */
export function applyMuzzleTune(hw) {
  if (!hw?.rig) return;
  const { flash } = muzzleTuneOf(hw);
  for (const b of muzzleBundles(hw)) {
    b.node.position.copy(b.base);
    if (flash) b.node.position.add(_muzzleOff.set(flash[0], flash[1], flash[2]));
  }
  if (!TUNER.on) return;
  tunerSee(hw, !!hw.ads);
  tunerMarker(hw);
}

/** The shared flash/spark source, visible even between shots in both modes. */
function tunerMarker(hw) {
  const emitter = muzzleEmitterOf(hw);
  const show = !!emitter && TUNER.target !== 'sights';
  if (!TUNER.marker) {
    TUNER.marker = new THREE.Mesh(new THREE.SphereGeometry(0.006, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xff2a2a, depthTest: false, depthWrite: false }));
    TUNER.marker.name = 'muzzle_tuner_origin';
    TUNER.marker.material.toneMapped = false;
    TUNER.marker.renderOrder = 999;
  }
  const m = TUNER.marker;
  const holder = hw.weaponNode ?? hw.rig;
  if (!show || !holder) { m.removeFromParent(); return; }
  // On the weapon node, not under the bundle: the flash code hides the
  // bundle between shots. Both effects and the marker read the same origin.
  if (m.parent !== holder) holder.add(m);
  // The near pass draws one layer (`arms-rig.js` VIEWMODEL_LAYER), the rig's.
  m.layers.mask = emitter.layers.mask;
  muzzlePointOf(hw, _muzzleOff);
  holder.updateWorldMatrix(true, false);
  m.position.copy(holder.worldToLocal(_muzzleOff));
  m.scale.setScalar(1 / Math.max(1e-6, holder.getWorldScale(_markerOff).x));
}
const _markerOff = new THREE.Vector3();

/** The tuner's G: fire for ever, on a magazine that never empties. */
export function tunerAutoFire() {
  return TUNER.on && TUNER.autoFire;
}

const _viewAt = new THREE.Vector3();
const _viewMuzzle = new THREE.Vector3();
const _viewQ = new THREE.Quaternion();
const _viewRight = new THREE.Vector3();
const _viewUp = new THREE.Vector3();
const _viewFwd = new THREE.Vector3();
// A camera, so `lookAt` turns its -Z (not an object's +Z) on the gun.
const _viewRig = new THREE.Camera();
/**
 * The tuner's V: the near pass's camera put beside the gun (`side`, from
 * the player's right) or over it (`top`), looking at the middle of the gun
 * and its true flash origin, with the player's own axes. False (the camera left as it
 * is) from the player's eye.
 */
export function tunerViewCamera(hw, vmCamera, eye) {
  if (!TUNER.on || TUNER.view === 'player' || !hw?.weaponNode) return false;
  hw.weaponNode.getWorldPosition(_viewAt);
  _viewMuzzle.copy(_viewAt);
  if (muzzlePointOf(hw, _viewMuzzle)) _viewAt.lerp(_viewMuzzle, 0.5);
  else {
    const bundle = muzzleBundles(hw)[0]?.node;
    if (bundle) { bundle.getWorldPosition(_viewMuzzle); _viewAt.lerp(_viewMuzzle, 0.5); }
  }
  eye.getWorldQuaternion(_viewQ);
  _viewRight.set(1, 0, 0).applyQuaternion(_viewQ);
  _viewUp.set(0, 1, 0).applyQuaternion(_viewQ);
  _viewFwd.set(0, 0, -1).applyQuaternion(_viewQ);
  // Keep both the weapon and shared origin in frame, including the narrower
  // vertical extent of the top view and portrait windows.
  const d = Math.max(1.1, _viewAt.distanceTo(_viewMuzzle) * 1.2
    / (Math.tan(35 * Math.PI / 360) * Math.min(1, vmCamera.aspect)));
  if (TUNER.view === 'side') {
    _viewRig.position.copy(_viewAt).addScaledVector(_viewRight, d);
    _viewRig.up.copy(_viewUp);
  } else {
    _viewRig.position.copy(_viewAt).addScaledVector(_viewUp, d);
    _viewRig.up.copy(_viewFwd);
  }
  _viewRig.lookAt(_viewAt);
  _viewRig.updateMatrixWorld(true);
  vmCamera.matrixWorld.copy(_viewRig.matrixWorld);
  vmCamera.matrixWorldInverse.copy(vmCamera.matrixWorld).invert();
  return true;
}

/** For the checks: the sights `applyAds` uses for `hw`, in the grip's frame. */
export function adsSightsOf(hw) {
  return hw?.rig && hw.weaponNode ? sightsOf(hw) : null;
}

// --- The tuner (`?adstune=1`) -------------------------------------------------
//
// The owner: "maybe make a debugging tool so I can do micro adjustments to the
// position of whatever and tell you or screenshot the correct numbers".
//
// While a gun is aimed down its sights: a red dot on the screen's exact centre
// and a panel with that gun's numbers. The keys, swallowed before the game
// sees them:
//   arrows          the rear sight up / down / left / right against the post
//   Shift + arrows  the whole gun up / down / left / right
//   + / -           the gun closer / farther
//   Alt             a fifth of the step
//   0               this gun back to the built-in numbers
//   P               copy this gun's numbers
//   L               copy every gun's numbers, as one block to paste back
// What is set is kept in this browser (`localStorage`, every page, flag or
// not) over the built-in `ADS.tune`, until 0 puts a gun back.

const TUNER = {
  on: typeof location !== 'undefined' && new URLSearchParams(location.search).get('adstune') === '1',
  store: 'adsTune.v1',
  hw: null,
  aiming: false,
  panel: null,
  dot: null,
  builtIn: null,
  // Flash and sparks are linked: either mode moves the shared muzzle.
  // Keep both labels so the existing T workflow remains familiar.
  target: 'sights',
  // G: the gun fires for ever on a magazine that never empties.
  autoFire: false,
  // V: the near pass from the player's eye, from his right, or from above.
  view: 'player',
  marker: null,
};
const TUNER_TARGETS = ['sights', 'flash', 'sparks'];
const TUNER_VIEWS = ['player', 'side', 'top'];

function savedTunes() {
  try { return JSON.parse(localStorage.getItem(TUNER.store) || '{}') || {}; } catch { return {}; }
}
function saveTunes(all) {
  try { localStorage.setItem(TUNER.store, JSON.stringify(all)); } catch { /* private window: this page only */ }
}
// The built-in rows, kept for 0; then this browser's over them.
if (typeof window !== 'undefined') {
  TUNER.builtIn = JSON.parse(JSON.stringify(ADS.tune));
  const saved = savedTunes();
  for (const [name, row] of Object.entries(saved)) {
    ADS.tune[name] = { ...(ADS.tune[name] ?? {}), ...row };
    // Legacy spark offsets were added on top of the flash. Keep saved sight
    // and flash edits, but never let that old offset split the origins again.
    delete ADS.tune[name].sparks;
  }
}

/** Every gun in the base game that aims down iron sights (the scoped rifles
 *  and the launchers keep retail's zoom). The tuner lists those not done.
 *  BrenLMG is Secret Weapons' gun the vanilla British assault kit carries
 *  since 2026-11-13 (`graft_british_bren.py`). */
const IRON_SIGHT_GUNS = ['M91Iron', 'Mp40', 'Mp18', 'Sg44', 'K98', 'No4', 'DP', 'Thompson', 'Bar1918', 'BrenLMG', 'M1Garand', 'Type99', 'Type5', 'WalterP38', 'Colt',
  // The owner's carried MG 42 (`graft_mg42.py`, features/mg42-lmg).
  'MG42LMG',
  // The owner's PPSh-41 (`graft_ppsh41.py`, features/ppsh41).
  'PPSh41',
  // The owner's M1 Carbine (`graft_m1carbine.py`, features/m1-carbine).
  'M1Carbine',
  // The M3 Grease Gun (`graft_m3greasegun.py`, features/m3-grease-gun).
  'M3GreaseGun'];
/** The expansion packs' own iron-sight guns (2026-11-12, the owner: "I wanna
 *  start adjusting the new weapons"), read off each pack's export reports: a
 *  `zoom` with a `fov` and no `scope`. Their vanilla guns load under vanilla's
 *  names, so vanilla's rows already hold for them. Gewehr43_zf4 keeps its
 *  scope; K98Bayonet and No4Bayonet have no sight (the right button stabs). */
const PACK_IRON_SIGHT_GUNS = {
  xpack1: ['Breda', 'Stengun'],
  xpack2: ['Stengun', 'BrenLMG', 'Gewehr42', 'Shotgun', 'K98RifleGrenade'],
};

/** The tuner's checklist for the game being played (`?mod=`, else the one
 *  the mod picker remembers, as `mods.js` reads it). */
function ironSightGuns() {
  let mod = null;
  try {
    mod = new URLSearchParams(location.search).get('mod') || localStorage.getItem('bf42-mesh-mod');
  } catch { /* no storage: vanilla's list */ }
  const own = PACK_IRON_SIGHT_GUNS[String(mod ?? '').toLowerCase()] ?? [];
  return [...own, ...IRON_SIGHT_GUNS.filter(g => !own.includes(g))];
}

/** The whole table as JSON, one gun a line: the built-in rows with this
 *  browser's on top. */
function allTunesText() {
  const rows = Object.keys(ADS.tune).filter(k => Object.keys(ADS.tune[k]).length).sort().map(k => `  ${JSON.stringify(k)}: ${JSON.stringify(ADS.tune[k])}`);
  return `{\n${rows.join(',\n')}\n}`;
}

function tuneKey(hw) {
  // A launcher's range step is its own row (`tuneOf`): `Panzerfaust@60`.
  const step = launcherStep(hw);
  if (step) return `${hw.name}@${step.range}`;
  return hw.rigFile && ADS.tune[hw.rigFile] ? hw.rigFile : hw.name;
}

const mm = v => `${((v ?? 0) * 1000).toFixed(2)} mm`;

function tunerText(hw) {
  const key = tuneKey(hw);
  const step = launcherStep(hw);
  const t = step ? tuneOf(hw) : (ADS.tune[key] ?? {});
  const row = {};
  for (const k of ['post', 'centreRear', 'notch', 'rearX', 'up', 'right', 'eye', 'back', 'pitch', 'focus', 'flash']) {
    if (t[k] !== undefined) {
      row[k] = typeof t[k] === 'number' ? +t[k].toFixed(5)
        : Array.isArray(t[k]) ? t[k].map(v => +v.toFixed(4)) : t[k];
    }
  }
  const vec = v => (v ? v.map(x => `${(x * 1000).toFixed(1)}`).join(' / ') + ' mm' : 'as authored');
  const editing = TUNER.target;
  const sightRows = [
    `rear sight up/down     arrows up/down      notch ${mm(t.notch ?? ADS.notch)}`,
    `rear sight left/right  arrows left/right   rearX ${mm(t.rearX)}`,
    `whole gun              Shift + arrows      up ${mm(t.up)}  right ${mm(t.right)}`,
    `gun distance           + closer / - farther   eye ${(t.eye ?? ADS.eye).toFixed(3)} m`,
  ];
  const muzzleRows = [
    `flash + sparks LINKED   arrows left/right/up/down   + forward / - back`,
    `shared offset (right / up / back)   ${vec(t.flash)}`,
    `RED DOT = flash + spark origin (includes the flash effect's own offset)`,
  ];
  return [
    `ADS TUNER  ${hw.name}${hw.rigFile ? `  (${hw.rigFile})` : ''}${editing === 'sights' && !TUNER.aiming ? '   - aim to tune -' : ''}`,
    ...(step ? [`RANGE ${step.range} M  (step ${step.index + 1} of ${step.count})   [ / ] = range down / up (the arrows tune here)`] : []),
    `T = tuning: ${TUNER_TARGETS.map(x => (x === editing ? `[${x}]` : x)).join(' ')}   G = fire for ever: ${TUNER.autoFire ? 'ON' : 'off'}   V = view: ${TUNER_VIEWS.map(x => (x === TUNER.view ? `[${x}]` : x)).join(' ')}`,
    ...(editing === 'sights' ? sightRows : muzzleRows),
    `Alt = fine steps   0 = reset this gun   P = copy this gun   L = copy ALL guns`,
    `not tuned yet: ${ironSightGuns().filter(g => !Object.keys(ADS.tune).some(k => k.toLowerCase() === g.toLowerCase() && Object.keys(ADS.tune[k]).length)).join(' ') || 'none'}`,
    `${key}: ${JSON.stringify(row)}`,
  ].join('\n');
}

function tunerDraw() {
  if (!TUNER.panel || !TUNER.hw) return;
  TUNER.panel.textContent = tunerText(TUNER.hw);
  TUNER.panel.style.display = TUNER.hw ? 'block' : 'none';
  TUNER.dot.style.display = TUNER.aiming && TUNER.view === 'player' ? 'block' : 'none';
}

function tunerBuild() {
  if (TUNER.panel || typeof document === 'undefined') return;
  const panel = document.createElement('pre');
  panel.style.cssText = 'position:fixed;left:50%;top:13%;transform:translateX(-50%);margin:0;'
    + 'padding:8px 12px;background:rgba(0,0,0,0.72);color:#e8e8e8;font:12px/1.45 "Trebuchet MS","Lucida Grande","Lucida Sans Unicode",sans-serif;'
    + 'border:1px solid rgba(255,255,255,0.25);border-radius:4px;z-index:99999;pointer-events:none;white-space:pre;';
  const dot = document.createElement('div');
  dot.style.cssText = 'position:fixed;left:50%;top:50%;width:4px;height:4px;margin:-2px 0 0 -2px;'
    + 'background:#ff2a2a;border-radius:50%;z-index:99999;pointer-events:none;box-shadow:0 0 0 1px rgba(0,0,0,0.6);';
  document.body.append(panel, dot);
  TUNER.panel = panel;
  TUNER.dot = dot;
  window.addEventListener('keydown', tunerKey, true);
}

function tunerSee(hw, aiming) {
  tunerBuild();
  if (TUNER.hw !== hw || TUNER.aiming !== aiming) {
    TUNER.hw = hw;
    TUNER.aiming = aiming;
    tunerDraw();
  }
}

function tunerKey(e) {
  const hw = TUNER.hw;
  if (!hw) return;
  // The switches, aimed or not.
  const cycle = (list, now) => list[(list.indexOf(now) + 1) % list.length];
  if (e.code === 'KeyT' || e.code === 'KeyG' || e.code === 'KeyV') {
    if (e.code === 'KeyT') TUNER.target = cycle(TUNER_TARGETS, TUNER.target);
    if (e.code === 'KeyG') TUNER.autoFire = !TUNER.autoFire;
    if (e.code === 'KeyV') TUNER.view = cycle(TUNER_VIEWS, TUNER.view);
    e.preventDefault();
    e.stopImmediatePropagation();
    tunerDraw();
    return;
  }
  const muzzle = TUNER.target !== 'sights';
  if (!muzzle && !TUNER.aiming) return;
  // A launcher's range steps: [ and ], as the arrows tune (launcher-sight.js
  // steps on the arrows outside the tuner).
  const steps = launcherSteps(hw);
  if (steps && (e.code === 'BracketLeft' || e.code === 'BracketRight')) {
    const now = Math.max(0, Math.min(steps.length - 1, hw.rangeStep ?? 0));
    hw.rangeStep = Math.max(0, Math.min(steps.length - 1, now + (e.code === 'BracketRight' ? 1 : -1)));
    e.preventDefault();
    e.stopImmediatePropagation();
    tunerDraw();
    return;
  }
  const fine = e.altKey ? 0.2 : 1;
  const key = tuneKey(hw);
  // A step's first edit starts from its built-in row, not from nothing.
  const t = ADS.tune[key] ?? (ADS.tune[key] = launcherStep(hw) ? { ...launcherStep(hw).tune } : {});
  const add = (k, v, base = 0) => { t[k] = +((t[k] ?? base) + v).toFixed(6); };
  // The muzzle's offsets, in the gun's own frame (+x right, +y up, +z back).
  const nudge = (axis, v) => {
    const vec = [...(t.flash ?? [0, 0, 0])];
    vec[axis] = +(vec[axis] + v * fine).toFixed(5);
    t.flash = vec;
    delete t.sparks;
  };
  let handled = true;
  if (muzzle && /^(Arrow(Up|Down|Left|Right)|Equal|NumpadAdd|Minus|NumpadSubtract)$/.test(e.code)) {
    const step = 0.005;
    if (e.code === 'ArrowUp') nudge(1, step);
    else if (e.code === 'ArrowDown') nudge(1, -step);
    else if (e.code === 'ArrowRight') nudge(0, step);
    else if (e.code === 'ArrowLeft') nudge(0, -step);
    else if (e.code === 'Equal' || e.code === 'NumpadAdd') nudge(2, -step);
    else nudge(2, step);
    e.preventDefault();
    e.stopImmediatePropagation();
    const all = savedTunes();
    all[key] = { ...ADS.tune[key] };
    saveTunes(all);
    tunerDraw();
    return;
  }
  switch (e.code) {
    case 'ArrowUp': if (e.shiftKey) add('up', 0.0005 * fine); else add('notch', 0.00025 * fine, ADS.notch); break;
    case 'ArrowDown': if (e.shiftKey) add('up', -0.0005 * fine); else add('notch', -0.00025 * fine, ADS.notch); break;
    case 'ArrowRight': if (e.shiftKey) add('right', 0.0005 * fine); else add('rearX', -0.00025 * fine); break;
    case 'ArrowLeft': if (e.shiftKey) add('right', -0.0005 * fine); else add('rearX', 0.00025 * fine); break;
    case 'Equal': case 'NumpadAdd': add('eye', -0.01 * fine, ADS.eye); break;
    case 'Minus': case 'NumpadSubtract': add('eye', 0.01 * fine, ADS.eye); break;
    case 'Digit0': case 'Numpad0': {
      ADS.tune[key] = { ...(TUNER.builtIn[key] ?? {}) };
      const all = savedTunes(); delete all[key]; saveTunes(all);
      delete hw.rig.userData.adsSights;
      tunerDraw();
      break;
    }
    case 'KeyP': {
      const line = tunerText(hw).split('\n').pop();
      navigator.clipboard?.writeText(line).catch(() => {});
      console.info('[ads tuner]', line);
      break;
    }
    case 'KeyL': {
      const text = allTunesText();
      navigator.clipboard?.writeText(text).catch(() => {});
      console.info('[ads tuner]', text);
      TUNER.panel.textContent = `Copied every gun's numbers. Paste them to Claude.\n\n${text}`;
      break;
    }
    default: handled = false;
  }
  if (!handled) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.code !== 'Digit0' && e.code !== 'Numpad0' && e.code !== 'KeyP' && e.code !== 'KeyL') {
    const all = savedTunes();
    all[key] = { ...ADS.tune[key] };
    saveTunes(all);
  }
  if (e.code !== 'KeyL') tunerDraw();
}
