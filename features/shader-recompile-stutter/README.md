# Shader recompile stutter

Why did the game stutter every few seconds on a fast Windows PC, and what
stopped it?

## 2026-11-28: programs kept, and a pacer that stops flip-flopping

### The report

A player on a Ryzen 7600X with 32 GB of DDR5 and a Radeon RX 9060 XT: "stutters
like every 10 seconds" in the browser.

### How it was measured

A separate Chrome window (its own throwaway profile, driven over the DevTools
protocol from a scratch script) ran Berlin with 32 bots, `?pace=auto`, on this
Mac's 120 Hz screen. It recorded every animation callback with:
- the pacer's beat;
- the JS heap (a drop is a collection);
- the bots alive;
- three.js's live shader programs (`renderer.info.programs`), textures and
  geometries;
- each newly created program's name.

A V8 CPU profile was also taken. Only one game ran at a time: the first runs
had the browser pane's match competing for the machine, and the owner pointed
it out.

What turned up:

- **Programs were compiled again and again.** three.js destroys a program
  when the last material drawing with it is disposed
  (`WebGLPrograms.releaseProgram`), and compiles it from nothing the next time
  one is needed. The page disposes materials constantly:
  - a bot's kit parts own their materials and give them up at every death,
    respawn and weapon change (`soldier-dress.js` `undress`);
  - the merged far-away bodies are rebuilt as men come and go;
  - decals, shells, flashes and wrecks come and go with the fighting.

  In 75 s the Soviet scout's helmet program (`Russ_ScoutHelm_m1_Material8`) was
  compiled six times, about every 2 s, and the merged bodies' (`bot-merged`)
  seven. Six of the seven frames over 30 ms had a program compiled within 60 ms
  of them. On this Mac a compile is a few ms. On Windows, where ANGLE
  translates every program to HLSL for D3D11, it is tens to hundreds of ms: the
  stutter on a fast PC.
- **The pacer flipped between 60 and 120 fps every 3 s for as long as it
  ran** (the class screen, CPU 5.7 ms, GPU 17 ms). Its step up after 2 s of
  fitting frames looks at the CPU's cost only (the GPU timer has been off since
  it misread on Macs). So where the GPU is what cannot keep up, it stepped up,
  ran late, stepped down 0.5 s later, and tried again 2 s after that. Its
  separate probe has always had a doubling backoff; this path had none. Every
  change of beat shows.
- Not the cause: garbage collection (minor collections of about 24 MB every
  0.65 s, each under a frame) and respawns (no long frame lined up with
  either). The 100-580 ms stalls in one early run came from the opening minute
  of a round and the pane's second match. Later, with nothing competing, the
  longest frame in a minute was 26 ms.

### What changed

- `viewer-4x/program-keeper.js`, called after every frame from `map.html`'s
  `mainLoop`:
  - Every program three.js compiles gets one use of its own (`usedTimes++`),
    once, so its count never returns to zero. A material that needs it again
    finds it in three's list by its cache key (`acquireProgram`) and draws at
    once.
  - A program is a few KB of driver memory, and the set is bounded by the
    distinct material setups. It levelled at about 160-170 in a busy Berlin
    match.
  - `cap` (600) stops pinning past a ceiling, with a console warning, so a
    program made per object by mistake cannot grow without limit.
  - `?keepprograms=0` turns it off for comparison. Under `?shots`,
    `window.__programKeeper()` reports `{ pinned, live, capped }`.
- `viewer-4x/frame-pacing.js`:
  - A step up that has to give way within 4 s (`UP_TRIAL_MS`) failed. That
    faster beat is then not taken again for 10 s, doubling to 60 s, and no probe
    tries it meanwhile.
  - A step up that holds through its trial resets the wait.
  - `stats()` reports `upBlockedMs` and `upWait`.

### How it was checked

- `tests/test_frame_hitches.py` (node harness `tests/frame_hitch_harness.mjs`):
  - A helmet's material made and disposed ten times compiles once with the
    keeper, ten times without it.
  - The keeper stops at its cap.
  - On a simulated 120 Hz screen whose GPU cannot exceed 60 fps, two minutes
    of CPU-cheap frames change beat at most 16 times, at most twice in the
    last 30 s. The live site's previous `frame-pacing.js` changed it 91 times,
    23 in the last 30 s.
  - A machine that keeps up still runs at the screen's rate.
- Chrome on Berlin, 32 bots, 75 s, after the change:
  - Programs only grew (122 to 164); none of the same key was compiled twice.
  - The longest frames were 42-50 ms around first-time compiles of new
    effects. Before, there were stalls of up to 580 ms (with the pane
    competing) and repeated compiles of the same programs.
  - In play the beat changed only on the pacer's spaced probes (3, 14 and
    36 s).
  - The class screen held 120 fps for a minute, no frame over 25 ms.
- The other tests that read `map.html` (deploy list, GL context, input pace,
  trigger tick, input tick) pass.

### Open

- Not measured on Windows. The compile cost there is from the general ANGLE
  D3D11 behaviour, not from a capture on the reporter's machine.
- First-time compiles still happen the first time each effect, decal or kit
  appears (the 42-50 ms frames above). Compiling the known set during the
  loading screen (`renderer.compileAsync`) would move them out of play.
- The merged bodies' programs come in variants that draw the same source but
  carry different keys: the lighting binder's `|gfx` is appended 0, 1 or 2
  times, and sRGB and linear outputs differ. They are compiled once each now.
  Canonicalising the `|gfx` key in `gfx-lab.js` `bindMaterial` would merge
  them, but that suffix is what forces an already-compiled material to rebind
  its lighting, so it was left alone.
- Textures churn as well (113 freed and 236 created in 75 s of the run before
  the change). Re-uploads may cost a frame on slower machines; not looked into.
