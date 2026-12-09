// The new class and spawn screen (features/modern-front-end), the owner's
// Figma frame "BATTLEFIELD 1942 / Berlin / Choose class": over the live level,
// the side and the score, the classes with what each carries and how many
// teammates have it, and the level's map with its control points as the game's
// own flags (`conp_<nation>`, `baseflag_conp_<nation>`, `conp_neutral`), each
// with its name, the ones the side can spawn at clickable.
//
// It is a face, not a second spawn screen. The game's own (`deploy-screen.js`
// painting, `spawning.js` deciding) stays up underneath, hidden, and this one
// presses its controls: a class is its kit row's button, a side its team tab,
// DEPLOY / RESUME and SUICIDE its footer buttons, a flag `selectDeployFlag`,
// Escape and Enter its keys as ever (`page-input.js`). So every rule the
// game's screen keeps (the confirm before a live soldier changes kit or side,
// the server's spawn wait, the enter guard) is kept here too.
//
// Switching sides is a quiet link beside the side's name and asks first, with
// the team counts in front of the player (the owner, 2026-11-15: "make
// switching teams a bit less easy or dominant").
//
// One departure from retail: a fresh join opens with the side's main base
// chosen (retail's map has no default, SPAWNGRP-12), as the design shows.

import { esc, fitStage, useTheme } from './stage.js';
import { CLASS_NAMES, nationInfo, loadoutLine, titleCase } from './map-copy.js';
import { kitClassKey } from '../scoreboard.js';
import { flagSide } from '../spawn-flags.js';
import { levelVariants, pickVariant } from '../kit-variants.js';
import { SPECTATOR, startSpectating } from '../spectator.js';

const ARROW = '<svg class="ui-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16M14 6l6 6-6 6"/></svg>';
const SWITCH = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h9l-2.5-2.5M13 11H4l2.5 2.5"/></svg>';
const MAP_SIZE = 660;

const pretty = name => titleCase(String(name ?? '').replace(/_/g, ' ').replace(/\s+/g, ' ')).replace(/\bHq\b/g, 'HQ');

