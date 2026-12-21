// Local mod (features/gfx-lab, INVENTION, the whole module): the lighting
// the retail renderer never drew. The map page's standard since 2026-11-13
// (`window.BF_GFX_DEFAULT`, set in map.html before any module runs); `?gfx=0`
// turns it off there, and `?gfx=1` turns it on on a page that does not set
// it. `?suntune=1` adds the tuner.
//
// The owner, 2026-11-12: "try a little visual test on one of the maps, say el
// alamein: Add ambient occlusion and global lighting with shadows, and maybe
// even add some tiny bit of bloom/glow on bright surfaces and explosions ...
// there is already bright light sources of explosions right? that should
// manipulate the landscape and objects naturally, maybe even with shadows";
// and of the statics' baked lightmaps: "try to ignore them for this test".
//
// What it does:
//   - The statics' lightmaps are not bound (`level-shading.js`
//     `bindLightmaps`), nor the terrain's shade under objects
//     (`bindTerrainShade`): every static takes the engine's own live combine,
//     `2 x clamp(ambient + sun x N.L)`, as the vehicles do.
//   - The sun casts a real shadow: three's own directional shadow map (a
//     4096 map over a square `radius` m either side of the camera, snapped to
//     its texels so it does not crawl), rendered from every solid mesh
//     (terrain, statics, trees, hulls, soldiers). The light itself has no
//     intensity: nothing is lit by it, its map is only read.
//   - The map is read in the fog chunk every fogged material shares (as
//     `combat-light.js` does): in the engine combine the sun term is
//     multiplied by it (`gfxSunLit`, `level-shading.js`), so a shadow leaves
//     exactly the level's ambient; any other surface (the pre-lit terrain, a
//     tree card, a soldier's unlit parts) is darkened by the ratio of the
//     combine without the sun to the combine with it, at that face's N.L.
//   - Ambient occlusion and the blasts' shadows are screen passes over the
//     world's depth (`post-fx.js` `afterWorld`).
//
// Not here: a real global illumination (bounced light). The level's ambient
// stands in for it, as in the engine.

import { SKY_FADE } from './sky-fade.js';
import * as THREE from './vendor/three.module.js';
// Local mod (2026-11-14): the tuner's WEATHER and SKY sections.
import { createWeather, mountWeatherPanel, setWeather, weatherRow } from './weather.js';
import { mountAirPanel, setAir, airRow } from './ambient-particles.js';
import { createSkySwitch } from './sky-switch.js';

const params = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);

