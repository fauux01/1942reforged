# Procedural first-person muzzle flash, smoke, ground dust and viewmodel kick

Retail plays one baked flash mesh plus a glow sprite per round, the same
picture for 0.07 s (see `muzzle-effects-parity`). The owner found it dull and
repetitive and asked for a flash that is never the same shot twice, with
parameters to tune per weapon. Real-life reference (photos and video of a BAR
by day): the daytime picture is mostly grey smoke with a small orange flash
inside it, and a low muzzle blasts dust off the ground.

## What it does

`viewer-4x/muzzle-fx.js` draws the human's own hand-weapon flash, replacing the
retail 1P flash (`round-launch.js` mutes the `e_Muzz*` bundle and its emitters
for that one group; the casing bundle and the bundle's sound are untouched).

Each round rolls fresh dice (`muzzle-roll.js` `rollShot`):

- **Fireball**: one to three noisy round blobs (picked from six baked fractal
  noise clouds, turned at random) lying along the barrel, plus a small white-hot
  additive heart. One or two frames, near pass, at the barrel tip.
- **Smoke**: two to five grey puffs (normal blended, fractal-noise clouds) thrown
  forward, slowed by drag, growing to about a metre, rising a little and fading
  over 0.7 to 1.5 s. They are world-anchored (a pool in the main scene), so
  sustained fire builds a cloud. The flash lights the puffs orange while it
  burns, young puffs most.
- **Ground dust**: when the muzzle is within `dustReach` (1.1 m) of the ground
  (kneeling, prone), sand-coloured puffs are thrown up ahead of the muzzle, more
  the closer it is.
- the arms' own point-light strength, sparks (`sparks.muzzle`), and a heat wisp
  (`battleSmoke.shot`) once the barrel is hot
- the kick: back, up, sideways, pitch, yaw and roll impulses

The kick is a damped spring on the whole viewmodel (`arms-rig.js` multiplies
`kick.matrix` into the rig's frame), on top of the fire clip. The aim recoil
(`recoil.js`, ledger FA-2..5) is the engine's and untouched.

Plain textured quads, no shader of their own. They run on both renderers.
The old WebGPU crash is gone (meshes, not sprites). An 18-round Bren burst on
`?renderer=webgpu` gave 0 GPU errors. With the same dice and the flash pinned
mid-life, it adds about the same brightness around the muzzle on both, once
gpu-post.js's bloom matched post-fx.js's (features/webgpu-renderer).

## Tuning

Everything is data in `muzzle-roll.js`: `PRESETS` per `weaponKind()` (pistol,
rifle, smg, mg), `OVERRIDES` per weapon name (bolt rifles, SMGs), and
`FLASH_SCALE`. `?muzzlefx=0` brings the retail flash back. With `?shots=1`,
`__muzzleFx.slow = 0.15` slows the flash, smoke and kick to photograph them.

## Not done

- Third person, bots, vehicle and emplacement guns keep the retail flash.
- The smoke is unlit grey (it takes fog, not the level's light), so at dusk it
  would be too bright.
- Dust is not tinted by the ground under it, and was checked only by spawning it
  in a test (a real prone stance was not driven).
- `tests/test_muzzle_fx.py` covers the dice and the spring, not the picture.

## Burst shape

The lit-gas flash is one or two quads (not a pile of circles) textured with baked "bursts": a round gradient, turbulent displace, a levels crunch and a radial zoom blur, one texture per seed (`burstTexture` in `muzzle-fx.js`). Smoke puffs keep the fractal cloud textures. The flame tongue is aligned to the barrel at draw time, and the viewmodel kick is clamped so the gun stays near the crosshair.
