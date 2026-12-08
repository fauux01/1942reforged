// Local mod: the combat audio's live tuning panel (features/combat-audio).
//
// Developer only: `?audiodebug` opens it with the page, F7 toggles it. Every
// slider writes `COMBAT_AUDIO.tune` (combat-audio.js), which the next shot
// reads; nothing here builds audio nodes. The tables themselves (the bands,
// the attack, the environments) are plain data at the top of combat-audio.js.

const FONT = "'Trebuchet MS', 'Lucida Grande', sans-serif";

/** Sliders: key, label, min, max, step, and how the value reads. */
const SLIDERS = [
  ['simDistance', 'Simulated distance (0 = real)', 0, 2000, 10, v => (v ? `${v} m` : 'off')],
  ['attenuation', 'Distance attenuation', 0.4, 1.6, 0.05, v => `x${v.toFixed(2)}`],
  ['cutoff', 'Filter cutoff', 0.4, 2.5, 0.05, v => `x${v.toFixed(2)}`],
  ['transient', 'Transient softening', 0, 2, 0.05, v => `x${v.toFixed(2)}`],
  ['wet', 'Direct / reflected mix', 0, 3, 0.05, v => `x${v.toFixed(2)} reflected`],
  ['echo', 'Echo strength', 0, 3, 0.05, v => `x${v.toFixed(2)}`],
  ['echoDelay', 'Reflection delay', 0.3, 2.5, 0.05, v => `x${v.toFixed(2)}`],
  ['decay', 'Environmental decay', 0.3, 2.5, 0.05, v => `x${v.toFixed(2)}`],
  ['occlusion', 'Occlusion strength', 0, 1.6, 0.05, v => `x${v.toFixed(2)}`],
  ['rumble', 'Explosion bass / rumble', 0, 3, 0.05, v => `x${v.toFixed(2)}`],
  ['delay', 'Propagation delay', 0, 1.5, 0.05, v => (v ? `x${v.toFixed(2)}` : 'off')],
];

/**
 * `combat` (createCombatAudio's), `config` (COMBAT_AUDIO), `environments`
 * (ENVIRONMENTS' names), `playReference()` (the reference recording, or
 * null). Returns `{ toggle, element }`.
 */