export const GFX = {
  on: params.get('gfx') === '0' || params.get('gfx') === 'off' ? false
    : params.get('gfx') === '1' || params.get('gfx') === 'on' || params.get('suntune') === '1'
      || globalThis.BF_GFX_DEFAULT === true,
  /** The in-game sun tuner (`?suntune=1`, `createSunTuner`). */
  tune: params.get('suntune') === '1',
  /** The shadow map's size (texels) and half its width (m). */
  mapSize: Number(params.get('gfxmap')) || 4096,
  radius: Number(params.get('gfxradius')) || 120,
  // Local mod (features/bot-performance-plan): the sun's shadow map is drawn
  // every `shadowEvery`-th frame, and at once when the camera jumps. Every
  // frame it drew each caster in its 240 m square a second time; a moving
  // caster's shadow now trails by a frame at most (16 ms at 60 fps).
  shadowEvery: Math.max(1, Number(params.get('gfxshadowevery')) || 2),
  /** Local mod (2026-11-20, the owner: "a lot of flickering of shadows now on
   *  vehicles, when driving vehicles, even the parachute"): every frame while
   *  the player drives, flies, rides or hangs under his canopy and the camera
   *  moves faster than this (m/s). His own hull or canopy is the caster
   *  nearest the eye, and a frame's lag on its shadow (30 cm at 20 m/s, at
   *  60 fps) showed as a shadow jumping back and forth every other frame. On
   *  foot the cadence stays. `?gfxownmotion=0` keeps it everywhere. */
  ownMotionSpeed: params.get('gfxownmotion') === '0' ? Infinity : 1.5,
  /** How far up the sun the light stands from the ground it looks at (m). */
  depth: 700,
  /** Against self-shadowing (the streaks): a base depth bias (m), and both
   *  the normal offset and a slope bias in shadow-map texels, scaled by how
   *  far the surface turns from the sun (`gfxSunLit`). */
  bias: 0.05, offsetTexels: 1.2, slopeTexels: 1.0,
  /** The soft edge: the taps' spread, in texels. */
  softness: 1.6,
  /** Your own shadow in first person (`foot-body.js`): the body you cannot
   *  see still casts. `?gfxownshadow=0`, or the tuner's checkbox, turns it off. */
  ownShadow: params.get('gfxownshadow') !== '0',
  /** The shadow's quality (the tuner's Shadow quality buttons, `?gfxquality=`,
   *  kept per browser): the map's size, how many taps each lookup takes, and
   *  whether each tap is smooth (a bilinear blend of the four texels around
   *  it, so a shadow's edge no longer steps along the map's own pixels) or
   *  hard (one texel, yes or no). `?gfxmap=` still forces a size. */
  quality: 'medium',
  qualities: {
    low: { label: 'Low', size: 2048, taps: 9, smooth: false, softness: 1.6 },
    medium: { label: 'Medium', size: 4096, taps: 9, smooth: true, softness: 1.6 },
    high: { label: 'High', size: 8192, taps: 9, smooth: true, softness: 1.6 },
    ultra: { label: 'Ultra', size: 8192, taps: 16, smooth: true, softness: 2.0 },
  },
  /** The shadow fades out over this share of the map's edge. */
  edgeFade: 0.12,
  /** Ambient occlusion: world radius (m), strength, how far it reaches (m). */
  ao: { on: params.get('gfxao') !== '0', radius: 1.4, strength: 1.15, far: 60 },
  /** The blasts' shadows: how many of the brightest lights march for them. */
  blastShadows: params.get('gfxblast') === '0' ? 0 : 2,
  /** Debug switches: `gfxshadow=0` reads no sun shadow, `gfxapply=0` skips
   *  the screen passes. */
  shadow: params.get('gfxshadow') !== '0',
  /** Local mod (OPTIONS > VIDEO > Enhanced graphics, video-apply.js): the
   *  player's switch, live. Off, the sun's map is not drawn and nothing reads
   *  it, which is the classic look. Kept apart from `shadow`, which each
   *  level's look sets as it loads. */
  enabled: true,
  /** Local mod: the sun's shadow on the first-person arms and what they hold
   *  (the owner, 2026-11-14). `?vmshadow=0` leaves them unshadowed. */
  vmShadow: params.get('vmshadow') !== '0',
  apply: params.get('gfxapply') !== '0',
  /** The shade: how much of the level's ambient reaches a surface the sun
   *  does not (a cast shadow, a face turned from the sun; `?gfxshade=`, and
   *  the tuner's slider). In the sun the ambient stays whole. The engine combine's
   *  ambient was set for a world whose shadows were baked darker; under a live
   *  sun its full value left interiors and shaded walls lit like day. The
   *  round-2 sky map that darkened interiors on its own is gone: it drew a
   *  second shadow under hulls and planes (the owner, 2026-11-13: "in a
   *  perfect lighting system the shadows and direct sun would make it dark
   *  naturally"). */
  shade: Number(params.get('gfxshade')) || 0.55,
  /** The terrain's own shadow (`terrainShadow`): traced across the smooth
   *  heightfield on the GPU, for the whole map, not drawn into the sun's map.
   *  `res` texels a side; `soft` m of penumbra in height; `every` ms at most
   *  between re-traces while the sun moves. */
  terrain: { on: params.get('gfxterrain') !== '0', res: 1024, soft: 0.8, every: 120 },
  /** The light's look, over the level's own colours (the tuner's LIGHT
   *  section): a tint and a strength for the sun and for the ambient. White
   *  and 1 are the level as authored. */
  look: { sunTint: [1, 1, 1], sunPower: 1, ambTint: [1, 1, 1], ambPower: 1 },
  /** The light the owner has tuned (`?suntune=1`, Copy), by level (lower
   *  case): the sun's azimuth from +Z toward +X and elevation in degrees, the
   *  LIGHT section's tints and strengths, the shade, the shadow radius, the
   *  fog and the weather (weather.js `WEATHER`; Battle of the Bulge snows). A row the tuner has saved in this browser wins; Reset comes back
   *  here. The vanilla levels, handed over 2026-11-13 (ten of them again with
   *  their distance and ground fog, and Telemark added); a level with no row
   *  starts from its own sun and the lab's defaults. */
  sunByLevel: {
    berlin: {az: 165, el: 25, sunTint: [1, 1, 1], sunPower: 0.81, ambTint: [1, 1, 1], ambPower: 1.35, shade: 0.55, shadowRadius: 120, vol: {density: 0.004, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.65, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}, fog: {start: 15, end: 655, amount: 1, tint: [1, 1, 1]}, ground: {density: 0.017, bottom: -20, top: 2.5, soft: 8, billows: 1, billowSize: 5, light: 1, far: 390, tint: [1, 1, 1]}},
    wake: {az: 340.1, el: 29.8, sunTint: [1, 1, 1], sunPower: 1, ambTint: [1, 1, 1], ambPower: 1, shade: 0.55, shadowRadius: 120, vol: {density: 0.004, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.65, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}},
    midway: {az: 54, el: 44, sunTint: [1, 1, 1], sunPower: 1.15, ambTint: [1, 1, 1], ambPower: 1.07, shade: 0.86, shadowRadius: 120, vol: {density: 0.002, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1, glow: 0.65, sky: 0.08, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 2, rayLength: 0.85, rayDecay: 0.975}, fog: {start: null, end: null, amount: 1, color: null, tint: [1, 1, 1], skyStart: 0, skyEnd: 10, skyAmount: 1}, ground: {density: 0, bottom: 0, top: 12, soft: 8, billows: 0.6, billowSize: 40, light: 1, far: 390, tint: [1, 1, 1]}, clouds: {haze: 0, bottom: 220, top: 520, soft: 80, coverage: 0, density: 0.02, size: 420, detail: 0.5, light: 1, shade: 0.7, soften: 0.5, wind: 6, windDir: 60, far: 5000, steps: 24, tint: [1, 1, 1]}, weather: {kind: "off", rate: 0.5, windDir: 60, windSpeed: 3, gusts: 0.3, size: 1, wet: 0, snowCover: 0}, air: {ash: false, ashRate: 0.33, ashSize: 1, ashFall: 0.35, embers: false, emberRate: 0.1, emberSize: 1, emberRise: 0.25, emberLife: 6, windSpeed: 1.6, windDir: 231, gusts: 0.45}, sky: {id: "wasteland_clouds", yaw: 180, useLight: true, level: null}, fx: {shadow: true, terrain: true, ownShadow: true, ao: true, blast: true, apply: true, vol: true, eyes: true, eyeStrength: 0.75, eyeSpeed: 1, quality: "ultra", volResolution: "auto"}},
    stalingrad: {az: 236.5, el: 28, sunTint: [1, 1, 1], sunPower: 0.54, ambTint: [1, 1, 1], ambPower: 0.86, shade: 0.9, shadowRadius: 120, vol: {density: 0.004, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.65, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}, fog: {start: null, end: null, amount: 1, tint: [1, 1, 1]}, ground: {density: 0.049, bottom: -20, top: 0, soft: 24, billows: 1, billowSize: 5, light: 1, far: 390, tint: [1, 0.839, 0.839]}},
    battle_of_britain: {az: 41, el: 33, sunTint: [1, 1, 1], sunPower: 1, ambTint: [1, 1, 1], ambPower: 1.52, shade: 0.83, shadowRadius: 310, vol: {density: 0.004, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.65, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}, fog: {start: 0, end: 1350, amount: 1, color: null, tint: [1, 1, 1], skyStart: 0, skyEnd: 10, skyAmount: 1}, ground: {density: 0.009, bottom: 0, top: 21.5, soft: 23, billows: 1, billowSize: 18, light: 1, far: 390, tint: [0.859, 0.973, 1]}, clouds: {haze: 0, bottom: 220, top: 520, soft: 80, coverage: 0, density: 0.02, size: 420, detail: 0.5, light: 1, shade: 0.7, soften: 0.5, wind: 6, windDir: 60, far: 5000, steps: 24, tint: [1, 1, 1]}, weather: {kind: "off", rate: 0.5, windDir: 60, windSpeed: 3, gusts: 0.3, size: 1, wet: 0, snowCover: 0}, air: {ash: false, ashRate: 0.33, ashSize: 1, ashFall: 0.35, embers: false, emberRate: 0.1, emberSize: 1, emberRise: 0.25, emberLife: 6, windSpeed: 1.6, windDir: 290, gusts: 0.45}, sky: {id: "sunflowers_puresky", yaw: 164, useLight: true, level: null}, fx: {shadow: true, terrain: true, ownShadow: true, ao: true, blast: true, apply: true, vol: true, eyes: true, eyeStrength: 1, eyeSpeed: 1, quality: "ultra", volResolution: "auto"}},
    battle_of_the_bulge: {az: 352.5, el: 24, sunTint: [1, 1, 1], sunPower: 0.36, ambTint: [1, 1, 1], ambPower: 1.42, shade: 0.91, shadowRadius: 120, vol: {density: 0, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.56, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}, fog: {start: 0, end: 285, amount: 1, color: [0.51, 0.53, 0.6], tint: [1, 1, 1], skyStart: 6.5, skyEnd: 33.5, skyAmount: 1}, ground: {density: 0, bottom: -20, top: 44, soft: 26.5, billows: 1, billowSize: 5, light: 1, far: 610, tint: [0.839, 0.894, 1]}, clouds: {haze: 0, bottom: 220, top: 520, soft: 80, coverage: 0, density: 0.02, size: 420, detail: 0.5, light: 1, shade: 0.7, soften: 0.5, wind: 6, windDir: 60, far: 5000, steps: 24, tint: [1, 1, 1]}, weather: {kind: "snow", rate: 0.5, windDir: 60, windSpeed: 3, gusts: 0.3, size: 1, wet: 0, snowCover: 0}, air: {ash: false, ashRate: 0.33, ashSize: 1, ashFall: 0.35, embers: false, emberRate: 0.1, emberSize: 1, emberRise: 0.25, emberLife: 6, windSpeed: 1.6, windDir: 208, gusts: 0.45}, sky: {id: "mud_road", yaw: 0, useLight: true, level: null}, fx: {shadow: true, terrain: true, ownShadow: true, ao: true, blast: true, apply: true, vol: true, eyes: true, eyeStrength: 0.75, eyeSpeed: 1, quality: "ultra", volResolution: "auto"}},
    bocage: {az: 159.8, el: 27.8, sunTint: [1, 1, 1], sunPower: 0.95, ambTint: [1, 1, 1], ambPower: 1.58, shade: 0.76, shadowRadius: 120, vol: {density: 0.001, absorption: 0.45, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.4, sky: 0.07, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 39, rays: 4, rayLength: 0.7, rayDecay: 0.947}},
    coral_sea: {az: 239.2, el: 27.5, sunTint: [1, 1, 1], sunPower: 1.51, ambTint: [1, 1, 1], ambPower: 1.1, shade: 0.85, shadowRadius: 400, vol: {density: 0.004, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.65, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}, fog: {start: 380, end: 2165, amount: 1, color: [0.9, 0.87, 0.8], tint: [1, 1, 1], skyStart: -6, skyEnd: 12, skyAmount: 1}, ground: {density: 0, bottom: 0, top: 12, soft: 8, billows: 0.6, billowSize: 40, light: 1, far: 390, tint: [1, 1, 1]}, weather: {kind: "off", rate: 0.5, windDir: 60, windSpeed: 3, gusts: 0.3, size: 1, wet: 0, snowCover: 0}, air: {ash: false, ashRate: 0.33, ashSize: 1, ashFall: 0.35, embers: false, emberRate: 0.1, emberSize: 1, emberRise: 0.25, emberLife: 6, windSpeed: 1.6, windDir: 73, gusts: 0.45}, sky: {id: "evening_road_01", yaw: 0, useLight: false, level: null}, fx: {shadow: true, terrain: true, ownShadow: true, ao: true, blast: true, apply: true, vol: true, eyes: true, eyeStrength: 0.75, eyeSpeed: 1, quality: "medium", volResolution: "auto"}},
    // El Alamein's sun is its photo sky's (custom-skies.js, 2026-11-17), up
    // from the old sky's 27.5.
    el_alamein: {az: 240, el: 69.5, sunTint: [1, 1, 1], sunPower: 1, ambTint: [1, 1, 1], ambPower: 0.95, shade: 1, shadowRadius: 120, vol: {density: 0.004, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.65, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}, fog: {start: 0, end: 880, amount: 1, tint: [1, 1, 1]}, ground: {density: 0.007, bottom: 0, top: 25.5, soft: 8.5, billows: 1, billowSize: 5, light: 1, far: 390, tint: [1, 0.945, 0.659]}},
    gazala: {az: 146.5, el: 24.5, sunTint: [1, 0.62, 0.38], sunPower: 1.05, ambTint: [0.95, 0.78, 0.86], ambPower: 0.96, shade: 0.64, shadowRadius: 120, vol: {density: 0.005, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.4, glow: 0.65, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}, fog: {start: null, end: null, amount: 1, tint: [1, 1, 1]}, ground: {density: 0.016, bottom: -20, top: 9, soft: 60, billows: 1, billowSize: 7, light: 0.57, far: 390, tint: [1, 0.894, 0.6]}},
    guadalcanal: {az: 58, el: 22.5, sunTint: [1, 0.62, 0.38], sunPower: 1, ambTint: [0.95, 0.78, 0.86], ambPower: 0.8, shade: 1, shadowRadius: 120, vol: {density: 0.002, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.4, glow: 0.65, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}, fog: {start: 0, end: 1370, amount: 1, tint: [1, 1, 1]}, ground: {density: 0.013, bottom: 0, top: 12, soft: 8, billows: 1, billowSize: 5, light: 1.28, far: 390, tint: [1, 1, 1]}},
    invasion_of_the_philippines: {az: 150.5, el: 33.5, sunTint: [1, 1, 1], sunPower: 1, ambTint: [1, 1, 1], ambPower: 1.19, shade: 1, shadowRadius: 120, vol: {density: 0.004, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.65, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}},
    iwo_jima: {az: 67, el: 36, sunTint: [1, 1, 1], sunPower: 1.14, ambTint: [1, 1, 1], ambPower: 1.12, shade: 1, shadowRadius: 120, vol: {density: 0.004, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.65, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}},
    kharkov: {az: 328.5, el: 20.2, sunTint: [1, 1, 1], sunPower: 0.62, ambTint: [1, 1, 1], ambPower: 1.2, shade: 1, shadowRadius: 120, vol: {density: 0.004, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.65, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}, fog: {start: 0, end: 410, amount: 1, tint: [1, 1, 1]}, ground: {density: 0.01, bottom: -20, top: 6, soft: 25, billows: 1, billowSize: 5, light: 1, far: 390, tint: [1, 1, 1]}},
    kursk: {az: 45.9, el: 39.5, sunTint: [1, 0.93, 0.72], sunPower: 0.83, ambTint: [1, 1, 1], ambPower: 1.1, shade: 1, shadowRadius: 120, vol: {density: 0.004, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.65, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}},
    omaha_beach: {az: 208.9, el: 14.5, sunTint: [1, 1, 1], sunPower: 0.57, ambTint: [1, 1, 1], ambPower: 0.99, shade: 1, shadowRadius: 215, vol: {density: 0.0095, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.65, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}, fog: {start: 0, end: 335, amount: 1, tint: [1, 1, 1]}, ground: {density: 0.007, bottom: 8, top: 9, soft: 28, billows: 1, billowSize: 5, light: 3, far: 390, tint: [0.8, 0.941, 1]}},
    aberdeen: {az: 30, el: 30.5, sunTint: [1, 1, 1], sunPower: 1, ambTint: [1, 1, 1], ambPower: 1, shade: 0.83, shadowRadius: 120, vol: {density: 0.004, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.65, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}},
    battleaxe: {az: 56.9, el: 41.5, sunTint: [1, 0.98, 0.9], sunPower: 1, ambTint: [1, 1, 1], ambPower: 1, shade: 0.55, shadowRadius: 265, vol: {density: 0.004, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.65, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}, fog: {start: 0, end: 670, amount: 1, tint: [1, 1, 1]}, ground: {density: 0.011, bottom: -20, top: 26, soft: 19, billows: 1, billowSize: 5, light: 1, far: 390, tint: [1, 1, 1]}},
    market_garden: {az: 26, el: 37, sunTint: [1, 1, 1], sunPower: 1.14, ambTint: [1, 1, 1], ambPower: 1.49, shade: 0.47, shadowRadius: 120, vol: {density: 0.004, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.65, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}, fog: {start: 0, end: 845, amount: 1, tint: [1, 1, 1]}, ground: {density: 0.005, bottom: -20, top: 12, soft: 11, billows: 1, billowSize: 5, light: 0.79, far: 390, tint: [1, 1, 1]}},
    tobruk: {az: 286.7, el: 35.5, sunTint: [1, 1, 1], sunPower: 1, ambTint: [1, 1, 1], ambPower: 1, shade: 0.55, shadowRadius: 120, vol: {density: 0.004, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.65, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}},
    liberation_of_caen: {az: 56, el: 25.5, sunTint: [0.91, 0.86, 0.67], sunPower: 0.32, ambTint: [1, 0.8, 0.72], ambPower: 1.68, shade: 0.55, shadowRadius: 270, vol: {density: 0.004, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.65, sky: 0.1, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 4, rayLength: 0.85, rayDecay: 0.975}, fog: {start: 0, end: 540, amount: 1, color: [0.38, 0.31, 0.22], tint: [1, 1, 1]}, ground: {density: 0, bottom: 0, top: 12, soft: 8, billows: 0.6, billowSize: 40, light: 1, far: 390, tint: [1, 1, 1]}, weather: {kind: "rain", rate: 0.04, windDir: 60, windSpeed: 4, gusts: 1, size: 0.85, wet: 0, snowCover: 0}, air: {ash: false, ashRate: 0.33, ashSize: 1, ashFall: 0.35, embers: false, emberRate: 0.1, emberSize: 1, emberRise: 0.25, emberLife: 6, windSpeed: 1.6, windDir: 267, gusts: 0.45}},
    telemark: {az: 30.5, el: 27.5,sunTint: [0.55, 0.66, 1], sunPower: 1.08, ambTint: [0.45, 0.55, 0.95], ambPower: 0.55, shade: 0.45, shadowRadius: 120, vol: {density: 0.004, absorption: 0.4, bottom: 0, top: 25, fade: 40, shafts: 1.2, glow: 0.65, sky: 0.15, tint: [1, 1, 1], range: 160, steps: 32, patchiness: 0.35, patchSize: 35, rays: 1.5, rayLength: 0.85, rayDecay: 0.975}, fog: {start: 0, end: 890, amount: 1, tint: [1, 1, 1]}, ground: {density: 0.009, bottom: 0, top: 12, soft: 24.5, billows: 1, billowSize: 5, light: 1, far: 390, tint: [1, 1, 1]}},
  },
  /** Starting points for the tuner's LIGHT presets: tints over the level's
   *  colours, strengths, and an elevation, and the distance fog's colour
   *  (null the level's) and tint to go with them. */
  presets: {
    noon: { el: 62, sunTint: [1, 1, 1], sunPower: 1.15, ambTint: [1, 1, 1], ambPower: 1, shade: 0.6,
      vol: { density: 0.002, shafts: 1.0, sky: 0.08, rays: 2 },
      fog: { color: null, tint: [1, 1, 1] } },
    sunset: { el: 7, sunTint: [1, 0.62, 0.38], sunPower: 1.05, ambTint: [0.95, 0.78, 0.86], ambPower: 0.8, shade: 0.5,
      vol: { density: 0.005, shafts: 1.4, sky: 0.1, rays: 4 },
      fog: { color: null, tint: [1, 0.8, 0.68] } },
    moonlight: { el: 38, sunTint: [0.55, 0.66, 1], sunPower: 0.35, ambTint: [0.45, 0.55, 0.95], ambPower: 0.55, shade: 0.45,
      vol: { density: 0.004, shafts: 1.2, sky: 0.15, rays: 1.5 },
      fog: { color: [0.06, 0.08, 0.14], tint: [1, 1, 1] } },
    /** A misty morning: a low warm sun and a white blanket in the low ground
     *  (the owner's reference, a field at sunrise with the trees standing out
     *  of the mist). */
    mist: { el: 6, sunTint: [1, 0.72, 0.5], sunPower: 0.95, ambTint: [0.92, 0.86, 0.95], ambPower: 0.95, shade: 0.55,
      vol: { density: 0.002, shafts: 1.6, sky: 0.1, rays: 3 },
      fog: { amount: 1, color: null, tint: [1, 0.93, 0.92] },
      ground: { density: 0.05, bottom: 0, top: 6, soft: 7, billows: 0.65, billowSize: 45, light: 1.15,
                far: 390, tint: [1, 0.96, 0.97] } },
  },
  /** The bloom on top of the level's grade. */
  bloomGain: 1.35, bloomThreshold: 0.92,
  /** A gun's tracer streak (gun-groups.js) drawn this far past white, so the
   *  bloom takes it, as the ricochets' sparks (impact-sparks.js, 3.0). */
  tracerGlow: 4.0,
  /** How a streak widened to stay visible at range is dimmed for it
   *  (projectile-flight.js): the coverage to this power. 1 is retail's
   *  (the light it adds stays the real thin streak's: specks at range); 0.5
   *  keeps a far stream a faint line. */
  tracerFade: 0.5,
  /** A streak's least width on screen (px) under the test; retail's floor is
   *  2.5 (projectile-flight.js TRACER_MIN_SCREEN_PX). */
  tracerPixels: 5,
  /** A streak's tail under the test, times the engine's |v| / tracerScaler
   *  (round-launch.js): longer, so a stream seen at an angle reads as lines,
   *  not dots. The round itself is the streak's head and is not moved. */
  tracerLength: 2.5,
  /** Whether the test fades a streak into the level's fog. A streak is
   *  light, and at night it is seen far past the haze that hides the hills:
   *  off (gun-groups.js), so a burst carries its full 2 km. */
  tracerFog: false,
  /** Volumetric fog (`post-fx.js` GFX_VOL): light shafts where the sun's
   *  shadow and the hills' break the lit air. The tuner's VOLUMETRIC FOG
   *  section sets each, and the level's row keeps them (`vol`).
   *  - `density`: per metre, inside the band; `absorption`: how much of that
   *    dims what is behind it (0 the fog only adds light);
   *  - `bottom` / `top`: the band of air it fills, metres above the ground
   *    under each point (the terrain map's height), `fade` its soft top;
   *  - `shafts`: the sun's light it scatters; `glow`: the Henyey-Greenstein
   *    g, how much of it goes on toward the eye looking into the sun (0
   *    every way alike, 0.9 a tight halo round the sun); `sky`: the ambient
   *    light it scatters, so fog in the shade is not black;
   *  - `tint`: the fog's own colour, on both;
   *  - `range`: how far each ray marches (m), `steps` how many samples;
   *  - `patchiness` 0..1 and `patchSize` (m): drifting holes and clumps;
   *  - `rays`, `rayLength`, `rayDecay`: rays toward the sun, in screen
   *    space (post-fx.js): the open sky near the sun smeared toward the
   *    eye, cut by silhouettes. The march's shafts are small against a
   *    long view (a hangar's sunset shadow took 18-24 % off a 120 m line of
   *    sight, measured), so looking into a low sun this is what reads.
   *  `?gfxvol=0` or the tuner's box turns it off. */
  vol: {
    on: params.get('gfxvol') !== '0',
    density: 0.004, absorption: 0.4, bottom: 0, top: 25, fade: 40,
    shafts: 1.2, glow: 0.65, sky: 0.1, tint: [1, 1, 1],
    range: 160, steps: 32, patchiness: 0.35, patchSize: 35,
    rays: 4, rayLength: 0.85, rayDecay: 0.975,
  },
  /** The level's distance fog (`level-sky.js` `applyFog`, which the water
   *  follows too): `start` and `end` in m, null for the level's own;
   *  `amount` the most it covers (1 as the level has it); `color` the fog's
   *  own colour in place of the level's (`scene.json` `fogColor`), null for
   *  the level's; `tint` over that colour. The tuner's FOG section. The
   *  owner, 2026-11-14: the tint alone could not take a desert's tan fog to
   *  a moonlit night. */
  fog: { start: null, end: null, amount: 1, color: null, tint: [1, 1, 1],
    // The sky's fade into the fog colour toward the horizon (sky-fade.js):
    // degrees above the horizon where it is all fog colour (`skyStart`) and
    // where the sky is untouched (`skyEnd`), and how much (`skyAmount`).
    skyStart: SKY_FADE.start, skyEnd: SKY_FADE.end, skyAmount: SKY_FADE.amount },
  /** Ground fog: a layer of mist lying between two heights over the whole
   *  map (`post-fx.js` GFX_VOL), so it pools in the low ground and the hills
   *  stand out of it. Heights are m above the level's base (`VOLUME.base`,
   *  its lowest ground or its water, whichever is higher); `soft` is how far
   *  the layer thins out above its top and below its bottom. `density` per m
   *  (0 is none); `billows` how much a drifting 3D noise breaks it up and
   *  `billowSize` its size (m); `light` how brightly it is lit; `far` how far
   *  out it is drawn (m). The tuner's FOG section; 0 density on every level
   *  until the owner sets one. */
  ground: { density: 0, bottom: 0, top: 12, soft: 8, billows: 0.6, billowSize: 40,
            light: 1, far: 390, tint: [1, 1, 1] },
  /** Local mod (the owner, 2026-11-30: "some more of that ground fog, but
   *  just for clouds ... a bit of high altitude haze and fog with texture
   *  like the ground fog ... my dream is to get volumetric clouds"): a layer
   *  high over the map, drawn in the fog's pass (`post-fx.js` GFX_VOL), so
   *  it costs nothing where the fog is off. Heights in m above the level's
   *  base (`VOLUME.base`), as the ground fog's.
   *  - `haze`: a smooth haze filling the layer (per m; 0 none);
   *  - `coverage` 0..1: how much of the layer is cloud (0 none); `density`
   *    per m inside a cloud; `size` (m) the clouds' scale; `detail` 0..1 the
   *    finest octave (wispy edges);
   *  - `light` brightness; `shade` 0..1 how dark the bellies go (the sun
   *    through the cloud above, one look toward it); `soften` 0..1 light
   *    back into the thick of it;
   *  - `wind` (m/s) and `windDir` (deg, the way it blows toward) the drift;
   *  - `far` (m) how far out it is drawn, thinning over the last half;
   *    `steps` the march's samples (the cost: 12 low, 24, 48 high).
   *  The tuner's HIGH HAZE AND CLOUDS section; 0 haze and 0 coverage on every
   *  level until the owner sets one. `?clouds=0` takes it away. */
  clouds: { on: params.get('clouds') !== '0', haze: 0, bottom: 220, top: 520, soft: 80,
            coverage: 0, density: 0.02, size: 420, detail: 0.5,
            light: 1, shade: 0.7, soften: 0.5, wind: 6, windDir: 60,
            far: 5000, steps: 24, tint: [1, 1, 1] },
  /** The fog's own resolution: 'auto' (about 300k pixels), 'half' or
   *  'full' (the frame's). Kept per browser, like the shadow quality: it is
   *  the machine's, not the level's. `?gfxvolres=`. */
  volResolution: (() => {
    const asked = params.get('gfxvolres');
    if (['auto', 'half', 'full'].includes(asked)) return asked;
    try { const kept = localStorage.getItem('gfxVolRes.v1'); if (['auto', 'half', 'full'].includes(kept)) return kept; } catch { /* none */ }
    return 'auto';
  })(),
  /** Eye adaptation (`post-fx.js` METER / ADAPT), metered off the viewport:
   *  the world's frame each frame (before the arms and the HUD), the whole
   *  view alike, ranked by brightness. The middle of that ranking (`low` to
   *  `high`) is the reading: mostly shadow opens the eye, mostly sunlight
   *  closes it, and a bright doorway or the sky in a corner does not swing
   *  it. Nothing is tied to a place.
   *  - `key`: the brightness the eye holds at exposure 1, as a share of the
   *    level's own light (`lightLevel`), so a night level is not lit to day.
   *  - `strength`: how much of the gap to the key the eye makes up (1 all).
   *  - `min` / `max`: the exposure's floor and ceiling.
   *  - `dark` / `light`: the time constants (s, in log exposure): into the
   *    dark slower, back into the light faster, as eyes do. About 2.3x each
   *    to 90 %: some 3.5 s into a dark room, 1.5 s back out.
   *  - `low` / `high`: the band of the ranking averaged (darkest first). It
   *    sits toward the bright end: the eye goes by the dark only once about
   *    70 % of the view is dark (the band's middle), where 50 % opened it
   *    before (the owner: "the eyes should be more sensitive to lighter
   *    areas than darker areas ... 75/25 ... or 66/33").
   *  - `hold`: a dead zone (log exposure, 0.15 is about a fifth of a stop):
   *    the eye moves only for the gap past it, so it settles instead of
   *    pumping with every small change in the view.
   *  `?gfxeyes=0` or the tuner's checkbox turns it off. */
  eyes: {
    on: params.get('gfxeyes') !== '0',
    key: 1.2, strength: 0.75, min: 0.85, max: 2.6, dark: 1.5, light: 0.65,
    low: 0.45, high: 0.95, hold: 0.15,
    /** What the eye reads now (the tuner shows it; filled while it is open). */
    state: { exposure: 1, target: 1, average: 0 },
  },
};
// The Gavutu-Tanambogo test level (maps-test.json) takes Coral Sea's look (the owner, 2026-12-18).
GFX.sunByLevel.gavutu = GFX.sunByLevel.coral_sea;
// Its night variant (bake_gavutu.py --night, the evening of 7 August 1942): Telemark's
// sky and moonlight (the photographed qwantani_night is exported bright as day),
// embers drifting off the burning fuel.
GFX.sunByLevel.gavutu_night = {
  ...GFX.sunByLevel.telemark,
  air: {...GFX.sunByLevel.midway.air, embers: true, emberRate: 0.25, emberSize: 1, emberRise: 0.35, emberLife: 7},
};

