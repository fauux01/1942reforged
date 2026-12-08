// Local mod: the bar of the man a medic heals, or of the hull an engineer
// repairs, under the crosshair while it happens (the owner, 2026-11-23:
// "check the original code or logic if there was some hud showing the person
// we healed health bar or vehicle we repaired showed vehicle health go up when
// we repaired it. Add it, I think it's a good idea").
//
// Retail has none: the HUD layout binds no variable for it (`hud-layout.json`
// carries the heal, repair and reload icons for the holder alone), and the
// game's only reading of a friend's health is the name tag's percentage, which
// the page draws already. So this is the modern HUD's: a small panel just
// under the crosshair, where the eye is while the trigger is held, with the
// pack's icon, his name (or the hull's), and a bar with its percentage that
// fills as the pack works. It shows only while a round lands on someone, holds
// `hold` seconds after the last, and fades. `?supportbar=0` takes it away.

import { useTheme } from './stage.js';

export const SUPPORT_TARGET = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('supportbar') !== '0',
  /** Seconds it stays after the last round that reached him. */
  hold: 1.5,
};

/** The owner's health cross (`health.svg`, as the modern HUD's). */
const CROSS = '<svg class="st-icon" viewBox="0 0 89.41 89.42" aria-hidden="true"><path d="M89.41,36.82v15.78c0,3-2.43,5.43-5.43,5.43h-25.95v25.95c0,3-2.43,5.44-5.44,5.44h-15.77c-3.01,0-5.44-2.44-5.44-5.44v-25.95H5.43c-3,0-5.43-2.43-5.43-5.43v-15.78c0-3.01,2.43-5.44,5.43-5.44h25.95V5.44c0-3.01,2.43-5.44,5.44-5.44h15.77c3.01,0,5.44,2.43,5.44,5.44v25.94h25.95c3,0,5.43,2.43,5.43,5.44Z"/></svg>';
/** A wrench, in the same weight. */
const WRENCH = '<svg class="st-icon st-icon-wrench" viewBox="0 0 24 24" aria-hidden="true"><path d="M21.2 6.4a5.5 5.5 0 0 1-7.3 6.9l-8.1 8.1a2 2 0 0 1-2.9-2.9l8.1-8.1a5.5 5.5 0 0 1 6.9-7.3l-3.4 3.4.4 3 3 .4z"/></svg>';

/** "PanzerIV" -> "Panzer IV", "T34_85" -> "T34 85": a template made readable. */
export function hullLabel(name) {
  return String(name || '').replace(/_\d+$/, '').replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2').trim();
}

/**
 * `page`: `parent` (where the panel goes), `nameOf(id)`, `armorOf(id)` (the
 * world's Armor of a player).
 */
export function createSupportTarget(page) {
  const off = { show() {}, tick() {}, get state() { return null; } };
  if (!SUPPORT_TARGET.on || typeof document === 'undefined') return off;
  const parent = page.parent ?? document.body;
  if (!parent) return off;
  // Its styles are the modern front end's (theme.css), loaded with the
  // retail HUD too.
  useTheme();
  const el = document.createElement('div');
  el.className = 'st-panel';
  el.hidden = true;
  el.innerHTML = '<span class="st-glyph"></span><div class="st-body"><div class="st-head"><span class="st-name"></span>'
    + '<span class="st-pct"></span></div><div class="hm-bar st-track"><i></i></div></div>';
  parent.appendChild(el);
  const glyph = el.querySelector('.st-glyph'), nameEl = el.querySelector('.st-name');
  const pctEl = el.querySelector('.st-pct'), fill = el.querySelector('.st-track i');

  let time = 0, cur = null, kind = null, label = '', lastPct = -1;
  const state = { kind: null, name: null, share: null, shown: false };

  function share() {
    if (!cur) return null;
    if (cur.kind === 'heal') {
      const a = page.armorOf?.(cur.id);
      if (!a || a.destroyed) return null;
      return a.hitPoints / Math.max(1e-6, a.maxHitPoints);
    }
    const h = cur.hull;
    if (!h || h.destroyed) return null;
    return h.hitPoints / Math.max(1e-6, h.maxHitPoints);
  }

  return {
    /** A round reached `id` (a heal) or `hull` (a repair; `node` its root). */
    show({ kind: k, id = null, hull = null, node = null }) {
      const same = cur && cur.kind === k && (k === 'heal' ? cur.id === id : cur.hull === hull);
      if (!same) {
        cur = { kind: k, id, hull, node };
        label = k === 'heal' ? (page.nameOf?.(id) || 'Soldier')
          : hullLabel(node?.userData?.control || node?.name || hull?.name || 'Vehicle');
        nameEl.textContent = label;
        if (kind !== k) { glyph.innerHTML = k === 'heal' ? CROSS : WRENCH; kind = k; }
        el.dataset.kind = k;
        lastPct = -1;
      }
      cur.until = time + SUPPORT_TARGET.hold;
    },
    tick(dt) {
      time += Math.max(0, dt || 0);
      const s = cur && time < cur.until ? share() : null;
      if (s == null) {
        cur = null;
        if (!el.hidden) el.hidden = true;
        state.shown = false; state.kind = null; state.name = null; state.share = null;
        return;
      }
      if (el.hidden) el.hidden = false;
      const pct = Math.max(0, Math.min(100, Math.round(s * 100)));
      if (pct !== lastPct) {
        lastPct = pct;
        fill.style.width = `${pct}%`;
        pctEl.textContent = `${pct}%`;
        el.classList.toggle('st-full', pct >= 100);
      }
      state.shown = true; state.kind = cur.kind; state.name = label; state.share = +s.toFixed(3);
    },
    get state() { return { ...state }; },
  };
}
