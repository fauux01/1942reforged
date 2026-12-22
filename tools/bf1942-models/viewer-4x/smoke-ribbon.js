// Local mod: a rocket's smoke as one continuous trail (features/ballistics).
//
// The owner, of the bazooka's trail: "it's using very few sprites probably to
// save processing power back in 2002... can we make it more realistic now
// right? like have it more streaky, instead of separate balls of smoke?"
// Retail's `e_rocketFume` puts out 100 round puffs a second (`Em_rocketFume_
// Smoke`, the `e_muzs1_I` sprite), each braked to a stop behind the rocket, so
// a 50 m/s Bazooka round leaves a string of beads. Here that emitter is left
// out (the motor's flame, `Em_rocketFume_Fire`, stays) and the rocket draws a
// ribbon through the points it passed instead:
//
//   - a strip turned to face the camera along the whole path, one draw per
//     trail, its texture streaked along the flight (procedural, no sprite);
//   - thin and dense at the motor, widening and thinning as it ages, each
//     point on its own clock, so the oldest part of the trail spreads and
//     fades first;
//   - drifting a little up and with the wind's slow wander, so it does not
//     hang as a rod;
//   - left behind when the round lands, until the last of it has faded.
//
// `?smokeribbon=0` puts retail's puffs back.

import * as THREE from './vendor/three.module.js';

export const RIBBON = {
  on: typeof document !== 'undefined' && typeof location !== 'undefined'
    && new URLSearchParams(location.search).get('smokeribbon') !== '0',
  /** Seconds a point of the trail lives (and a random share more). */
  life: 5.5, lifeJitter: 0.35,
  /** Width (m) at the motor, and what it spreads to, and how fast. */
  width0: 0.22, width1: 2.8, spread: 1.6,
  /** Opacity where it leaves the motor. */
  alpha: 0.62,
  /** Metres between the trail's points. */
  spacing: 0.45,
  /** How far it rises (m/s) and wanders (m) as it ages. */
  rise: 0.22, wander: 0.55,
  /** The smoke's own colour, before the level's light. */
  color: [0.34, 0.33, 0.31],   // linear: a warm mid grey on screen
  /** Most points one trail holds, and most trails at once. */
  maxPoints: 700, maxTrails: 24,
};

/**
 * Local mod (features/sw-jet-exhaust): the jets' smoke, the same streaked
 * trail drawn behind each nozzle of a Secret Weapons jet while its engine runs
 * and it moves. Retail draws none at full health; the owner asked for it
 * ("we can add a smoke for jets even if it wasn't in the original game ...
 * maybe take the smoke effect you get from bazookas"). Lighter and longer
 * than a rocket's: a jet at 150 m/s lays 100 points a second. `?jetsmoke=0`
 * takes it away.
 */
export const JET_SMOKE = {
  ...RIBBON,
  on: typeof document !== 'undefined' && typeof location !== 'undefined'
    && new URLSearchParams(location.search).get('jetsmoke') !== '0',
  life: 4.0, lifeJitter: 0.3,
  width0: 0.45, width1: 5.0, spread: 1.4,
  alpha: 0.38,
  spacing: 1.5,
  rise: 0.3, wander: 0.8,
  color: [0.42, 0.41, 0.40],
  maxPoints: 1000, maxTrails: 16,
};

/**
 * Local mod (features/plane-wrecks-and-streaks): the white streak a fighter's
 * round leaves in the air, as IL-2 Sturmovik draws one. The owner: "white
 * streaks can disappear after 0.5-1 sec. Don't just let the streaks be
 * completely straight line, should be broken up a bit like the volumetric
 * ground fog". Thin where it is laid, a little wider as it goes, and cut by
 * `breakup`: a noise along the trail (and drifting with its age) multiplies
 * each point's opacity and width, so the streak comes in patches of varying
 * thickness and dissolves from its gaps outward. `?roundstreak=0` takes it
 * away. Started and pushed by `round-streaks.js`.
 */
