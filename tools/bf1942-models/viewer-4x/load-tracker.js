// Local mod (features/modern-front-end): what a level load actually fetches,
// for the new loading screen.
//
// The load overlay's own steps (`progress.js`) know three things by name: the
// level report, the scene glb and the level's loose textures. Everything the
// level pulls in after the scene (the vehicles' and soldiers' models, the
// weapons, the sounds, the shared textures, the shader warm-up) was not on the
// bar at all: the scene filled 83 % of it on Berlin in a second and a half, the
// bar then sat there for five seconds, and the byte count was the scene's
// alone, which a cached load read as all of it (the owner, 2026-11-15).
//
// This watches every file the page fetches while a load is open (fetch and
// `<img>` starts, and the browser's own resource timing for each one done:
// its URL and size), and remembers, per level, what the last load of it took:
// how many files, how many bytes, how long the network and the warm-up after
// it ran. The next load of that level has a real total to count against; a
// first load counts against what has been asked for so far.

const KEY = 'bf42-load-manifest';
const NET_SHARE = 0.45;          // of the bar: the files; the rest the build
const IDLE_MS = 500;             // nothing in flight this long: the network is done
/** The level's build after its scene arrives (`level-load.js` `load.phase`),
 *  in order, with a first load's guess at each (ms; Berlin, 2026-11-15). */
const PHASES = ['objects', 'world', 'terrain', 'soldiers', 'warmup'];
const PHASE_GUESS = { objects: 1500, world: 300, terrain: 3000, soldiers: 3700, warmup: 600 };
// A level never loaded on this browser counts against a typical level's load
// (Berlin, vanilla, 2026-11-15: 710 files, 223 MB, 9.8 s of files and 0.3 s of
// warm-up after them), grown to what it has asked for when it asks for more.
const TYPICAL = { files: 700, bytes: 220 * 1048576, phases: PHASE_GUESS };

const readAll = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (_) { return {}; } };
const writeAll = all => { try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (_) { /* private mode */ } };

/** The asset's path as the viewer's tree names it: `maps/berlin/scene.glb`. */
export function assetPath(url) {
  try {
    const u = new URL(url, location.href);
    if (u.origin !== location.origin) return `${u.host}${u.pathname}`;
    return decodeURIComponent(u.pathname.replace(/^\/+/, ''));
  } catch (_) {
    return String(url ?? '');
  }
}

/** What a file is, for the step line. */
export function assetKind(path) {
  const p = String(path).toLowerCase();
  if (/scene\.glb$/.test(p)) return 'world geometry';
  if (/\.(glb|gltf|bin)$/.test(p)) return /weapon|kit|soldier|pose/.test(p) ? 'soldiers and weapons' : 'vehicles and objects';
  if (/\.(mp3|wav|ogg|m4a)$/.test(p)) return 'sounds';
  if (/\.(png|jpe?g|webp|dds|ktx2|basis)$/.test(p)) return 'textures';
  if (/\.json$/.test(p)) return 'level data';
  if (/\.(m?js|wasm)$/.test(p)) return 'game code';
  return 'files';
}

