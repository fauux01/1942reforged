// Local mod (INVENTION): the command wheel, held on Q (features/modern-front-end,
// "The command wheel"). The owner, 2026-11-16: "holding down Q to get this in
// the center of the screen ... You hold down Q and push your mouse to the
// correct quadrant then release the q button to give the command".
//
// It is another way into the retail radio, not a new one: every command on it
// is one of the F1..F8 menu's messages (radio.js `RADIO_MESSAGES`), and it goes
// out through comms.js `send`, the menu's own path: the same spam limit, the
// shouted remap in a vehicle, CLOSEST resolved to the nearest point, team radio
// to the whole team with his grid square, a shout to everyone within 70 m with
// the hand signal on foot, the bots answering as they answer the menu. The F
// keys still work.
//
// Two layers. Q down opens the seven categories (radio across the top, shouts
// across the bottom); the mouse no longer looks while it is up, it moves a
// pointer from the centre. Pushed far enough into a category, the wheel opens
// that category's commands with the pointer back at the centre; Q let go over
// a command sends it. Back at the centre of a page of commands is back to the
// categories (the right button too); Q let go at the centre sends nothing. A
// left click sends at once. The movement keys stay his.
//
// `?cmdwheel=0` off (the new UI only; the classic UI keeps the retail radio).

import { createCommandWheelView } from './ui/command-wheel.js';
import { RADIO_MESSAGES, CLOSEST_CONTROL_POINT, isTeamMessage, remapLocal } from './radio.js';

const params = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); } })();

export const COMMAND_WHEEL = {
  on: params.get('cmdwheel') !== '0',
  /** The hold key (`e.code`). */
  key: 'KeyQ',
  /** Mouse px of travel from the centre: under `dead` nothing is lit; past
   *  `push` on the categories the lit one opens; the pointer stops at `reach`.
   *  `push` was 120 (and `reach` 160) until the owner, 2026-11-22: "selecting
   *  categories is too sensitive, it should be activated maybe with twice as
   *  long mouse movement as it is now". The slice still lights at `dead`. */
  dead: 26,
  push: 240,
  reach: 280,
  /** Mouse px per px of movement (the pointer's own sensitivity). */
  gain: 1,
  /** Seconds a page of commands ignores the mouse after it opens, so the push
   *  that opened it does not run on into a command. */
  grace: 0.12,
};

const ICON_ON_FOOT = 0, ICON_LAND = 1, ICON_AIR = 2, ICON_SEA = 3;
const TEAM_COLOUR = { 1: '#e0907c', 2: '#8fb0d6' };
const SHOUT_COLOUR = '#d9b56f';
const NEUTRAL = '#a8b0a5';

/** The categories, as the Figma frame lays them out: radio across the top,
 *  shouts across the bottom. `items` are message ids with their wedge's
 *  label, icon and the line to show when the lexicon is not loaded. */
