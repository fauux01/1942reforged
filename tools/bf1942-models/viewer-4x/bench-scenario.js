// Local mod (features/benchmark-63-bots): the 63-bot benchmark, one fixed
// scenario the same on every machine.
//
// The owner, 2026-12-03: "basically all who have tried this game mod all
// complain about one thing: performance ... Gaming PCs struggle to get 30 fps
// on a 63 bot match, so let's make that the benchmarking test."
//
//   map.html?map=berlin&mode=CoOp&team=1&botSkill=0.5&mute=1&bench=1
//
// `?bench` (bots default to 63 there, map.html `BOT_COUNT`) takes the page
// through the briefing and leaves the spawn screen for the free camera, as a
// player who closes it with nothing chosen does: the bots go when the match
// is joined (spawning.js `matchJoined`), and the player has no body to be
// shot or to move. The camera is then held at the level's benchmark pose
// (`POSES`, or `?benchcam=x,y,z,yaw,pitch`), the frame cap is lifted, and
// bench.js `startScenario` warms up for `?benchwarm=` seconds (60) and
// measures `?benchsecs=` (30). The result is shown in the diagnostics panel,
// put in its Copy report (`scenario`), on `window.__benchResult`, and logged
// once as a `[bench] {...}` console line (tools/bf1942-models/bench_63.mjs
// reads that). `?seed=N` seeds the dice (map.html head).
// Cockpit pass on El Alamein: ?shots&bench&benchflight=Spitfire&benchcam=1850,106,-780,1.29,49&benchwarm=0&benchsecs=22
// The fifth value is speed in m/s. Check end.position and end.grounded
// before comparing runs, as aircraft can be lost during a live match.

import { scenarioText } from './bench.js';

/** Each level's benchmark pose: [x, y, z, yaw, pitch], the camera's own
 *  (page) frame, as the free camera holds it. Chosen to look over the ground
 *  the two sides fight for from a few metres up, so the view has the men,
 *  their effects, the bodies and the level's buildings in it. */
export const POSES = {
  // Berlin: the level's own before-spawn camera (Init.con, both teams'),
  // at street level, looking up the street the two sides fight along.
  berlin: [1792.31, 39.71, -1833.05, 3.142, 0],
  // Bocage: the level's own before-spawn camera (22.5 m over the
  // churchyard) brought down to eye height, 1.8 m over the ground, looking
  // the same way: past the church, over the river and the stone bridge. Up
  // there the grass (grass.js) is out of reach and would go unmeasured.
  bocage: [757.04, 35.8, -1159.39, 3.142, 0],
  // Midway: 3 m over the airfield, between the hangars and the beach, with
  // the fleet off the shore (features/benchmark-63-bots, 2026-12-18).
  midway: [2079, 28, -2090, 0, -5],
};

function parsePose(text) {
  const v = String(text ?? '').split(',').map(Number);
  return v.length === 5 && v.every(Number.isFinite) ? v : null;
}

/**
 * `page`: params, bench (bench.js), overlay (the load overlay, its briefing),
 * spawning, freeCamera, camera, mapName(), extra() (what the result carries
 * besides the frames: counts, draws by kind, the level).
 */
