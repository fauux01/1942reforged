// Local mod: small-arms rounds that fly as real ones (features/ballistics).
//
// The owner: "experiment with bullet velocity, bullet drop, with tracers, and
// a debug tool so I can see all the bullet trajectories with a time out...
// I also want bullet travel times based on their speed, and I want bullet
// energy to slowly go slower and fall faster as irl."
//
// Retail flies a soldier's round at its `velocity` in a straight line
// (`gravityModifier 0`, no drag), and the page's bots did not fly theirs at
// all (the referee's instant ray). Here every rifle, SMG, machine gun and
// pistol round:
//
//   - leaves at its gun's real muzzle velocity (`MUZZLE`, by weapon name;
//     the round's own `velocity` where the weapon is not in the table);
//   - is slowed by air, `dv/dt = -k |v| v`, so it keeps `exp(-k x)` of its
//     speed after `x` metres (`DRAG`: a full-power rifle round keeps about
//     85 % at 300 m, a pistol round about 85 % at 100 m);
//   - falls at Earth's 9.81 m/s^2 (not the engine's 14.73: that is the
//     world's for vehicles and shells, and stays theirs), so the slower it
//     gets the more it drops;
//   - takes the time that flight takes to get anywhere, and meets whatever is
//     in its way, a man or a wall, only when it gets there.
//
// Shells, rockets, bombs and grenades keep the flight they had. `?ballistics=0`
// puts the straight retail rounds and the bots' instant rays back.
//
// The trajectories (`createTrajectoryLines`): every round's path drawn as a
// line, fading out over `time` seconds, with a cross where it stopped (red on
// a man, yellow on the world, grey where it ran out of life). On with
// `?trajectories=1` (or `=<seconds>`), or the game console's
// `Debug.trajectories 1` and `Debug.trajectoryTime <seconds>`.

import * as THREE from 'three';

export const BALLISTICS = {
  // In the browser only: the headless match and the tests keep retail's rounds.
  on: typeof location !== 'undefined' && new URLSearchParams(location.search).get('ballistics') !== '0',
  /** Earth's gravity for a small-arms round (m/s^2, downward). */
  gravity: 9.81,
  /** Longest step one integration takes (s). */
  substep: 1 / 240,
};

/**
 * Real muzzle velocities (m/s), by the weapon's name. The first pattern that
 * matches wins.
 */
export const MUZZLE = [
  [/k98|kar98|mauser/i, 760],          // 7.92x57 sS, Kar98k
  [/no4|enfield|lee/i, 744],           // .303 Mk VII, No.4
  [/mosin|svt/i, 840],                 // 7.62x54R
  [/garand|m1_?garand|springfield|m1903/i, 853],   // .30-06 M2 ball
  [/g43|gewehr/i, 745],
  [/type ?38|arisaka|type ?99rifle/i, 765],
  [/sg44|stg44|mp44/i, 685],           // 7.92x33 Kurz
  [/mg42|mg34/i, 755],
  [/dp($|28)|^dp/i, 840],
  [/bar1918|^bar/i, 860],
  [/bren/i, 743],
  [/browning|m1919/i, 853],
  [/type ?99|japmg/i, 730],
  [/mp40|mp18|sten|mp ?38/i, 400],     // 9x19 from a submachine gun
  [/thompson/i, 285],                  // .45 ACP
  [/colt|m1911/i, 253],
  [/walther|p38|luger/i, 365],
  [/nambu/i, 290],
];

/**
 * Drag constants k (1/m): a round keeps `exp(-k x)` of its speed over `x`
 * metres. By the weapon's name, then by its kind.
 */
export const DRAG = {
  byName: [
    [/sg44|stg44|mp44/i, 0.0012],       // the short Kurz round sheds speed fast
    [/thompson/i, 0.0010],              // heavy, slow .45
    [/50cal|m2hb/i, 0.0005],
  ],
  rifle: 0.0006, mg: 0.0006, smg: 0.0016, pistol: 0.0018,
};

/** Weapon names whose rounds are not flown here (melee, charges...). */
const NOT_A_GUN = /knife|bayonet|grenade|medpack|medikit|wrench|repair|bazooka|panzerschreck|piat|mortar|binoc|tnt|mine|satchel|detonator|explosive|exppack|flame|molotov|smoke|kit$/i;
const MG = /^(mg\d|dp($|28)|bar|bren|browning|m1919|type ?9[69]|lewis|fg42|japmg)/i;
const PISTOL = /colt|walther|p38|luger|tt33|nambu|webley|pistol|revolver|m1911/i;
const SMG = /mp40|mp18|sten|thompson|ppsh|mp ?38|sg44|stg44/i;

function kindOf(name) {
  if (MG.test(name)) return 'mg';
  if (PISTOL.test(name)) return 'pistol';
  if (SMG.test(name)) return 'smg';
  return 'rifle';
}

/**
 * The flight of `weapon`'s round: `{ speed, k }`, or null when it is not a
 * small-arms round (or the mod is off). `authored` is the round's own speed,
 * used when the weapon is not in `MUZZLE`.
 */
