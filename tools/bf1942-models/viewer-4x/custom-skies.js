// Local mod (the whole module, INVENTION): photographed skies, drawn as a
// level's background cube in place of its sky mesh (level-sky.js), as a
// level's own (`LEVEL_SKIES`) or picked in the sun tuner's SKY list
// (sky-switch.js). The owner, 2026-11-17: "can you add this to el alamein,
// but also put it as a general choice in the suntuner?"
//
// Each sky is six faces in `maps/_shared/skies/<dir>/`, in three's cube
// order (`px nx py ny pz nz`). Three flips a cube's x, so the face seen at
// world +x is `nx` (as Berlin's, features/modern-movement). The side order
// is by matching edges, not the files' names: Kloofendal's faces join
// front, `02_left`, back, `04_right` going right, so with its front at world
// -z, `nx` (+x) = `02_left`, `px` (-x) = `04_right`, `pz` = back, `nz` =
// front, and `py` and `ny` are its up and down turned 180 degrees.
//
// `sun` is where the photo's sun is, as the sun tuner gives angles (azimuth
// from +z toward +x, elevation; gfx-lab.js `sunAngles`), measured off the
// faces' brightest pixels. The tuner's "Use this sky's light" puts the light
// there.

import { VANILLA } from './mods.js';

export const CUSTOM_SKIES = {
  kloofendal_48d_partly_cloudy: {
    label: 'Kloofendal, partly cloudy',
    // Poly Haven's `kloofendal_48d_partly_cloudy_puresky` (CC0), the owner's
    // six 2048 px faces of it (2026-11-17).
    dir: 'kloofendal_48d_partly_cloudy',
    sun: { az: 240, el: 69.5 },
  },
  sunflowers_puresky: {
    label: 'Sunflowers, pure sky',
    // Poly Haven's `sunflowers_puresky` (CC0), the owner's six 2048 px faces
    // of it (2026-11-23), laid out as Kloofendal's (the same export: `02_left`
    // nx, `04_right` px, `03_back` pz, `05_front` nz, up and down turned 180).
    // The sun as the faces draw it: the densest saturated patch, on the up
    // face's edge.
    dir: 'sunflowers_puresky',
    sun: { az: 233.6, el: 42.5 },
  },
  // The owner's batch of 2026-11-23 (Poly Haven `*_puresky`, CC0, six
  // 2048 px faces each from `~/Downloads/skybox/*_puresky_16k.zip`), laid out
  // as Kloofendal's; each `sun` measured as Sunflowers' (the densest saturated
  // patch, else the brightest).
  // the same sky as the first, graded differently (the owner's second export of it)
  kloofendal_48d_partly_cloudy_b: { label: 'Kloofendal, partly cloudy (regraded)', dir: 'kloofendal_48d_partly_cloudy_b', sun: { az: 235.7, el: 46.5 } },
  kloofendal_43d_clear: { label: 'Kloofendal, clear', dir: 'kloofendal_43d_clear', sun: { az: 233.7, el: 42.8 } },
  farm_field: { label: 'Farm field', dir: 'farm_field', sun: { az: 231.0, el: 50.7 } },
  industrial_sunset_02: { label: 'Industrial sunset', dir: 'industrial_sunset_02', sun: { az: 229.7, el: 20.1 } },
  evening_road_01: { label: 'Evening road', dir: 'evening_road_01', sun: { az: 225.8, el: 18.0 } },
  kloppenheim_03: { label: 'Kloppenheim 03', dir: 'kloppenheim_03', sun: { az: 245.8, el: 39.1 } },
  kloppenheim_07: { label: 'Kloppenheim 07', dir: 'kloppenheim_07', sun: { az: 244.0, el: 27.3 } },
  mud_road: { label: 'Mud road', dir: 'mud_road', sun: { az: 87.4, el: 66.7 } },
  rocky_ridge: { label: 'Rocky ridge', dir: 'rocky_ridge', sun: { az: 220.2, el: 5.6 } },
  table_mountain_1: { label: 'Table Mountain 1', dir: 'table_mountain_1', sun: { az: 220.4, el: 13.2 } },
  table_mountain_2: { label: 'Table Mountain 2', dir: 'table_mountain_2', sun: { az: 220.3, el: 8.0 } },
  wasteland_clouds: { label: 'Wasteland clouds', dir: 'wasteland_clouds', sun: { az: 234.0, el: 8.3 } },
  // The owner's batch of 2026-12-05 (Poly Haven `*_puresky_16k.zip`, CC0, six
  // 2048 px faces each), laid out as Kloofendal's. These exports are bright:
  // much of each clips to white, so each `sun` is the centre of the densest
  // bright patch above the horizon (faces blurred 12 px), a rough angle where
  // the clipping is wide. The batch's Kloppenheim 07 is pixel-identical to the
  // one above and is not added twice; its Farm field differs by 30-50 of 255
  // a pixel, so it is a second entry.
  farm_field_b: { label: 'Farm field (regraded)', dir: 'farm_field_b', sun: { az: 271.6, el: 56.1 } },
  aristea_wreck: { label: 'Aristea wreck', dir: 'aristea_wreck', sun: { az: 173.6, el: 46.5 } },
  kloofendal_overcast: { label: 'Kloofendal, overcast', dir: 'kloofendal_overcast', sun: { az: 167.5, el: 50.1 } },
  overcast_soil: { label: 'Overcast soil', dir: 'overcast_soil', sun: { az: 171.3, el: 67.3 } },
  qwantani_night: { label: 'Qwantani, night', dir: 'qwantani_night', sun: { az: 217.0, el: 30.7 } },
  scythian_tombs: { label: 'Scythian tombs', dir: 'scythian_tombs', sun: { az: 212.0, el: 45.3 } },
  snow_field: { label: 'Snow field', dir: 'snow_field', sun: { az: 219.7, el: 46.0 } },
};

/** A sky's sun once the sky is turned `yaw` degrees (level-sky.js
 *  `setSkyYaw`, three's `scene.backgroundRotation.y`): for a cube texture the
 *  photo's sun moves by the same angle in the tuner's azimuth (from +z toward
 *  +x), its elevation unchanged. */
export function turnedSun(sun, yaw = 0) {
  if (!sun) return null;
  return { az: (((sun.az + yaw) % 360) + 360) % 360, el: sun.el };
}

/** The levels whose own sky is one of these, by level directory. */
export const LEVEL_SKIES = {
  el_alamein: 'kloofendal_48d_partly_cloudy',
};

const FACES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];

/** A sky's six face URLs, in three's `CubeTextureLoader` order. */
export function customSkyFaces(id) {
  const sky = CUSTOM_SKIES[id];
  if (!sky) return null;
  return FACES.map(f => `${VANILLA.paths.maps}/_shared/skies/${sky.dir}/${f}.jpg`);
}

/** The custom sky a level draws as its own, by its directory or name. */
export function levelCustomSky(level) {
  const id = LEVEL_SKIES[String(level ?? '').toLowerCase()];
  return id && CUSTOM_SKIES[id] ? id : null;
}
