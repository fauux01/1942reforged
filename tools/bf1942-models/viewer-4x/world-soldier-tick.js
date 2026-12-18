import { BREATH_HOOK } from './scope-breath.js';
import * as THREE from './vendor/three.module.js';
// One on-foot player's world tick: the look the tick's input turns, the
// soldier's own body step, and the fall and drowning damage his Armor takes.
// A plain function of the `World` (world.js), called from its tick.

import { fallDamageFor } from './fall-damage.js';
import { obstacleDamage, obstacleOrigin, OBSTACLE_DAMAGE } from './obstacle.js';
import { SOLDIER_PITCH_GAIN, soldierYawStep } from './mouse-input.js';
import { recoilStep } from './recoil.js';
import { consume } from './world-input.js';
import { PARA_FALLING } from './parachute.js';

/** Seconds a bot falls before he opens his chute: clear of the plane he
 *  left (`vehicle-entry.js` `BAIL_OUT_HULL_GRACE`), well before the ground
 *  from any height a plane bails him at (INVENTION). */
const BOT_CHUTE_AFTER = 1.2;
/** Local mod (airlift.js): the static line's pull, in seconds of the fall. */
const AIRLIFT_CHUTE_AFTER = 0.6;

const DEG_TO_RAD = Math.PI / 180;
// The tick's recoil share, reused (nothing allocates per tick).
const _recoil = { x: 0, y: 0 };
// The tick's yaw step, reused.
const _yaw = { twist: 0, view: 0 };

/**
 * Local mod: a man standing on a hull that moves goes with it (the owner:
 * "when carriers move ... the player isn't moving with the carrier, making
 * you fall off"). The deck under his feet (`settleFeet` records its owner,
 * `groundOwner`) is a static whose node the ship's drive moves; after each
 * tick his feet are kept in that node's own frame (`noteHullRide`), and
 * before the next his body is put back on the same spot of it, wherever the
 * ship has gone and however it has turned, and his heading turns with it.
 * Only while he stands on it: a man jumping or falling keeps his own flight.
 * The engine carries a soldier on a hull through its contact with the
 * hull's moving faces; this is the page's stand-in for that (no ledger row).
 */
const _ride = new THREE.Vector3();
const _rideInv = new THREE.Matrix4();
function hullYaw(e) { return Math.atan2(-e[8], -e[10]); }

function carryOnHull(world, soldier) {
  const ride = soldier._hullRide;
  if (!ride) return;
  soldier._hullRide = null;
  const node = ride.node;
  if (!node?.parent || !node.matrixWorld) return;
  node.updateWorldMatrix(true, false);
  _ride.set(ride.lx, ride.ly, ride.lz).applyMatrix4(node.matrixWorld);
  const p = soldier.body.position;
  const dx = _ride.x - p.x, dy = _ride.y - p.y, dz = _ride.z - p.z;
  // A jump in place is not a voyage: anything past a tick of a fast ship's
  // travel is a teleport (a respawn, a hull put back on its pad) and left alone.
  if (!(dx * dx + dy * dy + dz * dz < 25)) return;
  p.x += dx; p.y += dy; p.z += dz;
  // Her collision was published once a frame, and her captain may have moved her since: he stood on her deck a
  // tick behind where he was carried to (Midway's Fletcher). Again whenever she has moved since the last publish,
  // not once a tick: a man ticked before her captain would have published her old pose for everyone after.
  if (ride.owner >= 0 && world.deckMoved && !node.__deckPublished?.equals(node.matrixWorld)) {
    (node.__deckPublished ??= node.matrixWorld.clone()).copy(node.matrixWorld);
    world.deckMoved(ride.owner);
  }
  const turn = hullYaw(node.matrixWorld.elements) - ride.yaw;
  if (Number.isFinite(turn) && turn !== 0) {
    const t = Math.atan2(Math.sin(turn), Math.cos(turn));
    soldier.yaw += t;
    // This tick's share of the deck's turn, for the drawn view (soldier-view.js).
    soldier._deckTurn = (soldier._deckTurn ?? 0) + t;
  }
}

/**
 * Local mod: the second half of the ride, at the end of the world tick. The
 * deck can still move after his own tick (its captain ticking later, the
 * float and contact passes of the body world), and the first half only
 * caught what had moved before it: he lagged the drawn deck by a varying
 * share of a tick, which showed as a shudder. Carried the rest of the way
 * here, every tick ends with him where the deck put him.
 */
export function finishHullRides(world) {
  for (const player of world.players.values()) {
    const soldier = player.soldier;
    if (!soldier?._hullRide || player.occupancy) continue;
    carryOnHull(world, soldier);
    noteHullRide(world, soldier);
  }
}

