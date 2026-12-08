// Artillery spotting on the map page: a `magType 2` weapon's pull becomes a
// marker, the gunner in an `artPos` seat looks through it, and the HUD says
// so. The rules are `spotter.js`'s (ledger SPOT-1..SPOT-13); this is the
// page's side of them: the camera ray, the world's players, the seat's
// camera, the keys and the paint.
//
// `page` hands in what this reads of the rest of the page, as getters:
// `altFireHeld`, `bust`, `callArtillery`, `camera`, `collider`, `firerOf`,
// `guns`, `info`, `LOCAL_PLAYER`, `localTeam`, `MAPS_BASE`, `occupancy`,
// `seatView`, `speakerOf`, `spotPull`, `sprite`, `text`, `updateSeatPoseVisibility`,
// `world`.

import * as THREE from './vendor/three.module.js';
import { chainOnShot } from './seats.js';
import { ArtilleryKick } from './artillery-kick.js';
import { layFor, layDirection, clearsGround } from './artillery-lay.js';

// Local mod (INVENTION; the owner, 2026-12-07: "Road to Rome cannons should
// also have artillery support view right?"): Road to Rome's two anti-tank
// guns take a teammate's marker as the artillery do. Retail gives neither
// an `artPos` (vehicle-spotting.json is the exporter's, from the cons). The
// bars span each gun's own limits: 26 degrees either side, 20 up, 12 down
// (Pak40Mount / AT25Frame, Pak40Slider / AT25Slider). While a marker is live,
// the right button views it in place of the Pak 40's sight, as in a Priest.
// The elevation ruler of the guns turret-rig.js `HIGH_ANGLE` raises to 65
// degrees, spanning it (retail's: the Priest's and Wespe's to 40, the
// Defgun's to 30).
// The guns turret-rig.js `FREE_TRAVERSE` turns all the way round (`free`):
// their traverse ruler is centred on the gun, the yellow mark fixed in the
// middle, and the red notch is the turn still to make (a `TURN` past it).
const HIGH_ANGLE_BARS = {
  priest_gunner_pco1: { yScaleAbove: 65, yScaleMax: -25 },
  wespe_gunner_pco1: { yScaleAbove: 65, yScaleMax: -25 },
  defgun: { yScaleAbove: 65, yScaleMax: -25, free: true },
  pak40: { free: true, yScaleAbove: 65, yScaleMax: -25 },
  at25: { free: true, yScaleAbove: 65, yScaleMax: -25 },
};
const LOCAL_ART_SEATS = {
  seats: ['Pak40', 'AT25'].map(seat => ({ seat, externTrace: true, weaponInputs: ['c_PIFire'],
    dirBar: { xScale: 26, yScaleAbove: 20, yScaleBelow: 12, yScaleMin: -102, yScaleMax: -70 } })),
};
import { shellLaunch } from './round-launch.js';
import { drawOpticArt } from './optic-overlay.js';
import { anchorOf, anchorOffset, hudFrame, setAnchoredTransform, setStretchedTransform } from './hud.js';
import {
  RADIO_ARTILLERY_SUPPORT, ScoutCameras, ScoutSelector, ScoutView,
  artSeat, calledLine, fadeAlpha, isMarkerWeapon, scoutIconFrame, scoutLine, teamMarkers,
  wedgeBlinkAlpha,
} from './spotter.js';

/** The HUD's own 800 x 600 space (`menu/InGame`). */
const VIRTUAL_W = 800;
const VIRTUAL_H = 600;
/** `Icon_scout_1` / `_2`, the "a scout camera is available" icon. */
const SCOUT_ICON_AT = [174, 503];
/** The scout box: "Scout: <name>" and the marker's seconds. */
const SCOUT_BOX_AT = [280, 470];
/** What the box and the icon cover from their corners, 800 x 600 units: the
 *  box a long name and its seconds (the log's face is 12 high), the icon's
 *  32 x 32 picture. Only for keeping them clear of a replay's chrome. */
const SCOUT_BOX_SIZE = [280, 14];
const SCOUT_ICON_SIZE = [32, 32];
/** Local mod: the owner, 2026-11-13: "Don't stretch hud elements, rather try
 *  to place them based on screen formats." The icon and the box are drawn at
 *  one scale on both axes (`hud.js` `hudFrame`), against the left edge with
 *  the vehicle panel they sit over (`hud.js` `GROUP_ANCHORS`): the box's
 *  centre is in the middle third, but it is left-set above the seat list. */
const SCOUT_ANCHOR = 'left';
/** Stage pixels kept between a lifted element and the chrome it clears. */
const CHROME_GAP = 6;
/** `binocular.tga` over the whole screen while looking. */
const BINOCULAR_RECT = [-8, -2, 825, 625];
/** Local mod: the player's own binoculars on foot spot the enemy on the
 *  trigger (the owner, 2026-11-13: "make binocolour spot enemy targets
 *  instead of requesting artillery"): his pull names the men along his line
 *  (spotting.js `humanLooks`: his side's minimap and name tags for
 *  `SPOT.seconds`) and places no marker. Retail's marker and artillery call
 *  are a key of their own (the owner, 2026-12-07; binocular-keys.js, which
 *  calls `mark(group, { call: true })`). False here brings retail's pull
 *  back. Bots' binoculars only spot (soldier-brain.js `glass`). */
export const BINOCULAR_SPOTS_ONLY = { on: true };
/** A marker with no declared life: vanilla's `BinocularsProjectile`. */
const DEFAULT_TIME_TO_LIVE = 120;

/**
 * The 800 x 600 top an element at `at` of `size` is drawn at so that it
 * stays clear of `chrome`, a list of stage-pixel rects ({x, y, w, h}) a
 * replay's controls cover: its own place when it overlaps none, else lifted
 * above the highest it would overlap. Retail's place is kept wherever the
 * chrome allows (the replay's bar and card are away while it plays
 * untouched).
 */
export function clearOf(chrome, at, size, stageW, stageH) {
  if (!chrome?.length) return at[1];
  // Local mod: the uniform, anchored placement `paintHud` draws with.
  const frame = hudFrame(stageW, stageH, [VIRTUAL_W, VIRTUAL_H]);
  const [ox, oy] = anchorOffset(frame, anchorOf([...at, ...size], [VIRTUAL_W, VIRTUAL_H], SCOUT_ANCHOR));
  const sx = frame.k;
  const sy = frame.k;
  const left = ox + at[0] * sx;
  const right = ox + (at[0] + size[0]) * sx;
  const height = size[1] * sy;
  let top = oy + at[1] * sy;
  // Lifting above one rect can land on another above it: settle in a few.
  for (let pass = 0; pass < 4; pass += 1) {
    let lifted = false;
    for (const r of chrome) {
      if (!(r.w > 0 && r.h > 0)) continue;
      const overlaps = left < r.x + r.w && right > r.x && top < r.y + r.h && top + height + CHROME_GAP > r.y;
      if (overlaps) {
        top = r.y - CHROME_GAP - height;
        lifted = true;
      }
    }
    if (!lifted) break;
  }
  return Math.min(at[1], (top - oy) / sy);
}

