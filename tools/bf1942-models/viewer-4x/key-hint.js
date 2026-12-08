// Local mod: the key hint over the weapon bar as a weapon comes to hand (the
// owner, 2026-11-25, for the bazooka; 2026-12-07, for the binoculars): key
// caps drawn in CSS and a word beside each. Hidden with the HUD (H), as every
// `bf-hud-note` is (map.html).

/** `parts`: `[[cap, ...], label]` per entry; a cap may hold an HTML entity
 *  (`&uarr;`). Entries are parted by a faint bar. */
export function keyHintHtml(parts) {
  const cap = text => `<span style="display:inline-block;min-width:22px;padding:4px 6px;border-radius:4px;text-align:center;`
    + `border:1px solid rgba(242,234,216,.55);box-shadow:0 2px 0 rgba(242,234,216,.25);letter-spacing:0">${text}</span>`;
  return parts.map(([caps, label]) => `${caps.map(cap).join('')}<span>${label}</span>`)
    .join('<span style="opacity:.35">|</span>');
}

export function createKeyHint(parts) {
  const hint = document.createElement('div');
  hint.setAttribute('aria-hidden', 'true');
  hint.className = 'bf-hud-note';
  hint.style.cssText = 'position:fixed;left:50%;bottom:17%;transform:translateX(-50%);z-index:3;pointer-events:none;'
    + 'display:flex;align-items:center;gap:10px;padding:8px 14px;border-radius:6px;'
    + 'background:rgba(16,17,14,.62);box-shadow:0 0 0 1px rgba(242,234,216,.14) inset;'
    + 'font:600 12px/1 Futura,"Trebuchet MS",sans-serif;letter-spacing:.12em;color:#f2ead8;'
    + 'opacity:0;transition:opacity .35s;white-space:nowrap';
  hint.innerHTML = keyHintHtml(parts);
  document.body.append(hint);
  let timer = 0;
  return {
    el: hint,
    get shown() { return hint.style.opacity === '1'; },
    /** Up for `seconds`, then it fades. */
    show(seconds) {
      hint.style.opacity = '1';
      clearTimeout(timer);
      timer = setTimeout(() => { hint.style.opacity = '0'; }, seconds * 1000);
    },
    hide() {
      clearTimeout(timer);
      if (hint.style.opacity !== '0') hint.style.opacity = '0';
    },
  };
}
