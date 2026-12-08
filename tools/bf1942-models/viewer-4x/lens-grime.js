// Mud on the lens, thrown up by a blast close enough to splash him.
//
// Local mod (INVENTION; retail's camera has no lens at all). The owner asked
// for the Battlefield 3 effect: "out of focus dirt on screen when there's a
// nearby explosion".
//
// HISTORY
//   2026-12-01  DeepSeek's first build was never seen in play: brown blobs and
//               a beige veil in the colours of Berlin's haze, masked out of the
//               middle, cropped by `cover`, and too weak past a few metres.
//   2026-12-03  Rewritten as three fixed sheets (mud trails with rims and
//               glints, dust bokeh, a haze). The owner, after seeing it: too
//               sharp ("the things directly on the lens are very blurred out"),
//               the same pattern every time, no highlights or outer glow,
//               "just brown smudges", and they should go at different speeds
//               and delays and run down the glass at different speeds.
//   2026-12-03  Rewritten again to that brief, below.
//
// HOW IT WORKS NOW
//
// A blast throws a handful of smudges onto the lens, laid out afresh each
// time (Math.random, not a seed). Each smudge is a soft brown blob, blurred
// right through: mud on the glass sits far nearer than the focus, so it has no
// edge at all. No rims, no glints, no dust discs, no veil.
//
// The smudges land mostly low (the earth comes up from the ground) and on the
// side the blast was on, more and bigger the closer it was. Each then lives
// its own life: it holds for a while, runs down the glass at its own pace (a
// few not at all), stretching a little as it runs, and fades over its own
// time, so the lens clears unevenly over two to seven seconds.
//
// The blob shapes are drawn once, in an idle slot after the page starts (a
// dozen 160 px canvases, a few milliseconds). Each smudge on screen is a
// pooled canvas that copies one of them when it lands, turned and stretched
// at random, so two blasts never paint the same lens.
//
// COST. Idle, nothing: the layer is `display: none` and `tick` returns at
// once. While smudges show, one transform and one opacity a smudge a frame,
// both compositor-only; at most `POOL` of them.
//
// KNOBS. `?lensgrime=0` off; `?lensgrimeopacity=` caps a smudge's opacity
// (0..1, default 0.85); `?lensgrimereach=` scales how far a blast reaches
// (default 1: the splash radius times 1.3, plus 2 m). Under `?shots=1`,
// `__lensGrime.state()` and the page's `__lensBlast(metres, radius, side)`
// (map.html), which sets a blast off that far ahead through the page's own
// impact path.

/** Blob shapes drawn at load, and the canvas size of each. */
const SHAPES = 12;
const SHAPE_PX = 160;
/** Most smudges on the lens at once; a new one past this takes the place of
 *  the one closest to gone. */
const POOL = 48;

/** A blob of mud, out of focus. The lobes are drawn solid first, so their
 *  union is one flat blot of even density (a few thinner lobes round it make
 *  it uneven), and the blot is then blurred as a whole: a soft edge round a
 *  flat middle is what dirt far inside the focus looks like. A small core
 *  under a big blur looked like a glowing light instead. Nothing lighter
 *  than the mud itself: no rim, no glint. */
function drawShape(canvas, rnd) {
  const s = canvas.width;
  const flat = document.createElement('canvas');
  flat.width = flat.height = s;
  const f = flat.getContext('2d');
  // A dark brown (the owner: "keep the dirt generally pretty dark"). Red
  // well over green: nearer yellow, a lighter mix read as a warm light on
  // the dark ground.
  const r = 58 + rnd() * 22, g = 40 + rnd() * 12, b = 27 + rnd() * 8;
  const core = s * 0.19;
  const blot = (count, reach, alpha) => {
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2, d = core * reach * rnd();
      const rx = core * (0.5 + rnd() * 0.55), ry = rx * (0.6 + rnd() * 0.5);
      f.fillStyle = `rgba(${r | 0},${g | 0},${b | 0},${alpha})`;
      f.beginPath();
      f.ellipse(s / 2 + Math.cos(a) * d, s / 2 + Math.sin(a) * d, rx, ry, rnd() * Math.PI, 0, Math.PI * 2);
      f.fill();
    }
  };
  f.globalCompositeOperation = 'lighter';
  blot(2 + Math.floor(rnd() * 3), 1.1, 0.35);           // thin film round it
  f.globalCompositeOperation = 'source-over';
  blot(2 + Math.floor(rnd() * 4), 0.6, 1);              // the blot itself
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, s, s);
  ctx.filter = `blur(${(s * (0.04 + rnd() * 0.035)).toFixed(1)}px)`;
  ctx.globalAlpha = 0.8 + rnd() * 0.15;
  ctx.drawImage(flat, 0, 0);
  ctx.globalAlpha = 1;
  ctx.filter = 'none';
}