/** The lab's look is on: WebGL with ENHANCED GRAPHICS (`GFX.on`), or WebGPU, whose ports of it are on by default.
 *  `GFX.on` stays false there (map.html BF_GFX_DEFAULT): it also gates the GLSL chunk patches and the WebGL targets,
 *  which do not exist on WebGPU. The look's plain settings (the tracers, the own shadow) read this instead. */
export const GFX_LOOK = GFX.on || (params.get('renderer') !== 'webgl' && typeof navigator !== 'undefined' && !!navigator.gpu);

/** The tuned light against the level's own (per channel, linear): what a
 *  shaded surface's colour is multiplied by, for the effects that light
 *  themselves (battle-smoke.js, smoke-plumes.js take their tone off the
 *  fog's colour, which the tuner leaves as the level's). 1 without the test.
 *  The combine lights in display space (`installGfx`), so the ratio of an
 *  open surface's light (the ambient and half the sun) goes to the 2.2. */
export const LIGHT_RATIO = { r: 1, g: 1, b: 1 };

/** The level's light as tuned, one number: what an open, sunlit frame of it
 *  averages to, before the key scales it (`GFX.eyes`). The combine lights in
 *  display space and the frame is linear, so the frame goes as the light to
 *  the 2.2: moonlight's light is a quarter of day's, its frame a twentieth
 *  (measured on El Alamein: 0.022 against 0.45). */
export function lightLevel() {
  const lum = v => 0.2126 * v.x + 0.7152 * v.y + 0.0722 * v.z;
  return Math.max(1e-4, Math.pow(lum(FLOORT) + 0.7 * lum(SUNT), 2.2));
}

/** The defaults "Level's light" puts back. */
const DEFAULT_RADIUS = GFX.radius;
const DEFAULT_SHADE = GFX.shade;
const DEFAULT_VOL = structuredClone({ ...GFX.vol, on: undefined });
const DEFAULT_FOG = structuredClone(GFX.fog);
const DEFAULT_GROUND = structuredClone(GFX.ground);
const DEFAULT_CLOUDS = structuredClone({ ...GFX.clouds, on: undefined });
/** The page's distance fog, re-applied when the tuner moves it
 *  (`level-sky.js` sets `apply`), and the level's own start and end there. */
export const FOG_HOOK = { apply: null, changed: null, base: { start: 0, end: 0, color: [0.8, 0.72, 0.53] } };
/** Every fog setting back to the lab's defaults (a level change, Reset). */
// Local mod (the owner, 2026-11-24: "every parameter and selection MUST be
// copied over when clicking copy"): the tuner's EFFECTS switches and the
// eye's sliders, in the row as `fx`, and put back when a level loads with a
// row (each level starts from these defaults, so the last one's do not stay).
// Shadow quality and the shafts' resolution are copied too, but stay each
// player's own choice for his GPU (kept per browser) and are not set by a row.
const EYE_BASE = { dark: GFX.eyes.dark, light: GFX.eyes.light };
GFX.eyeSpeed = 1;
const DEFAULT_FX = {
  shadow: GFX.shadow, terrain: GFX.terrain.on, ownShadow: GFX.ownShadow, ao: GFX.ao.on,
  blast: GFX.blastShadows > 0, apply: GFX.apply, vol: GFX.vol.on, eyes: GFX.eyes.on,
  eyeStrength: GFX.eyes.strength, eyeSpeed: 1,
};
/** The tuner's panel re-reads the switches through this (createSunTuner). */
export const FX_HOOK = { changed: null };
export function applyFx(fx = null) {
  const f = { ...DEFAULT_FX, ...(fx ?? {}) };
  GFX.shadow = !!f.shadow;
  GFX.terrain.on = !!f.terrain;
  GFX.ownShadow = !!f.ownShadow;
  GFX.ao.on = !!f.ao;
  GFX.blastShadows = f.blast ? 2 : 0;
  GFX.apply = !!f.apply;
  GFX.vol.on = !!f.vol;
  GFX.eyes.on = !!f.eyes;
  GFX.eyes.strength = Number(f.eyeStrength) || 0;
  GFX.eyeSpeed = Math.max(0.25, Number(f.eyeSpeed) || 1);
  GFX.eyes.dark = EYE_BASE.dark / GFX.eyeSpeed;
  GFX.eyes.light = EYE_BASE.light / GFX.eyeSpeed;
  FX_HOOK.changed?.();
}

function resetFog() {
  GFX.shade = DEFAULT_SHADE;
  GFX.radius = DEFAULT_RADIUS;
  for (const [k, v] of Object.entries(DEFAULT_VOL)) if (v !== undefined) GFX.vol[k] = structuredClone(v);
  GFX.fog = structuredClone(DEFAULT_FOG);
  GFX.ground = structuredClone(DEFAULT_GROUND);
  for (const [k, v] of Object.entries(DEFAULT_CLOUDS)) if (v !== undefined) GFX.clouds[k] = structuredClone(v);
}

// The uniforms every program shares. three clones a material's library
// uniforms when it compiles (`UniformsUtils.clone`), copying any Vector,
// Matrix or Texture value but keeping a plain object or a typed array by
// reference (combat-light.js's way): so every number here is one of those,
// written in place each frame. The shadow map, a texture, cannot ride that way;
// each world material is handed it by reference in its own `onBeforeCompile`
// (`bindMaterial`), and `gfxBound` says it has been (0 in the library: an
// unbound material draws unshadowed rather than reading an empty map).
const INFO = { x: 0, y: 1 / 4096, z: 0.06, w: 1.6 };   // on, texel, normal offset, softness
const SUN = { x: 0, y: 1, z: 0, w: 0 };                // toward the sun, depth bias
const FLOOR = { x: 0.4, y: 0.4, z: 0.4 };              // the combine's ambient term
const SUNCOL = { x: 0.6, y: 0.6, z: 0.6 };             // the combine's sun term
const EDGE = { x: 0.12, y: 0.06, z: 0.05, w: 1 };       // edge fade share, texel (m), base bias (m), slope texels
const MATRIX = new Float32Array(16);
const MAP = { value: null };
const SHADE = { x: 0.55, y: 0, z: 0, w: 0 };            // the ambient's share
// The terrain's shadow: on, the world's size (m), the penumbra (m); its map.
const TERR = { x: 0, y: 2048, z: 0.8, w: 0 };
const TMAP = { value: null };
// The light as tuned (the level's colours times the look): what surfaces are
// lit by. FLOOR and SUNCOL stay the level's own: what the pre-lit terrain's
// tiles were painted under.
const FLOORT = { x: 0.4, y: 0.4, z: 0.4 };
const SUNT = { x: 0.6, y: 0.6, z: 0.6 };
const BOUND = { value: 1 };
/** Local mod: what the volumetric fog (post-fx.js GFX_VOL) reads, shared by
 *  reference: the sun's map and its matrix, the terrain's map, the sun's way
 *  and the tuned light. `ready` once the lab has ticked; the two flags say
 *  which maps hold this frame (INFO.x / TERR.x are only up during the
 *  world's own draw); `groundAtEye` the ground under the camera, for a fog
 *  band with no terrain map to read. */
export const VOLUME = {
  ready: false, shadowOn: false, terrainOn: false, groundAtEye: 0, base: 0,
  get map() { return MAP; }, get tmap() { return TMAP; }, get matrix() { return MATRIX; },
  get terr() { return TERR; }, get sun() { return SUN; }, get sunT() { return SUNT; }, get floorT() { return FLOORT; },
};
const QUAL = { x: 9, y: 1, z: 0, w: 0 };                 // taps, smooth
/** A layer only the shadow pass draws: an object on it casts a shadow and is
 *  drawn nowhere else. three's shadow pass tests each object's layers against
 *  the viewing camera's, not the shadow camera's (r169 WebGLShadowMap
 *  `renderObject`), so `createGfxLab` lets the viewing camera see this layer
 *  for the length of the shadow pass and no longer. The page's
 *  other layers: 1 the first-person arms, 28 batched statics, 29 merged bots,
 *  30 hidden trees and far bot detail, 31 the nose camera's hidden parts. */
export const SHADOW_ONLY_LAYER = 27;
const QUALITY_KEY = 'gfxShadowQuality.v1';
const MAP_FORCED = Number(params.get('gfxmap')) || 0;
/** The quality to start at: the address's, else this browser's last pick. */
export function startQuality() {
  const asked = params.get('gfxquality');
  if (GFX.qualities[asked]) return asked;
  try { const kept = localStorage.getItem(QUALITY_KEY); if (GFX.qualities[kept]) return kept; } catch { /* none */ }
  return GFX.quality;
}
/** Where the pass being drawn sits off the world: hand-weapon.js draws the first-person arms about the eye
 *  (`shiftViewmodel`) and sets this to the eye's position for that pass, so their shadow lookups land where they stand
 *  (here and sun-shadow-tsl.js `sunLit`). Zero for every other pass. */
export const VM_EYE_SHIFT = new THREE.Vector3();
const LIB = {
  gfxEyeShift: { value: VM_EYE_SHIFT },
  gfxShadowInfo: { value: INFO },
  gfxSunInfo: { value: SUN },
  gfxFloor: { value: FLOOR },
  gfxSun: { value: SUNCOL },
  gfxShadowEdge: { value: EDGE },
  gfxShadowMatrix: { value: MATRIX },
  gfxShadowMap: { value: null },
  gfxShade: { value: SHADE },
  gfxTerrainInfo: { value: TERR },
  gfxTerrainMap: { value: null },
  gfxFloorT: { value: FLOORT },
  gfxSunT: { value: SUNT },
  gfxBound: { value: 0 },
  gfxShadowQual: { value: QUAL },
};

/** Hand a material the shared maps (and the rest, by reference), once.
 *  Kept apart from `userData`: the statics' batches share their members'
 *  `userData` (static-batch.js `mergedMaterial`), and a flag there marked the
 *  merged material bound when only its member was, so every batched static
 *  (the most of a level) drew with no shadow. A clone that copied
 *  the wrapper along (a batch merged after the bind) is bound already. */
const boundMaterials = new WeakSet();
function bindMaterial(m) {
  if (!m || boundMaterials.has(m)) return;
  boundMaterials.add(m);
  if (m.onBeforeCompile?.gfxBinds) return;
  const key = `${m.customProgramCacheKey()}|gfx`;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = function (shader, renderer) {
    prev?.call(this, shader, renderer);
    Object.assign(shader.uniforms, LIB, { gfxShadowMap: MAP, gfxTerrainMap: TMAP, gfxBound: BOUND });
  };
  m.onBeforeCompile.gfxBinds = true;
  m.customProgramCacheKey = () => key;
  m.needsUpdate = true;
}

/** Local mod: a material bound the moment it is made, not at the scene
 *  walk after its first draw (`flagCasters`). An effect's particle material is
 *  cloned on a pool miss mid-fight; drawn once unbound and bound after, it
 *  compiled twice, its `…|gfx` key the second time, each a stalled frame in a
 *  machine gun's burst (the owner, 2026-11-29). The same rule as the walk:
 *  only a fogged material. */
export function bindGfxMaterial(m) {
  if (m && m.fog !== false) bindMaterial(m);
}

/** The shadow and light lookups every lit surface shares: put into the fog
 *  chunk (`installGfx`) and into the water's own shader (`gfxWater`). */
