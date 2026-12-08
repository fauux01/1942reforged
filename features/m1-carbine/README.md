# The M1 Carbine (`M1Carbine`)

**Status:** built 2026-12-04 in the 4x tree (`viewer-4x`), checked on Omaha
Beach and Iwo Jima; hands, cocking reach and third-person hold fixed the same
day (below). Not published. Local mod, not retail: BF1942 has no
M1 Carbine.

The owner, 2026-12-04: "can you add this into an American class that makes
sense? Use a switch weapon toggle like the German assault class (MG-42 or
STG-44 choice)." And: "the M1 garand have that PLING noise when you're out of
bullets in the mag, the M1 carbine didn't right?" It did not: the ping is the
Garand's empty en-bloc clip, and the carbine feeds from a detachable box.

## Who carries it

The engineer's second kit, picked on the class screen with the switch the
MG 42 introduced (`kit-swaps.js` `variants`, `kit-variants.js`;
features/mg42-lmg, "The assault's second kit"). The carbine went to the
engineers, gunners and others whose hands were busy with other work, so it
fits the engineer, who carries tools and explosives.

| Base kit | Pack | Switch | Swap |
|---|---|---|---|
| `US_Engineer` | Battlefield 1942, Secret Weapons | No. 4 / M1 Carbine | `No4` to `M1Carbine` |
| `It_US_Engineer` | Road to Rome | No. 4 / M1 Carbine | `No4` to `M1Carbine` |
| `USMarine_Engineer` | Battlefield 1942 (Pacific) | M1 Garand / M1 Carbine | `M1Garand` to `M1Carbine` |

