// Local mod (features/blast-effects): what each blast is, and how big it is
// drawn. No imports: round-impact.js reads the switch and the retail skip,
// and the node harness (tests/test_blast_tiers.py) the classifier, without
// three.js. The drawing is blast-fx.js.

const urlParams = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;

export const BLAST_FX = {
  on: urlParams?.get('blastfx') !== '0',
  /** Ring size: particles alive at once, at most (a heavy bomb is about
   *  200, a tank shell 80, a burning wreck 60 at a time). */
  max: 8192,
  /** Nothing farther from the camera than this is started (m). */
  range: 700,
  /** Fire sources burning at once, at most (wrecks and ground fires). */
  maxSources: 48,
  atlas: 'ui/assets/fx/blast-atlas.webp',
  /** The rendered explosion flipbooks (make_blast_flipbook.py, from the
   *  owner's two CC0 sheets): the fireball and its first smoke, instead of
   *  the procedural atlas's fireball. `?blastflip=0` for the procedural one. */
  flip: 'ui/assets/fx/blast-flip.webp',
  /** The aftermath fires' flame loop: the owner's rendered Flame03 (CC0),
   *  packed by make_flame03_flipbook.py (was make_flame_flipbook.py's noise). */
  flameTex: 'ui/assets/fx/blast-flame03.webp',
  flipbook: urlParams?.get('blastflip') !== '0',
  /** Fragments that strike the ground, props and the sea round a blast and
   *  kick up small puffs there (looks only, no damage): `perSize` per metre of
   *  the tier's fire, at most `max`, flying `speed` m/s up to `reach` m
   *  (`reachPerSize` x the fire's size, clamped); `streaks` of them drawn in
   *  flight. `?shrapnel=0` turns them off. */
  shrapnel: urlParams?.get('shrapnel') === '0' ? null : { perSize: 4, max: 48, speed: 420, reach: [14, 70], reachPerSize: 6, streaks: 0.35 },
  /** The fireball as a raymarched volume (blast-volume.js) where it pays:
   *  within `range` m, at most `max` at once, and only while it covers
   *  `minCover` to `maxCover` of the screen (`totalCover` for all of them);
   *  the rest are cards. `?blastvol=0` for cards only. */
  volume: {
    on: urlParams?.get('blastvol') !== '0', range: 150, max: 2,
    minCover: 0.015, maxCover: 0.2, totalCover: 0.3,
  },
  /** Local mod, 2026-12-10 (the owner: the volume "just doesn't look good"):
   *  off by default, fires are drawn as sprite tongues with a procedural,
   *  animated flame (blast-fx.js MODE_FLAME); `?blastflame=1` brings the volume
   *  back. Was: every fire's flames are a volume (blast-flame.js), the nearest `max`
   *  within `range` m, which is as far as a fire is drawn at all. The sprite
   *  tongues that stood in past 70 m read as a static picture scaled up and
   *  down (the owner, 2026-12-04: "don't use those first flames"); they are
   *  drawn only under `?blastflame=0`. A far fire is a few pixels of volume. */
  flames: { on: urlParams?.get('blastflame') === '1', max: 16, range: 450 },
  /** battle-smoke.js's hanging cloud after a tiered blast: dust grey, not
   *  the near-white it is lit by alone (1; its light is about 1 by day). */
  lingerShade: 0.28,
};

