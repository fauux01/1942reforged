// Local mod (2026-11-21): the jeeps' horn.
//
// Retail has two: Battle of Britain's own Willys carries `WillyHorn`
// (`bf1942/levels/Battle_of_Britain/Objects/Willy/Weapons.con`), and the
// BlackMedal staff car `BlackMedalHorn` (`Objects/Vehicles/Land/BlackMedal/
// Weapons.con`). Each is a FireArms with no projectile, no `setInput` (so the
// default trigger, `c_PIFire`: the left mouse button), `fireOnce 1` and
// `roundOfFire 1`: one honk a press, at most one a second, its patch the
// `.ssc`'s one sample (`willy_horn.wav`, `BlackMedal_Horn`: `minDistance 30`,
// heard to 50 m and fading past). The exporter keeps no FireArms that fires
// nothing, so neither reached the page. The owner asked for a horn on every
// jeep: the Willys takes its own sample, BlackMedal its own, and the
// Kubelwagen and Schwimmwagen, which retail gives none, BlackMedal's.
//
// Only the driver honks (the hull's root seat), and only the local player:
// bots do not, and in a LAN room the others do not hear it yet.
// `?horn=0` turns it off.

export const VEHICLE_HORN = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('horn') !== '0',
  cars: [
    { hulls: /^willy/i, sound: 'willy_horn' },
    { hulls: /^blackmedal/i, sound: 'BlackMedal_Horn' },
    { hulls: /^(kubelwagen|schwimmwagen)/i, sound: 'BlackMedal_Horn' },
  ],
  /** `roundOfFire 1`: a press at most once a second (s). */
  gap: 1,
};

/**
 * `page`: `occupancy()` (the local player's seat, or null), `fire()` (the
 * input word's fire this frame), `honk(sound, position)` (page-audio.js
 * `playWorldHorn`).
 */
export function createVehicleHorn(page) {
  let held = false;
  let last = -Infinity;
  const stats = { honks: 0, last: null };
  return {
    /** Once a frame, after the input is sampled. */
    tick(fireOverride = null) {
      const fire = fireOverride ?? !!page.fire?.();
      const was = held;
      held = fire;
      if (!VEHICLE_HORN.on || !fire || was) return;
      const seat = page.occupancy?.() ?? null;
      const root = seat?.root ?? null;
      if (!root || !(seat.isActiveRoot?.() ?? seat.seatId == null)) return;
      const car = VEHICLE_HORN.cars.find(c => c.hulls.test(root.name ?? ''));
      if (!car) return;
      const now = performance.now() / 1000;
      if (now - last < VEHICLE_HORN.gap) return;
      last = now;
      stats.honks++;
      stats.last = car.sound;
      page.honk?.(car.sound, root.getWorldPosition(root.position.clone()));
    },
    stats: () => ({ ...stats }),
  };
}
