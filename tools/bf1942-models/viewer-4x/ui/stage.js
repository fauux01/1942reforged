// The new front end's screens are laid out on a 1920x1080 stage, the Figma
// frames' own size, and scaled to the window uniformly (the owner: do not
// stretch the GUI, do it like the in-game HUD). Backgrounds bleed past the
// stage; everything on it keeps its proportions.

export const STAGE_W = 1920;
export const STAGE_H = 1080;

let styled = false;

/** Load `ui/theme.css` once, from wherever the page is. */
export function useTheme() {
  if (styled) return;
  styled = true;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('./theme.css', import.meta.url).href;
  document.head.append(link);
}

/** Local mod (features/multiplayer-options-credits-design, "Phone
 *  layouts"): a phone held sideways, where the 1920 x 1080 stage would be a
 *  third of its size. The theme's phone rules use the same query. */
export const PHONE_QUERY = '(orientation: landscape) and (max-height: 520px)';
export const isPhone = () => { try { return matchMedia(PHONE_QUERY).matches; } catch { return false; } };

/** Keep `stage` (a 1920x1080 box) scaled and centred in `host`.
 *
 *  `fill`: the stage takes the whole window instead, at the same uniform
 *  scale, so a screen whose parts are anchored to its edges (`left`,
 *  `right`, `bottom`) keeps them at the window's corners with the standard
 *  margins, whatever its shape (the owner, 2026-11-15, on the briefing). */
export function fitStage(host, stage, { fill = false, phone = false } = {}) {
  const fit = () => {
    // Local mod (`ui/phone-bar.js`): a screen with a phone layout is not
    // scaled on a phone held sideways; the theme lays its parts out in the
    // phone's own pixels.
    if (phone && isPhone()) {
      stage.style.transform = ''; stage.style.width = ''; stage.style.height = '';
      return;
    }
    const w = host.clientWidth || window.innerWidth;
    const h = host.clientHeight || window.innerHeight;
    const s = Math.min(w / STAGE_W, h / STAGE_H) || 1;
    if (fill) {
      stage.style.width = `${w / s}px`;
      stage.style.height = `${h / s}px`;
      stage.style.transform = `scale(${s})`;
      return;
    }
    stage.style.transform = `translate(${(w - STAGE_W * s) / 2}px, ${(h - STAGE_H * s) / 2}px) scale(${s})`;
  };
  fit();
  const observer = new ResizeObserver(fit);
  observer.observe(host);
  // A hidden screen gets no ResizeObserver callback; the window's own resize
  // refits it too, so it is right when it next shows.
  window.addEventListener('resize', fit);
  return { fit, stop: () => { observer.disconnect(); window.removeEventListener('resize', fit); } };
}

/** Local mod: where OPTIONS > GAME keeps the menu and HUD style
 *  ('modern' or 'classic'; absent is modern). */
export const UI_STYLE_KEY = 'bf42-ui-style';

/** The stored style, 'modern' unless the player chose 'classic'. */
export function storedUiStyle() {
  try { return globalThis.localStorage?.getItem(UI_STYLE_KEY) === 'classic' ? 'classic' : 'modern'; } catch { return 'modern'; }
}

/** The new screens are the default; `?classicui=1` brings back the game's
 *  own menu, loading picture, briefing and spawn screen, and so does
 *  choosing Classic in OPTIONS > GAME (`?classicui=0` overrides that). */
export function modernUi(params = new URLSearchParams(location.search)) {
  const v = params.get('classicui');
  if (v === '1' || v === 'true') return false;
  if (v === '0' || v === 'false') return true;
  return storedUiStyle() !== 'classic';
}

/** Escape text for innerHTML. */
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
