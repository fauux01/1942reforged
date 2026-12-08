// Retail's in-game help pop-ups (features/loading-tips-audit, section 5 item
// 8): the `TOOLTIP_*` texts of the mod chain's `lexiconAll.dat`, extracted to
// `_shared/hud/tooltips.json` (`extract_tooltips.py`) with the hull each one
// belongs to (`setToolTipType`). `c_PIToolTip`, T in every shipped control
// map, turns them on and off; the GENERAL options' TOOLTIP row and the
// default profile's `Show tooltip 1` start them on.
//
// What raises each one in retail was not read from the client. The page's
// rule, from the texts' own keys: each shows once a session, when its moment
// first comes, one at a time for `HOLD` seconds:
//
//   the respawn screen first opens    TOOLTIP_RESPAWN
//   the first life starts             TOOLTIP_ENTER_GAME, TOOLTIP_INTERFACE
//   a life with a kit not yet seen    TOOLTIP_SOLDIER_<kit>
//   a seat in a hull                  the hull's own (`vehicles`)
//   a depot serving him               TOOLTIP_CLOSE_TO_HEAL / _REPAIR / _RELOAD
//   inside a flag's capture radius    TOOLTIP_CLOSE_TO_CONTROLPOINT
//
// The pure part (`TooltipQueue`) has no DOM: `tests/help_tooltips_harness.mjs`.

/** Seconds a tooltip stays up. */
export const HOLD = 9;

const KIT_KEYS = {
  scout: 'TOOLTIP_SOLDIER_SCOUT', assault: 'TOOLTIP_SOLDIER_ASSAULT',
  antitank: 'TOOLTIP_SOLDIER_AT', at: 'TOOLTIP_SOLDIER_AT',
  medic: 'TOOLTIP_SOLDIER_MEDIC', engineer: 'TOOLTIP_SOLDIER_ENGINEER',
};

/** The tooltip key of a hull's template, or null (`_1` copies included). */
export function vehicleKey(vehicles, control) {
  if (!vehicles || !control) return null;
  const name = String(control);
  if (vehicles[name]) return vehicles[name];
  const plain = name.replace(/_\d+$/, '');
  if (vehicles[plain]) return vehicles[plain];
  const lower = plain.toLowerCase();
  for (const [template, key] of Object.entries(vehicles)) if (template.toLowerCase() === lower) return key;
  return null;
}

/** Which tooltip a moment asks for: once each, one at a time. */
export class TooltipQueue {
  constructor(texts = {}) {
    this.texts = texts;
    this.seen = new Set();
    this.queue = [];
    this.current = null;
    this.left = 0;
    this.on = true;
  }

  /** A moment for `key`: queued the first time, if the data has it. */
  want(key) {
    if (!key || this.seen.has(key) || !this.texts[key]) return;
    this.seen.add(key);
    this.queue.push(key);
  }

  /** `dt` seconds. Returns the key on show, or null. */
  step(dt) {
    if (this.current) {
      this.left -= dt;
      if (this.left > 0 && this.on) return this.current;
      this.current = null;
    }
    if (!this.on) { this.queue.length = 0; return null; }
    const next = this.queue.shift() ?? null;
    if (next) { this.current = next; this.left = HOLD; }
    return this.current;
  }

  toggle() {
    this.on = !this.on;
    if (!this.on) { this.current = null; this.queue.length = 0; }
    return this.on;
  }
}

/**
 * `page`: `url(rel)` (the mod's HUD pack), `vars()` (the HUD's variables),
 * `deployActive()`, `deployKit()`, `alive()`, `seatedControl()` (the hull's
 * template, or null on foot).
 */
export function createHelpTooltips(page) {
  let data = null;
  const queue = new TooltipQueue();
  let wasAlive = false;
  let el = null;
  let shown = null;
  let notice = 0;
  try { queue.on = localStorage.getItem('bf42.tooltips') !== '0'; } catch { /* default on */ }

  fetch(page.url('tooltips.json')).then(r => (r.ok ? r.json() : null)).then(json => {
    data = json;
    queue.texts = json?.texts ?? {};
  }).catch(() => {});

  function element() {
    if (el) return el;
    el = document.createElement('div');
    el.className = 'help-tooltip';
    el.hidden = true;
    el.innerHTML = '<b class="help-tooltip-head"></b><p class="help-tooltip-text"></p><span class="help-tooltip-key"></span>';
    document.body.appendChild(el);
    return el;
  }

  function paint(key, flash = null) {
    const box = element();
    if (!key && !flash) { box.hidden = true; shown = null; return; }
    if (key === shown && !flash) return;
    shown = key;
    const t = key ? queue.texts[key] : null;
    box.querySelector('.help-tooltip-head').textContent = flash ?? t?.heading ?? '';
    box.querySelector('.help-tooltip-text').textContent = flash ? '' : t?.text ?? '';
    const toggle = data?.labels?.TOOLTIP_TOGGLE_ON_OFF ?? 'TOGGLE TOOLTIP ON/OFF';
    box.querySelector('.help-tooltip-key').textContent = `T  ${toggle}`;
    box.hidden = false;
  }

  function moments() {
    const vars = page.vars?.() ?? {};
    if (page.deployActive?.()) queue.want('TOOLTIP_RESPAWN');
    const alive = !!page.alive?.();
    if (alive && !wasAlive) {
      queue.want('TOOLTIP_ENTER_GAME');
      queue.want('TOOLTIP_INTERFACE');
      queue.want(KIT_KEYS[String(page.deployKit?.() ?? '').toLowerCase()] ?? null);
    }
    wasAlive = alive;
    if (!alive) return;
    queue.want(vehicleKey(data?.vehicles, page.seatedControl?.()));
    if (vars.ShowHealIcon) queue.want('TOOLTIP_CLOSE_TO_HEAL');
    if (vars.ShowRepairIcon) queue.want('TOOLTIP_CLOSE_TO_REPAIR');
    if (vars.ShowReloadIcon) queue.want('TOOLTIP_CLOSE_TO_RELOAD');
    if (vars.ShowFlagIcon) queue.want('TOOLTIP_CLOSE_TO_CONTROLPOINT');
  }

  return {
    tick(dt) {
      if (!data) return;
      moments();
      if (notice > 0) { notice -= dt; if (notice <= 0) paint(null); return; }
      paint(queue.step(dt));
    },
    /** `c_PIToolTip`: on or off, and the word for a moment. */
    toggle() {
      const on = queue.toggle();
      try { localStorage.setItem('bf42.tooltips', on ? '1' : '0'); } catch { /* per viewer only */ }
      paint(null, data?.labels?.[on ? 'TOOLTIP_ON' : 'TOOLTIP_OFF'] ?? (on ? 'TOOLTIPS ARE ON' : 'TOOLTIPS ARE OFF'));
      notice = 1.5;
      return on;
    },
    state: () => ({ on: queue.on, current: queue.current, seen: [...queue.seen], loaded: !!data }),
  };
}