/** `page` is a bag (`page-bag.js`) of what this reads and presses. */
export function createModernDeploy(page) {
  useTheme();
  const el = document.createElement('div');
  el.className = 'ui-screen dp-screen';
  el.hidden = true;
  el.innerHTML = `
    <div class="dp-shade"></div>
    <div class="ui-stage">
      <div class="dp-head">
        <img alt="" hidden>
        <div><h2></h2><small></small></div>
        <span class="dp-sep"></span>
        <button type="button" class="dp-switch" tabindex="-1">${SWITCH}<span>Switch side</span></button>
      </div>
      <div class="dp-score"></div>
      <div class="ui-rule dp-divider"></div>
      <h3 class="dp-h" style="left:64px">Choose your class</h3>
      <div class="dp-classes"></div>
      <h3 class="dp-h" style="right:64px;width:${MAP_SIZE}px">Choose where to deploy</h3>
      <div class="dp-map"><img class="dp-art" alt=""><div class="dp-marks"></div></div>
      <div class="ui-rule dp-footer-rule"></div>
      <div class="dp-esc"><button type="button" class="ui-back dp-menu" tabindex="-1"><span class="ui-key">ESC</span><span>Menu</span></button>
        <button type="button" class="dp-leave" tabindex="-1"></button>
        <button type="button" class="dp-leave dp-spectate" tabindex="-1" style="margin-left:18px">Spectate</button></div>
      <div class="dp-commit">
        <div class="dp-summary"><b></b><span></span></div>
        <button type="button" class="dp-suicide" tabindex="-1" hidden></button>
        <button type="button" class="ui-primary dp-go" tabindex="-1"><span></span><span class="ui-trail"><span class="ui-key">ENTER</span>${ARROW}</span></button>
      </div>
    </div>
    <div class="ui-modal dp-modal" hidden><div class="ui-dialog" role="dialog" aria-modal="true">
      <div class="ui-kicker"></div><h2></h2><p></p><div class="dp-modal-extra"></div>
      <div class="ui-dialog-actions"><button type="button" class="ui-yes" tabindex="-1"></button><button type="button" class="ui-no" tabindex="-1"></button></div>
    </div></div>`;
  page.stage.append(el);
  // The game's own spawn screen never shows under the new UI, not even for
  // the frames of its open ease (the old pane flashed before this screen
  // took over).
  document.body.classList.add('ui-modern');
  const $ = sel => el.querySelector(sel);
  const fitter = fitStage(el, $('.ui-stage'), { fill: true });
  // A press here must not leave focus on a button: Enter is the page's
  // deploy key, and a focused button would take it as a click as well.
  el.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });

  const box = () => page.fullmapBox;
  const press = sel => box()?.querySelector(sel)?.click() ?? document.querySelector(sel)?.click();
  const hudUrls = new Map();
  const hudUrl = name => {
    if (!hudUrls.has(name)) {
      let url = null;
      try { url = `${page.hudPaths.url(`${name}.png`)}${page.bust()}`; } catch (_) { /* no pack yet */ }
      if (url) hudUrls.set(name, url);
      return url;
    }
    return hudUrls.get(name);
  };
  const team = () => (page.deployTeamId === 1 ? 1 : 2);
  const other = () => (team() === 1 ? 2 : 1);
  const nationOf = t => nationInfo(page.teamNation(t), t);

  // --- the side, the score ------------------------------------------------------
  $('.dp-switch').addEventListener('click', () => {
    if (!open) return;
    // A live soldier's side change already asks (and shoots him on YES):
    // that question is the one shown.
    if (page.deployRejoin) { press(`.fm-tab[data-team="${other()}"]`); return; }
    askSwitch();
  });

  function teamCounts() {
    const counts = { 1: 0, 2: 0 };
    for (const bot of page.bots || []) if (bot.team === 1 || bot.team === 2) counts[bot.team] += 1;
    counts[team()] += 1;
    return counts;
  }

  function renderHead() {
    const own = nationOf(team());
    const flag = $('.dp-head img');
    flag.hidden = !own.flag;
    if (own.flag && flag.getAttribute('src') !== own.flag) flag.src = own.flag;
    $('.dp-head h2').textContent = own.name;
    const level = pretty(page.currentDir);
    $('.dp-head small').textContent = [own.faction, level].filter(Boolean).join('  ·  ');
    const tickets = page.round?.tickets || {};
    const points = page.extras?.controlPoints || [];
    const held = points.filter(cp => cp.team === team()).length;
    const score = $('.dp-score');
    const shape = `${team()}|${nationOf(1).flag}|${nationOf(2).flag}|${points.length}`;
    if (score.dataset.shape !== shape) {
      score.dataset.shape = shape;
      const side = t => {
        const info = nationOf(t);
        return `<span class="${t === team() ? '' : 'dp-dim'}">${info.flag ? `<img alt="" src="${info.flag}">` : ''}<i data-team="${t}"></i></span>`;
      };
      score.innerHTML = side(team()) + side(other())
        + (points.length ? '<div class="dp-held"><b></b><small>OUTPOSTS</small></div>' : '');
    }
    for (const t of [1, 2]) {
      const n = Number.isFinite(tickets[t]) ? String(Math.max(0, Math.round(tickets[t]))) : '—';
      const cell = score.querySelector(`i[data-team="${t}"]`);
      if (cell && cell.textContent !== n) cell.textContent = n;
    }
    const heldCell = score.querySelector('.dp-held b');
    if (heldCell) heldCell.textContent = `${held} / ${points.length}`;
  }

  // --- the classes --------------------------------------------------------------
  function kitRows() {
    const t = team();
    const kits = page.loadouts?.kits || {};
    const counts = {};
    for (const bot of page.bots || []) {
      if (bot.team !== t) continue;
      const role = kitClassKey(kits[bot.kit]?.class);
      if (role) counts[role] = (counts[role] || 0) + 1;
    }
    const mine = kitClassKey(kits[page.kitLoadout?.(t, page.deployKit)?.kit]?.class) || page.deployKit;
    if (page.soldier && !page.soldierDead && mine) counts[mine] = (counts[mine] || 0) + 1;
    const rows = [];
    for (const role of page.KITS || []) {
      const kit = page.kitLoadout?.(t, role)?.kit;
      const row = kit ? kits[kit] : null;
      if (!row && role === 'slot5') continue;
      const hit = box()?.querySelector(`.fm-kit[data-kit="${role}"]`);
      if (role === 'slot5' && hit?.style.display === 'none') continue;
      const iconName = row?.kitIcon?.icon ? String(row.kitIcon.icon).split('/').pop().replace(/\.[a-z0-9]+$/i, '').toLowerCase() : null;
      // Local mod (kit-variants.js): a class with a second kit gets a switch
      // between the two, the base's weapon and the variant's.
      const base = row?.variantOf ? kits[row.variantOf] : row;
      const variants = levelVariants(base, page.currentDir).filter(v => kits[v.kit]);
      const options = variants.length
        ? [{ id: '', label: variants[0].base ?? 'Standard' }, ...variants.map(v => ({ id: v.id, label: v.label }))] : null;
      rows.push({
        options, picked: row?.variant ?? '',
        role,
        name: row?.kitName?.text ? titleCase(row.kitName.text) : CLASS_NAMES[role] || role,
        loadout: loadoutLine(row?.items || []),
        icon: iconName ? hudUrl(iconName) : null,
        count: counts[role] || 0,
        chosen: role === page.deployKit,
      });
    }
    return rows;
  }

  function renderClasses(rows) {
    const host = $('.dp-classes');
    const shape = rows.map(r => [r.role, r.name, r.loadout, r.icon, r.picked, (r.options ?? []).map(o => o.id).join(',')].join('|')).join('/');
    if (host.dataset.shape === shape) {
      for (const r of rows) {
        const btn = host.querySelector(`.dp-class[data-role="${r.role}"]`);
        if (!btn) continue;
        btn.setAttribute('aria-pressed', String(r.chosen));
        const count = btn.querySelector('.dp-count b');
        if (count.textContent !== String(r.count)) count.textContent = String(r.count);
      }
      return;
    }
    host.dataset.shape = shape;
    host.innerHTML = rows.map(r => `
      <button type="button" class="dp-class" tabindex="-1" data-role="${r.role}" aria-pressed="${r.chosen}">
        ${r.icon ? `<img alt="" src="${esc(r.icon)}">` : '<span style="width:88px"></span>'}
        <span class="dp-ctext"><b>${esc(r.name)}</b><span class="dp-load">${esc(r.loadout)}</span>${r.options ? `
          <span class="dp-variant" role="group" aria-label="${esc(r.name)} weapon">${r.options.map(o => `<span class="dp-vopt" role="button" data-variant="${esc(o.id)}" aria-pressed="${o.id === r.picked}">${esc(o.label)}</span>`).join('')}</span>` : ''}</span>
        <span class="dp-count"><b>${r.count}</b><small>ON TEAM</small></span>
      </button>`).join('');
  }
  $('.dp-classes').addEventListener('click', e => {
    const btn = e.target.closest('.dp-class');
    if (!btn) return;
    // The switch picks the class's kit and the class with it.
    const opt = e.target.closest('.dp-vopt');
    if (opt) pickVariant(btn.dataset.role, opt.dataset.variant || null);
    press(`.fm-kit[data-kit="${btn.dataset.role}"]`);
  });

  // --- the map ----------------------------------------------------------------------
  let artFor = null;
  function renderArt() {
    const rel = page.extras?.minimap?.image;
    const dir = page.currentDir;
    const key = `${dir}|${rel}`;
    if (key === artFor) return;
    artFor = key;
    const img = $('.dp-art');
    if (rel && dir) img.src = `${page.MAPS_BASE}/${dir}/${rel}${page.bust()}`;
    else img.removeAttribute('src');
  }

  const at = position => {
    const p = position && page.projectToArt?.(position[0], position[2]);
    if (!p || !(p.u >= -0.02 && p.u <= 1.02 && p.v >= -0.02 && p.v <= 1.02)) return null;
    return { x: p.u * MAP_SIZE, y: p.v * MAP_SIZE };
  };

  function marks() {
    const flags = page.flags || [];
    const offered = new Set(page.deployFlagIndices?.() || []);
    const chosen = page.deployChoiceIndex?.() ?? -1;
    const sprites = new Map((page.controlPointSprites?.() || []).map(s => [s.name, s.sprite]));
    const byPoint = new Map();
    flags.forEach((flag, index) => { if (flag.controlPointName) byPoint.set(flag.controlPointName, index); });
    const out = [];
    const shown = new Set();
    for (const cp of page.extras?.controlPoints || []) {
      const p = at(cp.position);
      if (!p) continue;
      const index = byPoint.get(cp.name);
      const spawn = index != null && offered.has(index);
      if (index != null) shown.add(index);
      out.push({
        kind: 'flag', x: p.x, y: p.y, index: spawn ? index : null,
        name: pretty(cp.displayName || cp.name), sprite: hudUrl(sprites.get(cp.name) || 'conp_neutral'),
        base: /^baseflag_/.test(sprites.get(cp.name) || ''), selected: spawn && index === chosen,
      });
    }
    // Spawns no control point carries (a side's unclaimed groups, a ship's
    // deck): a dot per group the side can take, named once.
    for (const index of offered) {
      if (shown.has(index)) continue;
      const flag = flags[index];
      const spots = page.deploySpots?.(flag) || [];
      const group = page.activeDeployGroup?.(flag);
      spots.forEach((spot, i) => {
        const p = at(spot.position);
        if (!p) return;
        out.push({ kind: 'dot', x: p.x, y: p.y, index, group: spot.group ?? null,
                   name: i === 0 ? pretty(flag.name) : null,
                   selected: index === chosen && (spot.group == null || spot.group === group) });
      });
    }
    return out;
  }

  function renderMarks(list) {
    const host = $('.dp-marks');
    const shape = list.map(m => [m.kind, m.x.toFixed(1), m.y.toFixed(1), m.index, m.group, m.name, m.sprite, m.base].join('|')).join('/');
    if (host.dataset.shape === shape) {
      const nodes = host.querySelectorAll('.dp-flag[data-spawn], .dp-dot');
      list.forEach((m, i) => { if (nodes[i]) nodes[i].dataset.selected = String(m.selected); });
      return;
    }
    host.dataset.shape = shape;
    host.innerHTML = list.map(m => (m.kind === 'flag'
      ? `<div class="dp-flag" style="left:${m.x.toFixed(1)}px;top:${m.y.toFixed(1)}px" data-spawn="${m.index != null}" data-selected="${m.selected}" data-base="${m.base}">
           <div class="dp-ring">${m.sprite ? `<img alt="" src="${esc(m.sprite)}">` : ''}${m.index != null ? `<button type="button" class="dp-hit" tabindex="-1" data-index="${m.index}" aria-label="Deploy at ${esc(m.name)}" title="${esc(m.name)}"></button>` : ''}</div>
           </div>`
      : `<button type="button" class="dp-dot" tabindex="-1" style="left:${m.x.toFixed(1)}px;top:${m.y.toFixed(1)}px" data-index="${m.index}" data-group="${m.group ?? ''}" data-selected="${m.selected}" aria-label="Deploy at ${esc(m.name || 'spawn')}" title="${esc(m.name || '')}"></button>`)).join('');
    // No names on the map (the owner, 2026-11-17): a name's plate lay over the
    // spawn dots beside it and took their clicks, and some are the level
    // designer's own working names. The chosen point's name is in the footer,
    // and each marker keeps it as its label and its hover title.
  }
  $('.dp-marks').addEventListener('click', e => {
    const hit = e.target.closest('[data-index]');
    if (!hit) return;
    const group = hit.dataset.group === '' || hit.dataset.group == null ? null : Number(hit.dataset.group);
    if (page.selectDeployFlag(Number(hit.dataset.index), group)) page.playMenuSound?.('ok');
    tick(true);
  });

  // --- the footer -----------------------------------------------------------------
  $('.dp-menu').addEventListener('click', () => page.setEscMenu(true));
  $('.dp-leave:not(.dp-spectate)').addEventListener('click', () => { page.cancelDeploy(); tick(); });
  // Local mod (spectator.js): leave the screen and follow a bot.
  $('.dp-spectate').addEventListener('click', () => { page.cancelDeploy(); tick(); startSpectating(); });
  $('.dp-go').addEventListener('click', () => { press('#deploy-resume'); tick(); });
  $('.dp-suicide').addEventListener('click', () => press('#deploy-suicide'));

  function renderFooter(rows) {
    const rejoin = !!page.deployRejoin;
    $('.dp-leave:not(.dp-spectate)').textContent = rejoin ? 'Back to battle' : 'Free camera';
    $('.dp-spectate').hidden = rejoin || !SPECTATOR.enabled;
    const kit = rows.find(r => r.chosen);
    const index = page.deployChoiceIndex?.() ?? -1;
    const flag = index >= 0 ? page.flags?.[index] : null;
    const where = flag ? pretty(flag.name) : null;
    $('.dp-summary b').textContent = [kit?.name, where].filter(Boolean).join('  ·  ');
    const cd = page.spawnCountdown?.();
    const ready = !!page.worldReady;
    let line = 'Ready to deploy';
    if (!ready) line = 'Loading the battlefield…';
    else if (page.deployWaiting) line = 'Waiting for the server…';
    else if (cd?.countdown > 0) line = `Next wave in ${cd.countdown}s`;
    else if (!flag && !rejoin) line = 'Choose where to deploy';
    else if (rejoin) line = page.deployChange?.() ? 'Changes apply on your next life' : 'You are alive';
    $('.dp-summary span').textContent = line;
    const go = $('.dp-go');
    go.querySelector('span').textContent = rejoin ? 'Resume' : 'Deploy';
    go.disabled = !ready && !rejoin;
    const suicide = $('.dp-suicide');
    suicide.hidden = !rejoin;
    suicide.textContent = page.deployChange?.() ? 'Redeploy now' : 'Suicide';
  }

  // --- the two questions -------------------------------------------------------------
  const modal = $('.dp-modal');
  let modalAnswer = null;
  function showModal({ kicker, title, body, extra = '', yes, no, onAnswer }) {
    const d = modal.querySelector('.ui-dialog');
    d.querySelector('.ui-kicker').textContent = kicker;
    d.querySelector('h2').textContent = title;
    d.querySelector('p').textContent = body;
    d.querySelector('.dp-modal-extra').innerHTML = extra;
    d.querySelector('.ui-yes').textContent = yes;
    d.querySelector('.ui-no').textContent = no;
    modalAnswer = onAnswer;
    modal.hidden = false;
  }
  const closeModal = () => { modal.hidden = true; modalAnswer = null; };
  modal.querySelector('.ui-yes').addEventListener('click', () => { const f = modalAnswer; closeModal(); f?.(true); });
  modal.querySelector('.ui-no').addEventListener('click', () => { const f = modalAnswer; closeModal(); f?.(false); });

  function askSwitch() {
    const own = nationOf(team());
    const them = nationOf(other());
    const counts = teamCounts();
    const diff = counts[other()] - counts[team()];
    const balance = diff <= -2 ? `${them.name} needs players` : diff >= 2 ? `${them.name} has more players` : 'Even teams';
    const sideHtml = (info, n) => `<span class="ui-side">${info.flag ? `<img alt="" src="${info.flag}">` : ''}<span><b>${n} players</b><small>${esc(info.name)}</small></span></span>`;
    showModal({
      kicker: 'Change sides',
      title: `Switch to ${them.name}?`,
      body: `You'll leave ${own.the ? 'the ' : ''}${own.name} and fight for ${them.the ? 'the ' : ''}${them.name}. Your spawn point resets.`,
      extra: `<div class="ui-balance">${sideHtml(own, counts[team()])}<span class="ui-even">${esc(balance)}</span>${sideHtml(them, counts[other()])}</div>`,
      yes: `Stay with ${own.name}`,
      no: `Switch to ${them.name}`,
      onAnswer: stay => {
        if (stay) return;
        press(`.fm-tab[data-team="${other()}"]`);
        preselect(true);
        tick(true);
      },
    });
  }

  // The game's own confirm (`spawning.js` `askConfirm`), asked in this
  // screen's words: a live soldier changing kit or side, or SUICIDE.
  const CONFIRM = {
    team: { title: 'Change sides now?', body: 'Your soldier is killed and you choose a spawn on the other side.' },
    kit: { title: 'Change class now?', body: 'Your soldier is killed and you redeploy with the new class.' },
    suicide: { title: 'Redeploy now?', body: 'Your soldier is killed and you go back to the spawn screen.' },
  };
  let confirmShown = null;
  function syncConfirm() {
    const asked = page.deployConfirm;
    if (!asked) {
      if (confirmShown) { confirmShown = null; if (!modal.hidden) closeModal(); }
      return;
    }
    if (confirmShown === asked) return;
    confirmShown = asked;
    const words = CONFIRM[asked.kind] || { title: 'Are you sure?', body: asked.text };
    showModal({
      kicker: 'Confirm', title: words.title, body: words.body, yes: 'Yes', no: 'No',
      onAnswer: yes => { confirmShown = null; page.answerDeployConfirm(yes); tick(true); },
    });
  }

  // --- a fresh join opens on the side's base -------------------------------------------
  // And so does a side whose chosen spawn is the other side's. The game keeps
  // the selection across a change of side (retail's team handler leaves it),
  // and a commit spawns at it whoever holds it: a live soldier switched over,
  // killed by the switch, came back to this screen on the new side with the
  // old side's base still chosen, and Enter put him there with the old side's
  // kit (the owner, 2026-11-15: "sometimes when I switch sides now, i'll spawn
  // in the same country I switched away from").
  function staleChoice() {
    const index = page.deployChoiceIndex?.() ?? -1;
    return index >= 0 && flagSide(page.flags[index]) !== team();
  }
  function preselect(force = false) {
    if (page.deployRejoin || (!force && !page.deployUnchosen && !staleChoice())) return;
    const offered = page.deployFlagIndices?.() || [];
    const own = offered.filter(i => flagSide(page.flags[i]) === team() && page.flags[i].spawns?.length);
    // With nothing of its own to offer, a stale choice is left for the
    // game's own plate to answer rather than swapped for another side's flag.
    if (!own.length && staleChoice()) return;
    const pick = own.find(i => page.flags[i].uncapturable) ?? own[0] ?? offered[0];
    if (pick != null) page.selectDeployFlag(pick);
  }

  // --- the loop ------------------------------------------------------------------------
  let open = false;
  let last = '';
  /** Up while the spawn screen is, and gone the moment it starts to close:
   *  its pane eases shut over most of a second (`deploy-screen.js`
   *  `deployZTarget`), and DEPLOY must not wait for that. */
  const wanted = () => !!page.deployActive?.() && page.deployZTarget !== 0;
  function tick(force = false) {
    const now = wanted();
    if (now !== open) {
      open = now;
      el.hidden = !open;
      document.body.classList.toggle('ui-modern-deploy', open);
      closeModal();
      if (open) { fitter.fit(); preselect(); force = true; }
    }
    if (!open) return;
    syncConfirm();
    preselect();
    const rows = kitRows();
    const list = marks();
    const sig = JSON.stringify([team(), page.deployKit, page.deployRejoin, page.worldReady, page.deployWaiting,
      page.deployChoiceIndex?.(), page.round?.tickets?.[1], page.round?.tickets?.[2], page.spawnCountdown?.()?.countdown,
      rows.map(r => r.count), list.map(m => [m.sprite, m.selected, m.index]), page.currentDir, page.deployChange?.(),
      // A class's kit picked on its switch (kit-variants.js): the row, its
      // picture and loadout redraw with it, and the summary below.
      rows.map(r => `${r.picked ?? ''}|${r.loadout}|${r.icon ?? ''}`)]);
    if (!force && sig === last) return;
    last = sig;
    renderArt();
    renderHead();
    renderClasses(rows);
    renderMarks(list);
    renderFooter(rows);
  }
  setInterval(tick, 200);
  // Opening and closing are picked up on the next frame, not the next tick.
  const watch = () => { if (wanted() !== open) tick(); requestAnimationFrame(watch); };
  requestAnimationFrame(watch);

  // Escape closes this screen's own question before it reaches the page.
  // Enter takes the dialog's first answer (stay; yes) rather than deploying.
  window.addEventListener('keydown', e => {
    if (!open || modal.hidden) return;
    const enter = e.code === 'Enter' || e.code === 'NumpadEnter';
    if (e.code !== 'Escape' && !enter) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    const f = modalAnswer;
    closeModal();
    if (confirmShown) { confirmShown = null; page.answerDeployConfirm(enter); tick(true); } else f?.(true);
  }, true);

  return { tick, get open() { return open; } };
}