export function createMapSpotter(page) {
  const cameras = new ScoutCameras();
  const canvas = document.getElementById('scout-canvas');
  const eye = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const target = new THREE.Vector3();
  const up = new THREE.Vector3();

  /** The game clock the markers live on, seconds of simulated ticks. */
  let now = 0;
  /** The page's own clock, for the blinks and the fade. */
  let clock = 0;
  let fadeAt = -Infinity;
  let fadesSeen = 0;
  let seatKey = '';
  let altWas = false;
  /** The newest teammate marker the gunner has been told of (`BfMap +0x108`). */
  let announced = null;
  /** The seat's latest shell (`Camera +0x254`), a `guns.projectiles` record. */
  let traceShot = null;
  let traceGroup = null;
  // Local mod (the owner, 2026-12-07: "instead of a stationary camera
  // tracking the shell, make the camera follow the shell as it travels"):
  // while the view is on, the camera rides behind the seat's shell (the
  // replay's shell rig, replay-roundcam.js `RIGS.shell`, opened out for a
  // shell that flies kilometres), holds on where it lands for `hold`
  // seconds, then goes back to the marker. `?shellcam=0` keeps retail's.
  // The owner, 2026-12-07: closer, with a smoke trail, shake, a vignette and
  // blurred edges, and no HUD while it rides (`rideFx`).
  const SHELL_CAM = { back: 3.5, up: 0.7, ahead: 40, ease: 0.25, hold: 2.5, shake: 0.06,
    on: !/[?&]shellcam=0\b/.test(globalThis.location?.search ?? '') };
  const ride = { pos: new THREE.Vector3(), dir: new THREE.Vector3(), look: new THREE.Vector3(),
    shot: null, until: 0, flying: false };
  // Local mod (the owner, 2026-12-07: "it's so easy to see the enemy when
  // you have a god eye view ... in first person view, with up/down and
  // sideways scale to adjust the cannon ... we can have those markings on
  // where the game estimates you should place the barrel"): the gunner stays
  // at the gun, in his own view, and lays it as a WW2 crew did, by its
  // dials. Two scales, traverse across the top and elevation up the left:
  // yellow is where the barrel is, red is the firing data for the scout's
  // mark (artillery-lay.js, with the reduced charge and the high arc over a
  // hill). The arrow keys are the handwheels (Shift turns them faster); the
  // mouse still lays it too. After each shot the observer calls the fall of
  // it: ADD / DROP n, LEFT / RIGHT n. The Priest's, Wespe's and Defgun's right
  // button opens it with no mark too; the Pak 40's and AT25's only with one
  // (their right button is their own sight). `?artview=retail` keeps retail's.
  let zoomBase = null;
  const AIM_VIEW = { fov: 20, on: !/[?&]artview=retail\b/.test(globalThis.location?.search ?? ''),
    traverse: 2, elevate: 1, fast: 6, span: 15, laidB: 0.2, laidE: 0.1, onTarget: 15, callFor: 25 };
  const OWN_VIEW = -1;   // the view's marker id when no marker opened it
  let frameBars = null;
  /** The arrow keys held while the view is open, and Shift. */
  const wheel = new Set();
  let wheelFast = false;
  const ARROWS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
  const aimOpen = () => AIM_VIEW.on && view.on;
  if (typeof window !== 'undefined') {
    // Captured first, so the page's own keys (the land map's `c_PIPitch`)
    // do not also take them while the gun is being laid.
    window.addEventListener('keydown', e => {
      wheelFast = e.shiftKey;
      if ((e.code === 'BracketLeft' || e.code === 'BracketRight') && aimOpen()) {
        // [ ] step the charge by hand; past either end goes back to auto.
        const n = (chargePick ?? (e.code === 'BracketLeft' ? 6 : 0)) + (e.code === 'BracketLeft' ? -1 : 1);
        chargePick = n >= 1 && n <= 5 ? n : null;
        e.preventDefault(); e.stopPropagation();
        return;
      }
      if (!ARROWS.has(e.code) || !aimOpen()) return;
      wheel.add(e.code);
      e.preventDefault();
      e.stopPropagation();
    }, true);
    window.addEventListener('keyup', e => {
      wheelFast = e.shiftKey;
      if (wheel.delete(e.code)) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    window.addEventListener('blur', () => wheel.clear());
  }
  /** The observer's call on the last shell (`{ text, good, at }`), and what
   *  the shell in the air was fired at (`{ origin, target }`). */
  let call = null;
  let shotFire = null;
  let lastShell = null;
  let seconds = 0;
  let lastSig = '';

  // --- the table and its pictures ------------------------------------------------

  /** The tree's `_shared/vehicle-spotting.json`, fetched once per tree; null
   *  while it is on its way and where the tree has none. */
  const tables = new Map();
  const images = new Map();
  function table() {
    const base = `${page.MAPS_BASE}/_shared`;
    if (!tables.has(base)) {
      tables.set(base, null);
      fetch(`${base}/vehicle-spotting.json${page.bust()}`)
        .then(r => (r.ok ? r.json() : null))
        .then(doc => {
          if (!Array.isArray(doc?.seats)) return;
          tables.set(base, doc);
          for (const [name, file] of Object.entries(doc.sprites ?? {})) {
            const img = new Image();
            img.onload = () => { images.set(`${base}|${name}`, img); lastSig = ''; };
            img.src = `${base}/${file}${page.bust()}`;
          }
        })
        .catch(() => {});
    }
    return tables.get(base);
  }
  const picture = name => images.get(`${page.MAPS_BASE}/_shared|${name}`) ?? null;

  // --- who is who ----------------------------------------------------------------

  const templateOf = node => node?.userData?.control || node?.name || '';
  const teamOf = id => (id == null || id < 0 ? null
    : id === page.LOCAL_PLAYER ? page.localTeam() ?? null
      : page.world?.player?.(id)?.team ?? page.speakerOf?.(id)?.team ?? null);
  const nameOf = id => page.speakerOf?.(id)?.name ?? '';

  /** The local seat as the selector reads it: the table's entry for an
   *  `artPos` seat, null on foot and in any other seat. */
  function localSeat() {
    const occupancy = page.occupancy;
    if (!occupancy?.root) return null;
    const node = occupancy.seatInfo?.(occupancy.activeSeatId)?.node ?? occupancy.root;
    const name = templateOf(node);
    const seat = artSeat(table(), name) ?? artSeat(LOCAL_ART_SEATS, name);
    const high = seat && HIGH_ANGLE_BARS[String(seat.seat).toLowerCase()];
    return high ? { ...seat, dirBar: { ...seat.dirBar, ...high } } : seat;
  }
  function localSeatKey() {
    const occupancy = page.occupancy;
    return occupancy?.root ? `${occupancy.root.id}|${occupancy.activeSeatId}` : '';
  }

  // --- the camera the view takes over ------------------------------------------------

  const view = new ScoutView({
    // Mode 17 is an outside view: `setViewMode` turns the camera's own
    // LodObject off as the chase views do. The seat's view rig keeps its
    // mode, so restoring is putting the interior back as that mode has it.
    save() {
      const rig = page.seatView?.() ?? null;
      rig?.vehicle?.setFirstPerson?.(false);
      page.updateSeatPoseVisibility?.();
      return { rig, fov: page.camera.fov };
    },
    restore(saved) {
      if (!saved) return;
      const rig = page.seatView?.() ?? null;
      if (rig && rig === saved.rig) rig.vehicle?.setFirstPerson?.(rig.firstPerson);
      if (page.camera.fov !== saved.fov) {
        page.camera.fov = saved.fov;
        page.camera.updateProjectionMatrix();
      }
      page.updateSeatPoseVisibility?.();
    },
  });

  const selector = new ScoutSelector(cameras, view, () => {
    const seat = localSeat();
    return {
      artPos: !!seat,
      externTrace: !!seat?.externTrace,
      team: page.localTeam() ?? null,
      teamOf,
      now,
    };
  });

  // --- placing ---------------------------------------------------------------------

  /** The nearest thing along the ray: the terrain and the objects, as
   *  `placeScoutCamera` asks them. Water is not one of them. */
  function castFrom(skipOwner) {
    return (origin, direction, range) => {
      const collider = page.collider;
      if (!collider?.cast) return null;
      const water = collider.waterLevel;
      collider.waterLevel = null;
      let hit;
      try {
        hit = collider.cast(origin[0], origin[1], origin[2],
          direction[0], direction[1], direction[2], range, skipOwner);
      } finally {
        collider.waterLevel = water;
      }
      // The collider walks the ground only 64 lattice cells out (a round's
      // frame of travel), so a glass laid on a hill a kilometre off met no
      // ground: it marked whatever house stood further along the line, or
      // nothing. The ground is walked here to the ray's end, 2 m a step.
      const ground = groundAlong(origin, direction, Math.min(range, hit ? hit.t : range));
      return ground ?? (hit ? hit.t : null);
    };
  }
  const GROUND_STEP = 2;
  function groundAlong(o, d, range) {
    if (typeof page.groundHeight !== 'function') return null;
    const above = t => (o[1] + d[1] * t) - page.groundHeight(o[0] + d[0] * t, o[2] + d[2] * t);
    if (!(above(0) > 0)) return null;
    let prev = 0;
    for (let t = GROUND_STEP; t < range + GROUND_STEP; t += GROUND_STEP) {
      const at = Math.min(t, range);
      if (!(above(at) > 0)) {
        let lo = prev, hi = at;
        for (let k = 0; k < 12; k++) { const mid = (lo + hi) / 2; if (above(mid) > 0) lo = mid; else hi = mid; }
        return hi;
      }
      prev = at;
    }
    return null;
  }

  /** `guns.onMark`: one pull of a marker weapon (`gun-cycle.js`). `call`:
   *  the local player's artillery key, which marks where his pull spots. */
  function mark(group, { call = false } = {}) {
    if (!isMarkerWeapon(group?.stats)) return null;
    const firer = page.firerOf(group) ?? group.firer ?? null;
    // A replayed gun's rounds are the recording's; its markers are too.
    if (firer == null || String(firer).startsWith('replay:')) return null;
    const local = firer === page.LOCAL_PLAYER;
    if (local && BINOCULAR_SPOTS_ONLY.on && !page.occupancy?.root && !call) {
      page.spotPull?.();
      return null;
    }
    // `getFireArmsTransformation`: the player's camera under
    // `fireInCameraDof`, else the weapon's own frame. Only the page's own
    // player has a camera here; anyone else's pull is read off the weapon.
    const source = local && group.stats.fireInCameraDof
      ? page.camera : group.muzzles?.[0] ?? group.node;
    source.updateWorldMatrix(true, false);
    source.getWorldPosition(eye);
    source.getWorldQuaternion(quat);
    dir.set(0, 0, -1).applyQuaternion(quat);
    const owner = page.collider?.statics?.ownerOf?.(group.node) ?? -1;
    const marker = cameras.place({
      weapon: group.node,
      owner: firer,
      team: teamOf(firer),
      eye: [eye.x, eye.y, eye.z],
      forward: [dir.x, dir.y, dir.z],
      cast: castFrom(owner),
      timeToLive: group.stats.projectile?.timeToLive ?? DEFAULT_TIME_TO_LIVE,
      now,
    });
    // The spotter's own client calls for artillery when the marker listed is
    // his (SPOT-5): a miss is nobody's.
    if (local && marker.owner === firer) {
      page.callArtillery?.(table()?.strings?.PLAYER_CALLED_FOR_ARTILLERY ?? 'You called for artillery!',
        RADIO_ARTILLERY_SUPPORT);
    }
    return marker;
  }
  // Called from inside the world's tick: a marker that cannot be placed
  // must not take the tick with it.
  page.guns.onMark = group => {
    try {
      mark(group);
    } catch (error) {
      console.warn('scout marker not placed', error);
    }
  };

  // `fireBarrel` names its round to every camera of the firing seat's PCO
  // (SPOT-11). `onShot` runs before the round exists, so the group is
  // remembered and the round found on the next frame.
  // A shot from an artillery seat kicks the scope's picture (artillery-kick.js).
  const kick = new ArtilleryKick();
  chainOnShot(page.guns, group => {
    if (!page.occupancy?.root || isMarkerWeapon(group?.stats)) return;
    if (page.firerOf(group) !== page.LOCAL_PLAYER) return;
    traceGroup = group;
    shotFire = frameBars?.fire ?? null;
    lastShell = null;
    if (localSeat()) kick.trigger();
  });
  function tracePosition() {
    if (traceGroup) {
      const list = page.guns.projectiles;
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].group === traceGroup) { traceShot = list[i]; break; }
      }
      traceGroup = null;
    }
    if (!traceShot) return null;
    if (!page.guns.projectiles.includes(traceShot)) {
      traceShot = null;
      shellLanded();
      return null;
    }
    const p = traceShot.mesh.position;
    lastShell = [p.x, p.y, p.z];
    return lastShell;
  }

  /** The observer's call on where the shell came down against the mark,
   *  along the line from the gun: ADD / DROP the range, LEFT / RIGHT, to the
   *  nearest 10 m, as a forward observer sent it back. */
  function shellLanded() {
    const f = shotFire;
    shotFire = null;
    if (!f?.target || !lastShell) return;
    let ux = f.target[0] - f.origin[0], uz = f.target[2] - f.origin[2];
    const u = Math.hypot(ux, uz) || 1;
    ux /= u; uz /= u;
    const mx = lastShell[0] - f.target[0], mz = lastShell[2] - f.target[2];
    const along = mx * ux + mz * uz, side = mx * -uz + mz * ux;
    const tens = v => Math.max(10, Math.round(Math.abs(v) / 10) * 10);
    // Far off the mark, nobody saw it fall: a forward observer's "lost".
    if (Math.hypot(mx, mz) > Math.max(300, u * 0.5)) {
      call = { text: 'OBSERVER: LOST  -  NO OBSERVATION', good: false, at: clock };
      return;
    }
    if (Math.hypot(mx, mz) <= AIM_VIEW.onTarget) {
      call = { text: 'OBSERVER: ON TARGET  -  FIRE FOR EFFECT', good: true, at: clock };
      return;
    }
    const parts = [];
    if (Math.abs(along) >= 10) parts.push(along > 0 ? `DROP ${tens(along)}` : `ADD ${tens(along)}`);
    if (Math.abs(side) >= 10) parts.push(side > 0 ? `LEFT ${tens(side)}` : `RIGHT ${tens(side)}`);
    call = { text: `OBSERVER: ${parts.join(', ') || 'CLOSE'}`, good: false, at: clock };
  }
  /** The view (and so the seat's own first-person camera) is the gunner's:
   *  the shell cam alone steps outside, and shows the gun from there. */
  function outside(on) {
    if (!AIM_VIEW.on) return;
    const rig = page.seatView?.();
    if (!rig) return;
    rig.vehicle?.setFirstPerson?.(on ? false : rig.firstPerson);
    page.updateSeatPoseVisibility?.();
  }
  /** The arrow keys on the gun's handwheels: degrees a second, Shift faster. */
  function turnWheels(dt) {
    if (!wheel.size) return;
    const rig = page.occupancy?.turret;
    if (!rig?.axes) return;
    const k = (wheelFast ? AIM_VIEW.fast : 1) * dt;
    const across = (wheel.has('ArrowRight') ? 1 : 0) - (wheel.has('ArrowLeft') ? 1 : 0);
    const up = (wheel.has('ArrowUp') ? 1 : 0) - (wheel.has('ArrowDown') ? 1 : 0);
    let moved = false;
    for (const axis of rig.axes) {
      const input = axis.spec?.input;
      // The traverse and elevation, not the wheels and handles the same
      // mouse axes spin.
      if (axis.axisName === 'yaw' && input === 'c_PIMouseLookX' && across) axis.angle += across * AIM_VIEW.traverse * k;
      else if (axis.axisName === 'pitch' && input === 'c_PIMouseLookY' && !axis.spec?.free && up) axis.angle -= up * AIM_VIEW.elevate * k;
      else continue;
      axis._clip?.();
      moved = true;
    }
    if (moved) rig.apply?.();
  }

  /** The shell cam (`SHELL_CAM`) for this frame: true while it holds the
   *  camera, behind the flying shell or on where it landed. */
  function rideShell(dt) {
    const p = tracePosition();
    const shot = traceShot;
    if (p && shot) {
      if (ride.shot !== shot) {
        if (!ride.shot) { outside(true); rideFx(true); }
        ride.shot = shot;
        ride.dir.set(0, 0, 0);
      }
      const v = shot.velocity;
      if (v?.lengthSq() > 1e-6) {
        _rideV.copy(v).normalize();
        // Eased so the camera swings with the arc instead of snapping to it.
        if (ride.dir.lengthSq() === 0) ride.dir.copy(_rideV);
        else ride.dir.lerp(_rideV, 1 - Math.pow(1 - SHELL_CAM.ease, dt * 60)).normalize();
      }
      if (ride.dir.lengthSq() === 0) return false;
      ride.flying = true;
      ride.look.set(p[0], p[1], p[2]);
      ride.pos.copy(ride.look).addScaledVector(ride.dir, -SHELL_CAM.back);
      ride.pos.y += SHELL_CAM.up;
      // A shiver that grows with the shell's speed: layered sines, not noise
      // per frame, so it reads as a buffet and not as jitter.
      const k = SHELL_CAM.shake * Math.min(1.5, (v?.length() ?? 0) / 120);
      ride.pos.x += k * (Math.sin(clock * 61) + 0.5 * Math.sin(clock * 137));
      ride.pos.y += k * (Math.sin(clock * 73 + 1) + 0.5 * Math.sin(clock * 151));
      ride.pos.z += k * (Math.sin(clock * 67 + 2) + 0.5 * Math.sin(clock * 143));
      _rideV.copy(ride.look).addScaledVector(ride.dir, SHELL_CAM.ahead);
      ride.until = clock + SHELL_CAM.hold;
      placeCamera(ride.pos, _rideV);
      return true;
    }
    if (ride.shot && clock < ride.until) {
      // Landed: stay put, looking at the burst.
      ride.flying = false;
      placeCamera(ride.pos, ride.look);
      return true;
    }
    if (ride.shot) {
      ride.shot = null;
      ride.flying = false;
      outside(false);
      rideFx(false);
      // The marker's view eases back from the burst, not from its last aim.
      if (view.on) view.lookAt = [ride.look.x, ride.look.y, ride.look.z];
    }
    return false;
  }
  const _rideV = new THREE.Vector3();
  const LOCAL_SEAT_NAMES = new Set(LOCAL_ART_SEATS.seats.map(s => s.seat));
  /** The gun's view with no marker: retail's view, at the gun. */
  function openOwnView(seat) {
    const node = page.occupancy?.root;
    if (!node) return;
    node.getWorldPosition(_rideV);
    view.turnOn({ id: OWN_VIEW, matrix: { position: [_rideV.x, _rideV.y + 2, _rideV.z],
      forward: [0, 0, -1], up: [0, 1, 0] } }, { externTrace: !!seat.externTrace });
  }
  /** While the camera rides a shell: the page's HUD and sights off (map.html
   *  `setCinematic` 2, put back as it was after), and a veil that darkens and
   *  blurs the screen's edges for the speed. */
  let rideHud = null, rideVeil = null;
  function rideFx(on) {
    if (on && rideHud == null && page.cinematic) { rideHud = page.cinematic(); page.cinematic(2); }
    if (!on && rideHud != null) { page.cinematic?.(rideHud); rideHud = null; }
    if (typeof document === 'undefined') return;
    if (on && !rideVeil) {
      rideVeil = document.createElement('div');
      rideVeil.setAttribute('aria-hidden', 'true');
      const mask = 'radial-gradient(ellipse at center, transparent 38%, #000 88%)';
      rideVeil.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2;'
        + 'background:radial-gradient(ellipse at center, transparent 30%, rgba(0,0,0,.6) 100%);'
        + 'backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);'
        + `mask-image:${mask};-webkit-mask-image:${mask}`;
      document.body.append(rideVeil);
    }
    if (!on && rideVeil) { rideVeil.remove(); rideVeil = null; }
  }
  /** The shell's smoke: puffs dropped along its path while the camera rides
   *  it, swelling and fading out behind. */
  const trail = { puffs: [], free: [], mat: null, last: null };
  const TRAIL = { gap: 1.2, life: 1.6, size: 0.35, grow: 2.2, alpha: 0.45, perFrame: 40 };
  function trailStep(dt) {
    const scene = page.scene;
    if (!scene) return;
    rideShellModel(scene);
    if (ride.flying) {
      if (!trail.mat && typeof document !== 'undefined') {
        const c = document.createElement('canvas');
        c.width = c.height = 64;
        const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = r; g.fillRect(0, 0, 64, 64);
        trail.mat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), color: 0xd9d3c6,
          transparent: true, depthWrite: false, opacity: TRAIL.alpha });
      }
      const at = ride.look;
      if (trail.mat && trail.last) {
        const d = trail.last.distanceTo(at), n = Math.min(TRAIL.perFrame, Math.floor(d / TRAIL.gap));
        for (let i = 1; i <= n; i++) {
          const s = trail.free.pop() ?? new THREE.Sprite(trail.mat.clone());
          s.position.lerpVectors(trail.last, at, i / n);
          s.userData.age = 0;
          scene.add(s);
          trail.puffs.push(s);
        }
        if (n) trail.last.copy(at);
      } else trail.last = at.clone();
    } else trail.last = null;
    for (let i = trail.puffs.length - 1; i >= 0; i--) {
      const s = trail.puffs[i], age = (s.userData.age += dt), t = age / TRAIL.life;
      if (t >= 1) { scene.remove(s); trail.puffs.splice(i, 1); trail.free.push(s); continue; }
      s.scale.setScalar(TRAIL.size + TRAIL.grow * age);
      s.material.opacity = TRAIL.alpha * (1 - t) * (1 - t);
    }
  }
  /** The owner, 2026-12-07: the flying shell looked see-through. A solid
   *  one, shown only while the camera rides it, over the real round. */
  let shellModel = null;
  const _up = new THREE.Vector3(0, 1, 0);
  function rideShellModel(scene) {
    if (!ride.flying) { if (shellModel?.parent) shellModel.parent.remove(shellModel); return; }
    if (!shellModel) {
      shellModel = new THREE.Group();
      const steel = new THREE.MeshStandardMaterial({ color: 0x4f5240, metalness: 0.55, roughness: 0.45 });
      const brass = new THREE.MeshStandardMaterial({ color: 0xb08d47, metalness: 0.8, roughness: 0.3 });
      // A 105 mm round, drawn half again its size so it reads from 3.5 m.
      const r = 0.08, body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.42, 20), steel);
      const nose = new THREE.Mesh(new THREE.ConeGeometry(r, 0.3, 20), steel);
      nose.position.y = 0.36;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.06, r * 1.06, 0.05, 20), brass);
      band.position.y = -0.15;
      shellModel.add(body, nose, band);
    }
    if (shellModel.parent !== scene) scene.add(shellModel);
    shellModel.position.copy(ride.look);
    shellModel.quaternion.setFromUnitVectors(_up, ride.dir);
  }
  function placeCamera(pos, at) {
    page.camera.position.copy(pos);
    page.camera.lookAt(at);
    page.camera.updateMatrixWorld(true);
  }

  // --- the frame -------------------------------------------------------------------

  /**
   * Once a frame, after the seat's camera has been placed: `ticks` world
   * ticks have run (the markers' clock), `dt` seconds of the page's.
   */
  function frame(ticks, dt) {
    kick.step(dt);
    now += ticks / 30;
    clock += dt;
    cameras.step(now);

    const key = localSeatKey();
    if (key !== seatKey) {
      // The seat's camera is no longer the player's (SPOT-10: off does
      // nothing outside an `artPos` seat, and nothing follows him out).
      if (view.on) {
        const rig = view.saved?.rig;
        if (rig && rig === page.seatView?.()) rig.vehicle?.setFirstPerson?.(rig.firstPerson);
      }
      selector.leaveSeat();
      seatKey = key;
      altWas = page.altFireHeld();
      traceShot = null;
      if (ride.shot) { outside(false); rideFx(false); ride.flying = false; }
      ride.shot = null;
      wheel.clear();
      traceGroup = null;
    }
    const seat = localSeat();

    // The press of alt-fire (SPOT-8). The seat's own alt-fire weapon is not
    // kept from it here; no `artPos` seat in the surveyed data has one.
    const held = !!page.altFireHeld();
    if (held && !altWas) {
      if (view.on && view.markerId === OWN_VIEW) view.turnOff();
      else if (!selector.toggle() && AIM_VIEW.on && seat && !LOCAL_SEAT_NAMES.has(seat.seat)) openOwnView(seat);
    }
    altWas = held;

    // The gunners' line for a new teammate marker (SPOT-5).
    if (seat) {
      const newest = teamMarkers(cameras, page.localTeam(), now)[0] ?? null;
      if (newest && newest.id !== announced) {
        announced = newest.id;
        page.info?.(calledLine(nameOf(newest.owner), cameras.remaining(newest, now),
          table()?.strings), newest.team ?? 0);
      }
    }

    seconds = selector.frame();
    if (selector.fades !== fadesSeen) {
      fadesSeen = selector.fades;
      fadeAt = clock;
    }

    if (aimOpen()) turnWheels(dt);
    frameBars = aimOpen() ? artBars(seat) : null;
    const riding = view.on && SHELL_CAM.on && rideShell(dt);
    // After the ride has placed the camera on this frame's shell: run before
    // it, the solid shell sat a frame behind and jumped at the lens.
    trailStep(dt);
    // The owner, 2026-12-07: "more zoomed in like an actual scope". The gun's
    // view narrows to `AIM_VIEW.fov`; the ride and closing the view (the
    // host's `restore`) put the seat's own back.
    if (aimOpen()) {
      zoomBase ??= page.camera.fov;
      const want = riding ? zoomBase : AIM_VIEW.fov;
      if (page.camera.fov !== want) { page.camera.fov = want; page.camera.updateProjectionMatrix(); }
    } else zoomBase = null;
    if (riding) {
      page.guns.firstPerson = false;
    } else if (aimOpen()) {
      // The seat's own camera stays; the shell is still followed for the call.
      tracePosition();
    } else if (view.on) {
      // One `getTransformation` a rendered frame (SPOT-11).
      const pose = view.step(tracePosition());
      page.camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
      up.copy(page.camera.up);
      page.camera.up.set(pose.up[0], pose.up[1], pose.up[2]);
      page.camera.lookAt(target.set(pose.target[0], pose.target[1], pose.target[2]));
      page.camera.up.copy(up);
      page.camera.updateMatrixWorld(true);
      page.guns.firstPerson = false;
    }
  }

  /** `c_PINextItem` (+1) / `c_PIPrevItem` (-1) from a seat. False when the
   *  gate is shut and the key keeps its usual meaning (SPOT-9). */
  function step(direction) {
    if (!page.occupancy?.root) return false;
    return selector.step(direction);
  }

  /** A new level: nothing of the old one's is left. */
  function reset() {
    selector.leaveSeat();
    cameras.clear();
    announced = null;
    traceShot = null;
    ride.shot = null;
    traceGroup = null;
    seatKey = '';
  }

  // --- the minimap -------------------------------------------------------------------

  /** The gunner's team's live markers, only in an `artPos` seat. */
  function wedges() {
    return localSeat() ? teamMarkers(cameras, page.localTeam(), now) : [];
  }

  // Local mod (the owner, 2026-12-07: "When a scout spots it should mark the
  // exact spot and even show up on the map as a red circle or something? As
  // a request"): every live marker of the player's side, for every man of
  // it, in or out of a gun: a red ring on the marked point, pulsing. Page-
  // local in a room, as the markers are.
  const REQUEST_PULSE = 1.2;   // s a pulse
  function requests() {
    const team = page.localTeam?.();
    return team == null ? [] : teamMarkers(cameras, team, now).filter(m => Array.isArray(m.target));
  }
  /** The pulse's phase in eighths: the map repaints 8 times a pulse, not every frame. */
  const pulseStep = () => Math.floor((clock / REQUEST_PULSE) * 8) % 8;
  function drawRequests(ctx, projectToArt, toPx, sc) {
    const phase = pulseStep() / 8;
    for (const m of requests()) {
      const p = projectToArt(m.target[0], m.target[2]);
      if (!p) continue;
      const q = toPx(p);
      ctx.save();
      ctx.strokeStyle = 'rgba(225,40,30,0.95)';
      ctx.lineWidth = Math.max(1.5, 2 * sc);
      ctx.beginPath(); ctx.arc(q.x, q.y, 6 * sc, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1 - phase;
      ctx.beginPath(); ctx.arc(q.x, q.y, (6 + 10 * phase) * sc, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(225,40,30,0.95)';
      ctx.fillRect(q.x - 1.5 * sc, q.y - 1.5 * sc, 3 * sc, 3 * sc);
      ctx.restore();
    }
  }

  /** Changes whenever the paint would. */
  function mapKey() {
    const asks = requests();
    const ask = asks.length ? `r${asks.map(m => m.id).join('.')}@${pulseStep()}` : '';
    const list = wedges();
    if (!list.length) return ask;
    const blink = wedgeBlinkAlpha(clock, table()?.cameraBlink);
    return `${ask}w${list.map(m => m.id).join('.')}|${selector.selected ?? ''}|${blink}|${picture('camview') ? 1 : 0}`;
  }

  /**
   * Each marker as `artillery_minimap_camview`, centred on its eye and
   * opening along its gaze; the one selected blinks. `projectToArt` and
   * `toPx` are the surface's own; `rot` is the map's turn.
   */
  function drawMap(ctx, projectToArt, toPx, sc, rot = 0) {
    drawRequests(ctx, projectToArt, toPx, sc);
    const blink = wedgeBlinkAlpha(clock, table()?.cameraBlink);
    drawWedges(ctx, projectToArt, toPx, sc, rot, wedges().map(m => ({
      matrix: m.matrix, alpha: m.id === selector.selected ? blink : 1, tint: null,
    })));
  }

  /** `artillery_minimap_camview` in a side's minimap colour, made once. */
  const tinted = new Map();
  function tintedCamview(img, rgb) {
    const key = rgb.join(',');
    if (!tinted.has(key)) {
      const c = document.createElement('canvas');
      // 4x copy: tinted at the picture's full pixels (hud-4x.js).
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, c.width, c.height);
      g.globalCompositeOperation = 'multiply';
      g.fillStyle = `rgb(${key})`;
      g.fillRect(0, 0, c.width, c.height);
      g.globalCompositeOperation = 'destination-in';
      g.drawImage(img, 0, 0, c.width, c.height);
      tinted.set(key, window.__hud4x ? window.__hud4x.adopt(c, img) : c);
    }
    return tinted.get(key);
  }

  /**
   * The wedges themselves, for the page's gunner and a replay's
   * (replay-spotting.js): `list` is `[{ matrix, alpha, tint }]`, `tint` an
   * `[r, g, b]` the picture is multiplied by, or null for its own colours.
   */
  function drawWedges(ctx, projectToArt, toPx, sc, rot, list) {
    const img = picture('camview');
    if (!img) return;
    for (const marker of list) {
      if (!(marker.alpha > 0)) continue;
      const at = marker.matrix.position;
      const p = projectToArt(at[0], at[2]);
      if (!p) continue;
      const q = toPx(p);
      const art = marker.tint ? tintedCamview(img, marker.tint) : img;
      // The picture's wedge opens to its left; the screen angle of a gaze is
      // the surfaces' own `atan2(x, -z)`.
      const fwd = marker.matrix.forward;
      const angle = Math.atan2(fwd[0], -fwd[2]) + Math.PI / 2 + rot;
      ctx.save();
      ctx.globalAlpha = marker.alpha;
      ctx.translate(q.x, q.y);
      ctx.rotate(angle);
      ctx.drawImage(art, -img.width * sc / 2, -img.height * sc / 2, img.width * sc, img.height * sc);
      ctx.restore();
    }
  }

  // --- the HUD -----------------------------------------------------------------------

  /** What the HUD shows this frame, for the paint and the test hook. */
  function hud() {
    const seat = localSeat();
    const available = seat ? teamMarkers(cameras, page.localTeam(), now).length > 0 : false;
    const lineMarker = selector.line != null ? cameras.byId(selector.line) : null;
    return {
      icon: available ? scoutIconFrame(clock) : 0,
      line: lineMarker && seconds > 0 ? scoutLine(nameOf(lineMarker.owner), table()?.strings) : null,
      seconds: lineMarker ? seconds : 0,
      viewing: view.on,
      fade: fadeAlpha(clock - fadeAt),
      bars: view.on ? (AIM_VIEW.on ? frameBars : artBars(seat)) : dropCharge(),
      dials: aimOpen() && frameBars?.dials ? { ...frameBars.dials,
        call: call && clock - call.at < AIM_VIEW.callFor ? call : null } : null,
    };
  }

  // --- the gun's dials (`AIM_VIEW`) ---------------------------------------------------

  /** Degrees `a - b` the short way round. */
  const turnOf = (a, b) => { const d = a - b; return d - Math.round(d / 360) * 360; };
  /** The modern HUD's look (tokens.css `--mm-*`, the vehicle box's panel). */
  const DIAL_STYLE = {
    panel: 'rgba(19,19,19,0.72)', rule: 'rgba(61,61,61,0.9)',
    ink: '#ffffff', soft: '#c8c8c8', muted: '#8a8a8a', faint: '#555555',
    target: '#d65a5a', good: '#7da34c', accent: '#9aa666',
    sans: '"Geist Variable", system-ui, sans-serif', mono: '"Geist Mono Variable", ui-monospace, monospace',
  };
  /**
   * The gun's dials, in the HUD's 800 x 600, as the rest of the modern HUD
   * draws: thin dark panels, small type. The traverse across the top (the
   * barrel fixed in the middle, the scale its compass bearing), the
   * elevation up the left (-5 to 65 degrees), white the barrel and red the
   * firing data; under them a panel with the data, who marked it, and the
   * observer's call.
   */
  function paintDials(ctx, frame, dpr, d) {
    const S = DIAL_STYLE;
    const font = (px, mono = false, w = 500) => `${w} ${px}px ${mono ? S.mono : S.sans}`;
    const spaced = on => { if ('letterSpacing' in ctx) ctx.letterSpacing = on ? '0.8px' : '0px'; };
    const panel = (x, y, w, h) => {
      ctx.fillStyle = S.panel; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = S.rule; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    };
    const t = d.t;
    const dB = t ? turnOf(t.b, d.b) : null;
    const dE = t?.e != null ? t.e - d.e : null;
    const onB = dB != null && Math.abs(dB) <= AIM_VIEW.laidB, onE = dE != null && Math.abs(dE) <= AIM_VIEW.laidE;

    // The traverse.
    setAnchoredTransform(ctx, frame, [0.5, 0], dpr);
    const cx = 400, y0 = 46, half = 150, perDeg = half / AIM_VIEW.span;
    panel(cx - half - 12, y0 - 24, half * 2 + 24, 44);
    ctx.strokeStyle = S.muted; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.textAlign = 'center'; ctx.font = font(7, true); ctx.fillStyle = S.muted;
    for (let k = Math.ceil(d.b - AIM_VIEW.span); k <= d.b + AIM_VIEW.span; k++) {
      const x = cx + (k - d.b) * perDeg, major = ((k % 5) + 5) % 5 === 0;
      ctx.moveTo(x, y0); ctx.lineTo(x, y0 - (major ? 7 : 3));
      if (major) ctx.fillText(String(((k % 360) + 360) % 360).padStart(3, '0'), x, y0 - 10);
    }
    ctx.moveTo(cx - half, y0); ctx.lineTo(cx + half, y0);
    ctx.stroke();
    if (dB != null) {
      ctx.fillStyle = S.target;
      if (Math.abs(dB) <= AIM_VIEW.span) ctx.fillRect(cx + dB * perDeg - 1.5, y0 - 1, 3, 9);
      else {
        const x = dB > 0 ? cx + half + 5 : cx - half - 5, k = dB > 0 ? 1 : -1;
        ctx.beginPath(); ctx.moveTo(x + 5 * k, y0 + 3); ctx.lineTo(x, y0 - 1); ctx.lineTo(x, y0 + 7); ctx.closePath(); ctx.fill();
      }
    }
    ctx.fillStyle = S.ink; ctx.fillRect(cx - 1, y0 - 2, 2, 11);
    spaced(true); ctx.font = font(7.5, false, 600);
    ctx.fillStyle = dB == null ? S.soft : onB ? S.good : S.soft;
    ctx.fillText(dB == null ? 'TRAVERSE' : onB ? 'ON BEARING' : `TURN ${dB > 0 ? 'RIGHT' : 'LEFT'} ${Math.abs(dB).toFixed(1)}°`, cx, y0 + 16);
    spaced(false);

    // The elevation.
    setAnchoredTransform(ctx, frame, [0, 0.5], dpr);
    const x0 = 40, top = 170, bottom = 430, lo = -5, hi = 65;
    const yOf = e => bottom - (Math.max(lo, Math.min(hi, e)) - lo) * (bottom - top) / (hi - lo);
    panel(x0 - 26, top - 12, 44, bottom - top + 36);
    ctx.strokeStyle = S.muted; ctx.beginPath();
    ctx.textAlign = 'right'; ctx.font = font(7, true); ctx.fillStyle = S.muted;
    for (let k = lo; k <= hi; k++) {
      const y = yOf(k), major = k % 5 === 0;
      ctx.moveTo(x0, y); ctx.lineTo(x0 + (major ? 7 : 3), y);
      if (major && k % 10 === 0) ctx.fillText(String(k), x0 - 4, y + 2.5);
    }
    ctx.moveTo(x0, top); ctx.lineTo(x0, bottom);
    ctx.stroke();
    if (t?.e != null) { ctx.fillStyle = S.target; ctx.fillRect(x0 - 1, yOf(t.e) - 1.5, 10, 3); }
    ctx.fillStyle = S.ink; ctx.fillRect(x0 - 2, yOf(d.e) - 1, 13, 2);
    ctx.textAlign = 'center'; spaced(true); ctx.font = font(7, false, 600);
    ctx.fillStyle = dE == null ? S.soft : onE ? S.good : S.soft;
    ctx.fillText(dE == null ? 'ELEV' : onE ? 'ON' : `${dE > 0 ? '▲' : '▼'} ${Math.abs(dE).toFixed(1)}°`, x0 - 4, bottom + 16);
    spaced(false);

    // The firing data, the mark and the observer.
    setAnchoredTransform(ctx, frame, [0.5, 1], dpr);
    const rows = [];
    // The owner, 2026-12-07: "still a bit too much info". The scales carry
    // bearing and elevation; the panel keeps the range, the charge and trouble.
    if (!t) rows.push(['TARGET', 'None marked', S.soft]);
    else rows.push(['TARGET', `${Math.round(t.range)} M${t.left != null ? `   ${t.left} S` : ''}`, S.ink]);
    if (d.charge) rows.push(['CHARGE', `${d.charge.n} of ${d.charge.of}   ${Math.round(d.charge.v)} M/S${d.charge.auto ? '   AUTO' : ''}`, S.ink]);
    if (t?.out) rows.push(['STATUS', 'Out of range', S.target]);
    else if (t?.masked) rows.push(['STATUS', 'Hill in the way', S.target]);
    else if (onB && onE) rows.push(['STATUS', 'Laid, fire', S.good]);
    if (d.call) rows.push(['OBSERVER', d.call.text.replace(/^OBSERVER:\s*/, ''), d.call.good ? S.good : S.ink]);
    const w = 300, rowH = 13, h = rows.length * rowH + 22, top0 = 600 - 70 - h;
    panel(400 - w / 2, top0, w, h);
    rows.forEach(([label, value, color], i) => {
      const y = top0 + 14 + i * rowH;
      ctx.textAlign = 'left'; spaced(true); ctx.font = font(6.5, false, 600); ctx.fillStyle = S.muted;
      ctx.fillText(label, 400 - w / 2 + 10, y);
      spaced(false); ctx.font = font(8, label === 'FIRING DATA', 500); ctx.fillStyle = color;
      ctx.fillText(value, 400 - w / 2 + 78, y);
    });
    ctx.textAlign = 'center'; ctx.font = font(6.5, false, 500); ctx.fillStyle = S.faint;
    spaced(true);
    ctx.fillText('ARROWS AIM   [ ] CHARGE   RMB CLOSE', 400, top0 + h - 5);
    spaced(false);
    ctx.textAlign = 'start';
  }

  // --- the gunner's bars and dial (local mod, 2026-11-21) ---------------------
  //
  // Retail's `DirectionBar` group (features/artillery-spotting, section 7),
  // which the page had not drawn (the owner: "there's also a bunch of icons
  // for something called Artillery ... can you add it"). While a gunner in an
  // `artPos` seat looks through a marker (view mode 17), with a weapon:
  //   - X, the traverse: the gun's yaw against its seat's PCO, degrees, right
  //     positive (`DirBarRotate` R folds a rear turret's: X - R above 0, else
  //     X + R); `DirectionBarX = 128 + 128 X / DirBarXScale`, on a ruler at
  //     the top whose zero is the screen's middle;
  //   - Y, the elevation: the gun's against the hull, less 90 degrees;
  //     `DirectionBarY = (Y - Min) 256 / (Max - Min)`, on a ruler upright at
  //     the left, its zero line at `DirBarYScaleBelow 256 / (Max - Min)`;
  //   - the "old" ghosts: X and Y as they were at the last pull of the
  //     trigger, at 0.4 alpha, to correct from;
  //   - the dial: the arrow is how far to traverse to the marked target
  //     (`ArtDofAngle`), a dot the bearing to the spotter's vantage. Retail
  //     turns the dial about the screen's corner, which reads as a quirk
  //     (unconfirmed); here it is centred where retail places it.
  const ART_HUD = 'maps/_shared/hud';
  const ART_PICTURES = ['artillery_grid_hori_256x32', 'artillery_marker_32x8', 'artillery_zeromarker_4x32',
    'artillery_circle_256x256', 'artillery_arrow_16x16'];
  function artPicture(name) {
    const key = `art|${name}`;
    if (!images.has(key)) {
      images.set(key, null);
      const img = new Image();
      img.onload = () => { images.set(key, img); lastSig = ''; };
      img.src = `${ART_HUD}/${name}.png${page.bust()}`;
    }
    return images.get(key);
  }
  let ghost = null;          // { x, y }: the bars at the last pull
  let fireWas = false;
  let ghostSeat = '';
  const _gq = new THREE.Quaternion(), _sq = new THREE.Quaternion(), _rq = new THREE.Quaternion();
  const _gf = new THREE.Vector3(), _f = new THREE.Vector3(), _gp = new THREE.Vector3(), _lay = new THREE.Vector3();
  // The lay, solved again only when the gun or the mark has moved half a
  // metre or the round changed: a solve is a few thousand flight steps.
  // The low arc at full charge; a hill in its way, the high arc: at full
  // charge if it lands, else a howitzer's reduced charge (`minSpeed`,
  // ballistics.js) at the steepest elevation that clears. `speed` is the
  // charge the gun is then loaded with (`group.chargeSpeed`).
  let layKey = '', layAnswer = null;
  // The owner, 2026-12-07: a 65 degree shell at full speed lands km off the
  // map. A howitzer's charges (m/s), then the gun's full speed as the last.
  const CHARGES = [70, 100, 130, 160];
  const chargeList = full => [...CHARGES.filter(v => v < full), full];
  /** The charge picked with [ and ] (1-based), null for the lowest that lands. */
  let chargePick = null;
  function solveLay(law, origin, target, maxElev) {
    const fullSpeed = law.full ?? law.speed;
    const key = [...origin, ...target].map(v => Math.round(v * 2)).join(',') + `|${fullSpeed}|${law.k}|${maxElev.toFixed(3)}|${chargePick}`;
    if (key === layKey) return layAnswer;
    layKey = key;
    const ground = typeof page.groundHeight === 'function' ? (x, z) => page.groundHeight(x, z) : () => -Infinity;
    const list = chargeList(fullSpeed);
    const tries = list.map((v, i) => ({ v, n: i + 1 })).filter(c => chargePick == null || c.n === Math.min(chargePick, list.length));
    // Lowest charge first, low arc then high arc (a degree under the top: a
    // hull on a slope would put the very top past the ruler).
    let sol = null, blocked = null;
    for (const high of [false, true]) {
      for (const { v, n } of tries) {
        const at = { ...law, speed: v };
        const s = layFor(at, origin, target, high ? maxElev - Math.PI / 180 : maxElev, { high });
        if (!s) continue;
        const one = { ...s, speed: v, charge: n };
        if (clearsGround(at, origin, s, ground)) { sol = one; break; }
        blocked ??= { ...one, masked: true };
      }
      if (sol) break;
    }
    layAnswer = sol ?? blocked;
    return layAnswer;
  }
  /** Out of the view: the full charge back in. Null, for the bars. */
  function dropCharge() {
    if (chargedGun) { chargedGun.chargeSpeed = 0; chargedGun = null; }
    return null;
  }
  /** The gun the view last loaded a charge into, so leaving the view puts
   *  its full charge back. */
  let chargedGun = null;
  function loadCharge(gun, speed, full) {
    if (chargedGun && chargedGun !== gun) chargedGun.chargeSpeed = 0;
    gun.chargeSpeed = speed < full ? speed : 0;
    chargedGun = gun.chargeSpeed ? gun : null;
  }
  function artBars(seat) {
    const db = seat?.dirBar;
    const occupancy = page.occupancy;
    if (!db || !occupancy?.root) return null;
    const groups = occupancy.groups;
    const gun = [...(groups?.manned ?? []), ...(groups?.driven ?? [])]
      .find(g => (g.stats?.input || g.node?.userData?.fireArms?.input || 'c_PIFire') === 'c_PIFire');
    const node = gun?.muzzles?.[0] ?? gun?.node;
    if (!node) return null;
    const pco = occupancy.seatInfo?.(occupancy.activeSeatId)?.node ?? occupancy.root;
    node.updateWorldMatrix(true, false);
    node.getWorldQuaternion(_gq);
    node.getWorldPosition(_gp);
    _gf.set(0, 0, -1).applyQuaternion(_gq);
    pco.getWorldQuaternion(_sq).invert();
    occupancy.root.getWorldQuaternion(_rq).invert();
    const span = (Number(db.yScaleMax) - Number(db.yScaleMin)) || 1;
    // A world direction on the two rulers: the gun's (the yellow marks) and
    // the lay's (the red notches), by the one rule.
    const barsOf = dir => {
      // X: the yaw against the seat's PCO.
      _f.copy(dir).applyQuaternion(_sq);
      let x = THREE.MathUtils.radToDeg(Math.atan2(_f.x, -_f.z));
      const r = Number(db.rotate) || 0;
      if (r > 0) x = x > 0 ? x - r : x + r;
      // Y: the elevation against the hull, less 90.
      _f.copy(dir).applyQuaternion(_rq);
      const y = THREE.MathUtils.radToDeg(Math.asin(Math.max(-1, Math.min(1, _f.y)))) - 90;
      return { deg: x, x: 128 + 128 * x / (Number(db.xScale) || 90), y: (y - Number(db.yScaleMin)) * 256 / span };
    };
    const own = barsOf(_gf);
    // A gun that turns all the way round: the ruler rides on the gun.
    const freeX = sol => {
      if (!db.free) return sol;
      const d = sol.deg - own.deg;
      return { ...sol, x: 128 + 128 * (d - Math.round(d / 360) * 360) / (Number(db.xScale) || 90) };
    };
    const { x: barX, y: barY } = freeX(own);
    const zeroY = (Number(db.yScaleBelow) || 0) * 256 / span;
    // The ghosts, on the pull; a new seat starts without.
    const key = localSeatKey();
    if (key !== ghostSeat) { ghostSeat = key; ghost = null; }
    const fire = !!page.fireHeld?.();
    if (fire && !fireWas) ghost = { deg: own.deg, x: own.x, y: barY };
    fireWas = fire;
    // The dial: to the target, and to the spotter's vantage.
    let marker = view.markerId != null ? cameras.byId(view.markerId) : null;
    // The gun's own view (`AIM_VIEW`) opened with no mark: the newest the
    // team has, if one comes.
    if (!marker && view.markerId === OWN_VIEW) marker = teamMarkers(cameras, page.localTeam(), now)[0] ?? null;
    let dof = null, pos = null;
    if (marker?.target) {
      const tx = marker.target[0] - _gp.x, tz = marker.target[2] - _gp.z;
      dof = Math.atan2(_gf.x * tz - _gf.z * tx, _gf.x * tx + _gf.z * tz);
    }
    const eyeAt = marker?.matrix?.position;
    if (eyeAt) {
      const ex = eyeAt[0] - _gp.x, ez = eyeAt[2] - _gp.z;
      pos = Math.atan2(_gf.x * ez - _gf.z * ex, _gf.x * ex + _gf.z * ez);
    }
    // Local mod (artillery-lay.js): the lay that lands this gun's shell on
    // the marked point, as red notches; `range` null when it cannot reach.
    // A low arc a hill stands in takes the high one, lobbed over it.
    let lay = null, layNow = null, chargeNow = null;
    const law = shellLaunch(page.guns, gun);
    if (marker?.target) {
      const sol = layNow = law ? solveLay(law, [_gp.x, _gp.y, _gp.z], marker.target, (Number(db.yScaleAbove) || 45) * Math.PI / 180) : null;
      const range = Math.hypot(marker.target[0] - _gp.x, marker.target[2] - _gp.z);
      if (law?.full && sol && !sol.masked) { loadCharge(gun, sol.speed, law.full); chargeNow = sol.charge; }
      lay = sol ? { ...freeX(barsOf(_lay.fromArray(layDirection(sol)))), range, high: sol.high, masked: sol.masked,
        charge: law?.full && sol.speed < law.full ? sol.speed / law.full : null }
        : law ? { range, out: true } : null;
    }
    // No mark, or none the lay lands: the picked charge, else charge 3, so a
    // hand-laid lob stays on the map.
    if (chargeNow == null && law?.full && aimOpen()) {
      const list = chargeList(law.full);
      chargeNow = Math.min(chargePick ?? 3, list.length);
      loadCharge(gun, list[chargeNow - 1], law.full);
    } else if (chargeNow == null && !marker?.target) dropCharge();
    // The gun's dials (`AIM_VIEW`): its bearing and elevation, and the
    // firing data for the mark, all in the world's degrees.
    let dials = null, fireAt = null;
    if (aimOpen()) {
      const deg = r => r * 180 / Math.PI;
      const compass = r => ((deg(r) % 360) + 360) % 360;
      dials = { b: compass(Math.atan2(_gf.x, -_gf.z)), e: deg(Math.asin(Math.max(-1, Math.min(1, _gf.y)))), t: null,
        charge: chargeNow && law?.full ? { n: chargeNow, of: chargeList(law.full).length, v: chargeList(law.full)[chargeNow - 1], auto: chargePick == null } : null,
        scope: !ride.shot };
      if (marker?.target) {
        const range = Math.hypot(marker.target[0] - _gp.x, marker.target[2] - _gp.z);
        const sol = layNow;
        dials.t = { b: compass(sol?.bearing ?? Math.atan2(marker.target[0] - _gp.x, -(marker.target[2] - _gp.z))),
          e: sol && !lay?.out ? deg(sol.elev) : null, range,
          high: !!sol?.high, masked: !!sol?.masked, out: !!lay?.out, charge: lay?.charge ?? null };
        dials.t.by = nameOf(marker.owner) || null;
        dials.t.left = Math.max(0, Math.floor(cameras.remaining(marker, now)));
        fireAt = { origin: [_gp.x, _gp.y, _gp.z], target: marker.target };
      }
    }
    return { x: barX, y: barY, zeroY, ghost: ghost && freeX(ghost), dof, pos, lay, dials, fire: fireAt };
  }

  /** The bars and the dial (`artBars`), in the 800 x 600 HUD space. */
  function paintBars(ctx, frame, dpr, b) {
    const grid = artPicture('artillery_grid_hori_256x32'), mark = artPicture('artillery_marker_32x8');
    const zero = artPicture('artillery_zeromarker_4x32'), circle = artPicture('artillery_circle_256x256');
    const arrow = artPicture('artillery_arrow_16x16');
    // The traverse, at the top, its zero the screen's middle.
    setAnchoredTransform(ctx, frame, [0.5, 0], dpr);
    if (grid) ctx.drawImage(grid, 272, 139);
    if (zero) ctx.drawImage(zero, 398, 139);
    const markAt = (v, a) => { if (!mark) return; ctx.globalAlpha = a; ctx.drawImage(mark, 400 + (v - 128) - 16, 139 + 12); ctx.globalAlpha = 1; };
    // The lay's notch (red), under the gun's mark, and the range.
    const notch = (v, y0, h) => { ctx.fillStyle = 'rgba(225,40,30,0.95)'; ctx.fillRect(v - 2, y0, 4, h); };
    // Off a ruler is past the gun's own limits: a hull turns to it, a
    // stationary gun cannot reach it.
    const onRuler = v => v >= 0 && v <= 256;
    const lay = b.lay;
    const wide = lay && !lay.out && !onRuler(lay.x), steep = lay && !lay.out && !onRuler(lay.y);
    if (lay && !lay.out && !wide) notch(400 + (lay.x - 128), 139 + 4, 24);
    if (lay) {
      ctx.font = '600 11px Futura,"Trebuchet MS",sans-serif';
      ctx.textAlign = 'center';
      const bad = lay.out || wide || steep || lay.masked;
      ctx.fillStyle = bad ? 'rgba(225,40,30,0.95)' : 'rgba(242,234,216,0.9)';
      const why = lay.out ? 'OUT OF RANGE' : wide ? `TURN ${lay.x < 0 ? 'LEFT' : 'RIGHT'}` : steep ? 'PAST ELEVATION'
        : lay.masked ? 'HILL IN THE WAY'
        : lay.high ? `HIGH ARC${lay.charge ? `  CHARGE ${Math.round(lay.charge * 100)}%` : ''}` : 'TARGET';
      ctx.fillText(`${why}  ${Math.round(lay.range)} M`, 400, 139 + 46);
      ctx.textAlign = 'start';
    }
    if (b.ghost) markAt(b.ghost.x, 0.4);
    markAt(b.x, 1);
    // The elevation, upright at the left, up the screen.
    setAnchoredTransform(ctx, frame, [0, 0.5], dpr);
    ctx.save();
    ctx.translate(56, 300);
    ctx.rotate(-Math.PI / 2);
    if (grid) ctx.drawImage(grid, -128, -16);
    const along = v => v - 128;
    if (zero) ctx.drawImage(zero, along(b.zeroY) - 2, -16);
    const markUp = (v, a) => { if (!mark) return; ctx.globalAlpha = a; ctx.drawImage(mark, along(v) - 16, -4); ctx.globalAlpha = 1; };
    if (b.lay && !b.lay.out && b.lay.y >= 0 && b.lay.y <= 256) { ctx.fillStyle = 'rgba(225,40,30,0.95)'; ctx.fillRect(along(b.lay.y) - 2, -12, 4, 24); }
    if (b.ghost) markUp(b.ghost.y, 0.4);
    markUp(b.y, 1);
    ctx.restore();
    // The dial, in the middle.
    setAnchoredTransform(ctx, frame, [0.5, 0.5], dpr);
    if (circle) { ctx.globalAlpha = 0.85; ctx.drawImage(circle, 273, 174); ctx.globalAlpha = 1; }
    const onRing = (angle, draw) => {
      ctx.save();
      ctx.translate(401, 302);
      ctx.rotate(angle);
      ctx.translate(0, -112);
      draw();
      ctx.restore();
    };
    if (b.pos != null) onRing(b.pos, () => { ctx.fillStyle = 'rgba(255, 230, 90, 0.75)'; ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.fill(); });
    if (b.dof != null && arrow) onRing(b.dof, () => ctx.drawImage(arrow, -8, -8));
  }

  function paint(stageW, stageH) {
    paintHud(hud(), stageW, stageH);
  }

  /** The overlay `h` describes (`hud()`'s shape) on `scout-canvas`: the
   *  page's gunner's, or a replayed one's (replay-spotting.js). */
  function paintHud(h, stageW, stageH, chrome = null) {
    if (!canvas || !stageW || !stageH) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const sy = hudFrame(stageW, stageH, [VIRTUAL_W, VIRTUAL_H]).k;
    const iconY = h.icon ? clearOf(chrome, SCOUT_ICON_AT, SCOUT_ICON_SIZE, stageW, stageH) : SCOUT_ICON_AT[1];
    const boxY = h.line ? clearOf(chrome, SCOUT_BOX_AT, SCOUT_BOX_SIZE, stageW, stageH) : SCOUT_BOX_AT[1];
    const b = h.bars;
    const barSig = b ? `${Math.round(b.x)},${Math.round(b.y)},${b.ghost ? `${Math.round(b.ghost.x)},${Math.round(b.ghost.y)}` : '-'},`
      + `${b.dof == null ? '-' : Math.round(b.dof * 100)},${b.pos == null ? '-' : Math.round(b.pos * 100)},`
      + `${b.lay ? `${b.lay.out ? 'o' : `${Math.round(b.lay.x)},${Math.round(b.lay.y)}`},${Math.round(b.lay.range)},${b.lay.high ? 'h' : ''}${b.lay.masked ? 'm' : ''}${b.lay.charge ? Math.round(b.lay.charge * 100) : ''}` : '-'}` : '';
    const aimSig = h.dials ? JSON.stringify(h.dials, (k, v) => (typeof v === 'number' ? Math.round(v * 100) : v)) : '';
    const sig = `${h.icon}|${h.line}|${h.seconds}|${h.viewing}|${Math.round(h.fade * 100)}|${barSig}|${aimSig}`
      + `|${stageW}x${stageH}@${dpr}|${images.size}|${page.sprite?.('binocular') ? 1 : 0}`
      + `|${Math.round(iconY * sy)}|${Math.round(boxY * sy)}`;
    if (sig === lastSig) return;
    lastSig = sig;
    const cw = Math.round(stageW * dpr);
    const ch = Math.round(stageH * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    // Local mod: the fade and the binoculars cover the screen edge to edge;
    // the icon and the box are drawn unstretched at their anchor.
    const frame = hudFrame(stageW, stageH, [VIRTUAL_W, VIRTUAL_H]);
    setStretchedTransform(ctx, frame, dpr);
    ctx.imageSmoothingEnabled = false;
    if (h.fade > 0) {
      ctx.globalAlpha = h.fade;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);
      ctx.globalAlpha = 1;
    }
    if (h.viewing && !h.dials) {
      const binocular = picture('binocular') ?? page.sprite?.('binocular');
      if (!drawOpticArt(ctx, 'binocular') && binocular) {
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(binocular, ...BINOCULAR_RECT);
        ctx.imageSmoothingEnabled = false;
      }
    }
    if (h.dials) {
      ctx.imageSmoothingEnabled = true;
      // The owner, 2026-12-07: the sniper scope's round window (not its
      // reticle) over the gun's view; off while the camera rides the shell.
      // Not loaded yet: paint again next frame.
      if (h.dials.scope && !drawOpticArt(ctx, 'sniper')) lastSig = '';
      setStretchedTransform(ctx, frame, dpr);
      paintDials(ctx, frame, dpr, h.dials);
      setStretchedTransform(ctx, frame, dpr);
      ctx.imageSmoothingEnabled = false;
    } else if (h.bars) {
      ctx.imageSmoothingEnabled = true;
      paintBars(ctx, frame, dpr, h.bars);
      ctx.imageSmoothingEnabled = false;
    }
    // The dials carry the scout's name and time themselves.
    if (!h.dials && (h.icon || h.line)) {
      setAnchoredTransform(ctx, frame, anchorOf([...SCOUT_ICON_AT, ...SCOUT_ICON_SIZE], [VIRTUAL_W, VIRTUAL_H], SCOUT_ANCHOR), dpr);
    }
    if (h.icon && !h.dials) {
      const img = picture(`icon_scout_${h.icon}`);
      if (img) ctx.drawImage(img, SCOUT_ICON_AT[0], iconY);
    }
    if (h.line && !h.dials) {
      const width = page.text?.(ctx, h.line, SCOUT_BOX_AT[0], boxY) ?? 0;
      page.text?.(ctx, String(h.seconds), SCOUT_BOX_AT[0] + width + 8, boxY);
    }
  }

  /** For the test hooks: the list, the selector, the view and the HUD. */
  function state() {
    const seat = localSeat();
    return {
      now,
      seat: seat ? { seat: seat.seat, externTrace: seat.externTrace } : null,
      tableReady: !!table(),
      gate: selector.gate(),
      markers: cameras.list.map(m => ({
        id: m.id, owner: m.owner, team: m.team, hit: m.hit,
        eye: m.matrix.position, forward: m.matrix.forward, target: m.target,
        remaining: cameras.remaining(m, now), removeAt: m.removeAt,
      })),
      selected: selector.selected,
      viewing: selector.viewing,
      view: view.markerId,
      lookAt: view.lookAt ? [...view.lookAt] : null,
      trace: traceShot ? traceShot.mesh.position.toArray() : null,
      hud: hud(),
      wedges: wedges().map(m => m.id),
    };
  }

  return {
    cameras, selector, view, mark, frame, step, reset, paint, paintHud, state,
    mapKey, drawMap, drawWedges, table, picture,
    // The artillery fire kick on the drawn view (map.html draw()); returns the
    // function that undoes it, or null when no kick is running.
    kickView: camera => kick.apply(camera),
  };
}
