// Local mod: scouts spotting the enemy (features/bot-fireteams).
//
// The owner: the radio chatter was the same few phrases for ever, so only the
// sniper talks on it, he has the radio on his back, and only with his binoculars
// up. What he says is what he sees: as in BF2 the men he names show on his
// side's minimap and carry a name tag for `SPOT.seconds`, and his side's bots
// near them are told. A bot sniper does this by himself (soldier-brain.js
// `glass`); the human by pulling the binoculars' trigger.

export const SPOT = {
  /** How long a spotted man stays marked (s). */
  seconds: 15,
  /** A bot sniper's sweep: range (m), half the cone (deg), most men a call. */
  range: 400, cone: 90, perCall: 4,
  /** The human's glass looks further along a narrower line. */
  humanRange: 900, humanCone: 16,
  /** The least time between two radio calls heard (s). */
  callGap: 6,
  /** A bot sniper's glass: first after, then every (s); up for; spots after. */
  first: [4, 14], every: [16, 34], again: [6, 12], up: 3.2, spotAt: 1.6,
  /** His side's bots this near a spotted man are told (m), this many of them. */
  tell: 120, tellMost: 6,
};

/** RADIO_MESSAGES: armour, a unit, an aeroplane, infantry spotted. */
const CALL = { armour: 15, unit: 17, plane: 20, infantry: 16 };
export const PLANE = /bf109|bf110|stuka|ju87|ju88|spitfire|hurricane|p51|mustang|il2|yak|zero|val|kate|b17|lancaster|mosquito|corsair|dauntless|avenger|heinkel/i;
export const ARMOUR = /panzer|tiger|t34|sherman|churchill|sturm|stug|hanomag|sdkfz|m10|wespe|priest|katyusha|kv|chi|ha-go|m3|bren/i;

/** Sight lines tried at a man: raise from the eye, raise at the target (m). */
const LOOKS = [[0, 0], [0.6, 0.3], [0, -0.6]];

