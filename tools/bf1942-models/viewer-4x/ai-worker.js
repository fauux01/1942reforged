// Local mod (features/bot-ai-worker): the bots' brain, in a Worker.
//
// The page's body link (ai-brain.js `createBodyLink`) posts the level and the
// roster once (`init`) and then every pass (`tick`: the events that went
// ahead, the world, the collider's moving part, the hulls, the rounds, the
// candidates, the seats, the later events, the body's fields). The worker's
// brain (`createBrain`) lays them on its mirror, runs the referee's brain
// half and posts back the input words, the digest, what it set on a hull and
// the calls the page answers (shouts, spotting, radio, a strategy's change).
//
// `warm` builds the hulls' nav maps up front; `events` replays events on
// their own (the tick's end, ahead of the next tick's world); `probe` answers
// collider questions, for checks; `seed` gives the worker's `Math.random` a
// seed (a repeatable headless run).

import { createBrain } from './ai-brain.js';

const port = globalThis.self ?? null;
let brain = null;

/** A seeded stream (mulberry32), for a repeatable run. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function onMessage(msg) {
  const t0 = performance.now();
  switch (msg?.type) {
    case 'seed': {
      Math.random = seeded(msg.seed);
      return { type: 'seeded' };
    }
    case 'init': {
      brain = createBrain();
      const r = brain.init(msg);
      return { ...r, ms: performance.now() - t0 };
    }
    case 'warm': {
      return brain ? brain.warm() : { type: 'error', error: 'warm before init' };
    }
    case 'events': {
      brain?.replay(msg.events);
      return { type: 'replayed' };
    }
    case 'tick': {
      if (!brain) return { type: 'error', error: 'tick before init' };
      const r = brain.pass(msg);
      return { ...r, tick: msg.tick ?? null, ms: performance.now() - t0 };
    }
    case 'probe': {
      // Collider questions, answered by the copy: [kind, ...args] each.
      const c = brain?.mirror?.collider;
      const answers = (msg.queries ?? []).map(([kind, ...a]) => {
        if (kind === 'cast') { const h = c.cast(...a); return h ? [h.t, h.owner, h.kind] : null; }
        if (kind === 'sweep') { const h = c.sweepSphere(...a); return h ? [h.t, h.owner] : null; }
        if (kind === 'height') return c.surfaceHeight(...a);
        return null;
      });
      return { type: 'probe', answers, ms: performance.now() - t0 };
    }
    default:
      return { type: 'error', error: `unknown message ${msg?.type}` };
  }
}

if (port && typeof port.postMessage === 'function' && typeof WorkerGlobalScope !== 'undefined') {
  port.onmessage = (e) => {
    let reply;
    try { reply = onMessage(e.data); } catch (error) { reply = { type: 'error', error: String(error?.stack ?? error) }; }
    // The page's level generation, back on every reply: a reply to a level
    // that has gone is dropped there.
    reply.gen = e.data?.gen ?? null;
    port.postMessage(reply);
  };
}

/** For a worker that is not a browser's (Node's `worker_threads`): the same handler. */
export { onMessage as handleAiMessage };
