# The flag bars under the minimap

The owner, 2026-11-18, on El Alamein: "there's marked 7 flags under the minimap on el alamein, but on the map you can only see 5 flags? I think you're counting extra spawn points at the two main bases of the map? please fix this across the whole game".

## Cause

The modern HUD's bar strip (viewer-4x `modern-hud.js` `flagBars`) drew one bar per entry of the deploy list's flags (`flagCapture.flags`, from `spawn-flags.js` `spawnFlags`). That list is the spawn screen's, and it holds rows that are no control point:
- **A side's spawn group no control point claims** (`standalone: true`). El Alamein's two airfields are Conquest's groups 9 and 10, which the CoOp layer borrows (the owner's call of 2026-11-04). Guadalcanal's airfield groups are another case.
- **A carrier's spawn groups** (`vehicle: true`): a fleet's decks, Battle of Britain's towers.

The map and the retail cpbar strip both draw `extras.controlPoints` (`map-surfaces.js`), so the strip counted more flags than the map showed.

## Fix

`flagBars` now walks `extras.controlPoints` (a new `controlPoints()` on the HUD's page bag in `map.html`), in the level's order: one bar per point the map draws. Each bar takes its live state (holder, capture progress) from the flag whose `controlPointName` is that point's `name`. A point with no flag (one that cannot change hands and owns no spawn) shows its own `team`. Without the list (a harness), it falls back to the flags that are neither `standalone` nor `vehicle`.

The deploy list is unchanged: the airfields and decks are still spawn rows there.

## Measured

- **El Alamein CoOp, in a page:** 5 bars (three neutral outposts, the British and German bases), where there were 7.
- **Every exported level and mode layer** (`spawnFlags` run over each `scene.json` in node): 63 level/mode pairs had more bars than control points. Among them:
  - Midway Conquest: 14 -> 4.
  - Guadalcanal Conquest: 14 -> 6.
  - Battle of Britain Conquest: 8 -> 2.
  - Wake: 7 -> 5.
  - Iwo Jima: 7 -> 5.
  - Essen Conquest: 9 -> 5.
  - Husky: 8 -> 6.
  
  A layer with no control points (Coral Sea Conquest, Cassino CTF) now shows no strip.