export function createSpotting(page) {
  const marks = new Map();
  let lastCall = -Infinity, lastPull = -Infinity;
  const stats = { sweeps: 0, spotted: 0, calls: 0, told: 0 };
  const now = () => performance.now() / 1000;

  /** Where a player is: his hull when seated. */
  function placeOf(player) {
    // The human's hull is his occupancy's root; a bot's is his vehicle's node.
    const root = player.occupancy?.root ?? player.vehicle?.node ?? null;
    if (root?.matrixWorld) {
      const e = root.matrixWorld.elements;
      return { x: e[12], y: e[13] + 1, z: e[14], root };
    }
    const s = player.soldier;
    return s ? { x: s.x, y: s.y + 1.2, z: s.z, yaw: s.yaw, root: null } : null;
  }

  /** Local mod: the way a spotted unit is heading on the map: where it has
   *  actually moved, else where it (or its vehicle's nose) points. A man in a
   *  vehicle has no yaw of his own, so his arrow never turned (the owner). */
  const trail = new Map();
  function headingOf(id, at, player) {
    const root = at.root ?? player.occupancy?.root;
    const e = root?.matrixWorld?.elements;
    let yaw = e ? Math.atan2(-e[8], -e[10]) : (at.yaw ?? 0);
    const t = trail.get(id);
    if (!t) { trail.set(id, { x: at.x, z: at.z, yaw }); return yaw; }
    const dx = at.x - t.x, dz = at.z - t.z;
    if (dx * dx + dz * dz > 1) { t.x = at.x; t.z = at.z; t.yaw = Math.atan2(dx, dz); t.moved = true; }
    else if (!t.moved) t.yaw = yaw;
    return t.yaw;
  }

  /** The enemies of `team` in the cone along unit `fwd` from `eye`, nearest
   *  first, with a clear line to each. */
  function sweep(eye, fwd, team, cone, range) {
    const world = page.world?.();
    if (!world?.players) return [];
    stats.sweeps += 1;
    const cosCone = Math.cos(cone * Math.PI / 180);
    const found = [];
    for (const [id, player] of world.players) {
      if (player.team === team || player.armor?.destroyed) continue;
      const at = placeOf(player);
      if (!at) continue;
      const dx = at.x - eye[0], dy = at.y - eye[1], dz = at.z - eye[2];
      const d = Math.hypot(dx, dy, dz);
      if (d > range || d < 2) continue;
      if ((dx * fwd[0] + dy * fwd[1] + dz * fwd[2]) / d < cosCone) continue;
      // A man is seen if any of him is: his head or his middle, from a raised
      // or a low eye (a street corner hides his feet, not all of him).
      if (!LOOKS.some(([from, to]) => {
        const ey = eye[1] + from, ty = at.y + to, h = ty - ey, len = Math.hypot(dx, h, dz);
        const hit = world.collider?.cast?.(eye[0], ey, eye[2], dx / len, h / len, dz / len, len, -1);
        return !hit || hit.t >= len - 1.5;
      })) continue;
      found.push({ id, player, at, d });
    }
    return found.sort((a, b) => a.d - b.d);
  }

  function callFor(target) {
    const root = target.at.root;
    if (!root) return CALL.infantry;
    const name = root.userData?.control ?? root.name ?? '';
    return PLANE.test(name) ? CALL.plane : ARMOUR.test(name) ? CALL.armour : CALL.unit;
  }

  /** Mark `found` for `team`, tell his bots, and let `speaker` say so.
   *  `by` is the spotter's player id (the bonus's spot assist, match-bonus.js). */
  function mark(found, team, speaker, by = null) {
    if (!found.length) return 0;
    const until = now() + SPOT.seconds;
    for (const t of found) {
      marks.set(t.id, { until, team, by });
      stats.spotted += 1;
      let told = 0;
      for (const bot of page.bots?.() ?? []) {
        if (told >= SPOT.tellMost) break;
        if (bot.team !== team || bot.vehicle || !bot.position) continue;
        if (Math.hypot(bot.position[0] - t.at.x, bot.position[2] - t.at.z) > SPOT.tell) continue;
        bot.onShotFired?.(t.id, t.player.team, [t.at.x, t.at.y, t.at.z], page.clock?.() ?? 0, SPOT.tell * 2);
        told += 1;
        stats.told += 1;
      }
    }
    // The other side's call is theirs: nothing of it reaches this player.
    if (speaker && team === page.localTeam?.() && now() - lastCall >= SPOT.callGap) {
      lastCall = now();
      stats.calls += 1;
      page.radio?.(callFor(found[0]), speaker);
    }
    return found.length;
  }

  return {
    /** A bot sniper's binoculars have been on the field long enough. */
    botLooks(bot) {
      const p = bot.position;
      if (!p) return 0;
      const eye = [p[0], p[1] + 1.4, p[2]];
      const fwd = [Math.sin(bot.yaw ?? 0), 0, Math.cos(bot.yaw ?? 0)];
      const found = sweep(eye, fwd, bot.team, SPOT.cone, SPOT.range).slice(0, SPOT.perCall);
      return mark(found, bot.team, { name: bot.name, team: bot.team, position: { x: p[0], y: p[1], z: p[2] }, local: false }, bot.playerId ?? null);
    },
    /** The human pulled his binoculars' trigger: who is along that line? */
    humanLooks(eye, fwd, team, speaker, by = null) {
      if (now() - lastPull < 0.8) return 0;
      lastPull = now();
      return mark(sweep(eye, fwd, team, SPOT.humanCone, SPOT.humanRange).slice(0, SPOT.perCall), team, speaker, by);
    },
    /** Who marked `id`, while the mark lasts, whichever side (match-bonus.js). */
    spotterOf(id) {
      const m = marks.get(id);
      return m && m.until > now() ? (m.by ?? null) : null;
    },
    /** Is `id` marked for the local player's side? */
    isSpotted(id) {
      const m = marks.get(id);
      if (!m) return false;
      if (m.until <= now()) { marks.delete(id); return false; }
      return m.team === page.localTeam?.();
    },
    /** The marked men for the minimap: `{ x, z, yaw, team, root }`, `root`
     *  the hull he is in (null on foot), so the map can draw the hull's own
     *  icon for him. */
    units() {
      const out = [];
      const world = page.world?.();
      if (!world?.players || !marks.size) return out;
      for (const id of [...marks.keys()]) {
        if (!this.isSpotted(id)) continue;
        const player = world.players.get(id);
        if (!player || player.armor?.destroyed) { marks.delete(id); continue; }
        const at = placeOf(player);
        if (at) out.push({ x: at.x, z: at.z, yaw: headingOf(id, at, player), team: player.team, root: at.root ?? null });
      }
      return out;
    },
    clear() { marks.clear(); },
    get stats() { return { ...stats, marked: marks.size }; },
  };
}