function noteHullRide(world, soldier) {
  const body = soldier.body;
  const owner = body?.groundOwner ?? -1;
  if (!body?.grounded || !(owner >= 0)) { soldier._hullRide = null; return; }
  const node = world.collider?.statics?.ownerNodes?.[owner];
  if (!node?.matrixWorld) { soldier._hullRide = null; return; }
  node.updateWorldMatrix(true, false);
  _rideInv.copy(node.matrixWorld).invert();
  _ride.set(body.position.x, body.position.y, body.position.z).applyMatrix4(_rideInv);
  soldier._hullRide = { node, owner, lx: _ride.x, ly: _ride.y, lz: _ride.z, yaw: hullYaw(node.matrixWorld.elements) };
}

export function soldierTick(world, player, dt) {
  const soldier = player.soldier;
  if (!soldier) return;
  // Definitely one input this tick: the engine turns the view by the
  // per-tick axis of the entry the tick consumed (GUN-2b). The run is along
  // the facing from BEFORE that turn and the strafe along the turned one:
  // `handlePlayerInput` copies his forward row at its top (`0x08273d26`),
  // turns him (`0x082745e5`), and reads his right row after (`0x082748eb`).
  // On the lab server a soldier running or crawling while he turned moved
  // along the facing the previous ack carried, 0.5-0.9 mm an ack and 10-33
  // mm off along the turned one (lab/prone_slope_probe.mjs, PHY-38). So the
  // look lands after the step, and the step is told it (`turn`) for the
  // strafe row. `soldier.look` owns the +-38 clamp, applied per tick as the
  // engine applies it per PlayerInput. An idle tick carries a zeroed axis, so
  // a missed packet turns nobody.
  const entry = consume(player);
  // The recoil ride rides the same two axes (`recoil.js`, ledger FA-2..FA-5):
  // `handlePlayerInput` adds this tick's share of the last shot's kick and
  // return to c_PIMouseLookX/Y after the zoom factor and before the law, so
  // it takes the x3 yaw gain and the pitch clamp as the hand does, and a
  // player pulling against the climb pulls against the same number.
  recoilStep(soldier.recoil, soldier.stance, _recoil);
  const x = entry.lookX + _recoil.x;
  const y = entry.lookY + _recoil.y;
  // Moving is the engine's own test: c_PIThrottle or c_PIYaw non-zero after
  // the +-0.1 dead zone (handlePlayerInput reduces both to their sign).
  const inp = entry.input;
  const moving = !!inp && !inp.dead && (Math.abs(inp.forward ?? 0) > 0.1 || Math.abs(inp.strafe ?? 0) > 0.1);
  soldier.lookMoving = moving;
  // The yaw is the engine's own law, the torso twist and its fold included
  // (`soldierYawStep`): the view turns 3 x a tick whether the torso or the body
  // takes it, except on the tick the twist meets its clamp and on a move
  // pressed with the twist already there, where the old 3-or-6 rule and the
  // server parted by 3 to 4.5 degrees (lab/look_law_check.py, 2026-10-22).
  soldierYawStep(soldier.twist, x, moving, undefined, undefined, _yaw);
  soldier.twist = _yaw.twist;
  soldier.lookX = x;
  // The word's own axis, for the lower body's gait (PHY-35): the animation
  // machine's transitions read the PlayerInput, not the recoil's copy.
  soldier.lookInput = entry.lookX;
  // The engine's view yaw turns the other way from the page's.
  const yaw = -_yaw.view * DEG_TO_RAD;
  const pitch = -(y * SOLDIER_PITCH_GAIN) * DEG_TO_RAD;
  // A dead man's body is stepped until he is put back on a flag, and it knows
  // it is dead (`+0x245`): a bot's input never says so, his Armor does. The
  // blast that kills him throws him by the dead arm (`knockback.js`, KNOCK-1).
  let input = player.armor?.destroyed && !entry.input?.dead
    ? { ...entry.input, dead: true } : entry.input;
  // Local mod: a bot in free fall (bailed out of an aircraft) opens his chute
  // once he is clear of it, as the player does with key 9 (`parachute.js`).
  // The bots' AI has no word for it: retail's bots never left a flying plane.
  if (player.bot && !player.autoChute && soldier.chute?.state === PARA_FALLING
      && soldier.chute.fallTime >= BOT_CHUTE_AFTER && !input?.deploy) {
    input = { ...(input ?? {}), deploy: true };
  }
  // Local mod (airlift.js): a man out of an airlift plane's door opens on a
  // static line, a second out, and 9 is not his to press.
  if (player.autoChute && soldier.grounded && soldier.chute?.state !== PARA_FALLING && !soldier.chute?.open) {
    // Down: the static line was for that jump only.
    player.autoChute = false;
  }
  if (player.autoChute && soldier.chute?.state === PARA_FALLING) {
    const pull = soldier.chute.fallTime >= AIRLIFT_CHUTE_AFTER;
    if (!!input?.deploy !== pull) input = { ...(input ?? {}), deploy: pull };
  }
  // Local mod (airlift.js): a man in an airlift plane's cabin stands where
  // the plane carries him; he looks about, nothing else.
  if (player.ride && world.airlift?.hold(player)) {
    if (yaw || pitch) {
      soldier.look(yaw, pitch);
      player.lookApplied.yaw += yaw;
      player.lookApplied.pitch += pitch;
    }
    return;
  }
  soldier.collider = world.collider;
  // Local mod: a man standing on a ship's deck rides it (`carryOnHull`).
  soldier._deckTurn = 0;
  carryOnHull(world, soldier);
  // The run row is the facing before this look, the strafe row the turned
  // one (`walking-body.js`): the body reads `turn` for the second.
  soldier.step(dt, yaw ? { ...input, turn: yaw } : input);
  noteHullRide(world, soldier);
  if (yaw || pitch) {
    soldier.look(yaw, pitch);
    player.lookApplied.yaw += yaw;
    player.lookApplied.pitch += pitch;
  }
  // Local mod (scope-breath.js): a scoped sniper's breathing turns his look.
  if (!player.bot && BREATH_HOOK.look) {
    const br = BREATH_HOOK.look(player, soldier, dt);
    if (br && (br[0] || br[1])) soldier.look(br[0], br[1]);
  }
  // Fall damage -- HP-14, the whole formula in fall-damage.js -- applied
  // where the page applied it: the impact speed was sampled before the
  // ground clamp put the body back on the ground.
  // Local mod: a bot's landing is the referee's (`onBotLanding`, bot-referee.js).
  if (soldier.landing && player.armor && !world.onBotLanding?.(player, soldier)) {
    // `kitDamping`: the least `Damping` of the parts he wears
    // (`getDamageDampingFromActiveKitParts`): XPack2's rocket pack writes 0.0,
    // which leaves a fall the severity of its speed alone (HP-14).
    const hp = fallDamageFor(soldier.landing, world.damageTables, { kitDamping: soldier.kitDamping ?? 1 });
    if (hp > 0) player.armor.applyDamage(hp);
  }
  // Drowning, applied where `Armor::update` applies it and for the same
  // reason the fall damage is applied here: the `Armor` is the player's, not
  // the soldier's. `swim.js`'s `DrownTimer` is the engine's water-damage
  // timer (`Armor::update` `0x08172f40`), armed by `c_AsmIsSwimming` through
  // the soldier-specific clause in `setLastHitMaterialIndex` (`0x08173700`).
  // A frame runs whole ticks and the timer can fire on more than one of them,
  // so the soldier sums it and this drains the sum.
  if (player.armor) {
    const drowned = soldier.drainDrowning?.() ?? 0;
    if (drowned > 0) player.armor.applyDamage(drowned);
  }
  obstacleTick(world, player, dt);
}