// Local mod (features/m2-flamethrower): the M2's stream, drawn by blast-fx.js
// `flameJet` along each gel round's flight (map.html `guns.onFlameRound`).
// Cards, not a volume: a white-hot rod off the nozzle, rolling fuel balls that
// open out and slow, black smoke rising out of them. `?m2flame=0` puts the
// plain gel blob and its puffs back.
export const FLAME_JET = {
  on: urlParams?.get('m2flame') !== '0',
  /** `?m2jet=streaks`: the streaks alone, no fuel balls or smoke, to see them in game. */
  only: urlParams?.get('m2jet') ?? null,
  /** Metres of stream a slice covers, a slice's mean life (s), and how many
   *  times over the stream is covered (flame-stream.js `slicesFor`). */
  spacing: 0.4, slice: 0.65, cover: 3.5,
  /** Most slices one round draws a frame. */
  maxSlices: 12,
  /** Seconds over which a first-person round's stream closes from the drawn
   *  nozzle onto its flight, and how long the newest round still pours from
   *  the nozzle (a little over the 0.1 s between rounds). */
  join: 0.3, pour: 0.14,
  /** The first `until` s off the nozzle (about 6 m) are thin streaks along
   *  the flight, as the bazooka's trail shows its speed: `n` a slice, their
   *  width (m) from the nozzle to the end, how far each is drawn out along
   *  its way, life (s), brightness and scatter (m/s). Fuel balls start at
   *  `balls` of the way: early, small, so a gunner looking down his own
   *  stream sees a rope of fire off the nozzle, not end-on streaks. */
  streak: { until: 0.2, balls: 0.12, n: 2, size: [0.05, 0.12], stretch: [5, 8], life: [0.06, 0.12], glow: 2.6, spread: 0.8 },
  /** Seconds past the streaks' start of the balls until the stream is fully open. */
  open: 0.5,
  /** A slice's fuel ball: size (m) where it lights and once open, its growth,
   *  how much of the round's speed it keeps, its drag and lift, its life (s). */
  ball: { heat: [1.4, 1.05], flip: 0.5, flipHeat: 1.3, s0: 0.2, s1: 2.4, grow: [2.2, 3.0], keep: [0.35, 0.6], stretch: [2.4, 0.5], drag: 2.8, lift: 2.4, life: [0.55, 0.9] },
  /** Chance a slice leaves smoke, its shade (near black), size, life (s), and
   *  how long after the slice it starts (where its fire has got to). */
  /** The pale puff at the nozzle as it lights and goes out (blast-fx.js
   *  `flameNozzle`): its shade, against the gel smoke's 0.05. */
  nozzleSmoke: 1.3,
  smoke: { chance: 0.4, shade: 0.05, s0: 0.9, s1: [4.5, 7.5], life: [4, 6.5], after: 0.4, rise: 1.6 },
  /** Most particles the stream starts a frame, all shooters together. */
  perFrame: 180,
  /** Past these distances (m) the stream thins, and is not drawn. */
  thin: 120, far: 400,
};

/**
 * Retail emitters dropped while this is on: the explosion bundles' `e_fire4`
 * glow (`*_flash`) and their pale `e_smoke5` / `e_muzs*` clouds. Their
 * fireball (`e_explani06`), dirt, sparks, stones and shock-wave meshes stay.
 */
export const RETAIL_SKIP = /^em_(expl|gibb|drydirt)\w*?(flash\d?|cloud|smoke)$/i;

/**
 * Each tier, sizes in metres, times in seconds, speeds in m/s.
 * - fire: the fireball's sprites (`n`), each `size` across at its height, and
 *   how long it burns
 * - flash: the white-hot card at the first instant
 * - light: combat-light.js's kind and scale
 * - dirt: the column of thrown earth (`up` its speed, `cone` how wide)
 * - clods: debris that falls back; sparks: embers that arc out
 * - ring: the dust skirt rolling out along the ground (`reach` m)
 * - column: the smoke that rises after (`rise` m/s)
 * - ground: small fires left burning round the crater (`n`, `life`)
 * - linger: the splash radius handed to battle-smoke.js for its hanging cloud
 * - shock: whether shock-waves.js adds its ring
 */