export function installBenchScenario(page) {
  const { params, bench } = page;
  if (!params.has('bench') || !bench) return null;
  const warmMs = Math.max(0, Number(params.get('benchwarm') ?? 60)) * 1000;
  const measureMs = Math.max(1, Number(params.get('benchsecs') ?? 30)) * 1000;
  const state = { phase: 'loading', pose: null, result: null };
  window.__benchScenario = state;
  let pose = parsePose(params.get('benchcam'));

  const sweep = params.get('benchsweep') === '1';
  const flight = params.has('shots') && params.get('benchflight');
  // `?shots&bench&benchplay=1` (features/perf-2026-12-22): a spawned player kept in the thick of the fight, not a
  // free camera: every 4 s he is stood beside a bot who is shooting, looks where that bot looks and fires. The result's
  // `timeline` (bench.js) shows whether a match slows down as it goes on.
  const play = params.has('shots') && params.get('benchplay') === '1';
  const spawnPlayer = () => window.__deploy.offered.some(index => window.__deploy.select(index)) && (window.__deploy.spawn(), true);
  let movedAt = -Infinity, turn = 0;
  const playStep = () => {
    if (page.deployActive?.()) { state.dead = (state.dead ?? 0) + 1; spawnPlayer(); return; }
    if (!window.__soldier()) return;
    const now = performance.now();
    window.__setTrigger(now - movedAt > 800 && now - movedAt < 2300);
    if (now - movedAt < 4000) return;
    const men = window.__bots().filter(b => !b.vehicle && b.pos);
    const firing = men.filter(b => b.firing);
    const b = (firing.length ? firing : men)[turn++ % (firing.length || men.length || 1)];
    if (!b) return;
    movedAt = now;
    window.__refill();
    const [x, y, z] = b.pos;
    window.__teleport(x + Math.cos(b.yaw) * 1.5, y, z - Math.sin(b.yaw) * 1.5, b.yaw);
    state.moves = (state.moves ?? 0) + 1;
  };
  let started;
  const hold = () => {
    if (!pose || flight || play) return;
    const [x, y, z, yaw, pitch] = pose;
    page.camera.position.set(x, y, z);
    const turn = sweep ? (performance.now() - started) * Math.PI / 6000 : 0;
    page.freeCamera.setLook(yaw + turn, pitch);
  };

  const watch = setInterval(() => {
    if (state.phase === 'loading') {
      if (page.overlay.briefingCaptures?.()) page.overlay.acceptBriefing();
      else if (page.deployActive?.() && !page.spawning.matchJoined) {
        if (flight || play) {
          if (!spawnPlayer()) return;
        } else page.spawning.cancelDeploy();
      }
      if (!page.spawning.matchJoined) return;
      // Start a real cockpit pass using the existing test hooks. Leave the
      // camera entirely to the player and record where the flight ended.
      if (flight) {
        if (!window.__soldier()) return;
        const plane = window.__vehicles().find(v => !v.absent && !v.destroyed &&
          (v.template || v.name)?.toLowerCase() === flight.toLowerCase());
        if (!pose || !plane || !window.__enterOwner(plane.owner) || !window.__placeAircraft(...pose)) {
          clearInterval(watch);
          throw new Error('benchflight needs an available aircraft and benchcam=x,y,z,yaw,speed');
        }
        window.__setFly(true);
        window.__keys.add('KeyW');
      }
      pose ??= POSES[page.mapName()] ?? null;
      if (!pose) {
        // No pose for this level: where the free camera was put (the
        // level's own before-spawn camera, fixed per level).
        const c = page.camera.position, l = page.freeCamera.look;
        pose = [c.x, c.y, c.z, l.yaw, l.pitch].map(v => +v.toFixed(3));
      }
      state.pose = pose;
      started = performance.now();
      if (play) {
        // Healed every frame, so a blast's worth of damage seldom takes him out of the fight.
        // A frame drawn from no place at all (a NaN camera) culls nothing and shows nothing: counted, so a run with any is thrown away.
        const heal = () => { if (state.phase === 'done') return; if (state.phase === 'measure' && !page.camera.matrixWorld.elements.every(Number.isFinite)) state.badFrames = (state.badFrames ?? 0) + 1; if (!page.deployActive?.() && window.__soldier()) window.__damage(-1000); requestAnimationFrame(heal); };
        requestAnimationFrame(heal);
      }
      if (sweep && !flight) {
        const rotate = () => {
          if (state.phase === 'done') return;
          hold();
          requestAnimationFrame(rotate);
        };
        requestAnimationFrame(rotate);
      }
      hold();
      state.phase = 'warm';
      bench.startScenario({
        warmMs, measureMs, sample: page.sample,
        onMeasure: () => { state.phase = 'measure'; state.measureAt = performance.now(); },
        extra: () => ({
          map: page.mapName(), pose, warmS: warmMs / 1000, measureS: measureMs / 1000, ...page.extra(),
          ...(play ? { deployTicks: state.dead ?? 0, moves: state.moves ?? 0, badFrames: state.badFrames ?? 0 } : {}),
          ...(flight ? { flight, end: window.__plane()?.state() ?? null } : {}),
        }),
        onDone: (result) => {
          if (flight) window.__keys.delete('KeyW');
          if (play) window.__setTrigger(false);
          state.phase = 'done';
          state.result = result;
          window.__benchResult = result;
          console.info('[bench] ' + JSON.stringify(result));
          page.show?.('Benchmark done. Copy report sends it.\n' + scenarioText(result));
        },
      });
      return;
    }
    if (state.phase === 'warm' || state.phase === 'measure') {
      if (play) playStep();
      else if (!sweep) hold();
      const left = state.phase === 'warm' ? `warming up` : `measuring`;
      page.show?.(`63-bot benchmark: ${left}. Hands off.`);
    }
    if (state.phase === 'done') clearInterval(watch);
  }, 250);
  return state;
}
