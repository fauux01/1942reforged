# Viewmodel FOV

Asked for on 2026-12-15: the FIELD OF VIEW setting widened the world but
left the hands, sleeves and weapon the same. Now they widen too, up to the
point where the rigs start showing what they were not built to show.

## How it works

`viewmodel-fov.js` `viewmodelHipFov`: the arms' vertical FOV is the rig's
`set1pFov` (0.47 rad, 26.9 degrees) times the world FOV over retail's 57.3,
capped at `VM_FOV.maxV` = 32 degrees. A narrower world narrows the arms
with it. `hand-weapon.js` `prepareViewmodelCamera` applies it at the hip and
eases back to `set1pFov` by the aim share. Aimed, the arms and the world are
the same at every setting, so the sights sit as they always did.
`?vmfov=<degrees>` draws the arms at that FOV whatever the cap, to look past it.

| World FOV setting | Arms at the hip | Aimed (StG 44) |
|---|---|---|
| 50 | 23.5 | 16.16 arms, 28.65 world |
| 57 (default) | 26.9 | 16.16, 28.65 |
| 65, then 75 and up | 30.5, then 32 (the cap) | 16.16, 28.65 |

## The limit, measured

A probe in the pane (Berlin, Guadalcanal, 2026-12-15) stepped through each
gun's fire and reload, frame by frame. For each frame it found:

- the sleeve's cut edge: boundary vertices of the 1P body mesh more than
  8 cm from any hand vertex;
- the narrowest vertical FOV that would put any of them on screen;
- for every weapon part that moves more than 25 cm (magazines, clips), the
  widest FOV at which it still leaves the frame at least once.

| Rig (arms) | Sleeve cut edge shows from | Magazine / clip stays in frame from |
|---|---|---|
| Marine, M1 Garand (`US_Marine_Arms`) | 33.0 (35.2 idle) | - |
| Japanese, Type 5 | 36.5 | 57.9 |
| Marine, shotgun (`USMarine1PBody`) | 37.7 | - |
| German, StG 44 | 40.5 | - |
| German, BAR | 41.7 | 63.4 |
| German, K98 | 41.7 | 43.3 (stripper clip) |
| German, Thompson | 42.8 | 73 |
| German, MP40 | 43.1 | 40.5 |

In every rig the bottom edge decides it, so the limit is the same at 4:3,
16:10, 16:9 and 21:9. The cap of 32 sits under the lowest (the Marine
Garand's arms). Most rigs would hold to 40.

Checked in the pane at FIELD OF VIEW 105 (arms at 32): the Marine Garand
through a forced empty reload (rounds 0, reload 4 s), frame by frame. The
gun dips out of the frame, as in retail, and the sleeve reaches the bottom
left corner as the hand comes up, but its cut end never shows.

## Open

- One cap for every rig. A per-rig cap (for example by the arms mesh)
  would let the British and German arms go to about 40.
- Not measured: the grafted weapons (M1 Carbine, PPSh-41, MG 42, M91,
  Panzerfaust, M2), the Soviet arms, the snipers and the launchers.
- Not checked: prone, running and a fast turn, whose sway could take up the
  1 degree between the cap and the Garand's 33.0.
- A bot's first-person view (`bot-viewmodel.js`) and the replay's
  (`replay-viewmodel.js`) still draw at `set1pFov`.