/**
 * Barbed wire, `BFSoldier::handleCollision`'s Obstacle branch (lnxded
 * 0x0827dc81-0x0827dd40), for every wire the body passed through this tick:
 * the message to the wire (the scrape, reported for the page), and unless
 * the wire is still in the Armor's collision list, the list entry and
 * `giveDamage(soldier, damage, -1, ...)`. The slow half is the body's own
 * (`walking-body.js`). The list ages first, as `Armor::update` does every
 * tick whether anything touched or not, so a wire held against the body
 * bills its 5 HP once a second (`obstacle.js`).
 *
 * `giveDamage`'s attacker is -1, which `GameServer::giveDamage` 0x0814b2e0
 * replaces with the Armor's own last hitter (vt+0x78) and damage type
 * (vt+0x88): the wire itself is credited to nobody.
 */
function obstacleTick(world, player, dt) {
  const soldier = player.soldier;
  const armor = player.armor;
  armor?.colList?.update(dt);
  const touches = soldier?.drainObstacles?.();
  if (!touches?.length) return;
  for (const t of touches) {
    let lost = 0;
    if (armor && !armor.destroyed) {
      const damage = obstacleDamage(armor, t.id, OBSTACLE_DAMAGE);
      if (damage > 0) lost = armor.damage(damage);
    }
    if (world.report.obstacles.length >= 256) continue;
    world.report.obstacles.push({
      id: t.id, x: t.x, y: t.y, z: t.z, origin: obstacleOrigin(world.collider, t.id),
      playerId: player.id, lost, killed: lost > 0 && !!armor?.destroyed,
    });
  }
}
