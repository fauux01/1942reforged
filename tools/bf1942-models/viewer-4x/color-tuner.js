// Local mod: live film grading and lens controls, opened with ?colortune=1.
import { COLOR_PRESETS, COLOR_SLIDERS, VIGNETTE_SLIDERS } from './color-grade.js';

export function createColorTuner(grade, { releaseInput = () => {} } = {}) {
  const panel = document.createElement('aside');
  panel.id = 'color-tuner';
  panel.setAttribute('aria-label', 'Color correction tuner');
  const style = document.createElement('style');
  style.textContent = `
    #color-tuner { position:fixed;right:16px;top:100px;z-index:99999;width:288px;
      max-width:calc(100vw - 48px);max-height:calc(100vh - 120px);overflow:auto;
      padding:12px;background:rgba(16,18,21,.94);color:#eae5d9;border:1px solid #8a7951;
      border-radius:6px;font:12px/1.5 'Trebuchet MS','Lucida Grande','Lucida Sans Unicode',sans-serif;pointer-events:auto; }
    #color-tuner * { box-sizing:border-box; }
    #color-tuner header { display:flex;align-items:center;justify-content:space-between;gap:8px; }
    #color-tuner strong,#color-tuner summary { color:#ffd87a; }
    #color-tuner label { display:block;margin-top:7px; }
    #color-tuner output { float:right;font-variant-numeric:tabular-nums;color:#ffd87a; }
    #color-tuner input[type=range] { display:block;width:100%;accent-color:#dfbb66; }
    #color-tuner input[type=color] { width:40px;height:25px;padding:1px;vertical-align:middle;margin-left:8px; }
    #color-tuner button,#color-tuner select { border:1px solid #68604e;border-radius:3px;
      padding:5px 7px;background:#282b30;color:#f1e9d8;font:inherit;cursor:pointer; }
    #color-tuner select { width:100%;margin-top:3px; }
    #color-tuner button:focus-visible,#color-tuner input:focus-visible,#color-tuner select:focus-visible,
    #color-tuner summary:focus-visible { outline:2px solid #ffd87a;outline-offset:2px; }
    #color-tuner button[aria-pressed=true] { background:#d3b260;color:#16181c; }
    #color-tuner details { border-top:1px solid #514a3e;margin-top:10px;padding-top:8px; }
    #color-tuner summary { cursor:pointer; }
    #color-tuner p { margin:6px 0;color:#bdbbb5; }
    #color-tuner .ct-actions { display:flex;gap:6px;margin-top:10px; }
    #color-tuner .ct-actions button { flex:1; }
    #color-tuner [data-status] { min-height:18px; }
    #color-tuner textarea { width:100%;height:100px;color:inherit;background:#1d2025; }
    body.bf-cinematic #color-tuner { visibility:hidden !important; }
  `;
  const slider = ([key, label, min, max, step]) => `<label>${label}<output data-value="${key}"></output>
    <input aria-label="${label}" data-key="${key}" type="range" min="${min}" max="${max}" step="${step}"></label>`;
  panel.innerHTML = `
    <header><strong>COLOR / FILM</strong><button data-action="fold" aria-expanded="true">Minimize</button></header>
    <div data-body>
      <p data-map></p>
      <button data-action="compare" aria-pressed="false">Before / after: AFTER</button>
      <label>Film preset<select aria-label="Film preset">
        ${Object.entries(COLOR_PRESETS).map(([key, p]) => `<option value="${key}">${p.label}</option>`).join('')}
        <option value="custom" disabled>Custom</option>
      </select></label>
      <p data-description></p>
      ${COLOR_SLIDERS.slice(0, 4).map(slider).join('')}
      <details><summary>Color balance &amp; film tones</summary>
        ${COLOR_SLIDERS.slice(4, 8).map(slider).join('')}
        <label>Shadow color<input type="color" aria-label="Shadow color" data-color="shadowColor"></label>
        ${slider(COLOR_SLIDERS[8])}
        <label>Highlight color<input type="color" aria-label="Highlight color" data-color="highlightColor"></label>
        ${slider(COLOR_SLIDERS[9])}
      </details>
      <details open><summary>Vignette / lens</summary>
        ${VIGNETTE_SLIDERS.map(slider).join('')}
        <p>First-person controls appear in the first-person view. Set both darkness and overall multiplier to 0 for no cosmetic vignette.</p>
      </details>
      <div class="ct-actions"><button data-action="reset">Reset map</button><button data-action="copy">Copy settings</button></div>
      <p data-status role="status">Changes save for this map in this browser.</p>
      <textarea aria-label="Copyable color settings" readonly hidden></textarea>
      <p>Alt+C releases the mouse for tuning. Click the game to play. H hides the HUD and tuners.</p>
    </div>`;
  document.head.appendChild(style);
  document.body.appendChild(panel);
  const status = panel.querySelector('[data-status]');
  const select = panel.querySelector('select');
  const compare = panel.querySelector('[data-action="compare"]');
  const sliders = [...panel.querySelectorAll('[data-key]')];
  const colors = [...panel.querySelectorAll('[data-color]')];
  const outputs = Object.fromEntries([...panel.querySelectorAll('[data-value]')].map(el => [el.dataset.value, el]));
  const sync = () => {
    panel.querySelector('[data-map]').textContent = grade.level || 'Loading map…';
    select.value = grade.settings.preset;
    panel.querySelector('[data-description]').textContent = COLOR_PRESETS[grade.settings.preset]?.description ?? 'Your custom film grade.';
    for (const el of sliders) {
      const k = el.dataset.key;
      el.value = grade.settings[k];
      outputs[k].textContent = grade.settings[k].toFixed(Number(el.step) < 0.01 ? 3 : 2);
    }
    for (const el of colors) el.value = grade.settings[el.dataset.color];
    compare.setAttribute('aria-pressed', String(grade.bypass));
    compare.textContent = `Before / after: ${grade.bypass ? 'BEFORE' : 'AFTER'}`;
  };
  const saved = ok => { status.textContent = ok ? 'Saved for this map in this browser.' : 'Applied for this session. Browser storage unavailable.'; };
  const focusTuner = e => {
    if (e.code !== 'KeyC' || !e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
    e.preventDefault(); e.stopImmediatePropagation();
    releaseInput();
    panel.querySelector('[data-body]').hidden = false;
    const fold = panel.querySelector('[data-action="fold"]');
    fold.textContent = 'Minimize'; fold.setAttribute('aria-expanded', 'true');
    select.focus();
  };
  document.addEventListener('keydown', focusTuner, true);
  grade.onChange = sync;
  sync();
  select.addEventListener('change', () => { grade.bypass = false; saved(grade.preset(select.value)); });
  for (const el of sliders) el.addEventListener('input', () => {
    grade.bypass = false;
    const k = el.dataset.key;
    saved(grade.update({ [k]: Number(el.value), ...(k === 'strength' || VIGNETTE_SLIDERS.some(([v]) => v === k) ? {} : { preset: 'custom' }) }));
  });
  for (const el of colors) el.addEventListener('input', () => {
    grade.bypass = false;
    saved(grade.update({ [el.dataset.color]: el.value, preset: 'custom' }));
  });
  panel.addEventListener('click', async e => {
    const action = e.target.closest('button')?.dataset.action;
    if (action === 'compare') { grade.bypass = !grade.bypass; sync(); }
    if (action === 'reset') { saved(grade.reset()); panel.querySelector('textarea').hidden = true; }
    if (action === 'fold') {
      const body = panel.querySelector('[data-body]');
      body.hidden = !body.hidden;
      e.target.textContent = body.hidden ? 'Expand' : 'Minimize';
      e.target.setAttribute('aria-expanded', String(!body.hidden));
    }
    if (action === 'copy') {
      const text = JSON.stringify({ map: grade.level, ...grade.settings }, null, 2);
      try { await navigator.clipboard.writeText(text); status.textContent = 'Settings copied.'; }
      catch {
        const area = panel.querySelector('textarea');
        area.hidden = false; area.value = text; area.focus(); area.select();
        status.textContent = 'Copy the selected settings below.';
      }
    }
  });
  // Do not let slider/keyboard use fire weapons, move the player, or lock
  // the pointer. Leave native keyboard operation and scrolling intact.
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'wheel', 'keydown', 'keyup']) {
    panel.addEventListener(type, e => {
      if ((type === 'keydown' || type === 'keyup') && e.target.tagName !== 'TEXTAREA'
          && (e.code === 'KeyH' || e.code === 'Escape')) return;
      e.stopPropagation();
    });
  }
  return { dispose() { document.removeEventListener('keydown', focusTuner, true); grade.onChange = null; panel.remove(); style.remove(); } };
}