const CATEGORIES = [
  { key: 'confirm', label: 'Confirm', icon: 'confirm', sub: 'Roger · Negative', radio: true,
    blurb: 'Answer your team', start: 0, items: [
      { id: 1, label: 'Roger', icon: 'roger', text: 'Roger that' },
      { id: 2, label: 'Negative', icon: 'negative', text: 'Negative' },
    ] },
  { key: 'request', label: 'Request', icon: 'request', sub: 'Pickup · Support · Artillery', radio: true,
    blurb: 'Ask for support', items: [
      { id: 8, label: 'Pickup', icon: 'pickup', text: 'Requesting pickup' },
      { id: 9, label: 'Reinforcements', icon: 'reinforcement', text: 'Requesting reinforcements' },
      { id: 10, label: 'Anti-tank', icon: 'antitank', text: 'Requesting anti-tank support' },
      { id: 11, label: 'Naval', icon: 'naval', text: 'Requesting naval support' },
      { id: 12, label: 'Air', icon: 'air', text: 'Requesting air support' },
      { id: 13, label: 'Artillery ready', icon: 'artReady', text: 'Artillery ready for barrage' },
      { id: 14, label: 'APC', icon: 'apc', text: 'Requesting APC support' },
      { id: 59, label: 'Artillery', icon: 'artNeeded', text: 'Artillery needed' },
    ] },
  { key: 'spotted', label: 'Spotted', icon: 'spotted', sub: 'Armor · Infantry · Air · Sea', radio: true,
    blurb: 'Enemy sighted', items: [
      { id: 15, label: 'Armor', icon: 'armor', text: 'Enemy armor spotted' },
      { id: 16, label: 'Infantry', icon: 'infantry', text: 'Enemy infantry spotted' },
      { id: 17, label: 'Unit', icon: 'unit', text: 'Enemy unit spotted' },
      { id: 18, label: 'Ship', icon: 'ship', text: 'Enemy ship spotted' },
      { id: 19, label: 'Submarine', icon: 'submarine', text: 'Enemy submarine spotted' },
      { id: 20, label: 'Airplane', icon: 'airplane', text: 'Enemy airplane spotted' },
      { id: 21, label: 'Scout', icon: 'scout', text: 'Enemy scout spotted' },
    ] },
  // Filled per open from the level's points (`objectiveItems`), or the CTF
  // calls on a capture-the-flag map.
  { key: 'objectives', label: 'Objectives', icon: 'objective', sub: 'Attack · Defend a flag', radio: true,
    blurb: 'Attack or defend', items: null },
  { key: 'tactics', label: 'Tactics', icon: 'tactics', sub: 'Go · Follow me · Fall back',
    blurb: 'Lead the men near you', items: [
      { id: 49, label: 'Go', icon: 'go', text: 'Go go go!' },
      { id: 48, label: 'Follow me', icon: 'followMe', text: 'Follow me!' },
      { id: 47, label: 'Stick together', icon: 'stickTogether', text: 'Stick together!' },
      { id: 51, label: 'Get in', icon: 'getIn', text: 'Get in!' },
      { id: 43, label: 'Cover me', icon: 'coverMe', text: 'Cover me!' },
      { id: 44, label: 'Hold position', icon: 'holdPosition', text: 'Hold this position!' },
      { id: 46, label: 'Fall back', icon: 'fallBack', text: 'Fall back!' },
      { id: 45, label: 'Enemy flag', icon: 'enemyFlag', text: 'Go for the enemy flag!' },
    ] },
  { key: 'alarms', label: 'Alarms', icon: 'alarms', sub: 'Medic · Take cover · Repairs',
    blurb: 'Warn the men near you', items: [
      { id: 39, label: 'Fire in the hole', icon: 'fireHole', text: 'Fire in the hole!' },
      { id: 41, label: 'Take cover', icon: 'takeCover', text: 'Take cover!' },
      { id: 40, label: 'Medic', icon: 'medic', text: 'Medic!' },
      { id: 54, label: 'Need repairs', icon: 'repairs', text: 'Need repairs!' },
      { id: 52, label: 'Check your six', icon: 'checkSix', text: 'Check your six!' },
      { id: 53, label: 'Abandon ship', icon: 'abandonShip', text: 'Abandon ship!', when: ICON_SEA, tag: 'ON A SHIP' },
      { id: 42, label: 'Bail out', icon: 'bailOut', text: 'Bail out!', when: 'vehicle', tag: 'IN A VEHICLE' },
      { id: 38, label: 'Hold fire', icon: 'holdFire', text: 'Hold your fire!' },
      { id: 37, label: 'Fire', icon: 'fire', text: 'Fire!' },
    ] },
  { key: 'status', label: 'Status', icon: 'shoutConfirm', sub: 'Roger! · Attacking! · Wait!',
    blurb: 'Tell the men near you', items: [
      { id: 29, label: 'Defending', icon: 'defending', text: 'Defending!' },
      { id: 30, label: 'Attacking', icon: 'attacking', text: 'Attacking!' },
      { id: 31, label: 'Roger', icon: 'roger', text: 'Roger that!' },
      { id: 32, label: 'Negative', icon: 'negative', text: 'Negative!' },
      { id: 36, label: 'Wait', icon: 'wait', text: 'Wait!' },
    ] },
];
const CATEGORY_START = -2 * (360 / CATEGORIES.length);

