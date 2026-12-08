# Gore (local mod)

Blood and dismemberment on the play page, after the owner's ask ("like
Rising Storm 2"). Retail BF1942 plays a small `e_Blood01` puff on a soldier
hit and nothing more. Code: `viewer/gore.js`; the cuts are
`viewer/ragdoll.js` `cut`.

| part | what |
|---|---|
| wound | every projectile or blast wound a bot takes (`bot-referee.js` `damageLanded` -> `env.onWound`) sprays droplets and a mist where the round met him (`roundHit`'s new `point`), most out of the exit side; the spray that reaches a wall, floor or the ground within 2.8 m behind him leaves a splat there |
| pool | a body bleeds a pool under its pelvis once it lies still (a ragdoll asleep, a death clip after 1.5 s), spreading over about 9 s |
| round | a killing round of `roundSever` (1.75) times his full hit points takes off the limb it hit, or bursts the head; `roundGib` (3.0) in the torso takes every limb and the head |
| blast | a killing blast by how near its centre he was (`close`, 1 at the centre, 0 at its radius, from the splash's own distance and radius): from 0.35 the nearest limb, from 0.6 the two nearest and the head at even odds, from 0.8 everything |
| lost limb | flies as its own body: new skinned meshes on the figure's own geometry and materials, on plain bones whose world matrices are written each frame (the part's bones where the part is, the rest shrunk away), two Verlet points with the level's collider, tumbling; a torn stump on each end; lies 60 s |
| head | bursts: a heavy spray and cloud, flesh chunks, splats around |
| chunks | lumpy, wet, each its own shade from clot to raw; one instanced draw; lie 45 s |
| stump | spurts in beats for about 2.4 s, from the cut bone's origin |

## Play test 2: headshots, and a hit that does not kill

**Headshots.** A killing round in the head from `headPop` (1.4) times his
full hit points, which a rifle's or a sniper rifle's headshot is (50 of 30),
bursts the head, or caves it in (`crushShare`, 40 %): the head bone squashed
along its own axes (`ragdoll.js` `squash`), torn flesh on it, a spray, chunks
and splats beside it. An SMG's or a pistol's headshot (5..15) does neither.
Either way what he wore on his head (the helmet, a rigid group under the head
bone) is knocked off and thrown spinning, as a lost limb is: under a helmet a
crushed head did not show.

**Every death, not only a ragdoll's.** A man who dies past the ragdoll budget
or range (a sniper's at 200 m) plays his death clip, and loses his head or
limbs all the same: the clip corpse is cut by its bones' own scale
(`clipBody`; the death clips key no scale, measured: it holds).

**Kits beside the body.** A dead bot's kit lay on his feet and covered the
ragdoll and its head; it now lies 0.9 m back along the killing round's way,
toward the shooter, when nothing static stands there (`kit-drops-page.js`
`KIT_BESIDE`).

**A wound that does not kill** (`viewer/hit-flinch.js`):

- the struck part flinches: the bones of the head, torso, a leg or an arm
  turned away from the round over the mixer's pose, a 45 ms snap and a 0.3 s
  settle, the turn by the wound's share of his hit points (measured: a heavy
  head hit 38 degrees at the peak, a leg 19). Laid after the mixer and taken
  back before the next step, as the torso bend is, so nothing drifts;
- the human's own hit always cries out, at full voice, at most one cry a
  man in 350 ms: the world's grunts share one 0.9 s cooldown, which with 48
  bots fighting swallowed most of them. Past the 40 m a bot's voice carries
  it carries from the man himself (`page-audio.js` `CARRYING_VOICE`: a
  panner of 300 m reach, full voice to 3 m, about a tenth at 50 m, a
  thirtieth at 150 m), and so does the death cry of a man the human killed.
  The first cut played a cry past 36 m at the listener's ear, which put a
  scream 150 m off inside the player's head (play test 5).

## Play test 3: limbs by weapon, a minute on the ground

A killing round's limb law by what fired it (`severFor` `cls`, from the
weapon's kind, tracers.js `weaponKind`, and the referee's new `heavy`: a
hull's or an emplacement's gun, a seat's group with no hand weapon,
vehicle-hits.js):

- a rifle or a machine gun in an arm or a leg: `limbChance` (50 %) that limb;
  in the torso nothing; in the head the head's law above;
- a pistol: never, whatever the damage; an SMG: only past `roundSever`;
- a heavy gun (an emplaced MG42 or .50, any hull's or plane's gun): always
  the limb it hit, a limb (half the time two) for a torso hit, the head for a
  head hit.

