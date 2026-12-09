// Local mod (features/m2-flamethrower): the M2 lights before it pours.
//
// The real gun opens its fuel valve against a burning ignition cartridge at
// the nozzle: a pull first shows sparks, a small flame and a hiss, then the
// gel rod. So a pull holds its first round `delay` s (gun-cycle.js
// `advanceGroups` asks `flameTrigger` each tick the trigger is held), and the
// page is told each step through `guns.onIgnite(group, what)`:
//   'ignite'  the trigger went down: sparks, pilot flame, gas hiss
//   'lit'     the delay is over; the stream's first round leaves this tick
//   'stop'    the stream ended (released, or the tank ran dry)
//   'fizzle'  released before it lit
// A round fired by `guns.fireShot` alone (a bot, bot-rounds.js) skips this.

export const FLAME_IGNITE = {
  /** s from the trigger to the first gel round. */
  delay: 0.45,
  /** The first round's kick, times the gun's own recoil (hand-fire.js). */
  kick: 4,
};

/** True while the trigger is held and the stream not yet lit: no round. */
export function flameTrigger(guns, group, dt, loaded) {
  if (!group.flame) {
    if (!loaded) return true;
    group.flame = 'ignite';
    group.igniteLeft = FLAME_IGNITE.delay;
    guns.onIgnite(group, 'ignite');
  }
  if (group.flame === 'ignite') {
    group.igniteLeft -= dt;
    if (group.igniteLeft > 0) return true;
    group.flame = 'lit';
    group.flameKick = true;
    guns.onIgnite(group, 'lit');
  }
  if (group.flame === 'lit' && !loaded) {
    group.flame = 'out';
    guns.onIgnite(group, 'stop');
  }
  return group.flame === 'out';
}

/** The trigger is up: end whatever the pull had started. */
export function flameRelease(guns, group) {
  if (!group.flame) return;
  if (group.flame !== 'out') guns.onIgnite(group, group.flame === 'lit' ? 'stop' : 'fizzle');
  group.flame = null;
  group.flameKick = false;
}