The rest of the kit (pistol, explosives, mines, wrench, detonator) stays.
Each match starts on the base rifle. The bots take the carbine at a share of
0.4, always fewer of them than on the rifle (`botVariantTally`), and handle
it as the rifle it replaced (the AI tables' row). The weapon bar keeps the
replaced rifle's icon, and the class screen the engineer's picture, until
the owner draws ones of its own. `?carbine=0` turns it off.

## The model and how it is built

`tools/bf1942-models/weapon-models/m1carbine.glb` is the owner's
`M1Carbine.glb`, modelled in the StG 44's own weapon frame with the StG 44's
node names: `Sg44Complex` (body), `sg44Magasin` (the 15-round box, with a
socket modelled into the body), `sg44trigger`, the flash and shell bundles,
and `REF_*` empties. `graft_m1carbine.py` puts it into the StG 44's own files,
part for part, so it holds, walks, reloads and aims as the StG 44 does (the
box comes out downwards, as the carbine's does):

- `models/M1Carbine.glb` (third person, drops, the bots' numbers) from
  `Sg44.glb`;
- `models/viewmodels/BritishSoldier__M1Carbine.fp.glb` from the StG 44's
  rig, paired to every soldier the StG 44's rig is paired to, plus
  `USMarineSoldier__M1Carbine`. The Marine's own rigs are not twins of the
  shared one, so he had no skin file: `soldiers/USMarineSoldier.skin.glb` is
  written from the US soldier's with `Marine_sleeves.dds` (from his M1 Garand
  rig) for the US sleeve;
- `models/poses/<Soldier>__M1Carbine.pose.glb` for every soldier with a
  StG 44 pose, and for the US Marine, whose StG 44 pose the game never ships:
  the script runs `extract_pose.py USMarineSoldier Sg44` into a scratch
  folder first, and points its textures at the store copies the shipped poses
  use (the extractor's own decode of `Eye01_h` differs from the store's, which
  `optimise_mesh.py` refuses);
- the reload clip's magazine tracks become motions on the owner's box (each
  key's change from the StG 44's rest, put on at the owner's rest), so the
  box drops 42 cm out of the socket and comes back;
- node names: every `Sg44` becomes `M1Carbine` (`M1CarbineMagasin`,
  `M1Carbinetrigger`); the upper-body states and clip paths stay the
  StG 44's, and `gaits.json` (vanilla and both packs) gives the carbine the
  StG 44's grip;
- the owner's normal map and occlusion-roughness-metal map ride along with
  the base colour (all in the shared texture store).

The second model, 2026-12-04 (`M1Carbine_sights_fixed_v2.glb`, now the
source): the owner, "I've updated the weapon slightly, just some verticies".
Only the body changed. Its sight surfaces are rebuilt as a third primitive
with its own material ("repaired sight surfaces", reusing the base colour and
occlusion-roughness-metal images; no new textures), and the main body went
from 2224 to 1885 vertices. The magazine, trigger, flash and shell bundles and
every node transform are byte for byte the same. The front post top (y 0.0737
at z -0.5) and the rear sight top (y 0.0811) did not move, so the iron sight
tune in `ads.js` still holds, and the hands measure as before (right index tip
at (0.002, 0.004, 0.071) in the gun frame). The file ships without the `REF_*`
empties; `graft_m1carbine.py` keeps the first model's values (`REFS_V1`) for
the `m1carbineRefs` extras, since nothing they mark moved.

Re-run after the viewmodel, pose or sound extractors rewrite their files:

```bash
cd tools/bf1942-models && python3 graft_m1carbine.py && python3 optimise_mesh.py --mesh-root viewer-4x viewer-4x/models/M1Carbine.glb viewer-4x/models/viewmodels/BritishSoldier__M1Carbine.fp.glb viewer-4x/models/viewmodels/soldiers/USMarineSoldier.skin.glb viewer-4x/models/poses/*__M1Carbine.pose.glb
```

## The numbers (INVENTION, from the real gun where the engine allows)

- Semi-automatic (`fireOnce`, as the Garand's): a round a pull, at most 6 a
  second (the page's fire tick is 30 Hz).
- 15-round box, five in all (75 rounds).
- The StG 44's reload clip and time, 3.8 s.
- The StG 44's round and damage (`sg44Projectile`, an intermediate round, as
  the .30 Carbine is); its flight is `ballistics.js`'s new `m1 ?carbine` row:
  607 m/s, drag 0.00138 (7.1 g round nose, 458 mm barrel).
- Steadier than the StG 44 (deviation min 0.4, fire 2.0) and about half the
  Garand's kick (recoil up 0.55 to 0.65).
- Sound: the Garand's shot and casings at 0.8 of their volume, without the
  Garand's `eject` slot (the ping) and with the StG 44's reload (a box out, a
  box in) in place of the Garand's clip and bolt slam.
- Kill line: "M1 Carbine" (`DISPLAY_NAMES`).
- Casings up and to the right, as the carbine ejects (the owner,
  2026-12-04: "right now they fly to the left, should it be right?"). The
  carbine borrows the StG 44's casing bundle, `e_Shell792mm`, whose emitter
  `Em_Shell792mm` throws along its frame's right after a `startRotation` of
  150 degrees: straight to the gun's left (`effects-core.js`
  `spawnParticle`, 2,000 draws: 1.30 m/s left). `graft_m1carbine.py`
  `EJECT_TURN` turns the carbine's own bundle node -135 degrees about the
  gun's length, about the emitter's spawn point, so the casing still starts
  at the owner's port (0.019, 0.060, -0.003) and leaves 44 degrees above the
  right (mean 0.93 right, 0.91 up, 0.22 back, m/s). Measured in play on
  Omaha Beach, first person, four rounds: 0.78 to 0.99 m/s right and 0.65 to
  1.05 up in the camera's frame. The shared emitter and every other gun
  that uses it are unchanged; features/muzzle-effects-parity keeps the
  roll's sign as an open question for them.
- Iron sights: the owner's tuner row, 2026-12-04 (`ads.js` `ADS.tune`
  `M1Carbine`): notch 0.00125, up 0.0005, right 0, eye 0.18, muzzle flash
  at (0, 0, 0.6). The carbine is on the tuner's iron-sight list
  (`IRON_SIGHT_GUNS`).
- First-person kick, one per round (the owner, 2026-12-04: "there's no
  recoil animation"). The StG 44's fire clips loop while the trigger is
  held and blend in over 0.25 s (morph factor 4); a semi-auto tap released
  the trigger before the clip weighed anything. Their keys are a full-auto
  shudder as well: eight keys 38 ms apart, rest and kick in turn, three kicks
  a pass, the trigger squeeze on key 3. `graft_m1carbine.py` makes `fire` and
  `proneFire` one-shots that snap in (`FIRE_ONE_SHOT`: PlayOnce, morph 10000,
  as the M1 Garand's), which `hand-fire.js` restarts on every round, and
  `one_kick` cuts each to a single kick: the rest, key 3 (arms back, the
  squeeze) at 38 ms, the rest again at 140 ms, inside the 167 ms between
  rounds (`KICK_KEY`, `KICK_TIMES`; 104 tracks a clip). Measured on Omaha
  Beach, one round standing: the gun 10 cm back at 32 ms, home by 146 ms,
  then within 4 mm of the idle pose. The third-person body is unchanged.

## How it was checked

On Omaha Beach (US side, engineer, switch on M1 Carbine): the switch reads
"No. 4 / M1 Carbine" and spawns `US_Engineer__carbine` with the carbine in
hand, 15 rounds and 4 spare boxes; from the hip the left hand is on the
handguard and the rear sight and box are in view; aimed, the peep and the
front post line up on the screen's centre (`ads.js` reads the sights off the
mesh); a held trigger fires one round, three pulls fire three; R reloads to
15 with 3 boxes left. On Iwo Jima the Marine engineer's switch reads
"M1 Garand / M1 Carbine" and his rig wears `Marine_sleeves.dds`.

## The hands, the cocking and the length

The owner, 2026-12-04, on first person: "I think the hand need to be adjusted
to better hold the gun, can you check if the m1 carbine is the right scale
length wise? He also cocks the gun with his left hand on top here", and "also
make sure he's holding the gun correctly in 3rd person view".

- **Length.** The model runs z -0.5 to 0.4045 in its frame, 904.5 mm; the
  real carbine is 904 mm (35.6 in). Right as it is.
- **First-person left hand.** The StG 44's hand is made for a deeper
  receiver: its fingers stood about 3 cm over the handguard's top (y 0.069)
  and 4 cm off its sides (x +-0.019). The build curls the left fingers on
  every clip but the reloads (`LEFT_CURL`: 0.2 rad at the knuckle, 0.12 at
  each joint, about each bone's own z; 180 tracks), and the rig carries a
  hold node (`LEFT_HOLD`, the idle's palm 1.5 cm lower) that `ppsh-hold.js`
  reaches with the arm IK. Fingertips now top out at y 0.070, the thumb at
  0.062. A stronger curl (0.35 / 0.25) put the tips through the wood.
- **Cocking.** The carbine's operating handle is on the right, at x 0.021,
  y 0.063, z -0.020, the model's rightmost point. The StG 44's reload takes
  the left palm to its handle on the left (x -0.05) from 1.9 to 2.75 s and
  drags it 23 cm back. The hold node carries `reloadReach`: over 1.9 to
  2.7 s (eased over 0.12 s at each end) the clip's own palm is moved 5.5 cm
  to the right and held no more than 6 cm back, so the hand reaches over the
  receiver onto the handle and pulls it a handle's travel. Measured: palm at
  x about 0.01, y 0.067 to 0.084, z 0.05 to 0.06 from 2.03 to 2.55 s.
- **Third-person left hand.** The poses are the StG 44's too, with the same
  hand: in the Kit Inspector its finger joints stood 1 to 3 cm off the
  handguard's right side and the tips about 2 cm over its top, the thumb
  above the left edge. Each `*__M1Carbine.pose.glb` carries a hold node
  with `holdShift` (`HOLD_SHIFT_3P`, 0.8 cm left and 1.5 cm down) in place of
  a fixed spot: `ppsh-hold.js` moves the clip's own palm by it in the gun's
  frame, so every stance and gait keeps its hold. Measured on the US soldier
  and the Marine, standing, kneeling and prone alike: the fingers' last
  joints at y 0.058 to 0.059 on the right side, the thumb's at x -0.029 on
  the left. The pass already runs for the Kit Inspector, the bots and the
  player's own body (`PPSH_HOLD.weapons`), and lets go through a reload.
- **Third-person right hand.** The StG 44's right hand closes on its
  pistol grip under the receiver: on the carbine its fist hung 4 to 8 cm
  under the wood and its index finger sat just under the trigger (the owner,
  2026-12-04: "can you fix the right hand placement where he's gripping the
  wood correctly and the trigger finger is actually on the trigger?"). The
  gun hangs from that hand (`M1Carbine_grip` under `Bip01 R Hand`), so the
  hand cannot simply be moved onto the gun. Each pose carries a
  `ppshHold: 'rightHand'` node (`RIGHT_GRIP_3P`), and `ppsh-hold.js`
  `holdRight` works like this:
  - it keeps the gun where the clip put it;
  - it sets the hand 2.8 cm higher, turned 12 degrees about the gun's x (the
    little finger back), onto the wrist behind the trigger guard;
  - it bends the arm to reach that spot with the two-bone solver;
  - it rewrites the grip node so the gun hangs from the moved hand exactly
    where it was (measured: the gun moves 1e-16 m);
  - it lifts the index finger 0.2 rad onto the blade. Its last joint sits at
    (0.002, 0.004, 0.071) in every stance; the blade is x 0,
    y -0.012..0.012, z 0.057..0.076.

  The forearm does not turn with the hand, so each degree of turn bends the
  wrist about a degree more. A first try at 40 degrees (raised 4.5 cm)
  closed the hand along the wrist's slope, but bent the wrist 71 degrees
  against the clip's 20: a claw ("that hand looks a bit crazy fam"). At 12
  degrees the wrist bends 28 standing (clip 23), 41 kneeling (clip 33) and 36
  prone (clip 20). Bots past the detail range skip the pass, so
  `bot-visuals.js` calls `releasePpsh`, which puts the hand and the grip back
  as the clip has them; a gun left on a moved grip would hang off the
  clip's hand at a slant. The first-person rig keeps the StG 44's right
  hand: the same move bends its wrist 42 degrees, and the hand sits in the
  frame's bottom-right corner, mostly behind the stock.
- The Kit Inspector's fire panel prints the round's retail velocity
  (`sg44Projectile`, 1000 m/s), as it does for every gun; in play the round
  flies at the carbine's own 607 m/s (`ballistics.js`).

`ppsh-hold.js` was the PPSh-41's pass alone (features/ppsh41); it now runs
for each weapon in `PPSH_HOLD.weapons`, reads `reloadReach` and `holdShift`
off the left hold node, and moves the right hand when a `rightHand` node is
there.

## Open

- The owner's look at the hold, the cocking reach, the sound and the
  Marine's sleeves on the British arm mesh in play.
- Icons of its own for the weapon bar and the class screen (the owner's art,
  as for the MG 42).
- Publishing, on the owner's word.
