# The new front end: menu, loading, briefing, class and spawn

Status: built 2026-11-15 in the 4x tree (`tools/bf1942-models/viewer-4x`), not
committed. Singleplayer only; MULTIPLAYER is greyed out on the new menu.

The owner redesigned the singleplayer path in Figma (file `tTEyPrv2qixsT1qKLSj1Ct`):
the main menu ("BATTLEFIELD 1942 / Berlin / Soviet Union - revised"), the
loading screen ("... / Loading"), the briefing ("... / Deploy briefing") and
the class and spawn screen ("... / Choose class", with "... / Switch side
(confirm)"). These four screens are now the default. `?classicui=1` on
`play/index.html` or `map.html` brings back the game's own screens.

## How it is built

Each new screen is a face on the logic that was already there, so nothing
about what a choice does has changed:

| Screen | File | Drives |
|---|---|---|
| Menu | `play/sp-menu.js` | `play/skirmish.js` (the level list, selection, bot settings, launch URL). Two additions there: `levelRows` and `setSetting`, plus an `onLoaded` hook |
| Loading | `progress.js` (`modern` option, `createModernLoading`) | The overlay's own steps, bytes and states. `level-load.js` passes the words (`modern` in `begin`, `load.meta` once the report is in) and each step's file (`asset`) |
| Briefing | `ui/briefing-modern.js` | A drop-in for `briefing-screen.js`: `progress.js` hosts it and gates the join on its READY. CHOOSE YOUR CLASS presses that READY; Enter accepts as before; Escape and Back to menu go to `play/index.html` |
| Class and spawn | `ui/deploy-modern.js` | The game's spawn screen (`deploy-screen.js`, `spawning.js`) stays live underneath, hidden (`body.ui-modern-deploy`). The new one presses its controls: kit rows, team tabs, DEPLOY / RESUME and SUICIDE buttons, `selectDeployFlag` for a flag. So the confirm before a live soldier changes kit or side, the server spawn wait and the Enter guard all still apply |

Shared: `ui/stage.js` (the 1920x1080 stage, scaled uniformly like the HUD),
`ui/theme.css` (tokens and every screen's styles, values from the Figma
frames), `ui/map-copy.js` (the words and pictures) and `ui/assets/` (logo,
flags, art, Berlin's briefing map).

## Decisions

- **Switching sides** is a quiet link beside the side's name. It asks first,
  and the question shows both team counts. With a live soldier the game's
  own question is the one asked (YES kills him), worded for this screen.
  The team counts are shown but not enforced.
- **A fresh join opens with the side's main base chosen.** This differs from
  retail, whose map has no default (SPAWNGRP-12); the design shows it chosen.
- **A change of side never keeps the other side's spawn.** The game keeps the
  chosen spawn across a change of side (retail's team handler leaves the
  selection), and a commit spawns at it whoever holds it. A live soldier
  switched over is killed and comes back to this screen on the new side with
  the old side's base still chosen; Enter put him there with the old side's
  kit (the owner, 2026-11-15). The screen now picks the side's own base
  whenever the chosen spawn is the other side's (`staleChoice`), on every
  tick it is up. `?classicui=1` keeps the game's own behaviour.
- **The map** is the level's own minimap art, with every control point drawn
  as the game's flag sprite for its holder (`conp_<nation>`,
  `baseflag_conp_<nation>` for a base, `conp_neutral`). The names under the
  flags are gone (2026-11-17): a name overlapped a close spawn's mark and
  took its click, and some are the developers' own (the owner). The name
  shows on hover (`title`) and in the footer once chosen. The original
  screen had no names either. The side's own flags are clickable, and
  spawns with no control point (decks, unclaimed groups) are dots.
- **The briefing** shows the setting, the name, the side and one objective
  line. The menu's View briefing shows the game's own campaign briefing for
  the chosen side where the level has one: its map, its story and its
  objectives (see "The campaign briefings" below); elsewhere the level's
  multiplayer Init.con text (fetched from `scene.json`).
- **Class counts** are the side's bots by kit class, plus the player.
- The HUD (minimap, ticket plates, name tags) is hidden under the briefing
  and the class screen.
- **Edges, not a letterbox.** The briefing, loading and class screens fill
  the window at the menu's uniform scale (`fitStage(..., { fill: true })`):
  their top parts keep to the top corners and their bottom parts to the
  bottom corners, at the standard 64 px margin, whatever the window's shape
  (the owner, 2026-11-15). The menu stays a centred 16:9 layout.
- **The menu remembers the last pick** (level, side, bots, intelligence,
  tickets, time limit; `localStorage` `bf42-menu-pick`) and opens on it,
  with the list scrolled to it.
- **Escape is the menu everywhere** (the owner, 2026-11-15). On the loading
  screen, the briefing, the class screen and in play, Escape (and each
  screen's ESC button) opens the new menu over the level
  (`page-console.js`, `createSpMenu({ inGame })`). START GAME's place reads
  RESUME while the menu still shows the running level, side and settings,
  and START GAME once any of them is changed. END CURRENT GAME beside it goes
  to `play/index.html`. Escape again, or RESUME, goes back to the screen the
  menu came up over, without taking the pointer while that screen is the
  loading picture, the briefing or the class screen. The class screen keeps
  its old ways out as a quiet link: Free camera, or Back to battle with a
  live soldier. A server join's loading screen still cancels on Escape.
  OPTIONS and REPLAY open from the in-game menu as before. CUSTOM GAME and
  the speaker are left off it.
- **The old spawn pane never shows.** It still opens and closes under the
  new screen with its retail ease (about a second, from the minimap corner).
  `body.ui-modern` keeps it invisible from the first frame. The new screen
  follows the pane's intent (`deployZTarget`) on every frame, so it is up the
  frame the pane starts to open and gone the moment DEPLOY is pressed. The
  owner saw the old pane flash big on opening (from the briefing, and on
  Enter in play), and DEPLOY took a second to clear.
- **Enter is the big button.** On the class screen Enter does what the
  primary button says: DEPLOY on a join or after a death, RESUME with a live
  soldier (`page-input.js`). The game's own Enter commits, which with a live
  soldier respawned him at the chosen flag, while the button read RESUME
  (the owner, 2026-11-15). Redeploying a live soldier is the Suicide /
  Redeploy now button, which asks first. `?classicui=1` keeps the game's
  Enter.
- **The loading bar counts what the load really does** (`load-tracker.js`,
  the owner, 2026-11-15).
  - **Why it was wrong.** The overlay's own steps named only the level report,
    the scene glb (88 of the bar's 106) and the loose textures. So the bar
    reached 83% the moment the scene arrived and then sat. The vehicles',
    soldiers' and weapons' models, the sounds, the shared textures, the
    terrain and pathfinding reads and the bots were never on it. The MB were
    the scene's alone.
  - **What it counts now.** Every file the page fetches while the load is open:
    fetch and `<img>` starts, the browser's resource timing for each one done
    (its path and size; the resource buffer raised to 20,000).
  - **The build phases.** `level-load.js` names each part of the build
    (`load.phase`): placing vehicles and guns, building collision, reading
    terrain and pathfinding, deploying soldiers, preparing shaders and
    textures.
  - **The bar.** 45% is files done out of the files expected, half by count
    and half by bytes. 55% is the phases, each weighted by the time it took
    last time, filled by the time spent in it so far.
  - **What is remembered.** Each level's last load, per browser (`localStorage`
    `bf42-load-manifest`): files, bytes and each phase's time. A level never
    loaded counts against a typical one (Berlin: about 710 files, 220 MB).
  - **Through the frozen stretches.** Deploying soldiers holds the main thread
    for seconds at a time, so each phase also sends the bar towards its end
    over its expected time as a compositor transform, which keeps moving while
    the page cannot paint.
  - **What the screen shows.** The step line names the phase or the kind of
    file. CURRENT ASSET shows the latest file's path, updated every 60 ms, and
    FILES and LOADED show counts against the expected totals.
  - Berlin, cold then warm: 0, 2, 13, 26, 44, 85, 96, 100 % (first);
    3, 7, 11, 17, 25, 34, 39, 64, 88, 100 % (second), against 738 files and
    235 MB. Not checked by eye: the bar's glide (the pane was hidden, where
    the browser runs no animation).
- **Graphics quality: OPTIONS > VIDEO > ENHANCED GRAPHICS** (the owner,
  2026-11-15, after asking why play.bfstats.io runs faster).
  - **What the comparison found.** Upstream main (the live site, 3,957 commits
    past this tree's base) was checked out and served beside this tree, and
    timed with the same Midway round of 32 bots. Its simulation and bots cost
    what ours do (about 9 ms), and its draw matches ours once this tree's real-time
    sun shadows (gfx-lab.js) and post effects (post-fx.js) are off. Upstream
    draws those only in its separate WebGPU remaster mode. Those two cost
    about 1.8 ms of CPU and 3.9 ms of GPU a frame. The frame pacer also holds
    an even 30 once a frame passes about 16 ms, where the live site shows
    whatever it reaches.
  - **The switch.** One tick box, kept with the other video settings
    (`video-settings.js` `enhanced`, default on). Unticked, the level is built
    without the shadows and the post effects: map.html reads it before any
    module runs (`BF_GFX_DEFAULT`), and `?fx=` / `?gfx=` still override.
  - **When it applies.** Built with the level, so a change shows NEXT LEVEL
    beside the row in game (`enhancedInEffect`).
  - **Room on the panel.** The VIDEO rows now share the plate's height evenly
    when there are more of them than its lines (`placeVideoRows`), so FIELD
    OF VIEW stays on it.
  - **Checked.** The row draws and a click stores it. With it off the level
    builds with no shadow map and no post chain. Drawing-only frames: 6.0 ms
    CPU + 3.9 ms GPU off against 8.6 + 7.5 on.
- **The class screen updates in place.** It builds its rows, flags and score
  once and only changes text and states after that; rebuilding them every
  ticket change made the kit pictures and map flags flicker (the owner,
  2026-11-15).

## Placeholders

- Every level has its own picture: the owner's shots of 2026-11-15
  (`~/Claude/loading-new`, named by the selector's titles). Each comes in two
  sizes named by the level's directory: `ui/assets/art/<dir>.jpg` at 2400 px
  for the loading screen (14 MB for all 35) and `ui/assets/preview/<dir>.jpg`
  at 1280 px for the menu's preview (4 MB). A new level goes into both
  folders and the `ART` set in `ui/map-copy.js`; one not in it shows Berlin's.
- The theatre, place and year are each level's historical setting. Every
  level has a one-line tagline (Berlin's is the owner's, the rest written
  2026-11-15). Berlin's objectives are the owner's (from Figma); 15 more
  levels use the game's own campaign objectives for the side (2026-11-17);
  the rest say "Capture the <enemy> control points and drain their tickets
  to zero."
- The flags are the owner's own weathered cloth flags (2026-11-15,
  `~/Claude/*-new.jpg`), one per nation in `ui/assets/flags/<code>.webp`
  at 960 px.
- The font is Trebuchet MS from the system, as in the Figma frames.

## Checked (2026-11-15, Berlin, 1600x900)

- **Menu.** It matches the Figma frame: the list, preview, flags, sliders and
  objective. Picking Wake as Japan with 24 bots builds
  `map.html?map=Wake&team=1&mode=CoOp&botCount=24&botSkill=0.5&tickets=2`.
  The speaker toggle sits in the nav. OPTIONS opens the old screen, and the
  way back returns to the new menu.
- **Loading.** Live step, percent, files (14 / 14), MB and MB/s, the Berlin
  shot and a field-manual tip.
- **Briefing.** It appears over the live level. CHOOSE YOUR CLASS opens the
  class screen.
- **Class screen.**
  - Opening and deploying: Soviet HQ is pre-chosen. Picking the Medic and
    pressing DEPLOY spawned a medic with the MP18 at Soviet HQ. Clicking a
    German-held flag does nothing.
  - Switching sides: the dialog shows 9 vs 8 players, "Even teams". Confirming
    it moved the player to Germany with German kits, 3 / 4 outposts, and
    German Mitte HQ chosen.
  - With a live soldier (Caps Lock): the buttons read Back to battle, Resume
    and Suicide, and a class change asks "Change class now?".
- **Classic screens.** `?classicui=1` still loads the old loading screen.
  No script errors.

Not checked:

- the screen after a death with a respawn countdown;
- a level with a ship's deck spawns (the dots);
- touch screens;
- the Escape menu over a running level, which is unchanged and still the old
  Instant Battle screen.

## The loading screen's field manual (2026-11-16)

The owner: add these tips to the random field notes on every map's loading screen, with a list in ten parts (flags and tickets, infantry, scouts and
artillery, medics, engineers, armour, aircraft, ships, map-specific, veteran
lore). Then: show a new tip every 5 seconds while loading, without animation, and "force the map specific tips to be in
the rotation early ... and map specific tips can't be displayed on other maps,
only the ones they belong to".

- **The notes:** `viewer-4x/ui/field-notes.js`.
  - `FIELD_NOTES`: 154 general notes, each `{ title, body, topic }`, the
    topic being the list's section.
  - `MAP_NOTES`: 42 notes for 14 levels, keyed by the level in lower case.
  - The sources lines are left out. "The Gazala mystery pit" moved from
    veteran lore to Gazala's own, since it names that level.
  - The five earlier `TIPS` stay in the pool as "Basics".
- **The pick** (`ui/map-copy.js` `tipFor(seed, level, avoid, first)`):
  - A level's notes show only on that level. `notesKey` matches "Wake Island",
    "Operation Market Garden", `el_alamein` and the like.
  - The first tip on a level with notes is one of them, and after that
    about a third are.
  - The tip never repeats the one just shown.
  - The kicker reads `Field manual / <topic or level>` in place of the old
    number.
- **The rotation** (`progress.js` `setTip`): a new tip every 5 s, swapped
  with no animation, only while the screen is on it. It is paused when the
  screen is hidden and stopped when its element is gone.
- **Checked:**
  - In node: on Stalingrad the first tip was Stalingrad's own 200 times in
    200. No level's notes showed on Midway, and no other level's on Berlin,
    in 3000 picks each.
  - In the page: Stalingrad's load opened on "Control the city." With the
    screen held up, it then showed "Shell the windows.", "Fight from cover."
    and "Capture the equipment." 5 s apart.
  - A cached load here takes about 5 s, so a quick load may only ever show
    the first tip.
- **Not checked against this rework:** the veteran lore is
  community-reported engine behaviour, and some notes describe retail
  controls (F9, Shift to walk, G to swap kits).

## In-game HUD, designed in Figma (2026-11-16)

The owner: build a new in-game HUD from the Figma frame 'HUD in game', in the project's design language. Figma
file `tTEyPrv2qixsT1qKLSj1Ct`. This is the design only; the game is not
changed yet.

- **The HUD:** frame "HUD in game" (118:359), drawn over its footage
  placeholder as a German Assault soldier on Stalingrad, to match the
  footage.
  - **Top centre:** both sides' tickets with flags and side colours, the
    five control points (Axis, Axis, capturing, Allies, Allies) and the
    mode and clock. Under them, a "Capturing Railroads" bar at 64 %.
  - **Top left:** the kill feed (the local player's row in the accent).
  - **Top right:** the minimap placeholder in a panel, with north and grid
    D5.
  - **Left:** radio, team and all chat with channel chips.
  - **Bottom left:** stance, class, health 72 and its bar.
  - **Bottom right:** the kit slots 1-4 (knife, P38, StG 44 in hand,
    grenade), the weapon panel (turned icon, 24 / 90, magazines).
  - **Centre:** a quiet crosshair and a "+2 ENEMY KILLED HEADSHOT" toast.
  - **Bottom centre:** key hints (F1-F8 Radio, TAB Scoreboard, G Pick up
    kit, ESC Menu), standing in for retail's always-on F-key bar.
- **Components:** frame "HUD components" (122:355).
  - `HUD / Control point` (State: Axis, Allies, Neutral, Capturing): the
    HUD pack's conp_* flags, a side-colour bar, the capture's progress.
  - `HUD / Kill feed row` (Variant: Default, You): properties Killer, Weapon,
    Victim, Headshot.
  - `HUD / Weapon slot` (State: Active, Idle): property Key, the icon swapped
    by image.
  - `HUD / Key hint`: properties Key, Label.
  - The icons uploaded from `maps/_shared/hud` (icon_sg44, icon_p38,
    icon_grenadeaxis, icon_axisknife, icon_ger_soldier_standing,
    class_assault) are kept there.
- **Style:** the scoreboard's and end screen's own values (the file has no
  variables or styles):
  - panels `#141d19` at 72-78 % with a `#39433a` hairline and 4 px corners;
  - side colours Axis `#e0907c` and Allies `#8fb0d6`;
  - Fira Sans Bold, with `#f1f2e9`, `#a8b0a5`, 11 px `#79857c` labels at
    10 % tracking, and the `#d4df97` accent;
  - a soft drop shadow on text that sits on the footage without a panel.

### The HUD, simpler (the owner's sketch, revised)

The owner: a simpler HUD with less clutter, keeping the original game's ammo graphic, with sprinting still to be designed, working from the revised suggestion, which was not yet fully worked out. Their sketch is the second "HUD in game" frame
(118:413), left as it is. The fixed copy is "HUD in game / revised" (128:428),
with "HUD notes (revised)" beside it.

- **Removed for less clutter:** the top objectives bar, the key hints, the
  score toast, the weapon panel and the stance figure.
- **Tickets moved onto the minimap.** The sketch had the flags the wrong way
  round (the Soviet flag on Germany's 212). Each flag now sits with its own
  side's number, ours (Germany) on the left, as the colour strip runs.
- **Flag strip:** five segments (Stalingrad's five flags; the sketch had
  four), each a `HUD / Flag bar`. The one being captured fills in the
  capturer's colour to 64 %, the same as the Capturing banner, and is
  outlined in the accent.
- **Ammunition:** `HUD / Ammunition`.
  - It is the original game's bar (`magbar_sg44_full` over
    `magbar_sg44_empty`, 4x), the full art cut from the top by the rounds
    left (24 of 30).
  - The rounds sit beside it. The sketch's "24 / 4" read as 24 of 4, so the
    spare magazines now sit in a box labelled MAGS, as retail's box is.
- **One cluster, bottom left:** the ammo and the status panel are one
  height, on the 40 px margins. The kit sits bottom centre on the same line.
- **Sprint:** `HUD / Soldier status` shows class, health and stamina, in the
  game's own rules (stamina.js).
  - **Default:** stamina full, its bar hidden.
  - **Sprinting:** a white bar, draining 4 a second.
  - **Winded:** run dry; the bar in red with a mark at 25, where the run
    comes back.
- **The notes panel** says what shows when: the capture banner only on a
  flag, the kit for about 2 s after a switch, and the kill feed and chat
  fading after about 6 s and 10 s.

## Trebuchet MS everywhere in game, and the hurt vignette (2026-11-16)

The owner: change every UI font to Trebuchet MS, as in the rest of the game, and a red vignette that flashes when hurt and pulses below 10 % health until healed.

**Fonts in the game page (`viewer-4x`):** one stack, `"Trebuchet MS",
"Lucida Grande", "Lucida Sans Unicode", sans-serif`.
- **`map.css`:** redefines `--mm-font-display` and `--mm-font-mono` for the
  game page. Every inherited text on map.html was Geist Mono through
  tokens.css: the classic loading overlay, the dev panels, the touch labels.
  tokens.css keeps Geist for the models page.
- **`ui/theme.css` `--ui-font`:** Trebuchet MS was already first; Fira Sans
  is dropped from the fallbacks.
- **Its own font before:**
  - `loading-audio-ui.js`: Geist Mono.
  - `map-surfaces.js`, the full map's labels: Arial Narrow.
  - The sun tuner, sight tuner and colour tuner, and a console overlay
    (`gfx-lab.js`, `ads.js`, `color-tuner.js`, `console-commands.js`):
    ui-monospace.
- **Unchanged:** the original BF1942 font the HUD and the console draw
  (bitmap-text.js, the game's own), and the replay studio's video-title
  faces (the creators' choice).
- **Checked:** body, the loading tip and the modern screens compute to the
  stack. Two of the edits first put single quotes inside single-quoted JS
  strings, which broke the page; they were fixed and every edited file
  passes `node --check`.
- **Figma:** the file's 562 Fira Sans text layers (end of round, scoreboard,
  HUD and their components) cannot be switched from the plugin: Trebuchet MS
  is not in Figma's font library there (`loadFontAsync` fails). The owner's
  own frames were already Trebuchet MS. Select the frames and set the family
  in the desktop app.

**The hurt vignette (`hurt-vignette.js`):** the screen's edges red, under the
HUD, on top of retail's own 0.2 s wash and arc (soldier-hud.js), which stay.
- **Flash:** on any drop in the local soldier's health, read each frame, so
  rounds, blasts, falls, the wire and a server's hits all count.
  - Strength: 0.35 plus 2.2 times the hit's share of his health, at most
    0.9.
  - It fades in about half a second.
- **Pulse:** at 10 % health or under, a heartbeat at 1.15 a second between
  0.38 and 0.78, until he is healed above it or dies.
- Nothing while dead (the kill cam) or out of play. `?hurtfx=0` off.
- **Checked** (Stalingrad, muted; the soldier has 30 HP):
  - A 6 HP hit flashed to 0.76 and was gone by 0.9 s.
  - At 2 HP it pulsed between 0.38 and 0.61 (screenshot).
  - Healed to 22 HP, it stopped.
  - A killing hit cleared it.

### v2 polish: the headshot icon and the rest (2026-11-16)

The owner: a headshot icon as a simple stroked crosshair, sized to the kill feed text, plus the other tweaks.

- **`HUD / Icon / Headshot`:** a 14 px ring with four ticks, strokes only,
  `#d4df97` at 1.5 px, imported from SVG and editable. It replaces the
  HEADSHOT word in both `HUD / Kill feed row` variants on the same Headshot
  property. Rows 1 and 3 have it on in both v2 frames.
- **`HUD / Ammunition`:** the bar's empty top band is cropped off the
  Magazine frame, and the bar and the count are centred with tighter padding.
- **`HUD / Soldier status`:** its bars are now the owner's 112 px.
- **Re-linked:** the owner's detached Status and Ammunition copies in both v2
  frames (128:428, 129:669) are instances again (Sprinting; 24 and 4), on the
  same 40 px edges.
- **The hurt frame (129:669):** the red is edges-only, as the game draws it
  (hurt-vignette.js). It is a radial gradient on the footage layer, so under
  the HUD, measured to the corners: clear to 42 %, 0.35 at 67 %, 0.92 at the
  corners, at 0.85.

## The modern HUD in game (2026-11-16)

The owner: "Build it in game", from the Figma frame "HUD in game / revised v2"
(128:428). It is the new UI's default; `?classicui=1` keeps the whole retail
UI, and `?modernhud=0` keeps the retail HUD with the rest of the new UI.

- **Files:**
  - `viewer-4x/ui/hud-modern.js`: the view, DOM on the 1920x1080 stage
    (`fitStage` fill), redrawn only where something changed.
  - `viewer-4x/modern-hud.js`: the feed. It reads the game each frame,
    builds the model and puts the retail parts away.
  - Styles: `.hm-*` in `ui/theme.css`, in Trebuchet MS.
- **What it reads (the game's own):**
  - **The message log** (comms.js `logRows`). The retail rules for how many
    lines and how long stay (chat-log.js). Each line now keeps its `parts`:
    - a kill: killer, victim, sides, the bracketed weapon word, headshot,
      and whether the local player was in it;
    - a chat line: speaker, channel and text. Radio carries its own; typed
      lines and room chat say team or all; a line with none is read back
      off its retail `name [team]: text`.
    - Info lines (captures, artillery) show in the chat column without a
      chip.
  - **The retail HUD's variables** (hud.js `vars`):
    - `AxisTicket` / `AlliedTicket` and their blink flags (a bleeding
      side's number in red);
    - `Soldier/SoldierHitPoints` and its maximum, and
      `Soldier/SoldierHealthBarFullIcon`, whose name gives the class (its
      `class_<kit>_16x16` icon);
    - `Ammo/PrimaryAmmo`, `MaxPrimaryAmmo`, `PrimaryMag` (the spare
      magazines) and `SoldierAmmoBar` / `SoldierAmmoBarFill` (the
      weapon's own magazine art, full over empty, cut to the rounds left);
    - `Weapon/Icon/WeaponIcon1..n`, `ActiveWeapon`, `SelectingWeapon` and
      `WeaponSelect`.
    - Pictures are the HUD pack's (`hudFeed.sprite`, the hud.js key rule),
      so a mod's art and the 4x art come through.
  - **Stamina** (stamina.js): shown only below full or while locked; red
    with WINDED and the 25 mark when run dry.
  - **The capture banner:** the flag he stands in (`captureRadius`) and the
    law's state on it (capture-rings.js `captureProgress`).
    - Capturing: `getting` for his side.
    - Neutralizing: an enemy flag draining under him.
    - Losing: his side's flag being taken, in red.
- **What it replaces while it is up:**
  - The retail groups `soldierIcon` (health, stance, the stamina bar),
    `soldierAmmo`, `weaponBar` and `tickets`, through a new hud.js
    `hiddenGroups` set (mg-feel's `skipGroups` stays its own).
  - The comms canvas's log and the F-key strip's idle root (`comms.modern`).
    An open radio menu (after an F key), the centre kill message and the
    typed line stay retail.
  - Also left as they were: the crosshair, the hit wash and arc, the vehicle
    panels, the supply icon, the spawn and warning messages and the minimap's
    own art, flag strip and grid.
- **The minimap:** the retail one, in a panel with both sides' tickets over
  it (his side first). It is moved in to the stage's 40 px margins, down and
  in, by margins (`--hm-mm-push`, `--hm-mm-push-r`). The open (M) map gets no
  panel.
- **When:**
  - Up while he is in the round: alive on foot, seated, or dead (the feed
    stays for the kill cam).
  - Gone on the deploy screen and under the hold-TAB board.
  - Status shows alive; ammo and kit only on foot; the kit only while he
    picks or for 2 s after a switch.
- **Checked** (Stalingrad, Germany, 8 bots, muted, 1280x720; the pane ran
  backgrounded at about 1 FPS, so frames were also stepped by hand):
  - The panel, its tickets (112 / 112) and flags; status (Scout); ammo
    (the StG 44's magazine art, 30 and 4 MAGS).
  - No retail soldier panel, ammo, ticket plate or F-key strip.
  - A switch to the pistol: the kit with five slots and their icons, the
    ammo at 8 and 3.
  - Kills through comms: the local player's row marked, with the headshot
    crosshair and the StG 44 chip, sides coloured. A capture's info line in
    the chat column.
  - On a Soviet flag: "Capturing German city HQ" climbing.
  - Sprinting: the stamina bar at 99 %.
  - Dead: status, ammo and kit gone, the feed with his death in it.
  - No console errors.
- **Not checked:** radio and typed chat in a live room (the paths are
  wired, not exercised); mods' maps; a phone's layout.

## The command wheel, designed in Figma (2026-11-16)

The owner: rework the radio and shout commands into a central radial menu: hold Q, push the mouse into a sector of a full-screen, pizza-sliced wheel and release Q, since holding fn+F1 on a Mac is awkward, and
"there might be too many commands to fit on one circle layer, do we need two
layers?". Design only; the game is unchanged.

- **Why two layers:** the game sends about 50 calls (radio.js
  `RADIO_MESSAGES`: team radio, heard by the whole team with the speaker's
  grid square, and local shouts, heard within 70 m with a hand signal). One
  ring would be slices too thin to hit by flicking the mouse. Each layer
  holds at most 9.
- **Layer 1, the categories** ("Command wheel / 1 Categories (hold Q)",
  139:530). The original game's F1-F7 pages:
  - Radio, the top half: Confirm (F1), Request (F2), Spotted (F3),
    Objectives (F4, attack or defend a flag).
  - Shout, the bottom half: Status (F5, retail's local "Confirm": Defending,
    Attacking, Roger, Negative, Wait), Alarms (F6), Tactics (F7).
- **Layer 2, a category's calls** ("Command wheel / 2 Spotted (hold Q)",
  139:608): Armor, Infantry, Unit, Ship, Submarine, Airplane, Scout, each a
  whole slice. The centre shows the exact line that goes out ("Enemy armor
  spotted") and who hears it.
- **The control:**
  - Hold Q; the slices run to the screen's edges, so the way the mouse
    moves picks one.
  - Push past a category opens its own wheel.
  - Release Q sends what is lit.
  - Back to the centre goes up a level; release in the centre cancels.
  - Q is free on foot (only the free camera uses it, to go down).
- **Look:** the HUD's panel, rule and accent; a short accent arc on the
  centre's rim points the mouse's way.
  - The icons are stroke icons in the HUD's style, drawn for the wheel. The
    original radio icons (`maps/_shared/hud/radio/icon_*.png`) are whole
    F-key plates with the pictogram baked into the button, so they do not
    cut into slices; the new ones follow their subjects.
- **The other six layer-2 wheels** (the owner: "Design the rest"), one
  frame each beside the first two, each with one call lit so the centre shows
  the line that goes out and who hears it. Shouts name their hand signal
  (radio.js `sign`).
  - **Confirm** (radio, 141:530): Roger and Negative, the screen's two halves.
  - **Request** (radio, 141:567): Pickup, Reinforcements, Anti-tank, Naval,
    Air, Artillery ready, APC, Artillery (needed).
  - **Objectives** (radio, 141:653): Closest, then each of the level's
    flags as Attack or Defend from his side's view. Each flag's name is in
    its owner's colour (Stalingrad's five, as a German).
  - **Status** (shout, 141:726): Defending, Attacking, Roger, Negative,
    Wait.
  - **Alarms** (shout, 141:784, the fullest at 9): Fire in the hole, Take
    cover, Medic, Need repairs, Check your six, Abandon ship, Bail out,
    Hold fire, Fire. Abandon ship and Bail out show the disabled style
    (dimmed, tagged ON A SHIP / IN A VEHICLE) for a soldier on foot.
  - **Tactics** (shout, 141:884): Go, Follow me, Stick together, Get in,
    Cover me, Hold position, Fall back, Go for the enemy flag.
- **Colours:** radio's chip is the Allied blue, a shout's a sand
  (`#d9b56f`).
- **Not in the wheels yet:** the CTF-only calls (protect the flag carrier,
  get our flag back, protect our flag), which would replace Objectives in
  CTF.

## The command wheel in game (2026-11-16)

The Figma wheels above, built: hold Q, point, let go. With the new UI only
(`?classicui=1` keeps the retail radio alone); `?cmdwheel=0` turns it off.
The F1..F8 menu worked beside it until 2026-11-18, when the owner retired it
under the new UI (see "The old HUD's flash, and the F1..F8 radio retired").

Files (all under `tools/bf1942-models/viewer-4x/`):

- `command-wheel.js`: what is on the wheel and the mouse. `COMMAND_WHEEL`
  holds the tuning: `dead` 26 px (nothing lit inside it), `push` 120 px (a
  category opens), `reach` 160 px (the pointer stops), `gain` 1, `grace`
  0.12 s (a new page of commands ignores the mouse, so the push that opened
  it does not run on into a command).
- `ui/command-wheel.js`: the drawing (wedges, labels, the centre, the
  pointer arc, the headings and the key hints) and the Figma icons as SVG.
  Styles are `.cw-*` in `ui/theme.css`.
- Wired in `map.html` (`createCommandWheel`, `commandWheel.frame()`) and
  `page-input.js` (`wheelKeydown`, `wheelKeyup`, `wheelLook`, `wheelClick`).

How it behaves:

- Q down, alive, with the pointer captured and nothing else holding the
  keyboard or the screen (the spawn screen, the score board, the Escape menu,
  the console, the chat line, the briefing, the open map): the seven
  categories, radio across the top, shouts across the bottom.
- While it is up the mouse moves its pointer, not the view; the movement
  keys stay his. Pushed past `push` into a category, that category's page
  opens with the pointer back at the centre.
- Q let go over a command sends it. Let go at the centre sends nothing. On a
  page of commands, back to the centre (after leaving it) or the right button
  goes back to the categories. A left click sends at once and never fires.
- Anything that takes the screen (Tab, Escape, death) closes it unsent.
- Every command goes out through `comms.send`, the F-key menu's own path:
  the spam limit, CLOSEST resolved to the nearest point, the shouted remap in
  a vehicle, the grid square on team radio, the hand signal on foot, the
  bots answering. The centre shows the exact line the chat will print after
  that remap (Take cover reads "Check your six!" in an aircraft).
- Objectives is built each time from the level's points (`comms.wheelPoints`,
  the F4 page's six): Closest (with the nearest point named) and each point as
  Attack or Defend by its owner against his team, the name in the owner's
  colour. On a capture-the-flag map it is Flag, with the four CTF calls
  (55..58). With no points it is dimmed, NO FLAGS.
- Dimmed with a tag: Abandon ship off a ship, Bail out outside a land or air
  vehicle.

Departures from the Figma frames:

- The shout category the layer-1 frame calls "Confirm" is "Status" here, the
  name its own page carries, so the wheel does not have two Confirms.
- The wedges reach 4000 px instead of 1300, so their outer edge never shows
  in a tall window, and they have no gap between them (the owner: "no
  spacing"); the 0.5 degree gap had widened into a thin slice at that radius.
  The wedges' 1.5 px strokes are the only dividers.
- Layer 2's hints add "Right click: Back".

Also changed with it:

- The modern HUD's chat chip says Shout for a shouted line (it said Radio for
  both), and a team-radio line no longer prints his name twice: the grid
  square stays in front of the text (`[E2] [German city HQ] Attack!`).

Checked (Stalingrad, Axis, 8 bots, muted, a tall pane):

- Q opens the categories; real `pointermove` events move the pointer, not
  the view.
- Pushing up opened Spotted, back to the centre returned to the categories,
  and letting go there sent nothing.
- Objectives listed Closest and three points; "Attack: German city HQ" went
  out as team radio and printed `[E2] [German city HQ] Attack!`.
- Alarms on foot dimmed Abandon ship and Bail out. Medic showed the hand
  signal chip and went out as a shout, and Fire printed with the Shout chip.
- A left click on Tactics sent "Go go go!". Tab closed the wheel unsent.
- No script errors (the console's only errors are the usual missing-file and
  refused-connection ones).

Not checked: a real held Q and real mouse travel with the pointer locked (the
test drove it with synthetic events), and a vehicle or a CTF map.

### The push meter (2026-11-16)

The owner: the push that opens a category felt random; there had to be
something saying "keep pushing to the edge". On the categories the lit slice
now shows how close the push is:

- the slice fills from the centre outward with an accent gradient as the
  mouse goes out (`dead` to `push`), its front edge a bright arc;
- a dashed finish line crosses the slice past its label (`edgeR` 430 stage
  px); the category opens as the fill reaches it;
- the label grows (up to 1.2x) and slides out toward the line as it fills;
- two chevrons past the line point the way, brightening as it fills;
- the new page grows in from the centre (0.18 s), so the open is felt too,
  and going back plays the same.

Tuning is `WHEEL_PUSH` and `WHEEL_GEOMETRY.edgeR` in `ui/command-wheel.js`.
Dimmed categories get no meter. The command pages have none: there the lit
slice is the choice, and letting go of Q sends it.

Checked on Stalingrad (muted): the fill at 20 %, 71 % and 88 % with the
label growing, the open at 100 % into Spotted with the entry animation,
and the meter and the grown label cleared on the new page.

### The minimap's flags and frame, like the sketch (2026-11-16)

The owner: the flag section should follow the Figma sketch, with bars that
show a flag being captured and run the width of the minimap's panel, and the
old game's minimap border should go.

- `map-surfaces.js` `modernChrome` (set by `modern-hud.js` while the modern
  HUD is up): the retail `icon_mapbar_small` bezel and the in-map `cpbar`
  strip are not drawn; the grid readout (`D4`) stays, in the lower-left
  corner. The canvas gets 3 px corners (`html.hm-on #minimap canvas`). The
  classic HUD and the phone's disk are unchanged.
- Under the map, in the panel, one bar per flag in the level's order
  (`.hm-bars`, `modern-hud.js` `flagBars`), sharing the panel's width with
  8 px between them, 6 px tall:
  - **Held:** the holder's colour, full.
  - **Neutral:** the grey track only.
  - **Being taken:** the taker's colour as far as the capture has gone, the
    rest grey.
  - **Being lost:** the holder's colour draining.
  - A bar that is changing hands carries a faint outline.
  The progress is the capture law's own (`captureProgress`), as the capture
  banner reads it.

Checked on Stalingrad (muted), 1600x900:

- No bezel, and the grid readout in the corner.
- Five bars (Axis, Soviet, three neutral) spanning 261 px of the 278 px
  panel, inside its 9 px padding.
- Not checked live: a bar mid-capture (the test could not fake a capture).

### H hides the modern HUD too (2026-11-16)

The owner: H should hide the new HUD as it did the old one; likely an oversight. H's cinematic view (`map.html` `setCinematic`) hides a
list of elements under `body.bf-cinematic`, and the list predated the modern
HUD.

- `.hm-screen` is added to the list: the kill feed, the chat, the capture
  banner, the minimap's panel and tickets, status, kit and ammo.
- The command wheel stays visible: it only shows while Q is held.
- Checked (Stalingrad, muted): H turns `.hm-screen` hidden and leaves a clean
  view; a second H brings it back.

**A longer push to open a category (2026-11-22).** The owner: opening a category was too sensitive; it should need about twice the mouse movement. `COMMAND_WHEEL.push` went from 120 to 240 mouse px, and the pointer's `reach` from 160 to 280 so it can get there. A slice still lights at 26 px (`dead`), and the push meter fills over the new distance. Checked: pushing up in 20 px steps, the meter rose evenly and the Spotted category opened at 240.
Published as version 7d945556 on 1942reforged.com (2026-11-22, the owner: publish this after the adjustment); `command-wheel.js` read back from the live site byte for byte.

## The vehicle HUD, designed in Figma (2026-11-17)

The owner: rework the vehicle HUD in Figma, keeping the original weapon icons, such as a fighter's bomb and bullet icons.

### What the in-game vehicle HUD carries (`vehicle-hud.js`)

- The vehicle's picture (`Vehicle/VehicleIcon`), with seat dots for who
  holds which seat.
- On a tank, the turret dial: hull, plate and barrel.
- The vehicle's health.
- One or two seat weapons (`Ammo/Primary*`, `Ammo/Secondary*`): each its icon,
  ammo bar, rounds, reload bar (`Ammo/ReloadTime`) and heat
  (`Overheat/OverHeat`).
- The crew list (`vehicle-players.js`).

### The frames (file `tTEyPrv2qixsT1qKLSj1Ct`, page 1, below the command wheels)

- **`Vehicle HUD / Components` (151:530):** in the HUD v2 style (panels at
  0.72, the rule-coloured stroke, 4 px corners, the accent, Fira Sans, as the
  rest of the file; Trebuchet MS cannot load in the plugin).
  - **`HUD / Vehicle weapon` (151:567):** State = Ready / Reloading /
    Overheating. Each card has the original icon, its trigger key (LMB / RMB),
    the weapon's name, the rounds, and one bar: ammo left, the reload, or the
    heat (in the Axis red, OVERHEAT).
  - **`HUD / Crew row` (151:580):** Seat = You / Friend / Empty, with the
    game's own seat dots (`icon_vehicledot_*`).
  - **`HUD / Turret direction` (151:581):** BF1942's own three pictures, laid
    out as `hud-layout.json` has them, at 1.5x. The plate is 96. The hull is
    48 at (15, 15) and turns with `IconLookRotation`. The barrel is 24 × 48
    at (27, 0) and stays fixed up the screen, the way he looks. (The layout's
    RotateEffect is on the hull, not the barrel.)
  - **`HUD / Vehicle status` (151:586):** the original vehicle picture
    (`icon_<vehicle>`, 96 px), the name with your seat as a chip, health, and
    three crew rows (an instance hides the seats it lacks).
- **`Vehicle HUD / Fighter (Bf109)` (152:533):** the Bf109's cockpit at El
  Alamein.
  - Bottom left: its card (PILOT, health 82 %, one seat).
  - Bottom right: MACHINE GUNS (`icon_bullet`, LMB, 900, ammo bar) and BOMBS
    (`icon_bomb`, RMB, 15).
- **`Vehicle HUD / Tank (Panzer IV)` (152:621):** the chase view behind a
  Panzer IV at El Alamein.
  - Bottom left: its card (DRIVER, health 64 %, the driver and an MG gunner in
    the Axis colour) and the turret dial, its hull turned 35 degrees.
  - Bottom right: MAIN GUN (`icon_cannon`, LMB, RELOADING) and COAXIAL MG
    (`icon_bullet`, RMB, 120, OVERHEAT).
- **The top of both frames:** the soldier HUD's kill feed, minimap and chat
  are copied from the v2 frame. They still show the Stalingrad map and names,
  as placeholders.

### How the pictures got there

- **The backgrounds:** grabbed from the game's own 3D canvas at 1920 × 1080,
  with no HUD on it. The page was run under `?shots`, the vehicle boarded with
  `__enterOwner`, and `toDataURL` posted to a throwaway local receiver.
- **The sprites:** the 4x tree's `maps/_shared/hud` pictures, uploaded as they
  are: `icon_bf109`, `icon_panzeriv`, `icon_tank_turn_*`, `icon_bullet`,
  `icon_bomb`, `icon_cannon`, `icon_vehicledot_*` and `icon_willy`. Willy is
  uploaded for a transport frame, not yet drawn.
- **Not built in game yet.**

### The vehicle HUD in game (2026-11-17)

The owner: "Build it in game", the Figma frames above.

- **`modern-hud.js` `vehicleModel`:** seated, with the retail panel up
  (`Vehicle/ShowVehicleIcon`), it reads the panel's own variables and builds
  the vehicle's card and weapons.
  - **The name:** the lexicon's name for the template (the kill feed's), or
    the template spaced (`BF109` becomes "BF 109", `PanzerIV` "Panzer IV")
    when the lexicon only echoes it.
  - **The seat:** Pilot, Captain or Driver for seat 1 by the hull's kind,
    then Gunner for a seat with guns, else Passenger.
  - **The rest:** the original picture (`Vehicle/VehicleIcon`), health
    (`VehicleHitPoints` / `VehicleMaxHitPoints`) and the crew by seat
    (`vehicle-hud.js` `seats()`).
  - **The turret dial:** shown when the game shows its own
    (`Vehicle/ShowTurretIcon`). The hull is turned by `-IconLookRotation`;
    the plate and the barrel are fixed, as `hud-layout.json` lays them out.
  - **The weapons:** up to `Ammo/NumberOfWeaponIcons`, primary on LMB and
    secondary on RMB, each with its original icon (`Ammo/*AmmoIcon`) and a
    name from the icon (bullet: Machine gun, bomb: Bombs, cannon: Main gun,
    rocket, torpedo, depth charge).
  - **A weapon's bar:** the rounds, and one bar that shows the heat
    (`Overheat/OverHeat`, on the weapon `vehicle-hud.js` `heatSlot` names,
    red and OVERHEAT from 85 %); else the reload (`Ammo/ReloadTime*`,
    RELOADING, the count dimmed); else the ammo left.
- **What it replaces:** `MODERN_HUD.replaces` adds the retail vehicle groups
  (`vehicleIcon`, `vehicleHealth`, `vehicleSeats`, `primaryAmmo`,
  `secondaryAmmo`). Seated, the vehicle's card takes the soldier status
  card's place.
- **`ui/hud-modern.js` and `.hm-veh*`, `.hm-turret`, `.hm-dial*`, `.hm-wep*`
  in `ui/theme.css`:** the card and dial bottom left and the weapon cards
  bottom right, drawn as in the Figma frames.
- **Checked (El Alamein, Axis, muted, 1600 × 900):**
  - **Bf109:** "BF109 · Pilot", health 100 %, the pilot's row, Machine gun
    900 and Bombs 15 with the original bullet and bomb icons. The old vehicle
    panel was gone.
  - **Panzer IV (chase view):** "Panzer IV · Driver", the driver and an empty
    passenger seat, Main gun 30 and Machine gun 400.
  - **A main-gun shot:** 29, dimmed, with the RELOADING bar filling.
  - **Getting out:** the soldier's card came back and the vehicle's went.
- **Not checked:** the turret dial (the game did not raise the turret icon in
  the Panzer's seats and views tried), and an overheating gun. The name fix
  (`BF109` to "BF 109") is checked in node, not yet seen in game.

## The campaign briefings (2026-11-17)

The owner: add the original campaign briefing maps and text to every map that has one. Berlin's map was
converted by hand on 2026-11-15; `tools/bf1942-models/extract_campaign_briefings.py`
now does every exported level of the three vanilla packs.

- **Where they are.** Each level's `Menu/Init.con` names, per side, lexicon
  keys for the single-player campaign's story (`game.setAlliedCampaign`,
  `setAxisCampaign`), objectives and hints. `Menu/Briefing.dds` is the
  campaign screen's map (512x512, drawn in its top-left 360x360, the rest
  transparent). The level's archives are read in patch order, a later
  patch's copy winning, and the keys resolve through the pack's lexicon
  chain.
- **What it writes.** `viewer-4x/ui/assets/briefing/<dir>.jpg` (cropped to
  its visible part, 720 px, quality 88) and `viewer-4x/ui/campaign-briefings.js`
  (generated, per level and side: `campaign`, `objectives`, `hints`).
  `ui/map-copy.js` `campaignBriefing(dir, team)` reads it.
- **What there is.** 16 levels have map, story and objectives for both
  sides: Battle of the Bulge, Battleaxe, Berlin, Bocage, El Alamein (with
  the one hint any level fills), Gazala, Guadalcanal, Iwo Jima, Kharkov,
  Kursk, Market Garden, Midway, Omaha Beach, Stalingrad, Tobruk, Wake.
  Santo Croce has a map of its own and no text. Aberdeen, Battle of
  Britain and Coral Sea name keys the lexicon does not have; the
  expansion packs ship no campaign text.
- **Not someone else's.** The packs fill in with other levels' material:
  Anzio's and Telemark's map is Market Garden's, Baytown's and Peenemunde's
  is Iwo Jima's; Invasion of the Philippines names Wake's keys and Raid on
  Agheila Market Garden's. A picture the same as another level's is kept by
  the base game's level alone, and a key naming another exported level is
  dropped, so each level shows only its own briefing.
- **Where it shows.** View briefing in the menu: the map at 560 px beside
  the story, then OBJECTIVES (and HINTS), in a 1180 px dialog; the dialog
  stays 640 px with no map. The objective line on the menu, the briefing
  and the loading screen is the campaign objectives for the side where the
  owner wrote none (Berlin keeps the owner's).
- Fixed on the way: a level with no map still showed the last level's,
  as the map's `display: block` beat `hidden`.
- Checked in the menu at 1600x900: Kursk (map, Soviet story, objectives),
  Operation Aberdeen (no map, the multiplayer text).


## The magazine picture, round by round (2026-11-17)

The owner, on the K98 sniper: the clip showed five rounds at 4, and two and
a half at 1. The magazine pictures (`magbar_<kind>_empty/full_32x64`) carry
their art in the bottom `SoldierAmmoBarSize` rows of 64 (20 for the rifles'
clips, 41 the pistols, 46 the SMGs, 48 the BAR, 64 the Sg44's), and the
original draws the full picture only over that window, its top `frac`
growing down (`hud.js` `_drawFillPicture`, `fillOrder: false`). The modern
HUD filled the whole 64 rows from the bottom, so a clip's fill ran past the
art.

`modern-hud.js` now passes the weapon's `size` (the layout's 20 when the
weapon gives none), and `ui/hud-modern.js` sets the fill box to the window:
top `(64 - size) / 64`, height `frac * size / 64`, the full picture inside
pinned to the empty one's place. Checked on the K98 sniper with
`__setAmmo` 5..0, and against the two sprites drawn with the same crop: each
count shows that many rounds, 0 the empty clip.

## Two fixes (2026-11-17)

**The loading screen's seam.** The owner: a gradient seam above the loading screen and its rule line, which should be one smooth gradient.
`.lm-edge` (`ui/theme.css`), the left-side darkening behind the title,
covered the top 70% and stopped in a straight line just above the divider,
so on light art the left half stepped from darker to lighter there (not a
resize bug: any window shows it when the art behind is light). It now runs
to 80% under a mask that fades it out from halfway down, so it melts into
`.lm-shade`. Checked: the screen drawn over El Alamein's art, no step.

**"Reloading" on a machine gun.** The owner: a vehicle's machine gun showed
AMMO and flashed RELOADING between rounds. The weapon card read the retail
panel's `Ammo/ReloadTime`, which `vehicle-hud.js` `readyFraction` also runs
down between two rounds (the fire cycle). `vehicle-hud.js` now says per
weapon whether it is really reloading (`vehicleHud.reloading`,
`reallyReloading`: the magazine's own reload, or a wait between rounds of
at least `RELOAD_WORD_CYCLE` 0.5 s, a tank gun's shell), and the card says
Reloading only then; the retail panel's bar is unchanged. Checked on El
Alamein, muted: a Bf 109's guns firing for 1.5 s dipped the bar in 109 of
166 frames, all of which read Reloading before; now every frame reads Ammo.
The Sherman's main gun still reads Reloading between shells; the coax
machine guns (Sherman, Panzer IV, the Browning) read Heat as before.

## The old HUD's flash, and the F1..F8 radio retired (2026-11-18)

The owner: leaving class selection in game briefly showed the old HUD with its minimaps before the new layout, and, with
the hold-Q command wheel in, disable the old F1, F2, F3 radio system and its HUD.

**The flash** (`modern-hud.js`):
- **Cause:** the new HUD came up only once the soldier was alive, dead or
  seated, with the class screen closed. Until then `setUp(false)` gave the
  retail parts back: the soldier panel, ammo, weapon bar, ticket plate,
  minimap bezel and flag strip, and the message log. So the frames between
  the class screen closing and the new HUD coming up showed the old HUD.
- **Fix:** the retail parts and the view are now two switches:
  - `putRetailAway` (the retail groups, `gameHud.hiddenGroups`, and the
    minimap chrome) is on from the moment the class screen first opens in a
    page (`sawDeploy`), for the rest of the battle.
  - `setUp` (the new view, `hm-on`, and the message log, `comms.modern`) is
    on whenever the class screen is closed in a battle, with or without a
    soldier yet.
- **Unchanged:**
  - The retail message log still shows through the class screen's shade
    while it is up, as the game shows chat on its spawn screen.
  - The viewer with no game (no class screen ever) behaves as before.

**The F1..F8 radio** (`comms.js` `radioKeysOff`, set in `map.html`):
- With the new UI's command wheel on, the F1..F8 keys are still eaten, so F5
  does not reload a battle, but they do nothing.
- Neither the menu nor the F-key strip is drawn (`radioUp`).
- The wheel's lines still go out by `comms.send`, the same path the menu
  used.
- The classic UI (`?classicui=1`) and `?cmdwheel=0` keep the F1..F8 menu.
- OPTIONS > CONTROLS names the eight rows "Radio menu N (classic UI)".

**Checked, muted, on 5274** (the pane hidden, so the HUD's `frame()` was
stepped by hand):
- The retail parts were away from the first frame with the class screen up,
  stayed away as it closed, and the new HUD was up on the first frame after.
- `F1` and `F5` were eaten and the menu stayed shut (category 0).
- With `?classicui=1`, F1 opened the original menu's first page.
- Holding Q, pointing at Spotted, then Armor, and letting go put "[E4]
  Player: Enemy armor spotted!" in the log.

`test_extract_radio`'s chat-box count (6 lines in the installed layout, 4
expected) fails outside this change: it reads the extracted game files.

## The spawn screen waits for the briefing (2026-12-07)

Bug: the class screen could open under the loading picture (Enter, Caps Lock,
a room's hello, a round restart), and a class picked there stood a soldier
once the world was built, while the overlay still waited on its holds. The
briefing then came up anyway, and CHOOSE YOUR CLASS dropped the player in.

Fix (viewer-4x): the load overlay's state is the one gate. `progress.js`
`joinOpenFor(state)` / `overlay.joinOpen()` is true only with no load under
way or once the briefing is accepted (`data-state` unset or `done`).
`spawning.js` `openDeploy` refuses until then, and `deploySpawn` refuses too
(a screen left open into a load), except a life the server already has
(`standServerSpawn`). The briefing's READY opens the screen as before. For
that server-life case the modern briefing's button reads RESUME instead of
CHOOSE YOUR CLASS (`createModernBriefing({ alive })`). Check:
`node tools/bf1942-models/tests/progress_join_open_check.mjs`.

## The old death line over SUICIDE and the class screen (2026-12-09)

Reported: on a death, the game's own centre line ("Player is no more") and its message log showed for up to a second before the modern HUD's message replaced them. The cause is the class screen's closing slide: the map eases back to the minimap corner for about 0.8 s, and the screen counts as open (`deployActive`) until it is home. SUICIDE closes the screen and kills the soldier in the same click, so the modern HUD stood down for the whole slide, and the retail layer drew the death over the world. The HUD now counts a screen whose ease is heading shut (`deployZTarget === 0`) as closed (map.html, `modernHud`'s `deployActive`).

The same 10-second centre line also drew in the game's bitmap font over the class screen that opens after the death camera. In a battle under the modern HUD it is now kept off the class screen as well: modern-hud.js `putRetailAway` sets `comms.retailAway`. The retail message log stays on that screen, as before. Checked on Wake with a probe of the retail canvas every frame, through SUICIDE, the death camera and the class screen: no frame drew the retail centre line.
