# The owner's ADS model edits for the StG44, BAR 1918 and MP18

The owner, 2026-11-18, with `stg44-ads-2.glb`, `bar-1918-ads-2.glb` and
`mp18-ads-2.glb` (in `~/Claude`): "replace the glb files for these 3 machine
guns, i did it to get a better designed ADS models, but keep the 4x scaled uv
maps for all 3, so don't use the texture files for these glb files". Then:
"keep the ADS settings from the &adstune=1 for these weapons, I haven't
changed positions".

## What changed in the edits

Compared with the game's copies:
- **StG44:** `Sg44Complex` (1209 points, was 1156; its unmaterialled part 40,
  was 31) and `sg44trigger` (22, was 18).
- **BAR 1918:** `Bar1918Complex` (800 + 155, was 768 + 154), `Bar1918Trigger`
  (33, was 32), and two new pieces, `Bar1918Complex.001` (384 points) and
  `.002` (138), beside the body: the raised ladder rear sight with its
  aperture.
- **MP18:** `Mp18Complex` (961, was 884) and `Mp18Plupp` (46, was 43).

Every other part (the magazines, the muzzle flashes, the shells) is point for
point the game's, and the edit's node transforms are the game's. So the
owner's mesh data is in the same local space as ours. The first-person rigs
mirror the weapon only in node transforms, not in the mesh data.

## How it went in

`tools/bf1942-models/graft_ads_glb.py` (made for the M91, features/m91-sniper)
replaces a node's primitives (positions, normals, UVs, indices) and keeps the
base's materials. That is what "don't use the texture files" asks: every
grafted file still points at the game's own textures in the shared store (the
2048 px StG44 and the others, the "4x" ones). The UV layout is the same as
before. The new pieces' UVs fall outside 0..-1 but read the same atlas,
because every sampler repeats.

- **New: `--merge NODE=INTO`.** It folds a new piece into another node's
  primitive of the same material, in that node's space, before the graft.
  The BAR's two new pieces ride in `Bar1918Complex`'s main primitive (now
  1322 points), so no file needed a new node or, in a rig, a mirrored
  transform for one.
- **51 files grafted, each gun into every file that holds it, in vanilla,
  Road to Rome and Secret Weapons:**
  - the third-person model (`models/<Gun>.glb` and the mods' copies);
  - the first-person rigs (`models/viewmodels/*__Sg44|Bar1918|MP18.fp.glb`);
  - the soldier poses (`models/poses/*`).

  Each `.glb.gz` was written again beside it.
- **Backups:** the originals are in the session scratchpad
  (`ads-backup-2026-11-18`).
- **Kept:** the ADS tuning (`ads.js` rows `Sg44`, `Mp18`, `Bar1918`; the
  owner's `&adstune=1` values), the rigs' zoom words and every node
  transform.

## Checked

Muted, on 5274 at 1280 x 720, each gun aimed (`__setAim`):
- **StG44** (Berlin, German Assault): the hooded front post centred in the
  rear notch at the screen centre.
- **MP18** (Iwo Jima, Japanese Medic): the front post in the rear notch,
  centred.
- **BAR 1918** (Guadalcanal, US Marine Assault): the gun sits exactly where
  it did. With the old rig put back for one load, the receiver's rear block
  was in the same place on screen.
  - The new ladder sight stands up from that block.
  - Its aperture ring is about 35 px above the screen centre, so the tuned
    sight line runs under it. Re-tune the BAR with `&adstune=1` if the eye
    should look through the aperture.

`tests/test_graft_ads_merge.py`: a piece offset and turned a quarter beside
a body is folded into the body in the body's space, its indices follow on,
and the base's material is kept.

## The owner's tuning for the new sights (2026-11-18)

Set with `&adstune=1` on the new models and written into `ads.js`:

- `Bar1918: { notch: -0.0055, rearX: -0.00075, up: 0, right: -0.003, eye:
  0.38, flash: [0.005, 0, 0.52] }`. The eye is now through the raised ladder's
  aperture (it was `notch -0.001, eye 0.54`).
- `Mp18: { centreRear: true, notch: 0.001, rearX: -0.00035, up: -0.0005,
  right: 0, eye: 0.75, flash: [0.015, -0.01, -0.035] }` (it was
  `notch 0.01025, rearX -0.00235, up -0.01, right -0.002`).
- **StG44:** no change (the owner: "stg44 need no ADS adjustments").

## The BAR again: bar-1918-ads-3 (2026-11-18)

The owner: "replace the old with this slightly adjusted bar-m1918, this is the
newest, I'll do the ADS adjustments if it's needed".
- **What changed from `-2`:** the same parts and point counts. The two
  ladder-sight pieces sit 0.69 mm lower (their node translation).
- **Grafted again** into all 23 BAR files (third-person models, rigs,
  poses; vanilla, Road to Rome, Secret Weapons), from the original backups so
  no file carries the `-2` geometry as dead data. Same commands as before,
  each `.glb.gz` written again.
- **Checked:** the merged pieces match the file's placement to a few
  nanometres. In the game (Guadalcanal, US Marine Assault, aimed, muted) the
  front post shows in the ladder's aperture near the screen centre under the
  owner's 2026-11-18 tuning.
- **Tuning:** the owner's new numbers for it, in `ads.js`: `Bar1918: { notch:
  -0.00475, rearX: -0.00075, up: -0.0005, right: -0.003, eye: 0.31, flash:
  [0.005, 0, 0.52] }` (it was `notch -0.0055, up 0, eye 0.38`).

## Not done

- **Not published:** the production mesh volume still has the old files.
