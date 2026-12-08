// Local mod: the numbers a bail-out from a vehicle shares, the player's
// (vehicle-entry.js `stepOut`) and a bot's (bot-referee.js `leaveVehicle`).

/** Metres above the ground past which stepping out is a bail-out, not a
 *  step down. The engine has no such number -- it simply never teleports --
 *  and this exists only because `spawn()`'s floor probe is the viewer's
 *  normal exit. Half a metre under the free-fall state's own 10 m gate, so a
 *  door on a hangar roof is still a step and not a drop. */
export const BAIL_OUT_HEIGHT = 9.5;

/** Seconds a man who bails out of an aircraft passes through its airframe
 *  (`SoldierBody.ignoreHull`). A viewer number. It was 1.5 s, which a
 *  pilotless plane that slows and sinks with him outlasts: a C-47's exit
 *  stands him 3 m off the fuselage, inside its 29 m wing, and when the grace
 *  ran out the wing came down on him and the landing on it killed him (the
 *  owner). 5 s puts even a plane falling beside him past. */
export const BAIL_OUT_HULL_GRACE = 5;