export function createCombatAudioPanel({ combat, config, environments = [], playReference = null, document: doc = document }) {
  const tune = config.tune;
  const el = doc.createElement('div');
  el.id = 'combat-audio-panel';
  el.style.cssText = `position:fixed;right:12px;top:72px;z-index:9999;width:300px;max-height:calc(100vh - 96px);overflow:auto;
    background:rgba(18,20,16,0.92);color:#e8e2cc;font:12px ${FONT};border:1px solid rgba(232,226,204,0.25);
    border-radius:6px;padding:10px 12px;display:none;box-shadow:0 6px 24px rgba(0,0,0,0.5);user-select:none;`;
  const h = (tag, css, text) => { const n = doc.createElement(tag); if (css) n.style.cssText = css; if (text != null) n.textContent = text; return n; };
  const title = h('div', 'font-weight:bold;font-size:13px;margin-bottom:6px;display:flex;justify-content:space-between;', 'Combat audio');
  const close = h('span', 'cursor:pointer;opacity:0.7;', 'F7');
  title.append(close);
  el.append(title);

  const defaults = { ...tune };
  for (const [key, label, min, max, step, fmt] of SLIDERS) {
    const row = h('div', 'margin:6px 0;');
    const top = h('div', 'display:flex;justify-content:space-between;opacity:0.9;');
    const name = h('span', '', label);
    const val = h('span', 'opacity:0.8;', fmt(tune[key]));
    top.append(name, val);
    const input = doc.createElement('input');
    input.type = 'range'; input.min = min; input.max = max; input.step = step; input.value = tune[key];
    input.style.cssText = 'width:100%;margin:2px 0 0;';
    input.addEventListener('input', () => {
      tune[key] = Number(input.value);
      val.textContent = fmt(tune[key]);
      if (key === 'decay' || key === 'echoDelay') combat.refresh();
    });
    input.addEventListener('dblclick', () => { tune[key] = defaults[key]; input.value = tune[key]; val.textContent = fmt(tune[key]); combat.refresh(); });
    row.append(top, input);
    el.append(row);
  }

  // Environment and the A/B.
  const envRow = h('div', 'margin:8px 0;display:flex;gap:6px;align-items:center;');
  envRow.append(h('span', '', 'Environment'));
  const sel = doc.createElement('select');
  sel.style.cssText = `flex:1;background:#2a2c24;color:#e8e2cc;border:1px solid #555;font:12px ${FONT};`;
  for (const n of ['auto', ...environments]) { const o = doc.createElement('option'); o.value = n; o.textContent = n; sel.append(o); }
  sel.value = tune.preset ?? 'auto';
  sel.addEventListener('change', () => { tune.preset = sel.value; combat.refresh(); });
  envRow.append(sel);
  el.append(envRow);

  const button = (label, fn) => {
    const b = h('button', `margin:3px 4px 3px 0;padding:4px 8px;background:#3a3d30;color:#e8e2cc;border:1px solid #6b6b55;
      border-radius:3px;font:12px ${FONT};cursor:pointer;`, label);
    b.addEventListener('click', e => { e.stopPropagation(); fn(b); });
    return b;
  };
  const ab = button('A/B: processed', b => {
    tune.raw = !tune.raw;
    b.textContent = tune.raw ? 'A/B: ORIGINAL (level-matched)' : 'A/B: processed';
    b.style.background = tune.raw ? '#6b4a2a' : '#3a3d30';
  });
  el.append(ab);

  el.append(h('div', 'margin-top:8px;opacity:0.75;', 'Test ahead of you (simulated distance, else 300 m)'));
  const tests = h('div', '');
  tests.append(
    button('MG burst', () => combat.test('mg')),
    button('SMG burst', () => combat.test('smg')),
    button('Rifle', () => combat.test('rifle')),
    button('Cannon', () => combat.test('cannon')),
    button('Grenade', () => combat.test('grenade')),
    button('Explosion', () => combat.test('blast')),
  );
  el.append(tests);
  let auto = null;
  const autoBtn = button('Auto firefight: off', b => {
    if (auto) { clearInterval(auto); auto = null; b.textContent = 'Auto firefight: off'; return; }
    const kinds = ['mg', 'smg', 'rifle', 'mg', 'rifle'];
    let n = 0;
    auto = setInterval(() => {
      combat.test(kinds[n++ % kinds.length]);
      if (n % 7 === 0) combat.test('blast');
    }, 900);
    b.textContent = 'Auto firefight: on';
  });
  el.append(autoBtn);
  if (playReference) el.append(button('Reference: real distant SMG', () => playReference()));

  const info = h('pre', 'margin:8px 0 0;font:11px Menlo, monospace;white-space:pre-wrap;opacity:0.85;line-height:1.35;');
  el.append(info);
  doc.body.append(el);

  let timer = null;
  function paint() {
    const s = combat.stats;
    const l = s.last;
    const env = combat.environment;
    info.textContent = [
      `voices ${s.voices} (blasts ${s.blastVoices}) / ${config.maxVoices}  on the way ${s.pending}`,
      `shots ${s.shots}  blasts ${s.blasts}  started ${s.started}`,
      `dropped ${s.dropped}  stolen ${s.stolen}  deferred ${s.deferred ?? 0}`,
      `suspended ${s.suspended}  gap ${s.gap}  rays ${s.rays}`,
      `context ${s.context} ${s.sampleRate ?? ''} Hz  latency ${s.latencyMs ?? '?'} ms`,
      `js ${s.jsMsPerVoice} ms / voice`,
      `env ${s.env}${env ? `  walls ${env.closed}` : ''}`,
      l ? `last ${l.kind} ${l.d} m  ${l.band}` : 'last -',
      l ? `  direct ${l.direct}  wet ${l.wet}${l.rumble != null ? `  rumble ${l.rumble}` : ''}` : '',
      l ? `  occluded ${l.occluded}  attack ${l.attackMs ?? '-'} ms  delay ${l.delay} s${l.raw ? '  RAW' : ''}` : '',
    ].join('\n');
  }
  function toggle(on = el.style.display === 'none') {
    el.style.display = on ? 'block' : 'none';
    clearInterval(timer);
    if (on) { paint(); timer = setInterval(paint, 250); }
  }
  close.addEventListener('click', () => toggle(false));
  doc.addEventListener('keydown', e => {
    if (e.code === 'F7') { e.preventDefault(); toggle(); }
  });
  for (const ev of ['pointerdown', 'mousedown', 'keydown', 'wheel']) el.addEventListener(ev, e => e.stopPropagation());
  return { toggle, element: el };
}