const GFX_FUNCS = `  uniform sampler2D gfxShadowMap;
  uniform vec3 gfxEyeShift;
  uniform mat4 gfxShadowMatrix;
  uniform vec4 gfxShadowInfo;
  uniform vec4 gfxSunInfo;
  uniform vec3 gfxFloor;
  uniform vec3 gfxSun;
  uniform vec4 gfxShadowEdge;
  uniform float gfxBound;
  uniform vec4 gfxShadowQual;
  uniform vec4 gfxShade;
  uniform vec4 gfxTerrainInfo;
  uniform sampler2D gfxTerrainMap;
  // The terrain's map, per point of the world: r the height below which the
  // hills keep the sun off it, g/b the ground's smooth normal (x, z), a the
  // ground's height.
  // Local mod (the owner, 2026-11-24): on an island level (w = 1, the
  // heightfield's \`clampOutside\`) there is open sea past the map's square, not
  // the map again: no ground, no shadow, flat (the traced map repeats).
  vec4 gfxTerrainAt( vec3 wp ) {
    vec2 tuv = vec2( wp.x, -wp.z ) / gfxTerrainInfo.y;
    if ( gfxTerrainInfo.w > 0.5 && ( tuv.x < 0.0 || tuv.x > 1.0 || tuv.y < 0.0 || tuv.y > 1.0 ) ) return vec4( -1e5, 0.0, 0.0, -1e5 );
    return texture2D( gfxTerrainMap, tuv );
  }
  float gfxTerrainLit( vec3 wp ) {
    if ( gfxTerrainInfo.x < 0.5 || gfxBound < 0.5 ) return 1.0;
    return smoothstep( -gfxTerrainInfo.z, gfxTerrainInfo.z, wp.y - gfxTerrainAt( wp ).r );
  }
  // A point on the ground takes the ground's smooth normal for its shading
  // (the mesh's own, from the screen derivatives, is flat per triangle and
  // showed the grid as hard facets at a low sun; the owner, 2026-11-13);
  // anything standing above it keeps its own.
  vec3 gfxGroundNormal( vec3 wp, vec3 n ) {
    if ( gfxTerrainInfo.x < 0.5 || gfxBound < 0.5 ) return n;
    vec4 t = gfxTerrainAt( wp );
    float onGround = 1.0 - smoothstep( 0.6, 1.8, abs( wp.y - t.a ) );
    vec3 sn = vec3( t.g, sqrt( max( 0.0, 1.0 - t.g * t.g - t.b * t.b ) ), t.b );
    return normalize( mix( n, sn, onGround ) );
  }
  uniform vec3 gfxFloorT;
  uniform vec3 gfxSunT;
  // three's RGBA depth packing (r169 packDepthToRGBA), unpacked.
  float gfxUnpack( vec4 v ) {
    return dot( v, vec4( 255.0 / 256.0, 255.0 / 256.0 / 256.0, 255.0 / 256.0 / 65536.0, 1.0 / 16777216.0 ) );
  }
  float gfxDepthAt( vec2 uv ) { return gfxUnpack( texture2D( gfxShadowMap, uv ) ); }
  // One smooth tap: the four texels around the point, each compared, blended
  // by where the point falls between them (the map is packed depth, which the
  // hardware cannot filter, so the blend is done here).
  float gfxCmpSmooth( vec2 uv, float z ) {
    float tx = gfxShadowInfo.y;
    vec2 p = uv / tx - 0.5;
    vec2 f = fract( p );
    vec2 b = ( floor( p ) + 0.5 ) * tx;
    float a = step( z, gfxDepthAt( b ) );
    float c = step( z, gfxDepthAt( b + vec2( tx, 0.0 ) ) );
    float d = step( z, gfxDepthAt( b + vec2( 0.0, tx ) ) );
    float e = step( z, gfxDepthAt( b + vec2( tx, tx ) ) );
    return mix( mix( a, c, f.x ), mix( d, e, f.x ), f.y );
  }
  // The taps' pattern, inside a unit disc: 9 (the centre and eight about it)
  // or 16 (Poisson) points. Every pattern keeps a tap near the centre: four
  // taps about an empty middle missed a pole thinner than their spread and
  // drew its shadow as two lines.
  vec2 gfxDisc( int i, int n ) {
    if ( n <= 9 ) {
      if ( i == 0 ) return vec2( 0.0 );
      if ( i == 1 ) return vec2( -0.94, -0.34 );
      if ( i == 2 ) return vec2( 0.95, -0.29 );
      if ( i == 3 ) return vec2( -0.09, -0.93 );
      if ( i == 4 ) return vec2( 0.34, 0.29 );
      if ( i == 5 ) return vec2( -0.82, 0.54 );
      if ( i == 6 ) return vec2( 0.54, 0.84 );
      if ( i == 7 ) return vec2( -0.26, 0.97 );
      return vec2( 0.40, 0.10 );
    }
    if ( i == 0 ) return vec2( -0.94, -0.40 );
    if ( i == 1 ) return vec2( 0.75, -0.62 );
    if ( i == 2 ) return vec2( -0.09, -0.93 );
    if ( i == 3 ) return vec2( 0.34, 0.29 );
    if ( i == 4 ) return vec2( -0.82, 0.54 );
    if ( i == 5 ) return vec2( 0.54, 0.84 );
    if ( i == 6 ) return vec2( -0.26, 0.97 );
    if ( i == 7 ) return vec2( 0.79, 0.19 );
    if ( i == 8 ) return vec2( -0.38, -0.29 );
    if ( i == 9 ) return vec2( 0.44, -0.30 );
    if ( i == 10 ) return vec2( -0.50, 0.04 );
    if ( i == 11 ) return vec2( 0.03, -0.42 );
    if ( i == 12 ) return vec2( -0.06, 0.48 );
    if ( i == 13 ) return vec2( 0.97, 0.21 );
    if ( i == 14 ) return vec2( -0.97, -0.01 );
    return vec2( 0.06, 0.02 );
  }
  // How much of the sun reaches a point (1 lit, 0 in shadow), n its face.
  // The streaks were the surface shadowing itself: one texel of the map is
  // gfxShadowEdge.y m wide, and a face turned from the sun by t differs in
  // depth across it by that times tan t, more than a fixed bias at a low sun.
  // So the point is pushed off its face by texels, and the bias grows with
  // the slope.
  float gfxMapLit( vec3 wp, vec3 n );
  float gfxSunLit( vec3 wp, vec3 n ) {
    if ( gfxShadowInfo.x < 0.5 || gfxBound < 0.5 ) return 1.0;
    wp += gfxEyeShift;
    return gfxMapLit( wp, n ) * gfxTerrainLit( wp );
  }
  // The sun's map (statics, hulls, soldiers, trees; not the terrain).
  float gfxMapLit( vec3 wp, vec3 n ) {
    float cosT = clamp( dot( n, gfxSunInfo.xyz ), 0.0, 1.0 );
    float sinT = sqrt( 1.0 - cosT * cosT );
    float tanT = min( sinT / max( cosT, 0.08 ), 10.0 );
    float tw = gfxShadowEdge.y;
    vec4 sc = gfxShadowMatrix * vec4( wp + n * ( tw * gfxShadowInfo.z * ( 0.5 + sinT ) ), 1.0 );
    vec3 c = sc.xyz / sc.w;
    if ( c.x <= 0.0 || c.x >= 1.0 || c.y <= 0.0 || c.y >= 1.0 || c.z >= 1.0 || c.z <= 0.0 ) return 1.0;
    float biasM = gfxShadowEdge.z + tw * tanT * gfxShadowEdge.w * ( 1.0 + gfxShadowInfo.w );
    float z = c.z - biasM * gfxSunInfo.w;
    vec2 t = vec2( gfxShadowInfo.y * gfxShadowInfo.w );
    int taps = int( gfxShadowQual.x );
    bool soft = gfxShadowQual.y > 0.5;
    float lit = 0.0;
    for ( int i = 0; i < 16; i ++ ) {
      if ( i >= taps ) break;
      vec2 uv = c.xy + gfxDisc( i, taps ) * t;
      lit += soft ? gfxCmpSmooth( uv, z ) : step( z, gfxDepthAt( uv ) );
    }
    lit /= float( taps );
    // Out toward the map's edge the shadow fades, so its end is no line.
    vec2 e = min( c.xy, 1.0 - c.xy );
    float edge = smoothstep( 0.0, gfxShadowEdge.x, min( e.x, e.y ) );
    return mix( 1.0, lit, edge );
  }
`;

let installed = false;
/** Into the fog chunks, after `installHeightFog` and `installCombatLight`
 *  (both rebuild them), before any program compiles. */
export function installGfx() {
  if (installed || !GFX.on) return;
  installed = true;
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = `${C.fog_pars_vertex}
#ifdef USE_FOG
  varying vec3 vGfxWorldPos;
#endif`;
  C.fog_vertex = `${C.fog_vertex}
#ifdef USE_FOG
  vGfxWorldPos = cameraPosition + transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
#endif`;
  C.fog_pars_fragment = `${C.fog_pars_fragment}
#ifdef USE_FOG
  varying vec3 vGfxWorldPos;
${GFX_FUNCS}
#endif`;
  // Ahead of the combat light's term (which adds a blast's light after the
  // sun's), and of the fog. A material that applies the shadow inside its own
  // combine defines BF_GFX_SELF; a sprite blended at ONE (an effect) takes
  // none: src ONE (BF_FOG_ONE) or added onto the frame (BF_GFX_EMIT,
  // effects.js), which is light, not a lit surface.
  C.fog_fragment = `#if defined( USE_FOG ) && !defined( BF_GFX_SELF ) && !defined( BF_FOG_ONE ) && !defined( BF_GFX_EMIT )
  if ( gfxShadowInfo.x > 0.5 && gfxBound > 0.5 ) {
    vec3 gp = vGfxWorldPos;
    vec3 gc = cross( dFdx( gp ), dFdy( gp ) );
    float glen = length( gc );
    vec3 gn = glen > 1e-10 ? gc / glen : vec3( 0.0, 1.0, 0.0 );
    if ( dot( gn, cameraPosition - gp ) < 0.0 ) gn = - gn;
    gn = gfxGroundNormal( gp, gn );
    float gndl = max( dot( gn, gfxSunInfo.xyz ), 0.0 );
    // Every point takes the shadow, whichever way its triangle tilts: skipped
    // where a triangle turned from the sun (to keep its painted shading),
    // the terrain's grid of facets showed through as blocks and saw-teeth at
    // a low sun (the owner, 2026-11-13). The traced terrain shadow is smooth,
    // so a slope turned away is in it anyway.
    float glit = gfxSunLit( gp, gn );
    // The combine with this shadow and this shade against the combine the
    // surface was drawn with (full ambient, full sun), in display space where
    // the engine multiplied, brought back to linear. The shade only out of the
    // sun: in it the ambient stays whole.
    vec3 gfull = min( vec3( 1.0 ), gfxFloor + gfxSun * gndl );
    vec3 gnow = min( vec3( 1.0 ), gfxFloorT * mix( gfxShade.x, 1.0, glit ) + gfxSunT * ( gndl * glit ) );
    gfxLightNow = pow( gnow / max( gfull, vec3( 1e-3 ) ), vec3( 2.2 ) );
    gl_FragColor.rgb *= gfxLightNow;
  }
#endif
${C.fog_fragment}`;
  const add = u => Object.assign(u, LIB);
  add(THREE.UniformsLib.fog);
  for (const lib of Object.values(THREE.ShaderLib)) {
    if (lib?.uniforms && 'fogColor' in lib.uniforms) add(lib.uniforms);
  }
}

/**
 * The water (`water-look.js`, a shader of its own with its own fog, which the
 * fog chunk's lookups never reach): the shared lookups put in front of it, its
 * sun's glint from the tuned sun and gone in a shadow, and its body darkened
 * in the shade the way the terrain is. The sky's reflection and the foam are
 * left as they are. The owner, 2026-11-13: "check the water shader if it can
 * recieve shadows/light too".
 */
export function gfxWater(material) {
  if (!GFX.on || !material?.isShaderMaterial || material.userData?.gfxWater) return material;
  material.userData = material.userData || {};
  material.userData.gfxWater = true;
  Object.assign(material.uniforms, LIB, { gfxShadowMap: MAP, gfxTerrainMap: TMAP, gfxBound: BOUND });
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, renderer) {
    prev?.call(this, shader, renderer);
    const f = shader.fragmentShader;
    const patch = (text, from, to) => {
      if (!text.includes(from)) { console.warn('gfx water: anchor missing', from.slice(0, 40)); return text; }
      return text.replace(from, to);
    };
    let out = `${GFX_FUNCS}\n${f}`;
    out = patch(out, 'vec3 L = normalize( uLightDir );', 'vec3 L = gfxSunInfo.xyz;');
    out = patch(out, 'col += uSunColor * spark * uGlitter * smoothstep( 0.0, 0.08, L.y );',
      `col += uSunColor * ( gfxSunT / max( gfxSun, vec3( 1e-3 ) ) ) * spark * uGlitter * smoothstep( 0.0, 0.08, L.y ) * gfxWaterLit;`);
    out = patch(out, 'body += uBodyMid * clamp( crest * 0.9 + ripple.x * 0.8, 0.0, 0.5 ) * deepShare;',
      `body += uBodyMid * clamp( crest * 0.9 + ripple.x * 0.8, 0.0, 0.5 ) * deepShare;
    // gfx-lab.js: the sun's and the hills' shadow on the water, and the tuned
    // light, as the terrain takes them.
    float gfxWaterLit = gfxSunLit( vWorld, vec3( 0.0, 1.0, 0.0 ) );
    float gfxWndl = max( gfxSunInfo.y, 0.0 );
    vec3 gfxWfull = min( vec3( 1.0 ), gfxFloor + gfxSun * gfxWndl );
    vec3 gfxWnow = min( vec3( 1.0 ), gfxFloorT * mix( gfxShade.x, 1.0, gfxWaterLit ) + gfxSunT * ( gfxWndl * gfxWaterLit ) );
    body *= pow( gfxWnow / max( gfxWfull, vec3( 1e-3 ) ), vec3( 2.2 ) );`);
    shader.fragmentShader = out;
  };
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}|gfxwater`;
  material.needsUpdate = true;
  return material;
}

/** Whether a mesh is a solid surface that should cast the sun's shadow. */
export function casts(obj) {
  // Cast through its cell's depth-only merge (`static-batch.js`).
  if (obj.userData?.shadowMerged) return false;
  // One that asks not to (gore.js: a stump's shadow falls inside the body's).
  if (obj.userData?.noCast) return false;
  // Local mod (features/bot-performance-plan, round 9): the severed pieces and
  // the blood (gore.js) and the kits on the ground (kit-drops.js) cast none:
  // small, flat on the ground, and late in a heavy Berlin fight about 20 and
  // 8-17 of the sun's draws a frame (the owner's `drawsBy`).
  for (let n = obj; n; n = n.parent) if (n.name === 'gore' || n.name === 'kit drops') return false;
  if (obj.userData?.effect || obj.userData?.poolKey || obj.userData?.projectileMesh
      || obj.userData?.projectileTrail || obj.userData?.tracerMesh) return false;
  if (/smoke|effects|flash|muzz|sky|water|tracer|decal/i.test(obj.name || '')) return false;
  // The terrain shadows itself and everything on it through its own traced
  // map (`createTerrainShadow`): drawn into the sun's map, its big flat
  // triangles cast saw-toothed shadows at a low sun (the owner, 2026-11-13).
  // Its repeats past the map's edge too (`terrainEdge i,j`, terrain-edge-wrap,
  // which carry no kind): left in, they cast a hard-edged block near the edge.
  if (GFX.terrain.on) for (let n = obj; n; n = n.parent) if (n.userData?.kind === 'terrain' || /^terrainEdge/.test(n.name || '')) return false;
  const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
  for (const m of mats) {
    if (!m) return false;
    if (m.userData?.additive || m.userData?.textureFade) return false;
    if (m.depthWrite === false) return false;
    if (m.transparent && !(m.alphaTest > 0)) return false;
    if (m.isShaderMaterial && !m.fog) return false;
  }
  return true;
}

/** A shadow-casting light that lights nothing, its square `radius` m about
 *  its target: three draws its depth map, the fog chunk reads it. */
/** Local mod (`GFX.shadowEvery`): the eye at the last shadow draw, and how far
 *  it may move between draws before the map is redrawn regardless (m). */
const _shadowEye = new THREE.Vector3();
const _shadowEyeAt = new THREE.Vector3(Infinity, Infinity, Infinity);
const _lastEye = new THREE.Vector3();
let _lastEyeAt = 0;
const SHADOW_JUMP = 20;

function depthLight(name, size, radius, far) {
  const light = new THREE.DirectionalLight(0xffffff, 0);
  light.name = name;
  light.castShadow = true;
  light.shadow.mapSize.set(size, size);
  const cam = light.shadow.camera;
  cam.left = -radius; cam.right = radius; cam.top = radius; cam.bottom = -radius;
  cam.near = 1; cam.far = far;
  cam.updateProjectionMatrix();
  light.shadow.bias = 0;
  return light;
}

/**
 * The terrain's shadow, traced on the GPU across the level's heightfield
 * (`heightfield.js`: (dim+1)^2 heights `spacing` m apart, repeating with the
 * world). For each point of the world it writes the height below which the
 * hills keep the sun off it: the ground's height plus the most any terrain
 * along the way toward the sun stands above the ray. Every surface compares its
 * own height with it (`gfxTerrainLit`), so a roof or a plane over a shaded
 * valley stays in the sun, and the edge is the smooth bilinear ground's, not
 * the rendered mesh's triangles.
 */
function createTerrainShadow(renderer) {
  let heights = null, field = null;
  const rt = new THREE.WebGLRenderTarget(GFX.terrain.res, GFX.terrain.res, {
    type: params.get('gfxread') === '1' ? THREE.FloatType : THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
  });
  rt.texture.wrapS = rt.texture.wrapT = THREE.RepeatWrapping;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      tH: { value: null }, dim: { value: 1 }, spacing: { value: 1 }, sun: { value: new THREE.Vector3(0, 1, 0) }, hmax: { value: 0 },
    },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D tH; uniform float dim; uniform float spacing; uniform vec3 sun; uniform float hmax;
      float hAt( vec2 ij ) { return texture2D( tH, ( mod( ij, dim ) + 0.5 ) / ( dim + 1.0 ) ).r; }
      // Bilinear over the lattice at a world (x, z), as \`Heightfield.height\`.
      float H( vec2 xz ) {
        vec2 u = vec2( xz.x, -xz.y ) / spacing;
        vec2 i = floor( u ), f = u - i;
        return mix( mix( hAt( i ), hAt( i + vec2( 1.0, 0.0 ) ), f.x ),
                    mix( hAt( i + vec2( 0.0, 1.0 ) ), hAt( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
      }
      void main() {
        float world = dim * spacing;
        vec2 xz = vec2( vUv.x * world, -vUv.y * world );
        float h0 = H( xz );
        float horiz = length( sun.xz );
        float lift = -50.0;
        if ( horiz > 1e-4 && sun.y > 0.0 ) {
          vec2 d = sun.xz / horiz;
          float rise = sun.y / horiz;
          float t = spacing * 0.5;
          for ( int k = 0; k < 220; k ++ ) {
            float ray = h0 + t * rise;
            if ( ray > hmax + 1.0 ) break;
            lift = max( lift, H( xz + d * t ) - ray );
            t += max( spacing * 0.5, t * 0.03 );
          }
        }
        // The ground's smooth normal (central differences over the bilinear
        // field) and its height, for the terrain's own shading: its mesh
        // shades flat per triangle.
        float e = spacing;
        float dx = ( H( xz + vec2( e, 0.0 ) ) - H( xz - vec2( e, 0.0 ) ) ) / ( 2.0 * e );
        float dz = ( H( xz + vec2( 0.0, e ) ) - H( xz - vec2( 0.0, e ) ) ) / ( 2.0 * e );
        vec3 nrm = normalize( vec3( -dx, 1.0, -dz ) );
        gl_FragColor = vec4( h0 + lift, nrm.x, nrm.z, h0 );
      }`,
    depthTest: false, depthWrite: false,
  });
  const scene = new THREE.Scene();
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const quad = new THREE.Mesh(tri, mat);
  quad.frustumCulled = false;
  scene.add(quad);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const last = new THREE.Vector3();
  let tracedAt = -Infinity;
  return {
    texture: rt.texture,
    /** Debug (`?gfxread=1`): the traced height at a world (x, z), and the
     *  world size the lookup divides by. */
    probe(x, z) {
      const buf = new Float32Array(4);
      const w = TERR.y;
      let u = (x / w) % 1, v = (-z / w) % 1; if (u < 0) u += 1; if (v < 0) v += 1;
      renderer.readRenderTargetPixels(rt, Math.floor(u * rt.width), Math.floor(v * rt.height), 1, 1, buf);
      return { line: buf[0], world: w, dim: field?.dim, spacing: field?.spacing, ground: field?.height?.(x, z) };
    },
    get ready() { return !!field && tracedAt > -Infinity; },
    /** Trace again for `sun` when it has moved (at most every `every` ms). */
    update(hf, sun) {
      if (!hf?.heights) return;
      if (hf !== field) {
        field = hf;
        const n = hf.dim + 1;
        const data = new Float32Array(n * n);
        let hmax = -Infinity, hmin = Infinity;
        for (let i = 0; i < data.length; i++) { const h = hf.heights[i]; if (Number.isFinite(h)) { hmax = Math.max(hmax, h); hmin = Math.min(hmin, h); } }
        for (let i = 0; i < data.length; i++) { const h = hf.heights[i]; data[i] = Number.isFinite(h) ? h : hmin; }
        heights?.dispose();
        heights = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.FloatType);
        heights.minFilter = heights.magFilter = THREE.NearestFilter;
        heights.needsUpdate = true;
        const u = mat.uniforms;
        u.tH.value = heights; u.dim.value = hf.dim; u.spacing.value = hf.spacing; u.hmax.value = hmax;
        TERR.y = hf.dim * hf.spacing;
        // An island level: open sea past the square (gfxTerrainAt).
        TERR.w = hf.clampOutside ? 1 : 0;
        tracedAt = -Infinity;
        last.set(0, 0, 0);
      }
      const now = performance.now();
      if (last.distanceToSquared(sun) < 1e-8 || now - tracedAt < GFX.terrain.every) return;
      last.copy(sun);
      tracedAt = now;
      mat.uniforms.sun.value.copy(sun);
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(rt);
      renderer.render(scene, cam);
      renderer.setRenderTarget(prev);
    },
  };
}