/** A normal deviate (Box-Muller), for the smudges' scatter. */
function gauss() {
  const u = 1 - Math.random(), v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/**
 * The lens grime layer.
 *
 * `hit(at, radius, camera, opts)` takes a blast's world point, its splash
 * radius and the camera that saw it (three's camera: `.position` and
 * `.matrixWorldInverse`); `opts.groundAt(x, z)`, when given, is the ground's
 * height, so an air burst throws nothing. `tick(dt, camera)` moves and fades
 * the smudges; `clear()` wipes the lens.
 */
export function createLensGrime(parent = null) {
  const params = typeof location !== 'undefined'
    ? new URLSearchParams(location.search) : new URLSearchParams();
  const on = params.get('lensgrime') !== '0';
  const num = (key, lo, hi, dflt) => {
    const v = Number(params.get(key));
    return params.has(key) && Number.isFinite(v) && v >= lo && v <= hi ? v : dflt;
  };
  const maxOpacity = num('lensgrimeopacity', 0, 1, 0.85);
  const reachScale = num('lensgrimereach', 0.2, 5, 1);
  /** A blast reaches its splash radius times this, plus `REACH_PLUS` m. */
  const REACH_PER_RADIUS = 1.3;
  const REACH_PLUS = 2;
  const RISE = 0.08;        // s: a smudge lands at once
  /** A move of the camera past this in one frame is a cut (a respawn, a
   *  seat change, a teleport): the lens is wiped. */
  const CUT_METRES = 25;

  const host = parent || document.body;
  const root = document.createElement('div');
  root.id = 'lens-grime';
  root.setAttribute('aria-hidden', 'true');
  root.style.display = 'none';
  host.append(root);

  const shapes = [];
  let built = false;
  function build() {
    if (built || !on) return;
    built = true;
    for (let i = 0; i < SHAPES; i++) {
      const c = document.createElement('canvas');
      c.width = c.height = SHAPE_PX;
      drawShape(c, Math.random);
      shapes.push(c);
    }
  }
  if (on) {
    const idle = globalThis.requestIdleCallback ?? (fn => setTimeout(fn, 1500));
    idle(() => build(), { timeout: 8000 });
  }

  /** The smudges: a pooled canvas each, and its own timings. */
  const pool = [];
  const live = [];
  let active = false;
  let hits = 0;
  const lastEye = { x: NaN, y: NaN, z: NaN };

  function element() {
    const el = pool.pop();
    if (el) return el;
    const c = document.createElement('canvas');
    c.width = c.height = SHAPE_PX;
    c.className = 'lens-grime-smudge';
    root.append(c);
    return c;
  }

  /** How much of a smudge shows at `t` s after it landed, 0..1. */
  function shown(m) {
    const rise = Math.min(1, m.t / RISE);
    const f = Math.min(1, Math.max(0, (m.t - m.hold) / m.fade));
    return rise * (1 - f * f * (3 - 2 * f));
  }

  /** The blast's point across the camera: + to the right. */
  function sideOf(x, y, z, camera) {
    const m = camera?.matrixWorldInverse?.elements;
    if (!m) return 0;
    const px = x - camera.position.x, py = y - camera.position.y, pz = z - camera.position.z;
    const vx = m[0] * px + m[4] * py + m[8] * pz;
    const vz = m[2] * px + m[6] * py + m[10] * pz;
    return vx / Math.max(1, Math.hypot(vx, vz));
  }

  function hit(at, radius, camera, opts = {}) {
    if (!on || !at || !camera?.position) return 0;
    const x = at[0] ?? at.x, y = at[1] ?? at.y, z = at[2] ?? at.z;
    if (![x, y, z].every(Number.isFinite)) return 0;
    const eye = camera.position;
    const r = Math.max(0, Number(radius) || 0);
    const distance = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
    const range = (r * REACH_PER_RADIUS + REACH_PLUS) * reachScale;
    if (!(distance < range)) return 0;
    // Strong inside the splash, a trace at its edge: a grenade (10 m) gives
    // about 0.7 at 5 m and 0.4 at 10 m. A small blast throws less.
    const size = Math.min(1, 0.45 + r / 8);
    const s = Math.pow(1 - distance / range, 0.75) * size;
    if (s < 0.06) return 0;
    // A burst in the air (flak, a shell's fuse high up) throws no earth.
    const ground = opts.groundAt?.(x, z);
    if (Number.isFinite(ground) && y - ground > 4) return 0;
    if (!built) build();
    const box = host.getBoundingClientRect();
    const W = box.width || innerWidth, H = box.height || innerHeight;
    // Where the earth comes from: low, on the blast's side.
    const side = sideOf(x, y, z, camera);
    const cx = 0.5 + side * 0.3, cy = 0.66;
    const n = Math.round(6 + 18 * s + Math.random() * 4);
    for (let i = 0; i < n; i++) {
      let u, v;
      for (let tries = 0; tries < 4; tries++) {
        const wide = Math.random() < 0.25;
        u = wide ? Math.random() : cx + gauss() * 0.24;
        v = wide ? 0.15 + Math.random() * 0.85 : cy + gauss() * 0.24;
        // Keep the crosshair clear.
        if (Math.hypot((u - 0.5) * W, (v - 0.5) * H) > H * 0.13) break;
      }
      u = Math.min(1.05, Math.max(-0.05, u));
      v = Math.min(1.08, Math.max(0.05, v));
      // Most small, a few big; all bigger for a close blast. The blob fills
      // about half its canvas, so the canvas is twice the smudge.
      const d = H * (0.04 + 0.15 * Math.pow(Math.random(), 2)) * (0.7 + 0.5 * s) * 2;
      let m;
      if (live.length >= POOL) {
        // Take the place of the one closest to gone.
        let k = 0;
        for (let j = 1; j < live.length; j++) if (shown(live[j]) < shown(live[k])) k = j;
        m = live.splice(k, 1)[0];
      } else {
        m = { el: element() };
      }
      const ctx = m.el.getContext('2d');
      ctx.clearRect(0, 0, SHAPE_PX, SHAPE_PX);
      ctx.drawImage(shapes[Math.floor(Math.random() * shapes.length)], 0, 0);
      m.el.style.width = m.el.style.height = `${d.toFixed(1)}px`;
      m.x = u * W - d / 2;
      m.y = v * H - d / 2;
      m.d = d;
      m.rot = Math.random() * 360;
      m.sx = (Math.random() < 0.5 ? -1 : 1) * (0.8 + Math.random() * 0.5);
      m.peak = maxOpacity * (0.6 + Math.random() * 0.4) * Math.min(1, 0.5 + s);
      m.t = 0;
      // Its own hold and fade: the lens clears unevenly.
      m.hold = (0.3 + Math.random() * 2.4) * (0.6 + 0.6 * s);
      m.fade = 0.8 + Math.random() * 3;
      // And its own run down the glass: some stay, most run, a few fast.
      // Speed in shares of the frame's height a second, reached after `ease`.
      const k = Math.random();
      m.speed = k < 0.25 ? 0 : (0.008 + 0.07 * Math.pow(Math.random(), 1.6)) * H;
      m.start = 0.2 + Math.random() * 1.6;
      m.ease = 0.4 + Math.random() * 0.8;
      m.run = 0;
      m.lastT = m.lastO = '';
      live.push(m);
    }
    hits++;
    if (!active) {
      active = true;
      root.style.display = '';
    }
    return s;
  }

  function tick(dt, camera = null) {
    if (!active) return 0;
    const step = Math.min(Math.max(Number(dt) || 0, 0), 0.25);
    // A cut wipes the lens: a new life starts clean.
    const eye = camera?.position;
    if (eye) {
      const moved = Math.hypot(eye.x - lastEye.x, eye.y - lastEye.y, eye.z - lastEye.z);
      lastEye.x = eye.x; lastEye.y = eye.y; lastEye.z = eye.z;
      if (moved > CUT_METRES) { clear(); return 0; }
    }
    let most = 0;
    for (let i = live.length - 1; i >= 0; i--) {
      const m = live[i];
      m.t += step;
      if (m.t > m.hold + m.fade) {
        m.el.style.opacity = '0';
        pool.push(m.el);
        live.splice(i, 1);
        continue;
      }
      if (m.speed > 0 && m.t > m.start) {
        const pace = Math.min(1, (m.t - m.start) / m.ease);
        m.run += m.speed * pace * step;
      }
      const o = shown(m) * m.peak;
      most = Math.max(most, o);
      // Running, it draws out a little along the way it goes.
      const stretch = 1 + Math.min(0.5, m.run / m.d * 1.5);
      const tf = `translate(${m.x.toFixed(1)}px,${(m.y + m.run).toFixed(1)}px) `
        + `scale(${m.sx.toFixed(3)},${stretch.toFixed(3)}) rotate(${m.rot.toFixed(1)}deg)`;
      const op = o.toFixed(3);
      if (tf !== m.lastT) { m.el.style.transform = tf; m.lastT = tf; }
      if (op !== m.lastO) { m.el.style.opacity = op; m.lastO = op; }
    }
    if (!live.length) { clear(); return 0; }
    return most;
  }

  function clear() {
    for (const m of live) {
      m.el.style.opacity = '0';
      pool.push(m.el);
    }
    live.length = 0;
    active = false;
    root.style.display = 'none';
    lastEye.x = lastEye.y = lastEye.z = NaN;
  }

  return {
    hit,
    tick,
    clear,
    element: root,
    state: () => ({ on, built, active, hits, smudges: live.length,
      most: +live.reduce((a, m) => Math.max(a, shown(m) * m.peak), 0).toFixed(3),
      maxOpacity, reachScale }),
  };
}
