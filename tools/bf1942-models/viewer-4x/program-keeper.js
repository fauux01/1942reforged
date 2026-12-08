// Local mod (features/shader-recompile-stutter): compiled shader programs are
// kept for the life of the page.
//
// three.js destroys a program when the last material drawing with it is
// disposed (`WebGLPrograms.releaseProgram`), and compiles it again from
// nothing the next time a material needs it. The page disposes materials all
// the time: a bot's kit parts own theirs and give them up at every death,
// respawn and weapon change (`soldier-dress.js` `undress`), the merged
// far-away bodies are rebuilt as men come and go, and decals, wrecks, shells
// and muzzle flashes come and go with the fighting. Measured on Berlin with
// 32 bots (2026-11-28): in 75 s the Soviet scout's helmet program was
// compiled six times (every 2 s or so), the merged bodies' seven, and six of
// the seven frames over 30 ms had a program compiled within 60 ms of them.
// On a Mac a compile is a few milliseconds. On Windows, where ANGLE
// translates every program to HLSL for D3D11, it is tens to hundreds: a
// player on a Ryzen 7600X and a Radeon RX 9060 XT reported the game
// "stutters like every 10 seconds".
//
// So every program gets one use of its own as soon as it exists, and its
// count never comes back to zero: a material that needs it again finds it in
// three's list by its cache key (`acquireProgram`) and draws at once. The
// programs are a few KB of driver memory each, and the page has a bounded set
// of them (one per distinct material setup, about 150-200 in a busy match);
// `cap` stops the pinning past a ceiling, so a program made per object by
// mistake cannot grow without limit.

/** Pin every program `renderer` has compiled so three.js never releases it.
 *  Returns `keep()`, cheap enough for every frame (it does nothing while the
 *  list's length has not changed), and `stats()` for the diagnostics. */
export function createProgramKeeper(renderer, { cap = 600, onCap = null } = {}) {
  const pinned = new WeakSet();
  let count = 0;
  let lastLength = -1;
  let capped = false;
  function keep() {
    const programs = renderer?.info?.programs;
    if (!programs || programs.length === lastLength) return;
    lastLength = programs.length;
    for (const program of programs) {
      if (pinned.has(program)) continue;
      if (count >= cap) {
        if (!capped) { capped = true; onCap?.(count); }
        return;
      }
      pinned.add(program);
      program.usedTimes++;
      count++;
    }
  }
  return {
    keep,
    stats: () => ({ pinned: count, live: renderer?.info?.programs?.length ?? 0, capped }),
  };
}