export function ballisticLaw(weapon, authored = 0) {
  if (!BALLISTICS.on) return null;
  const name = String(weapon ?? '');
  if (!name || NOT_A_GUN.test(name)) return null;
  const speed = MUZZLE.find(([re]) => re.test(name))?.[1] ?? (authored > 0 ? authored : 0);
  if (!(speed > 0)) return null;
  const k = DRAG.byName.find(([re]) => re.test(name))?.[1] ?? DRAG[kindOf(name)] ?? DRAG.rifle;
  return { speed, k };
}

/**
 * Advance a round `dt` seconds: drag and gravity on `velocity`, the move on
 * `position` (both THREE.Vector3, changed in place). Semi-implicit, in steps
 * of at most `BALLISTICS.substep`. Returns the distance flown.
 */
export function stepBallistic(position, velocity, k, dt, gravity = BALLISTICS.gravity) {
  let left = dt, flown = 0;
  while (left > 1e-9) {
    const h = Math.min(left, BALLISTICS.substep);
    const s = velocity.length();
    const drag = k * s;
    velocity.x -= drag * velocity.x * h;
    velocity.y -= (drag * velocity.y + gravity) * h;
    velocity.z -= drag * velocity.z * h;
    position.addScaledVector(velocity, h);
    flown += velocity.length() * h;
    left -= h;
  }
  return flown;
}

/**
 * The trajectory lines. `page`: `scene`. `start(color)` a round's line,
 * `point(line, x, y, z)` as it flies, `end(line, kind)` where it stopped
 * ('body', 'world' or 'expired'); `tick()` a frame.
 */
export function createTrajectoryLines(page, { time = 8 } = {}) {
  const MAX_SEGMENTS = 60000;
  const lines = [];        // { color, points: [x,y,z,t,...], end: null | { kind, x, y, z }, ended: t }
  let on = false;
  let mesh = null;
  const positions = new Float32Array(MAX_SEGMENTS * 2 * 3);
  const colors = new Float32Array(MAX_SEGMENTS * 2 * 4);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4).setUsage(THREE.DynamicDrawUsage));
  const now = () => performance.now() / 1000;
  const END_COLOR = { body: [1, 0.15, 0.15], world: [1, 0.85, 0.2], expired: [0.6, 0.6, 0.6] };

  function build() {
    if (mesh) return;
    mesh = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, depthTest: true, fog: false, toneMapped: false,
    }));
    mesh.name = 'trajectories';
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
  }

  const api = {
    get on() { return on; },
    get time() { return time; },
    set(v) {
      on = !!v;
      if (!on) lines.length = 0;
      return on;
    },
    setTime(s) { if (Number.isFinite(s) && s > 0) time = s; return time; },
    /** A new round's line, or null while the tool is off. */
    start(color = [0.3, 0.9, 1]) {
      if (!on) return null;
      const line = { color, points: [], end: null, ended: 0 };
      lines.push(line);
      if (lines.length > 4000) lines.shift();
      return line;
    },
    point(line, x, y, z) {
      if (!line || line.end) return;
      line.points.push(x, y, z, now());
    },
    end(line, kind = 'world', at = null) {
      if (!line || line.end) return;
      if (at) line.points.push(at.x, at.y, at.z, now());
      const n = line.points.length;
      line.end = n >= 4 ? { kind, x: line.points[n - 4], y: line.points[n - 3], z: line.points[n - 2] } : { kind, x: 0, y: 0, z: 0 };
      line.ended = now();
    },
    tick() {
      if (!on && !mesh?.parent) return;
      if (!on) { mesh.parent?.remove(mesh); return; }
      build();
      if (page.scene && mesh.parent !== page.scene) page.scene.add(mesh);
      const t = now();
      let v = 0;
      const put = (x, y, z, r, g, b, a) => {
        positions[v * 3] = x; positions[v * 3 + 1] = y; positions[v * 3 + 2] = z;
        colors[v * 4] = r; colors[v * 4 + 1] = g; colors[v * 4 + 2] = b; colors[v * 4 + 3] = a;
        v++;
      };
      for (let i = lines.length - 1; i >= 0 && v < MAX_SEGMENTS * 2 - 12; i--) {
        const line = lines[i];
        const p = line.points;
        const [r, g, b] = line.color;
        // Each piece fades on its own clock, from when the round passed it.
        for (let j = 4; j < p.length && v < MAX_SEGMENTS * 2 - 12; j += 4) {
          const age = t - p[j + 3];
          if (age > time) continue;
          const a = Math.max(0, 1 - age / time);
          put(p[j - 4], p[j - 3], p[j - 2], r, g, b, a);
          put(p[j], p[j + 1], p[j + 2], r, g, b, a);
        }
        if (line.end) {
          const age = t - line.ended;
          if (age <= time) {
            const a = Math.max(0, 1 - age / time);
            const [er, eg, eb] = END_COLOR[line.end.kind] ?? END_COLOR.world;
            const s = 0.25, { x, y, z } = line.end;
            put(x - s, y, z, er, eg, eb, a); put(x + s, y, z, er, eg, eb, a);
            put(x, y - s, z, er, eg, eb, a); put(x, y + s, z, er, eg, eb, a);
            put(x, y, z - s, er, eg, eb, a); put(x, y, z + s, er, eg, eb, a);
          }
          // A line wholly faded is forgotten.
          if (age > time && (p.length < 4 || t - p[p.length - 1] > time)) lines.splice(i, 1);
        }
      }
      geometry.setDrawRange(0, v);
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;
    },
    get count() { return lines.length; },
  };
  return api;
}