/** Degrees: the azimuth (from +Z toward +X) and elevation of a unit vector. */
export function sunAngles(v) {
  return {
    az: ((Math.atan2(v.x, v.z) * 180 / Math.PI) + 360) % 360,
    el: Math.asin(Math.max(-1, Math.min(1, v.y))) * 180 / Math.PI,
  };
}

/**
 * The sun's shadow for the page. `page`: `renderer`,
 * `scene`, `extras` (getter, the level's). `tick(camera)` once a frame before
 * the world is drawn.
 */
export function createGfxLab(page) {
  if (!GFX.on) return null;
  const { renderer, scene } = page;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = true;
  const light = depthLight('gfx sun shadow', GFX.mapSize, GFX.radius, GFX.depth * 2);
  light.shadow.autoUpdate = true;
  const shadowPass = renderer.shadowMap.render;
  renderer.shadowMap.render = function (lights, sceneArg, camera) {
    const mask = camera.layers.mask;
    camera.layers.enable(SHADOW_ONLY_LAYER);
    try { return shadowPass.call(this, lights, sceneArg, camera); } finally { camera.layers.mask = mask; }
  };
  // The shadow's quality, live: a new size drops the map, and three draws a
  // new one of that size in the next frame (WebGLShadowMap, `shadow.map ===
  // null`). The size stops at what the GPU can hold.
  const maxSize = renderer.capabilities.maxTextureSize || 4096;
  function setShadowQuality(name, keep = true) {
    const q = GFX.qualities[name];
    if (!q) return false;
    GFX.quality = name;
    const size = Math.min(MAP_FORCED || q.size, maxSize);
    if (size !== GFX.mapSize) {
      GFX.mapSize = size;
      light.shadow.map?.dispose();
      light.shadow.map = null;
      light.shadow.mapSize.set(size, size);
      MAP.value = null;
    }
    GFX.softness = q.softness;
    QUAL.x = q.taps; QUAL.y = q.smooth ? 1 : 0;
    if (keep) { try { localStorage.setItem(QUALITY_KEY, name); } catch { /* private window */ } }
    return true;
  }
  setShadowQuality(startQuality(), false);
  const terrainShadow = GFX.terrain.on ? createTerrainShadow(renderer) : null;
  TMAP.value = terrainShadow?.texture ?? null;
  let radiusUsed = GFX.radius;
  scene.add(light, light.target);

  // The lookups in the world's own pass, and (GFX.vmShadow) in the
  // first-person arms' pass (`page.vmScene`, arms-rig.js): its camera copies
  // the main camera's matrices and its rig hangs at the camera's own world
  // matrix, so a hand's world position is where it is drawn, and the sun's
  // map, drawn this frame for the world, says whether a roof, a wall or a
  // tree stands between it and the sun. The rig casts nothing into the map,
  // so the gun never shadows itself. A pass of any other scene reads none.
  const before = scene.onBeforeRender;
  scene.onBeforeRender = function (...args) {
    INFO.x = MAP.value && GFX.shadow && GFX.enabled ? 1 : 0;
    TERR.x = terrainShadow?.ready && GFX.shadow && GFX.enabled && GFX.terrain.on ? 1 : 0;
    return before.apply(this, args);
  };
  const after = scene.onAfterRender;
  scene.onAfterRender = function (...args) {
    INFO.x = 0;
    TERR.x = 0;
    return after.apply(this, args);
  };
  const hooked = new WeakSet();
  function hookArms(vmScene) {
    if (!vmScene || hooked.has(vmScene)) return;
    hooked.add(vmScene);
    const vmBefore = vmScene.onBeforeRender;
    vmScene.onBeforeRender = function (...args) {
      if (GFX.vmShadow) {
        INFO.x = MAP.value && GFX.shadow && GFX.enabled ? 1 : 0;
        TERR.x = terrainShadow?.ready && GFX.shadow && GFX.enabled && GFX.terrain.on ? 1 : 0;
      }
      return vmBefore.apply(this, args);
    };
    const vmAfter = vmScene.onAfterRender;
    vmScene.onAfterRender = function (...args) {
      INFO.x = 0;
      TERR.x = 0;
      return vmAfter.apply(this, args);
    };
  }

  const L = new THREE.Vector3(0, 1, 0);
  const levelL = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3(), up = new THREE.Vector3(), fwd = new THREE.Vector3();
  const center = new THREE.Vector3(), look = new THREE.Vector3();
  let frame = 0;
  let shadowDrawnAt = -Infinity;   // the frame the sun's map was last drawn on
  let wasEnabled = true;            // GFX.enabled at the last frame (a switch back on redraws at once)
  let flaggedAt = -Infinity;
  let extrasSeen = null;
  let baseOf = null;
  let levelName = '';

  /** Point the sun along `v` (toward it, any length). */
  function setSun(v) {
    L.copy(v).normalize();
    if (L.y < 0.03) { L.y = 0.03; L.normalize(); }
    SUN.x = L.x; SUN.y = L.y; SUN.z = L.z;
    // The light camera's own axes (three's lookAt with world up), for the
    // texel snap.
    fwd.copy(L).negate();
    right.crossVectors(fwd, new THREE.Vector3(0, 1, 0));
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    up.crossVectors(right, fwd).normalize();
  }

  function fromAngles(az, el) {
    const a = az * Math.PI / 180, e = el * Math.PI / 180;
    return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
  }

  function readLevel() {
    const ex = page.extras;
    if (!ex || ex === extrasSeen) return;
    extrasSeen = ex;
    levelName = String(ex.level ?? '').toLowerCase();
    // Toward the sun: the level's `sunDirection` as written. The engine
    // combine negates its X and Z (`level-shading.js` `bindDynamicShading`,
    // the DirectionalLight `show()` aims), which on El Alamein put the light
    // opposite the sun the skybox paints: the tuner's ring sat on that sun at
    // azimuth 240, elevation 31.5, where the vector as written reads 238.5,
    // 27.6. The test lights from the sky's sun.
    const sd = ex.sunDirection || [-0.35, 0.8, 0.45];
    levelL.set(sd[0], sd[1], sd[2]).normalize();
    const tuned = savedSun(levelName) ?? GFX.sunByLevel[levelName];
    setSun(tuned && Number.isFinite(tuned.az) ? fromAngles(tuned.az, tuned.el) : levelL);
    // Each level starts from the lab's defaults, so what its row leaves out
    // is not the last level's (a row sets only what it names).
    resetFog();
    // The level's weather: its row's, else all off. A row the tuner saved
    // before rows carried weather takes the built row's.
    setWeather(tuned?.weather ?? GFX.sunByLevel[levelName]?.weather);
    // The ash and embers (ambient-particles.js `AIR`): the row's, else the
    // level's own (Berlin burns).
    setAir(tuned?.air ?? GFX.sunByLevel[levelName]?.air, levelName);
    setLook(tuned);
    applyFx(tuned?.fx ?? GFX.sunByLevel[levelName]?.fx);
    const lit = ex.lighting || {};
    const amb = lit.ambient || [0.2, 0.2, 0.2];
    const glob = lit.globalAmbient || [0.2, 0.2, 0.2];
    const diff = lit.diffuse || [0.5, 0.5, 0.5];
    FLOOR.x = Math.min(1, (amb[0] || 0) + (glob[0] || 0));
    FLOOR.y = Math.min(1, (amb[1] || 0) + (glob[1] || 0));
    FLOOR.z = Math.min(1, (amb[2] || 0) + (glob[2] || 0));
    SUNCOL.x = diff[0] || 0; SUNCOL.y = diff[1] || 0; SUNCOL.z = diff[2] || 0;
    applyLook();
  }

  /**
   * Another level's light on this one (the sky switch's "Use this sky's
   * light", sky-switch.js): `other` is that level's `scene.json`, null for
   * this level's own again. Its tuned row (the browser's, else
   * `GFX.sunByLevel`), else its authored sun, is put on, with its colours
   * carried over: the tuner's tints multiply THIS level's sun and ambient, so
   * the other level's colours times its tints are divided back by this
   * level's. Its fog colour and range go with it. Nothing is saved: a slider
   * moved afterwards saves the row as it stands into this level's. The
   * owner, 2026-11-14.
   */
  function borrowLight(other) {
    if (!other) { extrasSeen = null; readLevel(); return; }
    // A photo sky (custom-skies.js) lends its sun alone: the light's
    // direction goes there, its colours and the fog stay this level's.
    if (other.customSun) {
      setSun(fromAngles(other.customSun.az, other.customSun.el));
      return;
    }
    const name = String(other.level ?? '').toLowerCase();
    const tuned = savedSun(name) ?? GFX.sunByLevel[name] ?? null;
    const sd = other.sunDirection || [-0.35, 0.8, 0.45];
    setSun(tuned && Number.isFinite(tuned.az) ? fromAngles(tuned.az, tuned.el)
      : new THREE.Vector3(sd[0], sd[1], sd[2]).normalize());
    const lit = other.lighting || {};
    const amb = lit.ambient || [0.2, 0.2, 0.2];
    const glob = lit.globalAmbient || [0.2, 0.2, 0.2];
    const diff = lit.diffuse || [0.5, 0.5, 0.5];
    const theirSun = diff.map((c, i) => (c || 0) * (tuned?.sunTint?.[i] ?? 1) * (tuned?.sunPower ?? 1));
    const theirAmb = amb.map((c, i) => Math.min(1, (c || 0) + (glob[i] || 0))
      * (tuned?.ambTint?.[i] ?? 1) * (tuned?.ambPower ?? 1));
    // Tint and strength over this level's colour that give `target`.
    const over = (target, mine) => {
      const raw = target.map((c, i) => c / Math.max(1e-3, mine[i]));
      const power = Math.max(...raw, 1e-3);
      return { tint: raw.map(c => Math.min(1, c / power)), power };
    };
    const sun = over(theirSun, [SUNCOL.x, SUNCOL.y, SUNCOL.z]);
    const ambient = over(theirAmb, [FLOOR.x, FLOOR.y, FLOOR.z]);
    const fog = { ...(tuned?.fog ?? {}) };
    fog.color = fog.color ?? other.fogColor ?? null;
    fog.start = fog.start ?? other.fogStart ?? null;
    fog.end = fog.end ?? other.fogEnd ?? null;
    resetFog();
    setLook({ ...(tuned ?? {}), sunTint: sun.tint, sunPower: sun.power,
      ambTint: ambient.tint, ambPower: ambient.power, fog });
  }

  /** The look a level's row (or a preset) gives, the authored light where it
   *  says nothing. */
  function setLook(row) {
    GFX.look = {
      sunTint: row?.sunTint ?? [1, 1, 1], sunPower: row?.sunPower ?? 1,
      ambTint: row?.ambTint ?? [1, 1, 1], ambPower: row?.ambPower ?? 1,
    };
    if (Number.isFinite(row?.shade)) GFX.shade = row.shade;
    if (Number.isFinite(row?.shadowRadius)) GFX.radius = row.shadowRadius;
    // The fog's look, where the row has one (a preset's light leaves it).
    if (row?.vol) Object.assign(GFX.vol, structuredClone(row.vol));
    if (row?.fog) Object.assign(GFX.fog, structuredClone(row.fog));
    if (row?.ground) Object.assign(GFX.ground, structuredClone(row.ground));
    if (row?.clouds) Object.assign(GFX.clouds, structuredClone({ ...row.clouds, on: undefined }), { on: GFX.clouds.on });
    FOG_HOOK.apply?.();
    applyLook();
  }

  /** The tuned light: the level's colours times the look. */
  function applyLook() {
    const k = GFX.look;
    SUNT.x = SUNCOL.x * k.sunTint[0] * k.sunPower;
    SUNT.y = SUNCOL.y * k.sunTint[1] * k.sunPower;
    SUNT.z = SUNCOL.z * k.sunTint[2] * k.sunPower;
    FLOORT.x = FLOOR.x * k.ambTint[0] * k.ambPower;
    FLOORT.y = FLOOR.y * k.ambTint[1] * k.ambPower;
    FLOORT.z = FLOOR.z * k.ambTint[2] * k.ambPower;
    const ratio = (tuned, own) => Math.pow(Math.max(1e-4, tuned) / Math.max(1e-4, own), 2.2);
    LIGHT_RATIO.r = ratio(FLOORT.x + 0.5 * SUNT.x, FLOOR.x + 0.5 * SUNCOL.x);
    LIGHT_RATIO.g = ratio(FLOORT.y + 0.5 * SUNT.y, FLOOR.y + 0.5 * SUNCOL.y);
    LIGHT_RATIO.b = ratio(FLOORT.z + 0.5 * SUNT.z, FLOOR.z + 0.5 * SUNCOL.z);
  }

  /** Every second, as the world fills: new solid meshes cast (both faces:
   *  three draws only back faces by default, and a roof that is one plane
   *  has none toward the sun, so interiors stood in full sun), and every
   *  world material is handed the maps. */
  // The material each object was last flagged with, beside the object rather
  // than in its `userData`: three's `Object3D.copy` deep-copies `userData`
  // through JSON, so a material kept there was serialised whole, textures and
  // all, by every clone: 47 MB for the human's body, 680 ms of the frame he
  // died in (`player-corpse.js` copies it; the owner, 2026-11-13: "it always
  // have a lag spike when you die now").
  const castSeen = new WeakMap();
  function flagCasters() {
    scene.traverse(obj => {
      if (!(obj.isMesh || obj.isSkinnedMesh || obj.isInstancedMesh || obj.isPoints || obj.isSprite)) return;
      if (castSeen.get(obj) === obj.material) return;
      castSeen.set(obj, obj.material);
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      if (!obj.isSprite && !obj.isPoints) {
        obj.castShadow = casts(obj);
        if (obj.castShadow) for (const m of mats) if (m) m.shadowSide = THREE.DoubleSide;
      }
      for (const m of mats) if (m?.fog !== false) bindMaterial(m);
    });
    // The first-person arms: handed the maps, never casting.
    const vm = page.vmScene;
    if (vm) {
      hookArms(vm);
      vm.traverse(obj => {
        if (!obj.material) return;
        for (const m of [obj.material].flat()) if (m?.fog !== false) bindMaterial(m);
      });
    }
  }

  const lab = {
    light,
    terrainShadow,
    renderer,
    /** Debug: what the sun's map says at a world point. */
    probe(x, y, z) {
      const read = (lt, mat) => {
        const v = new THREE.Vector4(x, y, z, 1).applyMatrix4(new THREE.Matrix4().fromArray(mat));
        const map = lt.shadow.map;
        if (!map) return null;
        const px = Math.floor(v.x * map.width), py = Math.floor(v.y * map.height);
        const buf = new Uint8Array(4);
        renderer.readRenderTargetPixels(map, px, py, 1, 1, buf);
        const d = buf[0] / 255 * 255 / 256 + buf[1] / 255 * 255 / 256 / 256 + buf[2] / 255 * 255 / 256 / 65536 + buf[3] / 255 / 16777216;
        return { uv: [+v.x.toFixed(4), +v.y.toFixed(4)], z: +v.z.toFixed(5), stored: +d.toFixed(5), metresAbove: +((v.z - d) * lt.shadow.camera.far).toFixed(2) };
      };
      return { sun: read(light, MATRIX) };
    },
    get sun() { return L.clone(); },
    get levelSun() { return levelL.clone(); },
    get levelName() { return levelName; },
    setSun,
    setSunAngles(az, el) { setSun(fromAngles(az, el)); },
    setLook,
    borrowLight,
    applyLook,
    setShadowQuality,
    /** What the shadow is drawn with now, for the tuner and the console. */
    get shadowQuality() {
      return { name: GFX.quality, size: GFX.mapSize, taps: QUAL.x, smooth: QUAL.y > 0, maxSize,
        cmPerTexel: +((2 * GFX.radius) / GFX.mapSize * 100).toFixed(1) };
    },
    tick(camera, followHull = false) {
      const seen = extrasSeen;
      readLevel();
      // Once a second of wall time (a slow frame rate must not leave the
      // world unbound for a minute), and at once when a level arrives.
      const now = performance.now();
      if (now - flaggedAt > 1000 || extrasSeen !== seen) { flaggedAt = now; flagCasters(); }
      frame++;
      terrainShadow?.update(page.heightfield, L);
      TERR.z = GFX.terrain.soft;
      // The shadow distance, live (the tuner's slider): the square's half-width.
      if (GFX.radius !== radiusUsed) {
        radiusUsed = GFX.radius;
        const sc = light.shadow.camera;
        sc.left = -GFX.radius; sc.right = GFX.radius; sc.top = GFX.radius; sc.bottom = -GFX.radius;
        sc.updateProjectionMatrix();
      }
      const texel = (2 * GFX.radius) / GFX.mapSize;
      // Local mod (`GFX.shadowEvery`): a frame that does not redraw the map
      // keeps the square and the matrix the map was drawn with, so the old
      // map still lines up with the world. A camera that jumped (a respawn,
      // a teleport) redraws at once.
      camera.getWorldPosition(_shadowEye);
      const jumped = !(_shadowEye.distanceToSquared(_shadowEyeAt) < SHADOW_JUMP * SHADOW_JUMP);
      // The camera's speed this frame, and whether the player rides
      // something of his own (`GFX.ownMotionSpeed`).
      const nowMs = performance.now();
      const eyeSpeed = _lastEyeAt ? _shadowEye.distanceTo(_lastEye) / Math.max(1e-3, (nowMs - _lastEyeAt) / 1000) : 0;
      _lastEye.copy(_shadowEye);
      _lastEyeAt = nowMs;
      // On foot too (2026-12: the player's own hands and the bots near him flickered
      // light/dark with the sun behind him; a map one frame stale self-shadows them).
      const ownFast = eyeSpeed > GFX.ownMotionSpeed;
      // Local mod (60 fps): on the lighter of the two kinds of frame between
      // world ticks (`page.lightFrame`, map.html `frameBalance`), and never
      // more than `shadowEvery` frames apart. A plain frame count locked onto
      // one kind for good, which half the time was the heavier one, adding
      // the map's draw to the frames the pacer judges by.
      const due = frame - shadowDrawnAt >= GFX.shadowEvery;
      const lighter = typeof page.lightFrame === 'function' ? page.lightFrame() : null;
      // Switched back on (GFX.enabled): the map is stale, so draw it now.
      const reenabled = GFX.enabled && !wasEnabled;
      wasEnabled = GFX.enabled;
      const redraw = GFX.enabled && (followHull || reenabled || jumped || GFX.shadowEvery <= 1 || ownFast
        || (lighter == null ? frame % GFX.shadowEvery === 0 : (due || (lighter && frame - shadowDrawnAt >= GFX.shadowEvery - 1))));
      if (redraw) shadowDrawnAt = frame;
      light.shadow.autoUpdate = false;
      light.shadow.needsUpdate = redraw;
      if (redraw) {
      _shadowEyeAt.copy(_shadowEye);
      // The square follows the camera, pushed ahead along its look, snapped
      // to the map's texels across the light so the shadows hold still.
      camera.getWorldPosition(center);
      camera.getWorldDirection(look);
      look.y = 0;
      if (look.lengthSq() > 1e-6) center.addScaledVector(look.normalize(), GFX.radius * 0.45);
      const r = Math.round(center.dot(right) / texel) * texel;
      const u = Math.round(center.dot(up) / texel) * texel;
      const f = center.dot(fwd);
      center.set(0, 0, 0).addScaledVector(right, r).addScaledVector(up, u).addScaledVector(fwd, f);
      light.target.position.copy(center);
      light.position.copy(center).addScaledVector(L, GFX.depth);
      light.updateMatrixWorld();
      light.target.updateMatrixWorld();
      // This frame's matrix, as three's shadow pass will build it inside
      // `render` (`LightShadow.updateMatrices`), so the lookups match the
      // map drawn this frame.
      light.shadow.updateMatrices(light);
      MATRIX.set(light.shadow.matrix.elements);
      }
      MAP.value = light.shadow.map?.texture ?? null;
      INFO.y = 1 / GFX.mapSize; INFO.z = GFX.offsetTexels; INFO.w = GFX.softness;
      SUN.w = 1 / light.shadow.camera.far;
      EDGE.x = GFX.edgeFade; EDGE.y = texel; EDGE.z = GFX.bias; EDGE.w = GFX.slopeTexels;
      SHADE.x = GFX.shade;
      VOLUME.ready = true;
      VOLUME.shadowOn = !!MAP.value && GFX.shadow && GFX.enabled;
      VOLUME.terrainOn = !!terrainShadow?.ready && GFX.terrain.on && GFX.enabled;
      VOLUME.groundAtEye = camera.position.y - 1.8;
      // The level's base for the ground fog: its lowest ground, or its water
      // where that is higher. Once per heightfield.
      if (page.heightfield && page.heightfield !== baseOf) {
        baseOf = page.heightfield;
        let lo = Infinity;
        for (const h of page.heightfield.heights) if (h < lo) lo = h;
        const water = page.extras?.waterLevel;
        VOLUME.base = Math.max(Number.isFinite(lo) ? lo : 0, Number.isFinite(water) ? water : -Infinity);
      }
      weather.tick(camera);
      tuner?.tick(camera);
    },
  };
  // Local mod (weather.js): rain, snow, the wet ground. Built here, not in the
  // tuner, so a level whose row has weather (Battle of the Bulge's snow) has
  // it in play; the tuner's panel moves it.
  const weather = createWeather({
    scene, page, renderer, sun: () => lab.sun, lightLevel,
  });
  lab.weather = weather;
  const tuner = GFX.tune ? createSunTuner(lab, scene, page) : null;
  return lab;
}