const CTF_ITEMS = [
  { id: 55, label: 'Enemy flag', icon: 'enemyFlag', text: 'Go for the enemy flag!' },
  { id: 56, label: 'Protect flag', icon: 'defend', text: 'Protect the flag!' },
  { id: 57, label: 'Get flag back', icon: 'attack', text: 'Get our flag back!' },
  { id: 58, label: 'Protect carrier', icon: 'coverMe', text: 'Protect the flag carrier!' },
];

/**
 * `page`: `comms()` (comms.js: `send`, `lexicon`, `wheelPoints`, `gameMode`),
 * `alive()`, `blocked()` (anything that has the keyboard or the screen: the
 * spawn screen, the score board, a menu, the console, the chat line, the open
 * map), `captured()` (the pointer is the game's), `iconType()` (0 on foot, 1
 * land, 2 air, 3 sea), `localTeam()`, `hudCanvas` (the wheel goes over it).
 */
export function createCommandWheel(page) {
  const off = { keydown() { return false; }, keyup() { return false; }, look() { return false; },
    click() { return false; }, frame() {}, get open() { return false; }, get state() { return null; } };
  if (!COMMAND_WHEEL.on || typeof document === 'undefined') return off;
  const view = createCommandWheelView();
  const hud = page.hudCanvas;
  if (hud?.parentNode) hud.parentNode.insertBefore(view.el, hud.nextSibling); else document.body.append(view.el);

  let open = false, cat = -1, x = 0, y = 0, leftCentre = false, graceUntil = 0;
  let pageModel = null, hot = -1, lastSent = null;

  const now = () => performance.now() / 1000;
  const comms = () => page.comms?.() ?? null;
  const iconType = () => page.iconType?.() ?? ICON_ON_FOOT;
  const strings = () => comms()?.lexicon?.()?.strings ?? null;
  const team = () => page.localTeam?.() ?? 0;

  /** The line the chat prints for `id`, as he would send it now. */
  function lineFor(item) {
    if (item.id >= 22 && item.id <= 28) return `${item.verb}: ${item.place}`;
    if (item.id === CLOSEST_CONTROL_POINT) return item.place ? `${item.verb}: ${item.place}` : 'No flag near';
    const sent = isTeamMessage(item.id) ? item.id : remapLocal(item.id, iconType());
    const key = RADIO_MESSAGES[sent]?.key;
    return (key && strings()?.[key]) || (sent === item.id ? item.text : key ?? item.text);
  }

  function disabledTag(item) {
    if (item.when === 'vehicle') return iconType() === ICON_LAND || iconType() === ICON_AIR ? null : item.tag;
    if (item.when != null) return iconType() === item.when ? null : item.tag;
    if (item.none) return item.none;
    return null;
  }

  function objectiveItems() {
    const c = comms();
    if (c?.gameMode?.() === 2) return CTF_ITEMS;
    const { points = [], closest = null } = c?.wheelPoints?.() ?? {};
    const mine = team();
    const verb = p => (p.team === mine && mine ? 'Defend' : 'Attack');
    const colour = p => TEAM_COLOUR[p.team] ?? NEUTRAL;
    const near = closest != null ? points.find(p => p.id === closest) : null;
    const items = [{ id: CLOSEST_CONTROL_POINT, label: 'Closest', icon: 'closest', place: near?.name ?? null,
      verb: near ? verb(near) : 'Attack', sub: near?.name ?? 'No flag near', none: points.length ? null : 'NO FLAGS' }];
    for (const p of points) {
      items.push({ id: p.id, label: verb(p), icon: verb(p) === 'Defend' ? 'defend' : 'attack', place: p.name, verb: verb(p),
        sub: p.name, subColour: colour(p) });
    }
    return items;
  }

  const radioChip = () => ({ text: 'RADIO · WHOLE TEAM', colour: TEAM_COLOUR[team()] ?? TEAM_COLOUR[2] });
  function shoutChip(id) {
    const sent = remapLocal(id, iconType());
    const sign = iconType() === ICON_ON_FOOT ? RADIO_MESSAGES[sent]?.sign : null;
    return { text: sign ? `SHOUT · 70 M · HAND SIGNAL: ${sign.toUpperCase()}` : 'SHOUT · WITHIN 70 M', colour: SHOUT_COLOUR };
  }

  function buildPage() {
    if (cat < 0) {
      const items = CATEGORIES.map(c => {
        let disabled = null;
        if (c.key === 'objectives') {
          const list = objectiveItems();
          if (comms()?.gameMode?.() === 2) return { ...c, label: 'Flag', sub: 'Capture the flag calls', disabled: null };
          if (list.length < 2) disabled = 'NO FLAGS';
        }
        return { label: c.label, icon: c.icon, sub: c.sub, disabled };
      });
      return { key: `cats|${items.map(i => i.disabled ?? '').join(',')}|${comms()?.gameMode?.() ?? 3}`,
        heading: 'RADIO  ·  WHOLE TEAM HEARS IT', foot: 'SHOUT  ·  WITHIN 70 M, WITH A HAND SIGNAL',
        start: CATEGORY_START, items,
        hints: [['Q', 'Hold, point, release to send'], ['Centre', 'Release here to cancel']] };
    }
    const c = CATEGORIES[cat];
    const list = (c.items ?? objectiveItems()).map(it => {
      const disabled = disabledTag(it);
      return { ...it, sub: it.sub ?? lineFor(it), disabled };
    });
    const span = 360 / list.length;
    return { key: `${c.key}|${iconType()}|${list.map(i => `${i.id}${i.label}${i.sub}${i.disabled ?? ''}`).join(',')}`,
      heading: `${c.radio ? 'RADIO' : 'SHOUT'}  ·  ${c.label.toUpperCase()}`, foot: '',
      start: c.start ?? -span / 2, items: list,
      hints: [['Q', 'Release to send'], ['Centre', 'Back to the categories'], ['Right click', 'Back']] };
  }

  function hotIndex(p) {
    const r = Math.hypot(x, y);
    if (r < COMMAND_WHEEL.dead) return -1;
    const a = (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360;
    const span = 360 / p.items.length;
    return Math.floor((((a - p.start) % 360) + 360) % 360 / span) % p.items.length;
  }

  function centreFor(p, i) {
    if (cat < 0) {
      if (i < 0) return { kicker: 'Commands', title: 'Point to choose', line: 'Release here to cancel', chip: null };
      const c = CATEGORIES[i];
      const it = p.items[i];
      if (it.disabled) return { kicker: it.label, title: 'Not now', line: 'There are no flags to call', chip: null };
      return { kicker: it.label, title: c.blurb, line: 'Push out to open', chip: c.radio ? radioChip() : shoutChip(0) };
    }
    const c = CATEGORIES[cat];
    if (i < 0) return { kicker: c.label, title: 'Point to choose', line: leftCentre ? 'Back to the categories' : 'Release here to cancel',
      chip: c.radio ? radioChip() : shoutChip(0) };
    const it = p.items[i];
    const kicker = `${c.label}  ›  ${it.label}`;
    if (it.disabled) return { kicker, title: it.label, line: `Only ${it.disabled.toLowerCase()}`, chip: null };
    const team = isTeamMessage(it.id);
    return { kicker, title: lineFor(it), line: team ? (c.key === 'confirm' ? 'To your whole team' : 'Your grid square goes with it')
      : 'Everyone near you hears it', chip: team ? radioChip() : shoutChip(it.id) };
  }

  function draw() {
    pageModel = buildPage();
    hot = hotIndex(pageModel);
    const r = Math.hypot(x, y);
    // The push meter: on the categories, how far he is from opening the lit one.
    const { dead, push } = COMMAND_WHEEL;
    const charge = cat < 0 && hot >= 0 && !pageModel.items[hot].disabled
      ? Math.max(0, Math.min(1, (r - dead) / (push - dead))) : null;
    view.update({
      page: pageModel, hot, centre: centreFor(pageModel, hot),
      pointer: r >= COMMAND_WHEEL.dead ? (Math.atan2(x, -y) * 180 / Math.PI) : null,
      charge,
    });
  }

  function show() {
    open = true; cat = -1; x = y = 0; leftCentre = false; graceUntil = 0;
    draw();
  }
  function close() {
    if (!open) return;
    open = false; cat = -1; x = y = 0;
    view.hide();
  }
  function enter(i) {
    cat = i; x = y = 0; leftCentre = false; graceUntil = now() + COMMAND_WHEEL.grace;
    draw();
  }
  function back() {
    cat = -1; x = y = 0; leftCentre = false;
    draw();
  }

  /** Sends what is lit; true when something went out. */
  function sendHot() {
    if (cat < 0 || !pageModel || hot < 0) return false;
    const it = pageModel.items[hot];
    if (!it || it.disabled) return false;
    comms()?.send?.(it.id);
    lastSent = { id: it.id, at: now() };
    return true;
  }

  const usable = () => !!page.alive?.() && !page.blocked?.() && page.captured?.() !== false;

  return {
    /** page-input.js's keydown: true when the key was the wheel's. */
    keydown(e) {
      if (e.code !== COMMAND_WHEEL.key || e.ctrlKey || e.metaKey || e.altKey) return false;
      if (open) { e.preventDefault(); return true; }
      if (e.repeat || !usable()) return false;
      e.preventDefault();
      show();
      return true;
    },
    keyup(e) {
      if (e.code !== COMMAND_WHEEL.key || !open) return false;
      sendHot();
      close();
      return true;
    },
    /** Mouse look while it is up moves the pointer instead; true when eaten. */
    look(dx, dy) {
      if (!open) return false;
      if (now() < graceUntil) return true;
      x += (dx || 0) * COMMAND_WHEEL.gain;
      y += (dy || 0) * COMMAND_WHEEL.gain;
      const r = Math.hypot(x, y);
      const reach = COMMAND_WHEEL.reach;
      if (r > reach) { x *= reach / r; y *= reach / r; }
      if (cat < 0) {
        const i = hotIndex(pageModel ?? buildPage());
        if (i >= 0 && Math.hypot(x, y) >= COMMAND_WHEEL.push && !pageModel.items[i].disabled) { enter(i); return true; }
      } else {
        const rr = Math.hypot(x, y);
        if (rr > COMMAND_WHEEL.dead * 1.6) leftCentre = true;
        else if (leftCentre && rr < COMMAND_WHEEL.dead) { back(); return true; }
      }
      draw();
      return true;
    },
    /** A mouse button pressed while it is up: left sends, right goes back. */
    click(button) {
      if (!open) return false;
      if (button === 0) { if (sendHot()) close(); }
      else if (button === 2 && cat >= 0) back();
      return true;
    },
    frame() {
      if (open && !usable()) close();
      // The points' owners and his seat change under an open wheel.
      else if (open) draw();
    },
    get open() { return open; },
    get state() {
      return { open, cat: cat >= 0 ? CATEGORIES[cat].key : null, hot, x: Math.round(x), y: Math.round(y),
        items: pageModel?.items.map(i => i.label) ?? null, lastSent,
      charge: cat < 0 && hot >= 0 ? +Math.max(0, Math.min(1, (Math.hypot(x, y) - COMMAND_WHEEL.dead) / (COMMAND_WHEEL.push - COMMAND_WHEEL.dead))).toFixed(3) : null };
    },
  };
}