export const TIERS = {
  grenade: {
    fire: { n: 3, size: 3.2, life: 0.55 }, flash: { size: 6, life: 0.12 }, light: ['blast', 0.8],
    dirt: { n: 8, up: 7, cone: 0.7, size: [1, 3], life: [1.4, 2.4] },
    clods: { n: 14, speed: 9, size: [0.25, 0.6] }, sparks: { n: 10, speed: 14 },
    ring: { n: 10, reach: 5, size: [1.2, 3.4], life: [1.6, 2.6] },
    column: { n: 3, size: [1.5, 5], rise: 1.4, life: [5, 7], shade: 0.55 },
    ground: null, linger: 5, shock: false,
  },
  rocket: {
    fire: { n: 3, size: 3.6, life: 0.55 }, flash: { size: 7, life: 0.12 }, light: ['blast', 0.9],
    dirt: { n: 8, up: 7, cone: 0.8, size: [1, 3], life: [1.4, 2.4] },
    clods: { n: 14, speed: 10, size: [0.25, 0.6] }, sparks: { n: 18, speed: 16 },
    ring: { n: 10, reach: 5, size: [1.2, 3.4], life: [1.6, 2.6] },
    column: { n: 3, size: [1.5, 5], rise: 1.4, life: [5, 7], shade: 0.45 },
    ground: null, linger: 6, shock: false,
  },
  tankShell: {
    fire: { n: 4, size: 5, life: 0.7 }, flash: { size: 10, life: 0.14 }, light: ['blast', 1.2],
    dirt: { n: 14, up: 12, cone: 0.55, size: [1.4, 4.5], life: [1.8, 3] },
    clods: { n: 22, speed: 13, size: [0.3, 0.8] }, sparks: { n: 16, speed: 18 },
    ring: { n: 14, reach: 8, size: [1.6, 4.5], life: [2, 3.2] },
    column: { n: 5, size: [2.5, 8], rise: 1.8, life: [7, 10], shade: 0.42 },
    ground: { chance: 0.25, n: 1, spread: 1.5, life: [4, 8], size: 1.2 }, linger: 8, shock: true,
  },
  artillery: {
    fire: { n: 5, size: 7, life: 0.85 }, flash: { size: 14, life: 0.16 }, light: ['big', 1.2],
    dirt: { n: 20, up: 15, cone: 0.5, size: [2, 6], life: [2.2, 3.6] },
    clods: { n: 30, speed: 16, size: [0.35, 1] }, sparks: { n: 20, speed: 20 },
    ring: { n: 18, reach: 11, size: [2, 6], life: [2.4, 3.8] },
    column: { n: 7, size: [3.5, 11], rise: 2.1, life: [9, 13], shade: 0.38 },
    ground: { chance: 0.8, n: 2, spread: 3, life: [6, 14], size: 1.6 }, linger: 10, shock: true,
  },
  shipShell: {
    fire: { n: 6, size: 9, life: 1 }, flash: { size: 18, life: 0.18 }, light: ['big', 1.5],
    dirt: { n: 28, up: 21, cone: 0.42, size: [2.5, 8], life: [2.8, 4.4] },
    clods: { n: 40, speed: 20, size: [0.4, 1.2] }, sparks: { n: 24, speed: 22 },
    ring: { n: 22, reach: 15, size: [2.5, 8], life: [2.8, 4.2] },
    column: { n: 9, size: [5, 15], rise: 2.4, life: [11, 16], shade: 0.34 },
    ground: { chance: 1, n: 3, spread: 4, life: [8, 18], size: 1.9 }, linger: 11, shock: true,
  },
  bomb: {
    fire: { n: 7, size: 11, life: 1.1 }, flash: { size: 22, life: 0.2 }, light: ['big', 1.6],
    dirt: { n: 26, up: 18, cone: 0.55, size: [3, 9], life: [2.8, 4.4] },
    clods: { n: 40, speed: 19, size: [0.4, 1.2] }, sparks: { n: 26, speed: 22 },
    ring: { n: 24, reach: 16, size: [3, 9], life: [3, 4.5] },
    column: { n: 10, size: [6, 16], rise: 2.6, life: [12, 17], shade: 0.32 },
    ground: { chance: 1, n: 3, spread: 5, life: [10, 20], size: 2 }, linger: 11, shock: true,
  },
  heavyBomb: {
    fire: { n: 9, size: 16, life: 1.3 }, flash: { size: 30, life: 0.24 }, light: ['big', 2],
    dirt: { n: 36, up: 24, cone: 0.5, size: [4, 12], life: [3.2, 5] },
    clods: { n: 55, speed: 24, size: [0.5, 1.5] }, sparks: { n: 30, speed: 26 },
    ring: { n: 30, reach: 22, size: [4, 12], life: [3.4, 5] },
    column: { n: 14, size: [8, 22], rise: 3, life: [14, 20], shade: 0.3 },
    ground: { chance: 1, n: 5, spread: 7, life: [12, 25], size: 2.4 }, linger: 14, shock: true,
  },
  /** Flak and other bursts in the air: fire and a black puff, nothing on the ground. */
  flak: {
    fire: { n: 2, size: 4, life: 0.4 }, flash: { size: 8, life: 0.1 }, light: ['blast', 1],
    dirt: null, clods: null, sparks: { n: 12, speed: 20 }, ring: null,
    column: { n: 3, size: [2.5, 7], rise: 0.4, life: [5, 8], shade: 0.18 },
    ground: null, linger: 0, shock: false,
  },
  // A hull blowing up (`hullBurst`): the fuel and the ammunition.
  vehicleLight: {
    fire: { n: 5, size: 6, life: 0.9 }, flash: { size: 10, life: 0.15 }, light: ['big', 1.1],
    dirt: null, clods: { n: 18, speed: 11, size: [0.3, 0.8], metal: true }, sparks: { n: 30, speed: 18 },
    ring: { n: 12, reach: 7, size: [1.6, 4.5], life: [2, 3] },
    column: { n: 6, size: [3, 10], rise: 2.2, life: [8, 12], shade: 0.18 },
    ground: { chance: 1, n: 2, spread: 2.6, out: 0.85, life: [8, 16], size: 1.4 }, linger: 0, shock: true,
    burn: { life: 28, flames: 1, smoke: 1 },
  },
  vehicleTank: {
    fire: { n: 7, size: 8, life: 1.1 }, flash: { size: 14, life: 0.18 }, light: ['big', 1.5],
    dirt: null, clods: { n: 26, speed: 14, size: [0.35, 1], metal: true }, sparks: { n: 45, speed: 22 },
    ring: { n: 16, reach: 10, size: [2, 6], life: [2.4, 3.6] },
    column: { n: 8, size: [4, 13], rise: 2.6, life: [10, 14], shade: 0.15 },
    ground: { chance: 1, n: 3, spread: 3.8, out: 0.8, life: [10, 22], size: 1.7 }, linger: 0, shock: true,
    burn: { life: 55, flames: 1.4, smoke: 1.4 },
  },
  vehicleShip: {
    fire: { n: 9, size: 14, life: 1.3 }, flash: { size: 22, life: 0.22 }, light: ['big', 2],
    dirt: null, clods: { n: 30, speed: 18, size: [0.5, 1.4], metal: true }, sparks: { n: 50, speed: 24 },
    ring: null,
    column: { n: 12, size: [6, 20], rise: 3, life: [14, 20], shade: 0.15 },
    ground: null, linger: 0, shock: true,
    burn: { life: 80, flames: 2.2, smoke: 2.2 },
  },
  /** Aircraft impact. The initial airborne burst uses a smaller scale. */
  vehiclePlane: {
    fire: { n: 6, size: 9, life: 0.9 }, flash: { size: 14, life: 0.15 }, light: ['big', 1.3],
    dirt: null, clods: { n: 16, speed: 16, size: [0.3, 0.9], metal: true }, sparks: { n: 36, speed: 24 },
    ring: null, column: { n: 3, size: [3, 8], rise: 0.6, life: [3, 5], shade: 0.2 },
    ground: null, linger: 0, shock: false,
  },
  /** A mounted gun dying (kind 'gun': the AA guns, field and coast guns).
   *  Retail (objects.con): the Flak 38 and the allied AA gun throw their
   *  scrap and `e_ExplGas` and are gone (`timetoliveafterdeath 0`); nothing
   *  burns on. The stationary machine guns carry no death effect at all
   *  (`vehicleTier` gives them none). The owner, 2026-12-04, of a dead
   *  MG-42 under the tank's tier: "tons of flames ... not realistic". */
  gunMount: {
    fire: { n: 3, size: 4.5, life: 0.6 }, flash: { size: 7, life: 0.12 }, light: ['big', 0.8],
    dirt: null, clods: { n: 10, speed: 9, size: [0.2, 0.5], metal: true }, sparks: { n: 18, speed: 16 },
    ring: null, column: { n: 2, size: [2, 5], rise: 0.6, life: [3, 5], shade: 0.2 },
    ground: null, linger: 0, shock: false,
  },
};