A dead bot's body lies at least 60 s (bot-visuals.js `CORPSE_MIN_SECONDS`,
over the template's `timeToLiveAfterDeath`); lost limbs and helmets 60 s
(`pieceSeconds`, up to 40 at once), chunks 60 s, splats 120 s. The splats
are Lambert now, no specular: the wet standard material lay in the street
as white patches at a low angle.

`window.__botWound(id, damage, { bone, travel, attacker, heavy })` (with `?shots`)
deals a round's wound through the referee, for a check like these.

Splats go on terrain and static objects only: never on a vehicle (a
`PlayerControlObject` owner, or one the collider has moved), which would
drive off from under them, nor on the water.

Measured damage (Berlin, a soldier's 30 HP): rifles 10..20 a hit, 50 in
the head; the sniper rifles the same; SMGs 3..15; a tank's MG 12. Below
`roundSever` none of them takes a limb ("larger calibers" only); a rifle's
headshot bursts or crushes the head by `headPop` (play test 2). A grenade mostly finishes a man with
1.5..20 of its damage, so a blast's damage share says nothing about how
near it was, hence `close`.

Cost: the pools are fixed (4096 droplets, 512 mist, 384 chunks, 192 splats,
16 lost limbs) and all but the limbs are one draw each. A blast that killed
seven men and cut 31 parts took 12 ms. The first cut cloned the whole
figure per part (`SkeletonUtils.clone`, 14 ms a part with the kit): the same
blast stalled the page 0.4 s, and 16 lost limbs drew 298 meshes, now 58.

Lost limbs fly from ragdolls and clip corpses alike. Blood is drawn within
250 m of the camera. Nothing here runs in the headless match
or goes over the wire, and the human's own body is never cut.

`?gore=0` turns it all off, `?gore=blood` keeps the blood only. With
`?shots`, `window.__gore()` gives the counts and the last wounds (weapon,
whole damage, distance, radius, bone, killed).

## Play test 6: the human's own death

The human dies as a ragdoll and loses what the wound took, by the same law
as a bot (player-corpse.js): his third-person figure is one he keeps from
life to life, so at his death on foot it is copied in the pose it stood in,
the copy falls and is cut (his wounds reach the gore through local-player.js
`onLocalWound`, with the attacker's gun and whether he fired from a hull),
and the figure stays hidden until he is up again (`footBodies.corpseTaken`).
The copy lies 60 s, as a bot's body does. The death cam frames it, holds on
it for 0.9 s, then turns over 1 s onto the man who killed him where he is
now and follows him, zoomed until he stands 9 m tall in the frame (at most
to 9 deg), not past 35 deg when a wall stands between (soldier-view.js
`KILLER_SHOT`); the beat is 4.5 s (was 3) to show it.

Not done: blood on the human's own hits, and on bots in vehicles (a seated
man's wound goes to his hull); decals on moving vehicles.

## The human's corpse vanished, and his death cost a second (2026-11-13, viewer-4x)

The owner: "now when the player dies, the body dissapear and it always have a
lag spike when you die now, is it because of the player shadow we enabled
maybe?" Both, and both came with the lighting becoming the page's default.

- **The vanished corpse.** In first person his figure is drawn only into the
  sun's shadow (`foot-body.js` `shadowOnly`, the own shadow: every mesh on
  `SHADOW_ONLY_LAYER`, its own layers kept in `userData.ownShadowMask`).
  `player-corpse.js` copies that figure at the death, layers and all, so the
  corpse cast a shadow and was never drawn (measured: the copy's meshes on
  layer 27). The copy now puts each mesh back on the layers it had. From the
  chase view the figure was drawn and the corpse showed; from first person,
  the usual case, it did not.
- **The spike** was the copy itself, `SkeletonUtils.clone`: 680 ms of a
  669 ms to 1,674 ms frame. three's `Object3D.copy` deep-copies `userData`
  through JSON, and two things kept whole objects there: the lighting lab's
  `gfxCastSeen` (the mesh's material, textures and all: 6.3 MB on each BAR
  part, 47 MB on the figure) and `soldier-dress.js`' `ownMaterials` (1.1 MB).
  Both are `WeakMap`s beside the node now (`gfx-lab.js` `castSeen`,
  `soldier-dress.js` `OWN_MATERIALS`); a copy of a part has no entry, so
  freeing a copy never frees the original's materials. The figure's
  `userData` is 5 KB; the death frame 69 ms (the copy, the ragdoll, the gore,
  18 bone textures). Checked on El Alamein, killed from first person: the
  corpse on the normal layer and drawn, in its blood, under the death camera.