export function createLoadTracker() {
  try { performance.setResourceTimingBufferSize?.(20000); } catch (_) { /* old browser */ }
  let active = false;
  let key = null;
  let since = 0;
  let started = 0;
  let done = 0;
  let bytes = 0;
  let netEnd = 0;          // when the last file finished
  let lastAsset = null;
  let rates = [];          // [t, bytes] over the last seconds
  let expected = null;
  let phases = [];         // { key, label, at }
  // Local mod: whether the page was hidden at any point of this load. A
  // background tab's timers and frames are throttled, so its phases ran for
  // whatever the browser allowed (El Alamein's terrain read as 35 s, Battle
  // of Britain's warm-up as 18 s): the next load glided the bar by those and
  // held it far from the number. Such a load is not remembered.
  let hiddenDuring = false;
  try {
    document.addEventListener('visibilitychange', () => { if (active && document.hidden) hiddenDuring = true; });
  } catch (_) { /* not a browser */ }

  const begin = () => { if (active) started += 1; };

  // Starts: fetch (the glTF loader, its textures, sounds, JSON) and <img>
  // (the level's loose textures).
  const nativeFetch = globalThis.fetch?.bind(globalThis);
  if (nativeFetch) {
    globalThis.fetch = (...args) => { begin(); return nativeFetch(...args); };
  }
  try {
    const desc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    if (desc?.set) {
      Object.defineProperty(HTMLImageElement.prototype, 'src', {
        ...desc,
        set(v) { if (v && !String(v).startsWith('data:') && !String(v).startsWith('blob:')) begin(); desc.set.call(this, v); },
      });
    }
  } catch (_) { /* not a browser */ }

  // Ends: one resource timing entry per file, with its URL and size.
  try {
    new PerformanceObserver(list => {
      if (!active) return;
      for (const e of list.getEntries()) {
        if (e.startTime < since) continue;
        done += 1;
        const size = e.encodedBodySize || e.decodedBodySize || e.transferSize || 0;
        bytes += size;
        netEnd = performance.now();
        rates.push([netEnd, bytes]);
        lastAsset = assetPath(e.name);
      }
    }).observe({ type: 'resource', buffered: false });
  } catch (_) { /* no resource timing */ }

  return {
    /** A load of `levelKey` begins. */
    start(levelKey) {
      active = true;
      key = levelKey;
      since = performance.now();
      started = 0;
      done = 0;
      bytes = 0;
      netEnd = since;
      lastAsset = null;
      rates = [];
      phases = [];
      hiddenDuring = typeof document !== 'undefined' && !!document.hidden;
      expected = readAll()[key] ?? null;
    },

    /** A named phase of the build begins. */
    phase(phaseKey, label) {
      if (!active || phases.some(p => p.key === phaseKey)) return;
      phases.push({ key: phaseKey, label, at: performance.now() });
    },

    /** The load is over (the briefing is up): remember what it took. */
    finish() {
      if (!active) return;
      active = false;
      const now = performance.now();
      if (!key || done < 2 || hiddenDuring || (typeof document !== 'undefined' && document.hidden)) return;
      const all = readAll();
      const took = {};
      phases.forEach((p, i) => { took[p.key] = Math.round((phases[i + 1]?.at ?? now) - p.at); });
      all[key] = { files: done, bytes, ms: Math.round(now - since), phases: took };
      writeAll(all);
    },

    cancel() { active = false; },

    /** The bar and its figures now. `holding`: the load's own steps still
     *  have work open (the warm-up), so a quiet network is not the end. */
    read({ holding = true } = {}) {
      const now = performance.now();
      const inFlight = Math.max(0, started - done);
      const idle = inFlight === 0 && done > 0 && now - netEnd > IDLE_MS;
      const want = expected ?? TYPICAL;
      const totalFiles = Math.max(want.files, started, done, 1);
      let net = done / totalFiles;
      if (want.bytes > 0) net = 0.5 * net + 0.5 * Math.min(1, bytes / Math.max(want.bytes, bytes));
      // The build: each phase its share of the time the last load took (a
      // guess on the first), filled by the time spent in it so far, never
      // past nine tenths of it until the next phase begins.
      const took = { ...PHASE_GUESS, ...(want.phases ?? {}) };
      const total = PHASES.reduce((a, k) => a + Math.max(100, took[k] ?? 0), 0);
      let build = 0;
      let glide = null;
      const current = phases.at(-1) ?? null;
      for (const k of PHASES) {
        const ms = Math.max(100, took[k] ?? 0);
        const share = ms / total;
        const p = phases.find(x => x.key === k);
        if (!p) break;
        if (p === current) {
          const into = now - p.at;
          // Where this phase is headed, and when: the screen glides the bar
          // there on the compositor, which keeps moving while the page's own
          // work holds the main thread (a frozen bar read as a hang).
          glide = { from: build, share, ms: Math.max(0, ms * 0.9 - into) };
          build += share * Math.min(0.9, into / ms);
          break;
        }
        build += share;
      }
      void holding;
      while (rates.length > 2 && now - rates[0][0] > 2500) rates.shift();
      const span = rates.length > 1 ? (rates.at(-1)[0] - rates[0][0]) / 1000 : 0;
      const speed = span > 0.2 ? (rates.at(-1)[1] - rates[0][1]) / span : null;
      return {
        fraction: Math.min(1, NET_SHARE * Math.min(1, net) + (1 - NET_SHARE) * build),
        glide: glide && {
          to: Math.min(1, NET_SHARE * Math.min(1, net) + (1 - NET_SHARE) * (glide.from + glide.share * 0.9)),
          ms: glide.ms,
          phase: current.key,
        },
        phase: current?.label ?? null,
        files: done,
        totalFiles: expected?.files ? Math.max(expected.files, done) : Math.max(started, done),
        bytes,
        totalBytes: expected?.bytes ? Math.max(expected.bytes, bytes) : null,
        speed: idle ? null : speed,
        asset: lastAsset,
        kind: idle ? null : lastAsset ? assetKind(lastAsset) : null,
        idle,
      };
    },
  };
}