export const ROUND_STREAK = {
  ...RIBBON,
  on: typeof document !== 'undefined' && typeof location !== 'undefined'
    && new URLSearchParams(location.search).get('roundstreak') !== '0',
  life: 0.75, lifeJitter: 0.3,
  width0: 0.07, width1: 0.75, spread: 0.45,
  alpha: 0.55,
  /** Softer than smoke: it fades on a gentler curve, and thins less as it widens. */
  fadePow: 0.8, thinPow: 0.12,
  spacing: 3,
  rise: 0.05, wander: 0.15,
  color: [0.86, 0.87, 0.9],
  maxPoints: 128, maxTrails: 72,
  /** The mask: metres per noise cell along the trail, how fast it drifts
   *  with age (cells a second), and how much of the trail it cuts away when
   *  new (`gap0`) and by the end of its life (`gap1`). */
  breakup: { cell: 8, drift: 0.9, gap0: 0.28, gap1: 0.66, widthVary: 1.2 },
  /** Trails come back to a pool instead of being disposed (one per round). */
  pool: true,
};

/**
 * Local mod: a tank's or a gun's shell in flight, the same streaked trail as
 * the bazooka's (the owner, 2026-11-22: "re examine the smoke effect of canon
 * shells from tanks and artillery. We remade the bazooka smoke a while ago,
 * that looks pretty good ... I mean the smoke going behind a shell traveling
 * in the air"). Retail's `e_PanzShootTrail` (every vanilla tank and the
 * Priest and Wespe) puts out 23 round puffs a second of `e_muzs2_I`, 0.6 m,
 * living half a second to a second: a string of beads behind a fast shell.
 * A shell has no motor, so this is thinner, lighter and shorter-lived than a
 * rocket's: a haze along its path that spreads and goes in two seconds or
 * so, laid every metre and a half (a shell is several times a rocket's
 * speed). `?shelltrail=0` puts retail's puffs back.
 */
export const SHELL_TRAIL = {
  ...RIBBON,
  on: typeof document !== 'undefined' && typeof location !== 'undefined'
    && new URLSearchParams(location.search).get('shelltrail') !== '0',
  life: 2.2, lifeJitter: 0.35,
  width0: 0.14, width1: 1.6, spread: 1.4,
  alpha: 0.4,
  spacing: 1.5,
  rise: 0.18, wander: 0.4,
  color: [0.4, 0.39, 0.37],
  maxPoints: 600, maxTrails: 32,
};

/**
 * Local mod (features/plane-smoke-contrails): a damaged aircraft's smoke, one
 * black trail from each smoking engine, each point of it hanging 10 s (the
 * owner, 2026-11-30: "I want the black smoke of a damaged airplane, from each
 * engine to last 10 seconds, so make it cpu friendly"). It takes the place of
 * retail's `em_<plane>Damage` and `em_PlaneDamage` puffs at the engine (15-25
 * one-second sprites a second each): one strip a draw per engine instead.
 * `?planesmoke=0` puts the puffs back. Started and ended by
 * `vehicle-wrecks.js` with the hull's damage tier.
 */
export const PLANE_SMOKE = {
  ...RIBBON,
  on: typeof document !== 'undefined' && typeof location !== 'undefined'
    && new URLSearchParams(location.search).get('planesmoke') !== '0',
  life: 10, lifeJitter: 0.1,
  width0: 1.4, width1: 8.5, spread: 3.5,
  alpha: 0.95,
  fadePow: 0.9, thinPow: 0.12,
  spacing: 3,
  rise: 0.55, wander: 1.6,
  color: [0.045, 0.043, 0.04],
  maxPoints: 420, maxTrails: 24,
  breakup: { cell: 14, drift: 0.25, gap0: 0.02, gap1: 0.3, widthVary: 0.7 },
};