/** A crashed plane's wreck on the ground: a modest fire, its smoke short. */
export const PLANE_WRECK_BURN = { life: 20, flames: 1.15, smoke: 1, trailSeconds: 1.5 };
/** A wreck is taken away 10 s after its death unless its template says
 *  otherwise (after-death.js); its spilt fuel burns on, on the ground, this
 *  long at most. Was 18: a fire long after its wreck read as a fire with
 *  nothing burning (the owner, 2026-12-04). */
export const BURN_AFTER = 6;

/**
 * The tier of a blast record (`guns.onImpact`). The projectile's template
 * names it best; `material2`, the splash's damage material, next (205 a
 * grenade, 206/207 a tank gun, 208/209 a warship's, 201 artillery, 202/204
 * bombs, 199 flak); the splash radius last. The radius alone cannot: a hand
 * grenade's splash is 15 m, the same as a Priest's or a Yamato's 15 cm.
 */
export function classifyBlast(record) {
  const name = String(record?.projectile ?? record?.firerGroup?.stats?.projectile?.template ?? '');
  const m2 = record?.splashMaterial2;
  const r = Number(record?.splashRadius) || 0;
  if (/smoke/i.test(name)) return null;
  if (/torpedo|depthcharge|floatingmine/i.test(name) || m2 === 248) return 'shipShell';
  if (/bomb/i.test(name)) return (m2 === 204 || r >= 30 || /heavy/i.test(name)) ? 'heavyBomb' : 'bomb';
  if (/exppack|satchel|charge|tnt|dynamite|explosive/i.test(name)) return 'artillery';
  if (/gren|granade|mine/i.test(name) || m2 === 205 || m2 === 232) return 'grenade';
  if (/bazooka|piat|schreck|faust/i.test(name) || m2 === 200) return 'rocket';
  if (/katyusha|priest|sexton|wespe|artiller|howitz|mortar|nebel|calliope|rocket/i.test(name) || m2 === 201) return 'artillery';
  // Before the ships' names: the Yamato's, the Prince of Wales's and the
  // carriers' anti-aircraft rounds are 199s too.
  if (m2 === 199 || /flak|(^|_)aa_/i.test(name)) return 'flak';
  if (m2 === 208 || m2 === 209 || /yamato|fletcher|hatsuzuki|pow|destroyer|battleship|carrier|defgun|kongo|bismarck|cruiser/i.test(name)) return 'shipShell';
  if (m2 === 202) return 'bomb';
  if (m2 === 204) return r >= 25 ? 'heavyBomb' : 'artillery';
  if (m2 === 206 || m2 === 207 || m2 === 134) return 'tankShell';
  if (r <= 0) return null;
  if (r < 6) return 'rocket';
  if (r <= 12) return 'tankShell';
  if (r <= 18) return 'artillery';
  if (r < 28) return 'bomb';
  return 'heavyBomb';
}

