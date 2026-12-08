// Local mod: what the player just got points for, at the top middle of the
// screen (features/match-bonus). The owner, 2026-11-22: "There should be a
// text at the top middle saying what you got points for and how many points
// you got."
//
// One line an award ("KILL +3", "LONG SHOT 540 m +2", "ASSIST +1"), newest at
// the bottom, each held `hold` seconds and faded out; at most `max` at once.
// A loss (a team kill) is drawn in red. Plain DOM over the canvas, the HUD's
// own type (Trebuchet MS); `pointer-events: none`, so it never takes a click.

export const POINTS_BANNER = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('pointstext') !== '0',
  /** Seconds a line stays before it fades. */
  hold: 2.6,
  /** Lines at once; the oldest goes first. */
  max: 5,
};

const STYLE = `
.pts-banner { position: fixed; left: 50%; top: 13%; transform: translateX(-50%);
  display: flex; flex-direction: column; align-items: center; gap: 3px;
  pointer-events: none; z-index: 40; font-family: 'Trebuchet MS', 'Lucida Grande', sans-serif; }
.pts-line { display: flex; align-items: baseline; gap: 10px; padding: 3px 12px;
  border-radius: 3px; background: rgba(12, 14, 10, .42);
  font-size: 15px; letter-spacing: .08em; text-transform: uppercase; color: #f1f2e9;
  text-shadow: 0 1px 2px rgba(0, 0, 0, .8);
  animation: pts-in .18s ease-out both; transition: opacity .45s ease, transform .45s ease; }
.pts-line.pts-out { opacity: 0; transform: translateY(-6px); }
.pts-line b { font-weight: bold; color: #d4df97; letter-spacing: .04em; }
.pts-line.pts-loss b { color: #e0705c; }
@keyframes pts-in { from { opacity: 0; transform: translateY(6px) scale(.96); } to { opacity: 1; transform: none; } }
@media (max-width: 640px) { .pts-banner { top: 11%; } .pts-line { font-size: 12px; padding: 2px 8px; } }
`;

/** `parent`: where the stack goes (the page's body). */
export function createPointsBanner(parent = typeof document !== 'undefined' ? document.body : null) {
  if (!POINTS_BANNER.on || !parent) return { push() {}, clear() {}, lines: () => [] };
  const doc = parent.ownerDocument ?? document;
  if (!doc.getElementById('pts-banner-style')) {
    const style = doc.createElement('style');
    style.id = 'pts-banner-style';
    style.textContent = STYLE;
    doc.head.appendChild(style);
  }
  const box = doc.createElement('div');
  box.className = 'pts-banner';
  box.setAttribute('aria-live', 'polite');
  parent.appendChild(box);

  function drop(line) {
    if (line.dataset.out) return;
    line.dataset.out = '1';
    line.classList.add('pts-out');
    setTimeout(() => line.remove(), 500);
  }

  return {
    /** One award: `label` and its `points` (negative for a loss). */
    push(label, points) {
      if (!Number.isFinite(points) || points === 0) return;
      const line = doc.createElement('div');
      line.className = points < 0 ? 'pts-line pts-loss' : 'pts-line';
      const name = doc.createElement('span');
      name.textContent = label;
      const value = doc.createElement('b');
      value.textContent = points > 0 ? `+${points}` : `${points}`;
      line.append(name, value);
      box.appendChild(line);
      const live = [...box.children].filter(el => !el.dataset.out);
      for (let i = 0; i < live.length - POINTS_BANNER.max; i++) drop(live[i]);
      setTimeout(() => drop(line), POINTS_BANNER.hold * 1000);
    },
    clear() { for (const el of [...box.children]) el.remove(); },
    /** The lines showing, for the test hook. */
    lines: () => [...box.children].filter(el => !el.dataset.out).map(el => el.textContent),
  };
}