/**
 * Local mod (features/plane-smoke-contrails): the long white-grey trail from
 * each engine of a running aircraft high up, as real contrails (the owner,
 * 2026-11-30: "add exhaust too that is long and streaky, like white or grey
 * when in high altitude planes have these contrails ... for like 100m and
 * higher above sea, make it gradual"; then "appear sooner, at lower
 * altitudes but make the trail take longer to reach their full strength").
 * Started 50 m over the sea; each point's opacity is its height's share
 * (`weight`, 50 m nothing, 400 m full), so a climbing plane draws it in
 * gradually. `?contrails=0` takes it
 * away.
 */
export const CONTRAIL = {
  ...RIBBON,
  on: typeof document !== 'undefined' && typeof location !== 'undefined'
    && new URLSearchParams(location.search).get('contrails') !== '0',
  life: 14, lifeJitter: 0.15,
  width0: 0.35, width1: 4.5, spread: 5,
  alpha: 0.5,
  fadePow: 1.0, thinPow: 0.12,
  spacing: 4,
  rise: 0.04, wander: 0.7,
  color: [0.9, 0.91, 0.93],
  maxPoints: 420, maxTrails: 32,
  breakup: { cell: 24, drift: 0.15, gap0: 0.04, gap1: 0.42, widthVary: 0.5 },
  /** Over the sea (m): starts at `from`, full at `full`, ends below `stop`. */
  from: 50, full: 400, stop: 45,
};

/**
 * Local mod (features/plane-wingtip-vapour): the thin white line of
 * condensed air that streams from each wingtip in a hard turn. Started,
 * weighted by the load and ended by `vehicle-wrecks.js` (`stepWingtips`):
 * a point's strength is how hard the plane pulled when it was laid, so the
 * line swells and thins with the stick. Thin and bright, a couple of seconds,
 * barely broken. `?wingtips=0` takes it away.
 */
export const WINGTIP = {
  ...RIBBON,
  on: typeof document !== 'undefined' && typeof location !== 'undefined'
    && new URLSearchParams(location.search).get('wingtips') !== '0',
  // Bold and slow to fade: at 2.2 s, 0.22 m and a fade that thinned with the spread, a one-second-old point was all
  // but gone and the line read as nothing from the chase camera (2026-12-14).
  // Toned down (2026-12-14, the owner: "too dominant"): shorter, thinner and fainter than the 3.5 s, 0.1..0.55 m,
  // full-strength line before it.
  life: 2.6, lifeJitter: 0.15,
  // Thin at the tip, spreading and thinning out as it ages.
  width0: 0.07, width1: 0.4, spread: 1.4,
  alpha: 0.7,
  fadePow: 1.1, thinPow: 0.35,
  spacing: 1.2,
  rise: 0.05, wander: 0,
  /** Wind (`tick`): waves `amp` m across at full growth (`grow` s), `length` m apart along the trail. */
  wave: { amp: 0.9, grow: 1.8, length: 14, drift: 0.25 },
  /** A little above 1: white once tone-mapped (0.95 came out the haze's own grey), not glowing (1.5 read as paint). */
  color: [1.05, 1.07, 1.12],
  /** Points faded in at the live end: one, so the line starts at the tip, in view from the cockpit (a rocket's
   *  smoke takes four, ~2 m, to soften its start). */
  headFade: 1,
  /** Drawn with `lineTexture`, not the smoke's streaks. */
  line: true,
  /** At least ~2.5 px wide in an 800 px tall view however far off (`tick`); up close it keeps its real width. */
  minAngle: 0.003,
  /** Seen from the chase camera, right behind the plane, the lines run straight away from the eye, which the smoke's
   *  edge fade (`EDGE`, 0.12..0.45) wiped out: these converge to a point there, as in the footage, and stay. */
  edge: { from: 0.01, to: 0.06 },
  // Points: a 2.6 s line at 150 m/s, 1.2 m apart (200 cut a fast plane's line short while its tail still showed).
  // Trails: each wing's own, a dozen planes pulling at once, and the ended ones still fading (32 ran out, and the
  // oldest was taken while still on screen: lines vanished mid-air).
  maxPoints: 340, maxTrails: 96,
  // Thickness swells and pinches along the line; patches thin and part as it ages.
  breakup: { cell: 7, drift: 0.35, gap0: 0.0, gap1: 0.42, widthVary: 1.1 },
  pool: true,
  /** Load (g) at which the line starts, and at which it is full. A full stick pull in a Zero holds ~6 g and peaks
   *  near 10; a mouse turn sits at 2..4 g. */
  onset: 1.8, full: 3.5,
  /** Each wing's own load (`vehicle-wrecks.js` `stepWingtips`): the share of the excess load it carries grows with
   *  the angle its roll adds (`roll` per radian, so a wing rolling down at a tenth of the airspeed carries 1.5x), and
   *  each tip's onset wanders by up to `humid` of itself (the air's dampness), so a marginal pull shows one line.
   *  `weight0`: a line's strength at its onset, rising to 1 at `full`. */
  roll: 5, humid: 0.12, weight0: 0.25,
  /** Slowest airspeed (m/s) that draws it, and seconds under the onset before a line ends. */
  minSpeed: 35, hold: 0.4,
};