// --------------------------------------------------------------------------
// The sun tuner (`?suntune=1`): the owner lines the light up with the sun the
// skybox paints. A ring in the sky marks where the light comes from.
// --------------------------------------------------------------------------

const TUNE_KEY = 'gfxSun.v1';

/** The fog's sliders: key, label, min, max, step, digits shown. */
const VOL_SLIDERS = [
  ['density', 'Density', 0, 0.04, 0.0005, 4],
  ['bottom', 'Fog bottom (m above ground)', 0, 60, 0.5, 1],
  ['top', 'Fog top (m above ground)', 1, 300, 1, 0],
  ['fade', 'Fade above top (m)', 1, 200, 1, 0],
  ['shafts', 'Sun shafts', 0, 6, 0.05, 2],
  ['glow', 'Glow toward the sun', 0, 0.95, 0.01, 2],
  ['sky', 'Sky light in the fog', 0, 1, 0.01, 2],
  ['absorption', 'Absorption', 0, 3, 0.05, 2],
  ['range', 'Range (m)', 30, 500, 5, 0],
  ['patchiness', 'Patchiness', 0, 1, 0.01, 2],
  ['patchSize', 'Patch size (m)', 5, 150, 1, 0],
  ['rays', 'Rays toward the sun', 0, 8, 0.05, 2],
  ['rayLength', 'Ray length', 0.1, 1, 0.01, 2],
  ['rayDecay', 'Ray falloff', 0.9, 0.995, 0.001, 3],
];
/** The distance fog's sliders (GFX.fog), as VOL_SLIDERS. */
const FOG_SLIDERS = [
  ['start', 'Start (m)', 0, 1500, 5, 0],
  ['end', 'End (m)', 20, 3000, 5, 0],
  ['amount', 'Thickness', 0, 1, 0.01, 2],
];
/** The sky's fade into the fog colour (sky-fade.js, GFX.fog.sky*): heights in
 *  degrees above the horizon. */
const SKY_FADE_SLIDERS = [
  ['skyStart', 'Fog colour up to (deg)', -10, 30, 0.5, 1],
  ['skyEnd', 'Sky clear from (deg)', 0, 60, 0.5, 1],
  ['skyAmount', 'Strength', 0, 1, 0.01, 2],
];
/** The ground fog's sliders (GFX.ground). */
const GROUND_SLIDERS = [
  ['density', 'Density', 0, 0.2, 0.001, 3],
  ['bottom', 'Bottom (m above base)', -20, 80, 0.5, 1],
  ['top', 'Top (m above base)', 0, 150, 0.5, 1],
  ['soft', 'Soft edge (m)', 0, 60, 0.5, 1],
  ['billows', 'Billows', 0, 1, 0.01, 2],
  ['billowSize', 'Billow size (m)', 5, 200, 1, 0],
  ['light', 'Brightness', 0, 3, 0.01, 2],
  ['far', 'Reach (m)', 200, 3000, 10, 0],
];
/** The high haze's and the clouds' sliders (GFX.clouds). */
const CLOUD_SLIDERS = [
  ['haze', 'Haze density', 0, 0.02, 0.0001, 4],
  ['coverage', 'Cloud coverage', 0, 1, 0.01, 2],
  ['density', 'Cloud density', 0, 0.08, 0.001, 3],
  ['bottom', 'Bottom (m above base)', 50, 1500, 5, 0],
  ['top', 'Top (m above base)', 60, 2500, 5, 0],
  ['soft', 'Soft edge (m)', 0, 400, 5, 0],
  ['size', 'Cloud size (m)', 60, 2000, 10, 0],
  ['detail', 'Wispy edges', 0, 1, 0.01, 2],
  ['light', 'Brightness', 0, 3, 0.01, 2],
  ['shade', 'Shaded bellies', 0, 1, 0.01, 2],
  ['soften', 'Light inside', 0, 1, 0.01, 2],
  ['wind', 'Drift (m/s)', 0, 40, 0.5, 1],
  ['windDir', 'Drift toward (deg)', 0, 360, 1, 0],
  ['far', 'Reach (m)', 500, 12000, 50, 0],
  ['steps', 'Samples (cost)', 4, 64, 1, 0],
];
/** Steps a ray, by the quality button. */
const VOL_QUALITY = { Low: 16, Medium: 32, High: 64 };

function savedSun(level) {
  if (!GFX.tune) return null;
  try { return JSON.parse(localStorage.getItem(TUNE_KEY) || '{}')[level] ?? null; } catch { return null; }
}

/** Local mod (the owner, 2026-11-23): the sky a level's row picks,
 *  `{ id, yaw }` (a custom-skies.js id or null for the level's own, and its
 *  turn in degrees), or null. level-sky.js `cubeOf` takes it as the level's
 *  own sky. */
/** A level's tuned row (the browser's, else the built one), or null: WebGPU takes its numbers without the lab. */
export function levelRow(level) {
  const key = String(level ?? '').toLowerCase();
  return savedSun(key) ?? GFX.sunByLevel[key] ?? null;
}
/** WebGPU's share of the lab's `readLevel` (the lab is not built there): the level row's switches (the eye, AO, the haze,
 *  the shadows), its weather and its air, each the browser's row else the built one, as `readLevel` takes them. */
export function applyLevelRow(level) {
  const key = String(level ?? '').toLowerCase(), tuned = levelRow(key), built = GFX.sunByLevel[key];
  setWeather(tuned?.weather ?? built?.weather);
  setAir(tuned?.air ?? built?.air, key);
  applyFx(tuned?.fx ?? built?.fx);
}
/** A level's fog row (start, end, colour, tint, sky fade), or null. */
export const levelFogRow = level => levelRow(level)?.fog ?? null;

export function levelSkyRow(level) {
  const key = String(level ?? '').toLowerCase();
  const row = savedSun(key) ?? GFX.sunByLevel[key];
  return row?.sky ?? null;
}

function storeSun(level, angles) {
  try {
    const all = JSON.parse(localStorage.getItem(TUNE_KEY) || '{}');
    if (angles) all[level] = angles; else delete all[level];
    localStorage.setItem(TUNE_KEY, JSON.stringify(all));
  } catch { /* storage off: the tuning lasts this page */ }
}

