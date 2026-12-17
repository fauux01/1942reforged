// The modern in-game HUD's feed (ui/hud-modern.js draws it): what it shows,
// read from the game each frame, and the retail parts it stands in for put
// away while it is up. The new UI's default (`?classicui=1` keeps the retail
// HUD whole; `?modernhud=0` keeps it with the rest of the new UI).
//
// What it reads, all of it the game's own:
//   - the message log (comms.js `logRows`, the retail rules for how many
//     lines and how long), each line's parts (chat-log.js);
//   - the retail HUD's variables (hud.js `vars`): the tickets, the soldier's
//     hit points and health art (his class), the rounds, the spare
//     magazines, the magazine bar's own art, the kit's icons and its pick;
//   - the run's stamina (stamina.js);
//   - the flags and the capture law's state on them (capture-rings.js
//     `captureProgress`), for the banner while he stands in one;
//   - the retail minimap's own rect, for the panel and the tickets over it.
// It puts away the retail soldier panel, ammo, weapon bar and ticket plate
// (hud.js `hiddenGroups`), the message log and the centre kill message
// (comms.js `modern`, `centreKill`); the crosshair, the hit wash, the
// vehicle panels and an open radio menu stay the retail HUD's.

import { createModernHud } from './ui/hud-modern.js';
import { CLASS_NAMES, nationInfo } from './ui/map-copy.js';
import { captureProgress } from './capture-rings.js';
import { captureRadius } from './control-point-law.js';
import { STAMINA } from './stamina.js';

const params = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); } })();

export const MODERN_HUD = {
  /** Off with `?modernhud=0` (or with the classic UI). */
  on: params.get('modernhud') !== '0',
  /** The retail HUD's groups it draws in their place. */
  replaces: ['soldierIcon', 'soldierAmmo', 'weaponBar', 'tickets',
    // The vehicle panel (2026-11-17, Figma "Vehicle HUD"): its picture and
    // seat dots, health and the two seat weapons.
    'vehicleIcon', 'vehicleHealth', 'vehicleSeats', 'primaryAmmo', 'secondaryAmmo'],
  /** Seconds the kit stays up after a switch. */
  kitHold: 2,
  /** The stage's margin (px) the minimap's panel keeps from the top and the right. */
  margin: 40,
};

// The retail log's sections (chat-log.js): 0 chat and radio, 1 information, 2 kills.
const SECTION_CHAT = 0, SECTION_INFO = 1, SECTION_KILL = 2;

/** `Ammo/Icon_demokit.tga` -> sprite keys, most specific first (hud.js
 *  `spriteKeyCandidates`, restated: that file stays free-standing). */
function spriteKeys(path) {
  if (typeof path !== 'string' || !path) return [];
  const parts = path.replace(/\\/g, '/').toLowerCase().split('/').filter(Boolean);
  const base = parts[parts.length - 1] ?? '';
  const dot = base.lastIndexOf('.');
  const name = dot > 0 ? base.slice(0, dot) : base;
  return parts.length < 2 ? [name] : [`${parts[parts.length - 2]}_${name}`, name];
}

/** The class from the health bar's art (`Healthbar_full_<kit>_64x64.tga`). */
function classOf(art) {
  const m = /healthbar_full_([a-z]+)_/i.exec(String(art ?? ''));
  return m ? m[1].toLowerCase() : null;
}
/** A seat weapon's name by its original HUD icon (`Ammo/*AmmoIcon`): the
 *  game names none, and the icon is the one thing every seat weapon has. */
const WEAPON_BY_ICON = [
  [/bullet/, 'Machine gun'], [/bomb/, 'Bombs'], [/cannon/, 'Main gun'], [/rocket/, 'Rockets'],
  [/torpedo/, 'Torpedo'], [/depthcharge/, 'Depth charges'], [/artillery|shell/, 'Artillery'],
];
const weaponName = icon => WEAPON_BY_ICON.find(([re]) => re.test(String(icon ?? '').toLowerCase()))?.[1] ?? 'Weapon';

const CLASS_LABEL = { assault: CLASS_NAMES.assault, at: CLASS_NAMES.antitank, engineer: CLASS_NAMES.engineer,
  medic: CLASS_NAMES.medic, scout: CLASS_NAMES.scout };