/** Smooth 1D value noise in [0, 1]. */
function hash1(i) { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
export function noise1(x) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return hash1(i) + (hash1(i + 1) - hash1(i)) * u;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** A point fades out as the view runs along the trail: the sine of the
 *  angle between them, faded from `from` to `to`. `?ribbonedge=0` off. */
const EDGE = (typeof location !== 'undefined' && new URLSearchParams(location.search).get('ribbonedge') === '0')
  ? { from: -1, to: 0 } : { from: 0.12, to: 0.45 };
/** And as the eye comes close: its distance in the strip's widths there. */
const NEAR = (typeof location !== 'undefined' && new URLSearchParams(location.search).get('ribbonedge') === '0')
  ? { from: -2, to: -1 } : { from: 0.8, to: 3.5 };

/** Metres a followed trail's object may move in one frame (`tick`). */
const FOLLOW_JUMP = 100;

let sharedTexture = null;
/** A smoke texture streaked along U (the flight), soft across V. */
/** A crisp line for `WINGTIP`: a solid core across V with soft edges, even along U. The smoke's streak picture is faint
 *  strands and billows (alpha 0.2..0.4), which over a ribbon a few pixels wide averaged to nothing against the sky. */
let lineTex = null;
function lineTexture() {
  if (lineTex) return lineTex;
  const W = 128, H = 64, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d'), img = g.createImageData(W, H);
  const TAU = Math.PI * 2;
  // Solid across nearly all of V, soft only at the rim: the ribbon is a few pixels wide, so V is always sampled
  // from a small mip, which averaged the old narrow core (a third of V) with its clear margins to ~0.3 alpha, and
  // a white line at 0.3 vanished against the haze (2026-12-14). The wobble and the thickness live in the
  // geometry's width (`breakup.widthVary`, `wave`), which a thin line shows and a texture cannot.
  for (let x = 0; x < W; x++) {
    const u = x / W;  // whole periods, so it tiles along the trail
    const strength = 0.8 + 0.12 * Math.sin(TAU * 5 * u + 0.7) + 0.08 * Math.sin(TAU * 13 * u + 2.9);
    for (let y = 0; y < H; y++) {
      const e = 1 - Math.abs((y + 0.5) / H - 0.5) * 2;               // 1 at the core, 0 at the edges
      const a = Math.round(255 * strength * Math.min(1, e / 0.55));
      const v = Math.round(255 * (0.8 + 0.2 * Math.min(1, e / 0.5)));
      img.data.set([v, v, v, a], (y * W + x) * 4);
    }
  }
  g.putImageData(img, 0, 0);
  lineTex = new THREE.CanvasTexture(c);
  lineTex.wrapS = THREE.RepeatWrapping;
  return lineTex;
}

function streakTexture() {
  if (sharedTexture) return sharedTexture;
  const W = 512, H = 128;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const img = g.createImageData(W, H);
  // A few long strands, each a soft line across V that wanders a little
  // along U, summed with low-frequency body and a fine grain.
  const strands = [];
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 7; i++) {
    strands.push({ v: 0.25 + rnd() * 0.5, w: 0.1 + rnd() * 0.14, a: 0.18 + rnd() * 0.22,
                   f1: 1 + Math.floor(rnd() * 3), p1: rnd() * 6.28, f2: 4 + Math.floor(rnd() * 6), p2: rnd() * 6.28,
                   amp: 0.05 + rnd() * 0.09 });
  }
  // Billows: soft blobs scattered along the trail, so it reads as rolling
  // smoke and never as straight lines.
  const billows = [];
  for (let i = 0; i < 26; i++) billows.push({ u: rnd(), v: 0.3 + rnd() * 0.4, r: 0.04 + rnd() * 0.07, a: 0.25 + rnd() * 0.35 });
  // Local mod (features/performance-60fps): what depends on U alone is
  // worked out once a column, and a billow too far off along U to add a
  // thousandth of a step of alpha is skipped. The whole picture took about
  // 0.4 s on the main thread at the first contrail of a match.
  const centres = new Float64Array(strands.length);
  const near = [];
  const BILLOW_CUT = 14;   // exp(-14): under a millionth of the strength
  for (let x = 0; x < W; x++) {
    const u = x / W;
    for (let k = 0; k < strands.length; k++) {
      const st = strands[k];
      centres[k] = st.v + st.amp * Math.sin(2 * Math.PI * st.f1 * u + st.p1)
        + st.amp * 0.5 * Math.sin(2 * Math.PI * st.f2 * u + st.p2);
    }
    near.length = 0;
    for (const b of billows) {
      // Wrapped along U so the texture tiles.
      let du = Math.abs(u - b.u); du = Math.min(du, 1 - du);
      const ddu = (du * du * 4) / (b.r * b.r);
      if (ddu < BILLOW_CUT) near.push(b, ddu);
    }
    for (let y = 0; y < H; y++) {
      const v = y / (H - 1);
      // Soft edges across the ribbon.
      const edge = Math.pow(Math.sin(Math.PI * v), 1.4);
      let s = 0.45;
      for (let k = 0; k < near.length; k += 2) {
        const b = near[k];
        s += b.a * Math.exp(-(near[k + 1] + ((v - b.v) * (v - b.v)) / (b.r * b.r)));
      }
      for (let k = 0; k < strands.length; k++) {
        const st = strands[k];
        const d = (v - centres[k]) / st.w;
        s += st.a * Math.exp(-d * d);
      }
      // Body: slow lumps along the flight, so it is smoke and not a cable.
      s *= 0.8 + 0.2 * Math.sin(2 * Math.PI * 2 * u + 1.3) * Math.sin(2 * Math.PI * 7 * u + v * 5);
      const grain = 0.88 + 0.12 * rnd();
      const a = Math.max(0, Math.min(1, s * edge * grain * 0.75));
      const i = (y * W + x) * 4;
      const shade = 0.82 + 0.18 * Math.min(1, s);
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(255 * shade);
      img.data[i + 3] = Math.round(a * 255);
    }
  }
  g.putImageData(img, 0, 0);
  sharedTexture = new THREE.CanvasTexture(c);
  sharedTexture.wrapS = THREE.RepeatWrapping;
  sharedTexture.wrapT = THREE.ClampToEdgeWrapping;
  sharedTexture.colorSpace = THREE.SRGBColorSpace;
  sharedTexture.anisotropy = 4;
  return sharedTexture;
}