function createSunTuner(lab, scene, page) {
  // The marker: a ring 2 km out along the light, always drawn on top.
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(26, 34, 48),
    new THREE.MeshBasicMaterial({ color: 0xffd040, fog: false, depthTest: false, depthWrite: false, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
  );
  ring.name = 'gfx sun marker';
  ring.renderOrder = 1e6;
  ring.frustumCulled = false;
  const dot = new THREE.Mesh(
    new THREE.CircleGeometry(4, 16),
    new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, depthTest: false, depthWrite: false, transparent: true }),
  );
  dot.renderOrder = 1e6;
  dot.frustumCulled = false;
  ring.add(dot);
  scene.add(ring);

  const panel = document.createElement('div');
  panel.id = 'gfx-sun-tuner';
  panel.style.cssText = 'position:fixed;left:16px;top:120px;z-index:99999;width:260px;padding:10px 12px;'
    + 'background:rgba(16,14,10,0.82);color:#f3e6c4;font:12px/1.45 "Trebuchet MS","Lucida Grande","Lucida Sans Unicode",sans-serif;'
    + 'border:1px solid rgba(255,208,64,0.5);border-radius:6px;pointer-events:auto;user-select:none;'
    + 'max-height:calc(100vh - 136px);overflow-y:auto';
  panel.innerHTML = `
    <div style="font-weight:600;margin-bottom:6px;color:#ffd040">SUN TUNER</div>
    <label style="display:block">Azimuth <span data-v="az"></span>&deg;
      <input data-k="az" type="range" min="0" max="360" step="0.5" style="width:100%"></label>
    <label style="display:block">Elevation <span data-v="el"></span>&deg;
      <input data-k="el" type="range" min="2" max="89" step="0.5" style="width:100%"></label>
    <div style="margin:6px 0;opacity:0.8">Alt+Left/Right: azimuth<br>Alt+Up/Down: elevation<br>Shift: 5&deg; steps. Line the ring up with the sky's sun.</div>
    <div style="margin:4px 0 8px;border-top:1px solid rgba(255,208,64,0.3);padding-top:6px">
      <div style="color:#ffd040;margin-bottom:2px">LIGHT (over the level's own)</div>
      <div style="display:flex;align-items:center;gap:6px">Sun <input data-c="sunTint" type="color" style="width:34px;height:18px;padding:0;border:0;background:none">
        <span style="flex:1"></span>x<span data-v="sunPower"></span></div>
      <input data-k="sunPower" type="range" min="0" max="2" step="0.01" style="width:100%">
      <div style="display:flex;align-items:center;gap:6px">Ambient <input data-c="ambTint" type="color" style="width:34px;height:18px;padding:0;border:0;background:none">
        <span style="flex:1"></span>x<span data-v="ambPower"></span></div>
      <input data-k="ambPower" type="range" min="0" max="2" step="0.01" style="width:100%">
      <div style="display:flex;gap:4px;margin-top:4px">
        <button data-p="noon" style="flex:1">Noon</button>
        <button data-p="sunset" style="flex:1">Sunset</button>
        <button data-p="moonlight" style="flex:1">Moon</button>
        <button data-p="mist" style="flex:1">Mist</button>
      </div>
    </div>
    <div style="margin:4px 0 8px;border-top:1px solid rgba(255,208,64,0.3);padding-top:6px">
      <div style="color:#ffd040;margin-bottom:2px">EFFECTS (live)</div>
      <label style="display:block"><input type="checkbox" data-t="shadow"> Sun shadows</label>
      <label style="display:block"><input type="checkbox" data-t="terrain"> Terrain shadows (traced)</label>
      <label style="display:block"><input type="checkbox" data-t="ownShadow"> Own shadow in first person</label>
      <div style="margin-top:4px">Shadow quality <span data-v="quality" style="opacity:0.75"></span></div>
      <div style="display:flex;gap:3px;margin:2px 0 2px">
        ${Object.entries(GFX.qualities).map(([k, q]) => `<button data-q="${k}" style="flex:1;padding:1px 0">${q.label}</button>`).join('')}
      </div>
      <label style="display:block;margin-top:2px">Shadow distance <span data-v="radius"></span> m
        <input data-k="radius" type="range" min="40" max="400" step="5" style="width:100%"></label>
      <label style="display:block;margin-top:2px">Shade (ambient) <span data-v="shade"></span>
        <input data-k="shade" type="range" min="0.05" max="1" step="0.01" style="width:100%"></label>
      <label style="display:block"><input type="checkbox" data-t="eyes"> Eye adaptation <span data-v="eyes" style="opacity:0.75"></span></label>
      <label style="display:block;margin-top:2px">Eye strength <span data-v="eyeStrength"></span>
        <input data-k="eyeStrength" type="range" min="0" max="1" step="0.05" style="width:100%"></label>
      <label style="display:block;margin-top:2px">Eye speed x<span data-v="eyeSpeed"></span>
        <input data-k="eyeSpeed" type="range" min="0.25" max="3" step="0.05" style="width:100%"></label>
      <label style="display:block"><input type="checkbox" data-t="ao"> Ambient occlusion</label>
      <label style="display:block"><input type="checkbox" data-t="blast"> Blast shadows</label>
      <label style="display:block"><input type="checkbox" data-t="apply"> Screen passes (AO + blasts)</label>
    </div>
    <div style="margin:4px 0 8px;border-top:1px solid rgba(255,208,64,0.3);padding-top:6px">
      <div style="color:#ffd040;margin-bottom:2px">FOG</div>
      <div style="margin-top:2px;opacity:0.85">Distance fog <span data-fv="level" style="opacity:0.7"></span></div>
      ${FOG_SLIDERS.map(([k, label, min, max, step]) => `<label style="display:block;margin-top:2px">${label} <span data-fv="${k}"></span>
        <input data-fk="${k}" type="range" min="${min}" max="${max}" step="${step}" style="width:100%"></label>`).join('')}
      <div style="display:flex;align-items:center;gap:6px;margin-top:2px">Colour <input data-fc="color" type="color" style="width:34px;height:18px;padding:0;border:0;background:none">
        <span data-fv="color" style="opacity:0.7"></span></div>
      <div style="display:flex;gap:3px;margin-top:3px"><button data-fb="color" style="flex:1;padding:1px 0">Level's colour</button>
        <button data-fb="level" style="flex:1;padding:1px 0">Level's range</button></div>
      <div style="margin-top:6px;opacity:0.85">Sky fade into the fog colour</div>
      ${SKY_FADE_SLIDERS.map(([k, label, min, max, step]) => `<label style="display:block;margin-top:2px">${label} <span data-sfv="${k}"></span>
        <input data-sfk="${k}" type="range" min="${min}" max="${max}" step="${step}" style="width:100%"></label>`).join('')}
      <div style="display:flex;gap:3px;margin-top:3px"><button data-sfb="default" style="flex:1;padding:1px 0">Default fade</button></div>
      <label style="display:block;margin-top:6px"><input type="checkbox" data-t="vol"> Ground fog and light shafts</label>
      <div style="margin-top:2px;opacity:0.85">Ground fog <span data-gv="base" style="opacity:0.7"></span></div>
      ${GROUND_SLIDERS.map(([k, label, min, max, step]) => `<label style="display:block;margin-top:2px">${label} <span data-gv="${k}"></span>
        <input data-gk="${k}" type="range" min="${min}" max="${max}" step="${step}" style="width:100%"></label>`).join('')}
      <div style="display:flex;align-items:center;gap:6px;margin-top:2px">Tint <input data-gc="tint" type="color" style="width:34px;height:18px;padding:0;border:0;background:none"></div>
      <div style="margin-top:6px;opacity:0.85">High haze and clouds <span style="opacity:0.7">(in the fog pass)</span></div>
      ${CLOUD_SLIDERS.map(([k, label, min, max, step]) => `<label style="display:block;margin-top:2px">${label} <span data-clv="${k}"></span>
        <input data-clk="${k}" type="range" min="${min}" max="${max}" step="${step}" style="width:100%"></label>`).join('')}
      <div style="display:flex;align-items:center;gap:6px;margin-top:2px">Tint <input data-clc="tint" type="color" style="width:34px;height:18px;padding:0;border:0;background:none"></div>
      <div style="margin-top:6px;opacity:0.85">Light shafts (near haze and god rays)</div>
      ${VOL_SLIDERS.map(([k, label, min, max, step]) => `<label style="display:block;margin-top:2px">${label} <span data-vv="${k}"></span>
        <input data-vk="${k}" type="range" min="${min}" max="${max}" step="${step}" style="width:100%"></label>`).join('')}
      <div style="display:flex;align-items:center;gap:6px;margin-top:2px">Fog tint <input data-vc="tint" type="color" style="width:34px;height:18px;padding:0;border:0;background:none"></div>
      <div style="margin-top:4px">Resolution</div>
      <div style="display:flex;gap:3px;margin:2px 0 2px">
        ${['auto', 'half', 'full'].map(k => `<button data-vr="${k}" style="flex:1;padding:1px 0">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}
      </div>
      <div style="margin-top:4px">Quality <span data-vv="steps" style="opacity:0.75"></span></div>
      <div style="display:flex;gap:3px;margin:2px 0 2px">
        ${Object.entries(VOL_QUALITY).map(([k, n]) => `<button data-vq="${n}" style="flex:1;padding:1px 0">${k}</button>`).join('')}
      </div>
    </div>
    <div data-weather></div>
    <div data-air></div>
    <div data-skyswitch></div>
    <div style="display:flex;gap:6px">
      <button data-b="copy" style="flex:1">Copy</button>
      <button data-b="reset" style="flex:1">Level's light</button>
    </div>
    <div data-v="msg" style="margin-top:6px;min-height:1.4em;color:#9fd38a"></div>`;
  document.body.appendChild(panel);
  // Local mod (weather.js, sky-switch.js): rain, snow, the wet ground and
  // another level's sky (the owner, 2026-11-14). The weather is part of the
  // level's row (`weather`): a change saves it, Copy hands it over, Reset
  // puts the built row's back. The sky switch is not in the row.
  const weather = lab.weather;
  const wxPanel = mountWeatherPanel(panel.querySelector('[data-weather]'), () => saveRow());
  // Local mod (ambient-particles.js): the ash and the embers, in the row's `air`.
  const airPanel = mountAirPanel(panel.querySelector('[data-air]'), () => saveRow());
  // The picked sky's own light and fog when its box is ticked (`onLight`:
  // that level's scene.json, or null for this level's light again).
  const skySwitch = createSkySwitch({ scene, page, onLight: other => {
    lab.borrowLight(other);
    angles = sunAngles(lab.sun);
    show();
    showLight();
    showVol();
  } });
  skySwitch.mount(panel.querySelector('[data-skyswitch]'));
  // The SKY section's picks, turn and light box go in the saved row too (a
  // photo sky loads a moment after its pick: saved again once it is up).
  for (const type of ['input', 'change', 'click']) {
    panel.querySelector('[data-skyswitch]').addEventListener(type, () => { saveRow(); setTimeout(saveRow, 2500); });
  }
  if (new URLSearchParams(location.search).has('shots')) window.__weather = { weather, skySwitch };
  const az = panel.querySelector('[data-k="az"]');
  const el = panel.querySelector('[data-k="el"]');
  const azV = panel.querySelector('[data-v="az"]');
  const elV = panel.querySelector('[data-v="el"]');
  const msg = panel.querySelector('[data-v="msg"]');

  let angles = sunAngles(lab.sun);
  const show = () => {
    az.value = angles.az; el.value = angles.el;
    azV.textContent = angles.az.toFixed(1);
    elV.textContent = angles.el.toFixed(1);
  };
  const apply = (save = true) => {
    angles.az = ((angles.az % 360) + 360) % 360;
    angles.el = Math.max(2, Math.min(89, angles.el));
    lab.setSunAngles(angles.az, angles.el);
    if (save) saveRow();
    show();
  };
  // Everything the tuner sets, as one row: kept for the level, and what Copy
  // hands over for `GFX.sunByLevel`.
  const r2 = v => +v.toFixed(2);
  const row = () => ({
    az: +angles.az.toFixed(1), el: +angles.el.toFixed(1),
    sunTint: GFX.look.sunTint.map(r2), sunPower: r2(GFX.look.sunPower),
    ambTint: GFX.look.ambTint.map(r2), ambPower: r2(GFX.look.ambPower),
    shade: r2(GFX.shade),
    shadowRadius: GFX.radius,
    vol: Object.fromEntries(Object.entries(GFX.vol).filter(([k]) => k !== 'on')
      .map(([k, v]) => [k, Array.isArray(v) ? v.map(x => +x.toFixed(3)) : +(+v).toFixed(4)])),
    fog: { start: GFX.fog.start == null ? null : Math.round(GFX.fog.start),
           end: GFX.fog.end == null ? null : Math.round(GFX.fog.end),
           amount: r2(GFX.fog.amount), color: GFX.fog.color ? GFX.fog.color.map(r2) : null,
           tint: GFX.fog.tint.map(r2),
           skyStart: r2(GFX.fog.skyStart ?? SKY_FADE.start), skyEnd: r2(GFX.fog.skyEnd ?? SKY_FADE.end),
           skyAmount: r2(GFX.fog.skyAmount ?? SKY_FADE.amount) },
    ground: Object.fromEntries(Object.entries(GFX.ground)
      .map(([k, v]) => [k, Array.isArray(v) ? v.map(x => +x.toFixed(3)) : +(+v).toFixed(4)])),
    clouds: Object.fromEntries(Object.entries(GFX.clouds).filter(([k]) => k !== 'on')
      .map(([k, v]) => [k, Array.isArray(v) ? v.map(x => +x.toFixed(3)) : +(+v).toFixed(4)])),
    weather: weatherRow(),
    air: airRow(),
    // The sky up now (the tuner's SKY: a photo sky, else the level's own) and
    // its turn: the level loads with them (`levelSkyRow`).
    sky: skyRow(),
    // The EFFECTS switches and the eye (applyFx), and the two quality choices
    // (copied for the record; a row does not set them for a player).
    fx: { shadow: GFX.shadow, terrain: GFX.terrain.on, ownShadow: GFX.ownShadow, ao: GFX.ao.on,
          blast: GFX.blastShadows > 0, apply: GFX.apply, vol: GFX.vol.on, eyes: GFX.eyes.on,
          eyeStrength: r2(GFX.eyes.strength), eyeSpeed: r2(GFX.eyeSpeed ?? 1),
          quality: GFX.quality, volResolution: GFX.volResolution },
  });
  /** The SKY section as it stands: the photo sky up (or the level's own),
   *  its turn, "Use this sky's light", and another level's sky when one is
   *  borrowed (its scene key). */
  function skyRow() {
    const st = skySwitch?.state?.() ?? {};
    const picked = st.picked ?? null;
    return {
      id: page.levelSky?.customSky ?? page.levelSky?.ownSkyId ?? null,
      yaw: Math.round(page.levelSky?.skyYaw ?? 0),
      useLight: !!st.useLight,
      level: picked && !String(picked).startsWith('custom:') ? picked : null,
    };
  }
  const saveRow = () => { if (lab.levelName) storeSun(lab.levelName, row()); };
  const toHex = t => '#' + t.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
  const fromHex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const lightUi = {
    sunPower: panel.querySelector('[data-k="sunPower"]'), sunPowerV: panel.querySelector('[data-v="sunPower"]'),
    ambPower: panel.querySelector('[data-k="ambPower"]'), ambPowerV: panel.querySelector('[data-v="ambPower"]'),
    sunTint: panel.querySelector('[data-c="sunTint"]'), ambTint: panel.querySelector('[data-c="ambTint"]'),
  };
  const showLight = () => {
    for (const k of ['sunPower', 'ambPower']) { lightUi[k].value = GFX.look[k]; lightUi[k + 'V'].textContent = GFX.look[k].toFixed(2); }
    lightUi.sunTint.value = toHex(GFX.look.sunTint);
    lightUi.ambTint.value = toHex(GFX.look.ambTint);
    shade.value = GFX.shade; shadeV.textContent = GFX.shade.toFixed(2);
    radius.value = GFX.radius; radiusV.textContent = GFX.radius;
    showQuality();
  };
  // The effects, each off and on while playing: which one draws a fault.
  const toggles = {
    shadow: [() => GFX.shadow, v => { GFX.shadow = v; }],
    terrain: [() => GFX.terrain.on, v => { GFX.terrain.on = v; }],
    ownShadow: [() => GFX.ownShadow, v => { GFX.ownShadow = v; }],
    eyes: [() => GFX.eyes.on, v => { GFX.eyes.on = v; }],
    vol: [() => GFX.vol.on, v => { GFX.vol.on = v; }],
    ao: [() => GFX.ao.on, v => { GFX.ao.on = v; }],
    blast: [() => GFX.blastShadows > 0, v => { GFX.blastShadows = v ? 2 : 0; }],
    apply: [() => GFX.apply, v => { GFX.apply = v; }],
  };
  // The eye: how much of the gap it closes, and how fast (a multiplier on
  // both time constants; 1 is the default 1.5 s into the dark, 0.65 s out).
  const eyeStrength = panel.querySelector('[data-k="eyeStrength"]');
  const eyeStrengthV = panel.querySelector('[data-v="eyeStrength"]');
  const eyeSpeedIn = panel.querySelector('[data-k="eyeSpeed"]');
  const eyeSpeedV = panel.querySelector('[data-v="eyeSpeed"]');
  const eyesV = panel.querySelector('[data-v="eyes"]');
  eyeStrength.value = GFX.eyes.strength; eyeStrengthV.textContent = GFX.eyes.strength.toFixed(2);
  eyeSpeedIn.value = GFX.eyeSpeed; eyeSpeedV.textContent = GFX.eyeSpeed.toFixed(2);
  eyeStrength.addEventListener('input', () => {
    GFX.eyes.strength = Number(eyeStrength.value);
    eyeStrengthV.textContent = GFX.eyes.strength.toFixed(2);
    saveRow();
  });
  eyeSpeedIn.addEventListener('input', () => {
    GFX.eyeSpeed = Number(eyeSpeedIn.value);
    GFX.eyes.dark = EYE_BASE.dark / GFX.eyeSpeed;
    GFX.eyes.light = EYE_BASE.light / GFX.eyeSpeed;
    eyeSpeedV.textContent = GFX.eyeSpeed.toFixed(2);
    saveRow();
  });
  // The fog's sliders, its tint and its quality (GFX.vol), each saved in
  // the level's row as it moves.
  const showVol = () => {
    showFog();
    for (const [k, , , , , digits] of VOL_SLIDERS) {
      const input = panel.querySelector(`[data-vk="${k}"]`);
      input.value = GFX.vol[k];
      panel.querySelector(`[data-vv="${k}"]`).textContent = (+GFX.vol[k]).toFixed(digits);
    }
    panel.querySelector('[data-vc="tint"]').value = toHex(GFX.vol.tint);
    panel.querySelector('[data-vv="steps"]').textContent = `${GFX.vol.steps} steps a ray`;
    for (const b of panel.querySelectorAll('[data-vr]')) {
      const on = b.dataset.vr === GFX.volResolution;
      b.style.background = on ? '#ffd040' : '';
      b.style.color = on ? '#1a1408' : '';
      b.style.fontWeight = on ? '600' : '';
    }
    for (const b of panel.querySelectorAll('[data-vq]')) {
      const on = Number(b.dataset.vq) === GFX.vol.steps;
      b.style.background = on ? '#ffd040' : '';
      b.style.color = on ? '#1a1408' : '';
      b.style.fontWeight = on ? '600' : '';
    }
  };
  // The distance fog and the ground fog (GFX.fog, GFX.ground), saved in the
  // level's row as they move; the distance fog re-applied to the page.
  const showFog = () => {
    const base = FOG_HOOK.base;
    for (const [k, , , , , digits] of FOG_SLIDERS) {
      const v = GFX.fog[k] ?? (k === 'start' ? base.start : k === 'end' ? base.end : 1);
      panel.querySelector(`[data-fk="${k}"]`).value = v;
      panel.querySelector(`[data-fv="${k}"]`).textContent = (+v).toFixed(digits);
    }
    panel.querySelector('[data-fv="level"]').textContent =
      `(level's ${Math.round(base.start)}-${Math.round(base.end)} m)`;
    // The colour the fog is drawn in: its own, or the level's, times the
    // tint (a row saved before the colour existed carries only a tint).
    const fogBase = GFX.fog.color ?? base.color;
    panel.querySelector('[data-fc="color"]').value = toHex(fogBase.map((c, i) => c * GFX.fog.tint[i]));
    panel.querySelector('[data-fv="color"]').textContent = GFX.fog.color ? '(own)' : '(level\'s)';
    for (const [k, , , , , digits] of GROUND_SLIDERS) {
      panel.querySelector(`[data-gk="${k}"]`).value = GFX.ground[k];
      panel.querySelector(`[data-gv="${k}"]`).textContent = (+GFX.ground[k]).toFixed(digits);
    }
    panel.querySelector('[data-gv="base"]').textContent = `(base ${VOLUME.base.toFixed(1)} m)`;
    for (const [k, , , , , digits] of SKY_FADE_SLIDERS) {
      const v = GFX.fog[k] ?? SKY_FADE[k === 'skyStart' ? 'start' : k === 'skyEnd' ? 'end' : 'amount'];
      panel.querySelector(`[data-sfk="${k}"]`).value = v;
      panel.querySelector(`[data-sfv="${k}"]`).textContent = (+v).toFixed(digits);
    }
    panel.querySelector('[data-gc="tint"]').value = toHex(GFX.ground.tint);
    for (const [k, , , , , digits] of CLOUD_SLIDERS) {
      panel.querySelector(`[data-clk="${k}"]`).value = GFX.clouds[k];
      panel.querySelector(`[data-clv="${k}"]`).textContent = (+GFX.clouds[k]).toFixed(digits);
    }
    panel.querySelector('[data-clc="tint"]').value = toHex(GFX.clouds.tint);
  };
  // Shown again each time the page applies the fog: a level loaded after the
  // panel was built brings its own range and colour.
  FOG_HOOK.changed = showFog;
  for (const [k, , , , , digits] of FOG_SLIDERS) {
    const input = panel.querySelector(`[data-fk="${k}"]`);
    input.addEventListener('input', () => {
      GFX.fog[k] = Number(input.value);
      panel.querySelector(`[data-fv="${k}"]`).textContent = GFX.fog[k].toFixed(digits);
      FOG_HOOK.apply?.();
      saveRow();
    });
  }
  for (const [k, , , , , digits] of SKY_FADE_SLIDERS) {
    const input = panel.querySelector(`[data-sfk="${k}"]`);
    input.addEventListener('input', () => {
      GFX.fog[k] = Number(input.value);
      panel.querySelector(`[data-sfv="${k}"]`).textContent = GFX.fog[k].toFixed(digits);
      FOG_HOOK.apply?.();
      saveRow();
    });
  }
  panel.querySelector('[data-sfb="default"]').addEventListener('click', () => {
    GFX.fog.skyStart = SKY_FADE.start;
    GFX.fog.skyEnd = SKY_FADE.end;
    GFX.fog.skyAmount = SKY_FADE.amount;
    FOG_HOOK.apply?.();
    showFog();
    saveRow();
  });
  // The colour picked is the colour drawn: the tint goes back to white.
  panel.querySelector('[data-fc="color"]').addEventListener('input', e => {
    GFX.fog.color = fromHex(e.target.value);
    GFX.fog.tint = [1, 1, 1];
    FOG_HOOK.apply?.();
    panel.querySelector('[data-fv="color"]').textContent = '(own)';
    saveRow();
  });
  panel.querySelector('[data-fb="color"]').addEventListener('click', () => {
    GFX.fog.color = null;
    GFX.fog.tint = [1, 1, 1];
    FOG_HOOK.apply?.();
    showFog();
    saveRow();
  });
  panel.querySelector('[data-fb="level"]').addEventListener('click', () => {
    GFX.fog.start = null;
    GFX.fog.end = null;
    FOG_HOOK.apply?.();
    showFog();
    saveRow();
  });
  for (const [k, , , , , digits] of GROUND_SLIDERS) {
    const input = panel.querySelector(`[data-gk="${k}"]`);
    input.addEventListener('input', () => {
      GFX.ground[k] = Number(input.value);
      panel.querySelector(`[data-gv="${k}"]`).textContent = GFX.ground[k].toFixed(digits);
      saveRow();
    });
  }
  panel.querySelector('[data-gc="tint"]').addEventListener('input', e => {
    GFX.ground.tint = fromHex(e.target.value);
    saveRow();
  });
  for (const [k, , , , , digits] of CLOUD_SLIDERS) {
    const input = panel.querySelector(`[data-clk="${k}"]`);
    input.addEventListener('input', () => {
      GFX.clouds[k] = Number(input.value);
      panel.querySelector(`[data-clv="${k}"]`).textContent = GFX.clouds[k].toFixed(digits);
      saveRow();
    });
  }
  panel.querySelector('[data-clc="tint"]').addEventListener('input', e => {
    GFX.clouds.tint = fromHex(e.target.value);
    saveRow();
  });
  for (const [k, , , , , digits] of VOL_SLIDERS) {
    const input = panel.querySelector(`[data-vk="${k}"]`);
    input.addEventListener('input', () => {
      GFX.vol[k] = Number(input.value);
      panel.querySelector(`[data-vv="${k}"]`).textContent = GFX.vol[k].toFixed(digits);
      saveRow();
    });
  }
  panel.querySelector('[data-vc="tint"]').addEventListener('input', e => {
    GFX.vol.tint = fromHex(e.target.value);
    saveRow();
  });
  for (const b of panel.querySelectorAll('[data-vq]')) {
    b.addEventListener('click', () => { GFX.vol.steps = Number(b.dataset.vq); showVol(); saveRow(); });
  }
  for (const b of panel.querySelectorAll('[data-vr]')) {
    b.addEventListener('click', () => {
      GFX.volResolution = b.dataset.vr;
      try { localStorage.setItem('gfxVolRes.v1', GFX.volResolution); } catch { /* private window */ }
      showVol();
      saveRow();
    });
  }
  showVol();
  let eyesShownAt = 0;
  const radius = panel.querySelector('[data-k="radius"]');
  const radiusV = panel.querySelector('[data-v="radius"]');
  const qualityV = panel.querySelector('[data-v="quality"]');
  // The quality buttons: the picked one lit, and what it gives in the world.
  const showQuality = () => {
    const q = lab.shadowQuality;
    for (const b of panel.querySelectorAll('[data-q]')) {
      const on = b.dataset.q === q.name;
      b.style.background = on ? '#ffd040' : '';
      b.style.color = on ? '#1a1408' : '';
      b.style.fontWeight = on ? '600' : '';
    }
    qualityV.textContent = `${q.size}px, ${q.cmPerTexel} cm/px${q.smooth ? '' : ', hard'}`;
  };
  radius.addEventListener('input', () => { GFX.radius = Number(radius.value); radiusV.textContent = GFX.radius; showQuality(); saveRow(); });
  const shade = panel.querySelector('[data-k="shade"]');
  const shadeV = panel.querySelector('[data-v="shade"]');
  shade.value = GFX.shade; shadeV.textContent = GFX.shade.toFixed(2);
  shade.addEventListener('input', () => { GFX.shade = Number(shade.value); shadeV.textContent = GFX.shade.toFixed(2); saveRow(); });
  for (const k of ['sunPower', 'ambPower']) {
    lightUi[k].addEventListener('input', () => { GFX.look[k] = Number(lightUi[k].value); lab.applyLook(); showLight(); saveRow(); });
  }
  for (const k of ['sunTint', 'ambTint']) {
    lightUi[k].addEventListener('input', () => { GFX.look[k] = fromHex(lightUi[k].value); lab.applyLook(); saveRow(); });
  }
  showLight();
  for (const box of panel.querySelectorAll('[data-t]')) {
    const [get, set] = toggles[box.dataset.t];
    box.checked = get();
    box.addEventListener('change', () => { set(box.checked); saveRow(); });
  }
  // A level loaded with a row's `fx` (applyFx): the switches and the eye's
  // sliders show it.
  FX_HOOK.changed = () => {
    for (const box of panel.querySelectorAll('[data-t]')) box.checked = toggles[box.dataset.t][0]();
    eyeStrength.value = GFX.eyes.strength; eyeStrengthV.textContent = GFX.eyes.strength.toFixed(2);
    eyeSpeedIn.value = GFX.eyeSpeed; eyeSpeedV.textContent = GFX.eyeSpeed.toFixed(2);
  };
  az.addEventListener('input', () => { angles.az = Number(az.value); apply(); });
  el.addEventListener('input', () => { angles.el = Number(el.value); apply(); });
  // The page's own handlers take the pointer and the keys; the panel keeps
  // its clicks to itself.
  for (const type of ['mousedown', 'pointerdown', 'click', 'wheel']) panel.addEventListener(type, e => e.stopPropagation());
  panel.addEventListener('click', e => {
    const b = e.target?.dataset?.b;
    const preset = GFX.presets[e.target?.dataset?.p];
    const quality = e.target?.dataset?.q;
    if (quality) {
      lab.setShadowQuality(quality);
      showQuality();
      saveRow();
      const q = lab.shadowQuality;
      msg.textContent = `shadow ${GFX.qualities[quality].label}: ${q.size}px map, ${q.taps} ${q.smooth ? 'smooth' : 'hard'} taps`
        + (q.size < GFX.qualities[quality].size ? ` (the GPU stops at ${q.maxSize})` : '');
    } else if (preset) {
      // The preset's light and elevation; the azimuth stays where the sky's
      // sun was put.
      lab.setLook(preset);
      angles.el = preset.el;
      apply();
      showLight();
      showVol();
      msg.textContent = `${e.target.dataset.p}: the light and its fog; the sky stays the level's`;
    } else if (b === 'reset') {
      storeSun(lab.levelName, null);
      resetFog();
      FOG_HOOK.apply?.();
      showVol();
      const built = GFX.sunByLevel[lab.levelName];
      lab.setSun(built ? new THREE.Vector3().setFromSphericalCoords(1, (90 - built.el) * Math.PI / 180, built.az * Math.PI / 180) : lab.levelSun);
      lab.setLook(built ?? null);
      setWeather(built?.weather);
      wxPanel.show();
      setAir(built?.air, lab.levelName);
      airPanel.show();
      applyFx(built?.fx);
      angles = sunAngles(lab.sun);
      show();
      showLight();
      msg.textContent = 'back to the level\'s light';
    } else if (b === 'copy') {
      const text = `${lab.levelName || 'level'}: ${JSON.stringify(row()).replace(/"(\w+)":/g, '$1: ').replace(/,(?=\w)/g, ', ')},`;
      navigator.clipboard?.writeText(text).then(() => { msg.textContent = 'copied'; },
        () => { msg.textContent = text; });
      console.log('[suntune]', text);
    }
  });
  addEventListener('keydown', e => {
    if (!e.altKey || !/^Arrow/.test(e.key)) return;
    const step = e.shiftKey ? 5 : 1;
    if (e.key === 'ArrowLeft') angles.az -= step;
    else if (e.key === 'ArrowRight') angles.az += step;
    else if (e.key === 'ArrowUp') angles.el += step;
    else if (e.key === 'ArrowDown') angles.el -= step;
    e.preventDefault();
    e.stopImmediatePropagation();
    apply();
  }, true);

  let seenLevel = null;
  const _p = new THREE.Vector3();
  return {
    tick(camera) {
      if (lab.levelName !== seenLevel) {
        seenLevel = lab.levelName;
        angles = sunAngles(lab.sun);
        show();
        showLight();
        showVol();
        wxPanel.show();
        airPanel.show();
      }
      // The eye's exposure now and where it is heading (post-fx.js reads it
      // back a few times a second while the tuner is up).
      const t = performance.now();
      if (t - eyesShownAt > 250) {
        eyesShownAt = t;
        const st = GFX.eyes.state;
        eyesV.textContent = GFX.eyes.on ? `x${st.exposure.toFixed(2)} -> x${st.target.toFixed(2)}` : '';
      }
      // The marker in the sky goes with the panel under the page's
      // cinematic view (H, map.html `setCinematic`).
      ring.visible = !document.body.classList.contains('bf-cinematic');
      camera.getWorldPosition(_p);
      ring.position.copy(_p).addScaledVector(lab.sun, 2000);
      ring.lookAt(_p);
      ring.updateMatrixWorld(true);
      skySwitch.tick(camera);
    },
  };
}