/**
 * `page`: `comms()`, `gameHud()` (`vars`, `hiddenGroups`, `requestRepaint`),
 * `sprite(key)`, `teamNation(team)`, `localTeam()`, `alive()`, `dead()`,
 * `onFoot()`, `seated()`, `deployActive()`, `soldier()` (his position),
 * `stamina()`, `flags()`, `controlPoints()` (the level's, as the map draws them), `minimap()` (the retail minimap's canvas),
 * `mapSurfaces()` (its `modernChrome` switch), `occupancy()` (his seat),
 * `vehicleHud()` (vehicle-hud.js: `seats()`, `heatSlot`),
 * `hudCanvas` (the layer goes just under it).
 */
export function createModernHudFeed(page) {
  if (!MODERN_HUD.on || typeof document === 'undefined') return { frame() {}, get state() { return null; } };
  const view = createModernHud();
  const hud = page.hudCanvas;
  if (hud?.parentNode) hud.parentNode.insertBefore(view.el, hud); else document.body.append(view.el);
  let up = false, kitShownUntil = 0, lastActive = null, lastModel = null;
  let pushTop = 0, pushRight = 0;
  // Local mod (features/performance-60fps): the minimap's box, read at most
  // every `MM_RECT_MS` or on a change of window or canvas size. Read every
  // frame, after the HUD had written its text, it made the browser lay the
  // page out again each frame (about 4 % of a 64-bot frame).
  const MM_RECT_MS = 250;
  let mmRect = null, mmAt = 0, mmKey = '';
  const root = document.documentElement;
  const sprite = path => {
    for (const key of spriteKeys(path)) {
      const img = page.sprite?.(key);
      if (img?.src) return img.src;
    }
    return null;
  };

  // The retail parts this HUD stands in for, put away or given back. Apart
  // from the view (`setUp`): in a battle they stay away from the moment the
  // class screen first opens, so closing it never shows the retail soldier
  // panel, ammo, ticket plate, minimap bezel and message log for the frames
  // before the soldier exists and the view comes up (the owner, 2026-11-18:
  // "the old in-game HUD is visible before it goes to the new layout").
  let retailAway = false;
  function putRetailAway(on) {
    if (on === retailAway) return;
    retailAway = on;
    const g = page.gameHud?.();
    if (g) { g.hiddenGroups = on ? new Set(MODERN_HUD.replaces) : null; g.requestRepaint?.(); }
    // The retail minimap's bezel and flag strip go; the panel and the bars
    // under it stand in for them.
    const ms = page.mapSurfaces?.();
    if (ms) ms.modernChrome = on;
    const c = page.comms?.();
    if (c) c.retailAway = on;
  }
  function setUp(on) {
    if (on === up) return;
    up = on;
    // The message log is the view's while it is up; on the class screen the
    // retail log stays, as the game shows chat on its spawn screen.
    const c = page.comms?.();
    if (c) c.modern = on;
    root.classList.toggle('hm-on', on);
    if (!on) { view.hide(); root.style.removeProperty('--hm-mm-push'); root.style.removeProperty('--hm-mm-push-r'); pushTop = pushRight = 0; }
  }
  /** Whether this page has had a class screen up: a battle, where the HUD
   *  holds from the class screen on. The viewer with no game never does. */
  let sawDeploy = false;

  function feedRows(comms) {
    const rows = page.hardcore ? [] : comms?.logRows?.() ?? [];
    const feed = [], chat = [];
    for (const r of rows) {
      const p = r.parts;
      if (r.section === SECTION_KILL) {
        feed.push(p?.kind === 'kill' ? p : { kind: 'plain', text: r.text, local: !!p?.local });
      } else if (r.section === SECTION_CHAT || r.section === SECTION_INFO) {
        chat.push(p?.kind === 'chat' ? { ...p, team: r.team } : { kind: 'info', text: r.text, team: r.team });
      }
    }
    return { feed, chat };
  }

  function capture() {
    // Local mod: where the capture law counts him, his seat when seated
    // (capture.js `capturePosition`), else his soldier.
    const s = page.capturePosition?.() ?? page.soldier?.();
    if (!s || !page.alive?.()) return null;
    const mine = page.localTeam?.() ?? 0;
    for (const f of page.flags?.() ?? []) {
      if (!f || f.uncapturable || !Array.isArray(f.position)) continue;
      const dx = f.position[0] - s.x, dy = f.position[1] - s.y, dz = f.position[2] - s.z;
      if (Math.hypot(dx, dy, dz) > captureRadius(f)) continue;
      const p = captureProgress(f);
      if (!p) continue;
      const name = page.comms?.()?.pointLabel?.(f) || String(f.name ?? '').replace(/_/g, ' ');
      if (p.kind === 'getting') {
        return { verb: p.team === mine ? 'Capturing' : 'Losing', name, fraction: p.fraction, mine: p.team === mine };
      }
      // `losing`: the holder's share draining; the bar is the taker's way.
      const ours = p.team === mine;
      return { verb: ours ? 'Losing' : 'Neutralizing', name, fraction: 1 - p.fraction, mine: !ours };
    }
    return null;
  }

  function minimapPanel(v) {
    const canvas = page.minimap?.();
    const box = canvas?.parentElement;
    if (!canvas || !box || box.hidden) return null;
    const now = performance.now();
    const key = `${innerWidth}x${innerHeight}|${canvas.width}x${canvas.height}`;
    if (!mmRect || now - mmAt > MM_RECT_MS || key !== mmKey) { mmRect = canvas.getBoundingClientRect(); mmAt = now; mmKey = key; }
    const r = mmRect;
    // The open (M) map is not the minimap: no panel round it.
    if (!(r.width > 0) || r.width > innerWidth * 0.4) return null;
    // On the stage's 40 px margins: the panel's top 40 from the top, the
    // ticket header and its padding above the map, 40 from the right.
    const s = view.scale;
    const wantTop = (MODERN_HUD.margin + 9 + 40) * s;
    const wantRight = (MODERN_HUD.margin + 9) * s;
    const natTop = r.top - pushTop, natRight = innerWidth - r.right - pushRight;
    const nextTop = Math.max(0, Math.round(wantTop - natTop)), nextRight = Math.max(0, Math.round(wantRight - natRight));
    if (nextTop !== pushTop) { pushTop = nextTop; mmRect = null; root.style.setProperty('--hm-mm-push', `${pushTop}px`); }
    if (nextRight !== pushRight) { pushRight = nextRight; mmRect = null; root.style.setProperty('--hm-mm-push-r', `${pushRight}px`); }
    const mine = page.localTeam?.() === 2 ? 2 : 1;
    const side = team => ({
      team,
      flag: nationInfo(page.teamNation?.(team), team).flag,
      tickets: v[team === 1 ? 'AxisTicket' : 'AlliedTicket'] ?? '',
      bleeding: !!v[team === 1 ? 'Ticket/ShowAxisTicketBlink' : 'Ticket/ShowAlliedTicketBlink'],
    });
    return { rect: { x: r.left, y: r.top, w: r.width, h: r.height }, left: side(mine), right: side(mine === 1 ? 2 : 1),
      bars: flagBars() };
  }

  /** One bar per control point, in the level's order, the width of the
   *  panel between them (the owner's Figma sketch): its holder's colour, or
   *  grey; a flag changing hands part grey, the colour of whoever has it or
   *  is taking it as far as the capture law has gone (capture-rings.js
   *  `captureProgress`): a holder losing it drains, a taker getting it fills.
   *
   *  Local mod: the points are the ones the map draws and the retail cpbar
   *  strip counts (`extras.controlPoints`, map-surfaces.js), not the deploy
   *  list's flags. That list also holds spawn rows that are no control point:
   *  a side's spawn group no point claims (El Alamein's two airfields, which
   *  Conquest authors and the CoOp layer borrows) and a fleet's decks. El
   *  Alamein showed seven bars over a map of five flags (the owner,
   *  2026-11-18: "please fix this across the whole game"). */
  function flagBars() {
    const bars = [];
    const flags = page.flags?.() ?? [];
    const byPoint = new Map();
    for (const f of flags) if (f?.controlPointName) byPoint.set(f.controlPointName, f);
    const points = page.controlPoints?.();
    // No list from the page (a harness): the flags that stand for a point.
    const rows = Array.isArray(points)
      ? points.map(cp => ({ cp, f: byPoint.get(cp?.name) ?? null }))
      : flags.filter(f => f && !f.standalone && !f.vehicle && Array.isArray(f.position)).map(f => ({ cp: null, f }));
    for (const { cp, f } of rows) {
      if (!f) {
        const team = cp?.team === 1 || cp?.team === 2 ? cp.team : 0;
        bars.push({ team, fill: team ? 1 : 0, moving: false });
        continue;
      }
      const owner = f.team ?? 0;
      const p = captureProgress(f);
      if (p?.kind === 'getting') bars.push({ team: p.team, fill: p.fraction, moving: true });
      else if (p?.kind === 'losing' && p.fraction > 0) bars.push({ team: owner, fill: 1 - p.fraction, moving: true });
      else bars.push({ team: owner, fill: owner ? 1 : 0, moving: false });
    }
    return bars;
  }

  /** The vehicle he sits in, for the modern card and weapon cards, from the
   *  retail panel's own variables (`vehicle-hud.js`) and its seat map. */
  function vehicleModel(v) {
    if (!page.seated?.() || !v['Vehicle/ShowVehicleIcon']) return null;
    const occ = page.occupancy?.();
    const vh = page.vehicleHud?.();
    const template = String(occ?.root?.userData?.control ?? occ?.root?.name ?? '');
    const names = page.comms?.()?.lexicon?.()?.names;
    // The lexicon's name where it has one (the kill feed's), else the
    // template's own, spaced: `BF109` -> `BF 109`, `PanzerIV` -> `Panzer IV`.
    const spaced = template.replace(/_\d+$/, '').replace(/_/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2');
    const listed = names?.[template] ?? names?.[template.replace(/_\d+$/, '')];
    const name = listed && listed !== template && listed !== template.replace(/_\d+$/, '') ? listed : spaced;
    const kind = occ?.rootKind;
    const seatLabel = s => (s.index === 0 ? (kind === 'air' ? 'Pilot' : kind === 'ship' ? 'Captain' : 'Driver')
      : s.guns ? 'Gunner' : 'Passenger');
    const seats = vh?.seats?.() ?? [];
    const mine = seats.find(x => x.mine);
    const hp = Number(v['Vehicle/VehicleHitPoints']), max = Number(v['Vehicle/VehicleMaxHitPoints']);
    const weapons = [];
    const count = Number(v['Ammo/NumberOfWeaponIcons']) || 0;
    [['Primary', 'LMB', 'Ammo/ReloadTime'], ['Secondary', 'RMB', 'Ammo/ReloadTimeSecondary']].forEach(([P, key, readyVar], slot) => {
      const iconPath = v[`Ammo/${P}AmmoIcon`];
      if (!iconPath || slot >= Math.max(count, 1)) return;
      const ammo = v[`Ammo/${P}Ammo`];
      const maxAmmo = Number(v[`Ammo/Max${P}Ammo`]) || 0;
      const ready = v[readyVar];
      const heat = vh?.heatSlot === slot ? Number(v['Overheat/OverHeat']) : null;
      let mode = 'ammo', meter = ammo != null && maxAmmo > 0 ? Math.max(0, Math.min(1, ammo / maxAmmo)) : 1, state = 'Ready';
      if (heat != null && heat > 0.02) {
        mode = heat >= 0.85 ? 'hot' : 'heat'; meter = Math.min(1, heat); state = heat >= 0.85 ? 'Overheat' : 'Heat';
      } else if (ready != null && ready < 0.999 && (vh?.reloading?.[slot] ?? true)) {
        mode = 'reload'; meter = Math.max(0, ready); state = 'Reloading';
      } else if (ammo != null) {
        state = 'Ammo';
      }
      weapons.push({ slot, key, icon: sprite(iconPath), name: weaponName(iconPath), count: ammo ?? null, meter, mode, state });
    });
    const turret = v['Vehicle/ShowTurretIcon'] && Number.isFinite(Number(v['IconLookRotation'])) ? {
      angle: Number(v['IconLookRotation']),
      plate: page.sprite?.('icon_tank_turn_back_64x64')?.src ?? null,
      hull: page.sprite?.('icon_tank_turn_body_32x32')?.src ?? null,
      pipe: page.sprite?.('icon_tank_turn_pipe_16x32')?.src ?? null,
    } : null;
    return {
      name, seat: mine ? seatLabel(mine) : '',
      icon: sprite(v['Vehicle/VehicleIcon']),
      health: max > 0 && Number.isFinite(hp) ? Math.max(0, Math.min(1, hp / max)) : 1,
      crew: seats.map(x => ({ seat: seatLabel(x), name: x.name, mine: x.mine })),
      turret, weapons,
      // Local mod (features/loading-tips-audit): a submarine's depth meter and
      // air, from retail's own variables (vehicle-hud.js).
      sub: v['Submarine/ShowDepthHud'] ? {
        depth: Number(v['Submarine/Depth']) || 0,
        max: Number(v['Submarine/MaxDepth']) || 1,
        air: Number(v['Submarine/PeriscopeDepth']) || 0,
        sea: v['Submarine/WaterDepth'] == null ? null : Number(v['Submarine/WaterDepth']),
        oxygen: Math.max(0, Math.min(1, Number(v['Submarine/Oxygen']) || 0)),
      } : null,
    };
  }

  return {
    frame() {
      const deploying = !!page.deployActive?.();
      if (deploying) sawDeploy = true;
      // Up while he plays, and in a battle as soon as the class screen closes,
      // whether or not his soldier exists yet; the retail parts stay away
      // the whole battle, the class screen included.
      const active = !deploying && !!(page.alive?.() || page.dead?.() || page.seated?.() || sawDeploy);
      // The class screen too (the owner, 2026-12): the new message log runs
      // behind it, the retail one never shows.
      const feedOnly = deploying && !!page.comms?.();
      putRetailAway(active || sawDeploy || feedOnly);
      setUp(active || feedOnly);
      if (feedOnly || (page.hardcore && active)) {
        const { feed, chat } = feedRows(page.comms());
        lastModel = { logKey: `${page.comms().version?.() ?? 0}`, feed, chat, say: null, killed: null, capture: null, map: null, status: null, ammo: null, kit: null, vehicle: null };
        view.update(lastModel);
        return;
      }
      if (!active) return;
      const v = page.gameHud?.()?.vars ?? {};
      const comms = page.comms?.();
      const { feed, chat } = feedRows(comms);
      const alive = !!page.alive?.(), onFoot = alive && !!page.onFoot?.();
      // Class, health, stamina: alive, on foot or seated.
      let status = null;
      if (alive) {
        const kit = classOf(v['Soldier/SoldierHealthBarFullIcon']);
        const max = Number(v['Soldier/SoldierMaxHitPoints']) || 0;
        const hp = Number(v['Soldier/SoldierHitPoints']);
        const st = page.stamina?.();
        const share = st ? st.value / STAMINA.max : 1;
        status = {
          cls: CLASS_LABEL[kit] ?? (kit ? kit[0].toUpperCase() + kit.slice(1) : ''),
          clsIcon: kit ? page.sprite?.(`class_${kit}_16x16`)?.src ?? null : null,
          health: max > 0 && Number.isFinite(hp) ? Math.max(0, Math.min(1, hp / max)) : 1,
          stamina: onFoot && STAMINA.on && st && (share < 0.999 || st.locked)
            ? { share, locked: !!st.locked, unlock: (st.unlock ?? STAMINA.unlock) / STAMINA.max } : null,
        };
      }
      // The ammunition: on foot, a weapon with rounds.
      let ammo = null;
      const rounds = Number(v['Ammo/PrimaryAmmo']), maxRounds = Number(v['Ammo/MaxPrimaryAmmo']);
      if (onFoot && Number.isFinite(rounds) && maxRounds > 0) {
        const hasMag = !!v['Ammo/SoldierAmmo/SoldierAmmoHasMag'];
        const mags = Number(v['Ammo/PrimaryMag']);
        // The picture's art is its bottom `size` rows of 64 (the weapon's
        // `SoldierAmmoBarSize`, else the layout's 20: a rifle's clip), the
        // fill window `hud.js` `_drawFillPicture` fills from its top down.
        const size = Number(v['Ammo/SoldierAmmo/SoldierAmmoBarSize']);
        ammo = {
          rounds, mags: Number.isFinite(mags) ? mags : null, frac: Math.max(0, Math.min(1, rounds / maxRounds)),
          size: size > 0 ? Math.min(64, size) : 20,
          empty: hasMag ? sprite(v['Ammo/SoldierAmmo/SoldierAmmoBar']) : null,
          full: hasMag ? sprite(v['Ammo/SoldierAmmo/SoldierAmmoBarFill']) : null,
        };
      }
      // Local mod (features/mg42-lmg): a hand weapon with a barrel's heat
      // (the carried MG 42) shows it in the ammunition's own box, the seat
      // gun's bar and word under the rounds (the owner: "is there a way to
      // combine these two boxes? don't need to say LMB or Machine gun").
      const hh = onFoot && ammo ? page.handHeat?.() : null;
      // Local mod (features/loading-tips-audit): the medic pack and the wrench
      // (`ATIconAndHeatBar` 6, `ATIconAndReloadBar` 4) carry a budget that
      // runs down and grows back (pack-budget.js). Retail shows it as a bar
      // with no number, so this box shows its share and the bar under it.
      const packType = Number(v['Ammo/AmmoType']);
      if (ammo && (packType === 4 || packType === 6)) {
        const share = ammo.frac;
        ammo.rounds = `${Math.floor(share * 100)}%`;
        ammo.mags = null;
        ammo.heat = { meter: share, mode: rounds > 1 && share >= 0.25 ? 'heat' : 'hot',
          state: rounds <= 1 ? 'Empty' : share >= 1 ? 'Ready' : 'Recharging' };
      } else if (hh) {
        const heat = Math.max(0, Math.min(1, Number(hh.heat) || 0));
        const hot = hh.locked || heat >= 0.85;
        ammo.heat = { meter: hh.locked ? 1 : heat, mode: hot ? 'hot' : 'heat',
          state: hot ? 'Overheat' : heat > 0.02 ? 'Heat' : 'Ready' };
      }
      // Local mod (features/sw-shotgun): the shotgun's load names its box.
      const shells = onFoot && ammo ? page.handShells?.() : null;
      if (shells) ammo.label = shells.switching > 0 ? `${shells.label}...` : shells.label;
      // The kit: while he picks, and a moment after a switch.
      let kit = null;
      const n = Number(v['Weapon/NumberOfItems']) || 0;
      const activeWeapon = v['Weapon/ActiveWeapon'];
      const now = performance.now() / 1000;
      if (lastActive !== null && activeWeapon !== lastActive) kitShownUntil = now + MODERN_HUD.kitHold;
      lastActive = activeWeapon;
      const picking = !!v['Weapon/SelectingWeapon'];
      if (onFoot && n > 0 && (picking || now < kitShownUntil)) {
        const sel = picking ? v['Weapon/WeaponSelect'] : activeWeapon;
        kit = { items: [] };
        for (let i = 1; i <= n; i++) kit.items.push({ key: String(i), icon: sprite(v[`Weapon/Icon/WeaponIcon${i}`]), active: i === sel });
      }
      // Seated: the vehicle's card and weapons stand in for his own.
      const vehicle = vehicleModel(v);
      if (vehicle) status = null;
      const model = {
        logKey: `${comms?.version?.() ?? 0}`,
        feed, chat,
        // The typed line (K / L), for the chat bar.
        say: comms?.sayState?.() ?? null,
        // The centre kill message (comms.js `centreKill`), the local
        // player's own death, in the new UI's type.
        killed: comms?.centreKill?.() ?? null,
        capture: capture(),
        map: minimapPanel(v),
        status, ammo, kit, vehicle,
      };
      lastModel = model;
      view.update(model);
    },
    get state() {
      return lastModel && { up, vehicle: lastModel.vehicle, feed: lastModel.feed.length, chat: lastModel.chat.length, capture: lastModel.capture,
        status: lastModel.status, ammo: lastModel.ammo && { ...lastModel.ammo }, kit: lastModel.kit, map: lastModel.map && { ...lastModel.map } };
    },
  };
}