/** The page's rocket trails. `page`: `scene`, `camera`, read live. */
export function createSmokeRibbons(page, params = RIBBON) {
  const RIBBON_ = params;  // this set's own settings (`RIBBON`, `JET_SMOKE`)
  const edge = (EDGE.from >= 0 && params.edge) || EDGE;
  // Local mod (features/performance-60fps): the streak picture made now, as
  // the page is set up behind the loading screen, not at the first trail of
  // the match, where it froze the game for a moment.
  if (typeof document !== 'undefined') streakTexture();
  const trails = [];
  const spare = [];   // `pool`: retired trails' meshes, kept for the next
  const _side = new THREE.Vector3(), _tan = new THREE.Vector3(), _toCam = new THREE.Vector3();
  const _follow = new THREE.Vector3();
  let clock = 0;

  function makeTrail() {
    const N = RIBBON_.maxPoints;
    const geometry = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const color = new THREE.BufferAttribute(new Float32Array(N * 2 * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const uv = new THREE.BufferAttribute(new Float32Array(N * 2 * 2), 2).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', position);
    geometry.setAttribute('color', color);
    geometry.setAttribute('uv', uv);
    const index = [];
    for (let i = 0; i < N - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      index.push(a, b, c, b, d, c);
    }
    geometry.setIndex(index);
    const material = new THREE.MeshBasicMaterial({
      map: RIBBON_.line ? lineTexture() : streakTexture(), vertexColors: true, transparent: true, depthWrite: false,
      side: THREE.DoubleSide, fog: true,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'rocket smoke';
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return { mesh, points: [], live: false, last: null, along: 0, seed: Math.random() * 100 };
  }

  function addPoint(trail, p) {
    if (trail.points.length >= RIBBON_.maxPoints) trail.points.shift();
    const life = RIBBON_.life * (1 + (Math.random() * 2 - 1) * RIBBON_.lifeJitter);
    // A trail's own `weight` (a contrail's height share) scales the point.
    const k = trail.weight ? Math.max(0, Math.min(1, trail.weight(p))) : 1;
    trail.points.push({ x: p.x, y: p.y, z: p.z, born: clock, life, along: trail.along, k,
                        wx: Math.random() * 6.28, wz: Math.random() * 6.28 });
  }

  const api = {
    /** A trail starting at `at` (a THREE.Vector3), or null when off. */
    start(at, { follow = null, weight = null } = {}) {
      if (!RIBBON_.on || !page.scene) return null;
      if (trails.length >= RIBBON_.maxTrails) {
        // The oldest that has ended goes first: taking one still being drawn wiped a plane's live line off the sky.
        const ended = trails.findIndex(t => !t.live);
        const old = trails.splice(ended >= 0 ? ended : 0, 1)[0];
        old.mesh.parent?.remove(old.mesh);
        old.live = false;
        if (RIBBON_.pool) spare.push(old);
      }
      const trail = (RIBBON_.pool && spare.pop()) || makeTrail();
      trail.points.length = 0;
      trail.along = 0;
      trail.seed = Math.random() * 100;
      // Bumped on every start, so a caller holding a trail that was evicted
      // and reused (`pool`) can tell it is no longer theirs.
      trail.gen = (trail.gen ?? 0) + 1;
      trail.live = true;
      // A trail that follows an object (a jet's nozzle) takes its points
      // from it every frame in `tick`, not from a caller's `push`.
      trail.follow = follow;
      trail.weight = weight;
      trail.last = at.clone();
      addPoint(trail, at);
      trail.mesh.userData.lateFx = true;   // drawn after the occlusion (map.html `drawLateFx`)
      page.scene.add(trail.mesh);
      trails.push(trail);
      return trail;
    },
    /** The rocket is at `at` now: points every `spacing` metres since the last. */
    push(trail, at) {
      if (!trail?.live) return;
      const d = trail.last.distanceTo(at);
      if (d < RIBBON_.spacing) return;
      const steps = Math.min(40, Math.floor(d / RIBBON_.spacing));
      for (let i = 1; i <= steps; i++) {
        _tan.copy(trail.last).lerp(at, i / steps);
        trail.along += d / steps;
        addPoint(trail, _tan);
      }
      trail.last.copy(at);
    },
    /** The rocket is gone: the trail stays until it has faded. */
    end(trail, at = null) {
      if (!trail?.live) return;
      if (at) this.push(trail, at);
      trail.live = false;
    },
    /** Compiled at load (map.html `warmLateFx`), not at the first rocket's trail. */
    prewarm() {
      if (!RIBBON_.on) return [];
      const trail = makeTrail();
      trail.mesh.userData.lateFx = true;
      if (RIBBON_.pool) spare.push(trail);
      return [trail.mesh];
    },
    clear() {
      for (const t of trails) { t.mesh.parent?.remove(t.mesh); if (RIBBON_.pool) spare.push(t); }
      trails.length = 0;
    },
    tick(dt) {
      clock += dt;
      const cam = page.camera;
      if (!cam) return;
      for (let k = trails.length - 1; k >= 0; k--) {
        const trail = trails[k];
        if (trail.live && trail.follow) {
          trail.follow.getWorldPosition(_follow);
          // A jump no aircraft flies in a frame is a teleport or a respawn:
          // the smoke so far is dropped, not strung across the gap.
          if (trail.last.distanceTo(_follow) > FOLLOW_JUMP) {
            trail.points.length = 0;
            trail.last.copy(_follow);
            addPoint(trail, _follow);
          } else {
            api.push(trail, _follow);
          }
        }
        // Points out of life go from the old end.
        while (trail.points.length && clock - trail.points[0].born > trail.points[0].life) trail.points.shift();
        if (!trail.live && trail.points.length < 2) {
          trail.mesh.parent?.remove(trail.mesh);
          if (RIBBON_.pool) spare.push(trail);
          else {
            trail.mesh.geometry.dispose();
            trail.mesh.material.dispose();
          }
          trails.splice(k, 1);
          continue;
        }
        const pts = trail.points;
        const n = pts.length;
        const pos = trail.mesh.geometry.attributes.position.array;
        const col = trail.mesh.geometry.attributes.color.array;
        const uv = trail.mesh.geometry.attributes.uv.array;
        const [r, g, b] = RIBBON_.color;
        const brk = RIBBON_.breakup;
        for (let i = 0; i < n; i++) {
          const p = pts[i];
          const age = clock - p.born;
          const life = age / p.life;
          // Where the point has drifted to: up, and a slow wander.
          const wander = RIBBON_.wander * Math.min(1, age / 3);
          let x = p.x + Math.sin(p.wx + age * 0.6 + trail.seed) * wander;
          let y = p.y + RIBBON_.rise * age;
          let z = p.z + Math.sin(p.wz + age * 0.5 + trail.seed) * wander;
          if (RIBBON_.wave) {
            // Wind: smooth waves along the trail that grow as it ages and drift slowly; the same noise for neighbouring
            // points (the per-point `wander` phase is random, so a big one zigzags).
            const wv = RIBBON_.wave, k = wv.amp * Math.min(1, age / wv.grow);
            const q = p.along / wv.length + trail.seed + age * wv.drift;
            x += (noise1(q) - 0.5) * 2 * k;
            y += (noise1(q + 31.7) - 0.5) * 1.2 * k;
            z += (noise1(q + 63.1) - 0.5) * 2 * k;
          }
          // Its heading along the trail, for the strip's side.
          const a = pts[Math.max(0, i - 1)], c = pts[Math.min(n - 1, i + 1)];
          _tan.set(c.x - a.x, c.y - a.y, c.z - a.z);
          if (_tan.lengthSq() < 1e-8) _tan.set(0, 0, 1);
          _toCam.set(cam.position.x - x, cam.position.y - y, cam.position.z - z);
          _side.crossVectors(_tan, _toCam);
          const sl = _side.length();
          // How square the strip stands to the eye here: the sine of the
          // angle between the trail and the line to the camera.
          const camD = _toCam.length();
          const facing = sl / Math.max(1e-6, _tan.length() * camD);
          if (sl < 1e-6) _side.set(0, 1, 0); else _side.divideScalar(sl);
          let w = RIBBON_.width0 + (RIBBON_.width1 - RIBBON_.width0) * (1 - Math.exp(-age / RIBBON_.spread));
          // Thinner as it spreads and in the last of its life; faded in at
          // the motor end so the trail does not start as a hard edge.
          let alpha = RIBBON_.alpha * Math.pow(Math.max(0, 1 - life), RIBBON_.fadePow ?? 1.5)
            * (RIBBON_.width0 / w) ** (RIBBON_.thinPow ?? 0.35) * (p.k ?? 1);
          if (brk) {
            // The mask: two octaves of noise along the trail, drifting with
            // the point's age, cut at a level that rises as it ages, so the
            // streak breaks into patches that thin and part.
            const q = p.along / brk.cell + trail.seed + age * brk.drift;
            const m = 0.65 * noise1(q) + 0.35 * noise1(q * 2.7 + 17);
            const gap = brk.gap0 + (brk.gap1 - brk.gap0) * Math.min(1, life);
            alpha *= smooth(gap, gap + 0.16, m);
            w *= 1 - brk.widthVary / 2 + brk.widthVary * noise1(q * 1.6 + 41);
          }
          // Local mod (2026-11-30, the owner: "reduce or remove the black smoke
          // sharp streaks ... also with the bazooka ... same with the
          // contrails"): a strip turned to the camera goes edge-on where the
          // eye looks along the trail, and a wide one close by fills the view
          // as a flat plane with hard edges. Each point fades as the view
          // runs along the trail (`EDGE`) and as the eye comes within a few
          // of its widths (`NEAR`).
          alpha *= smooth(edge.from, edge.to, facing) * smooth(NEAR.from, NEAR.to, camD / Math.max(0.05, w));
          // Never thinner on screen than `minAngle` radians: the chase camera sits ~60 m back looking along the line,
          // where 0.2 m was 2 px and the line read as nothing.
          if (RIBBON_.minAngle) w = Math.max(w, camD * RIBBON_.minAngle);
          if (i === n - 1 && trail.live) alpha = 0;
          else if (i >= n - (RIBBON_.headFade ?? 4) && trail.live) alpha *= (n - 1 - i) / (RIBBON_.headFade ?? 4);
          if (i === 0) alpha = 0;
          const h = w / 2;
          const o = i * 6;
          pos[o] = x + _side.x * h; pos[o + 1] = y + _side.y * h; pos[o + 2] = z + _side.z * h;
          pos[o + 3] = x - _side.x * h; pos[o + 4] = y - _side.y * h; pos[o + 5] = z - _side.z * h;
          const ci = i * 8;
          // A touch darker where it is thick and new.
          const shade = 0.85 + 0.15 * Math.min(1, life * 2);
          col[ci] = r * shade; col[ci + 1] = g * shade; col[ci + 2] = b * shade; col[ci + 3] = alpha;
          col[ci + 4] = r * shade; col[ci + 5] = g * shade; col[ci + 6] = b * shade; col[ci + 7] = alpha;
          // Along the flight the streaks stay where they were laid down,
          // stretched a little as the trail spreads.
          const u = p.along / 9 - age * 0.04;
          const ui = i * 4;
          uv[ui] = u; uv[ui + 1] = 0; uv[ui + 2] = u; uv[ui + 3] = 1;
        }
        const geo = trail.mesh.geometry;
        geo.setDrawRange(0, Math.max(0, (n - 1) * 6));
        geo.attributes.position.needsUpdate = true;
        geo.attributes.color.needsUpdate = true;
        geo.attributes.uv.needsUpdate = true;
      }
    },
    get count() { return trails.length; },
  };
  return api;
}