/** A stationary machine gun, by its template's name (vanilla's
 *  Stationary_mg42 and Stationary_browning; the mods' Vickers, Maxim,
 *  Breda, Type 92 ...). */
const MOUNTED_MG = /stationary|(^|_)mg|browning|vickers|maxim|breda|bren|type_?9[26]|lewis|hotchkiss/i;

/** A dead hull's tier, by what kind of thing it was. Null for a stationary
 *  machine gun: retail draws nothing when one dies, and it does not burn. */
export function vehicleTier(kind, name = '') {
  if (kind === 'air') return 'vehiclePlane';
  if (kind === 'gun' || /^stationary/i.test(name)) return MOUNTED_MG.test(name) ? null : 'gunMount';
  if (/flak|(^|_)aa_|^aa|pak\d|defgun/i.test(name)) return 'gunMount';
  if (kind === 'ship' || /ship|boat|destroyer|carrier|lct|higgins|yamato|fletcher|hatsuzuki|sub/i.test(name)) return 'vehicleShip';
  if (kind === 'tank' || /tiger|panzer|sherman|t34|t-34|m10|chi-ha|churchill|matilda|crusader|stug|wespe|priest|sexton|hetzer|lynx|kv|is2|m3a1|hanomag|halftrack|sdkfz|katyusha|pak|flak|aa_|gun/i.test(name)) return 'vehicleTank';
  return 'vehicleLight';
}
