# Slung primary

How does a soldier's primary gun stay on him, slung on his back, while he holds
his knife, pistol, grenade, kit item or binoculars in third person?

## 2026-11-27: the primary on the back

### The problem

Every third-person body is a pose built for one (soldier, item in hand) pair
(`<Soldier>__<Weapon>.pose.glb`, or its split recipe). The weapon is welded
under the right hand. When a man raised his knife, the body was rebuilt holding
the knife, and his rifle was gone until he raised it again. The engine draws
nothing on the back either. The owner asked for the primary to be drawn slung on
the back or shoulder while another item is in hand, and to be back in his hands
when he switches back. It must look right on the carried MG 42 (`MG42LMG`,
[mg42-lmg](../mg42-lmg/README.md)) and must not clip into the kits that wear
backpacks.

### What was built

`viewer-4x/slung-weapon.js`:

- `slingWanted(held, primary)`: true when the item in hand is not the kit's
  primary, and the primary is a gun (not a medpack, wrench, explosive, mine,
  grenade, knife or binoculars).
- `hangSling(root, weaponNode, name)`: clones the weapon node, puts it at rest
  (identity transform, no muzzle flashes, none of the MG 42 hold's `mg42*`
  marks) and hangs it under `Bip01 Spine2` in a holder named `<W> slung`
  (`userData.slungWeapon`). Its geometry and materials are shared with the
  cached pose, like every other figure, so nothing needs to be disposed.
- `slingPrimary({ root, poses, soldier, held, primary, current, shade })`: takes
  the primary's weapon node from the pose cache's (soldier, primary) pair, which
  is usually loaded already, and hangs it if `root` is still the current body.
  When the body holds the primary, the copy comes off.

The copy goes on with the body that holds the new item, and that body is built
at the moment the item comes to hand. So the gun appears on the back as the new
item appears in the hand, and goes back to the hands with the primary's body. It
is instant: there is no slinging animation.

Where it is called:

| Body | File | Primary from |
|---|---|---|
| The player's chase body | `foot-body.js` `ensureFootBody` -> `slingFootBody` | `hand-weapon.js` `kitPrimaryName()`: the kit's slot 3 (`primaryItemIndex`), passed as `ensureFootBody`'s 4th argument |
| Bots | `bot-visuals.js` `wear` | `bot.kitPrimary` |
| Replays | `bot-visuals.js` `wear` | `actor.slingPrimary` (`replay-bodies.js`). `hold` turns `kitPrimary` into the item in hand, so the kit's own primary is kept apart |
| LAN / multiplayer remotes | `netcode-render.js` `slingRemote` (`newSoldier`, `reequip`) | the last gun seen in his hands at item 3 (`s.primarySeen`), else the base kit's `primary`. A room names the kit by its class row, which resolves to the base kit, so the MG 42 variant is only known from his hands |

`showSling(root, on)` follows the gun in hand: wherever a renderer puts the
weapon away (`c_AsmHideWeapon`: swimming, the ladder, the parachute's fall, a
blast, a death), the gun on the back goes too. Each frame sets it beside
`weaponNode.visible` in `foot-body.js`, `bot-visuals.js` (live bodies and the
death) and `netcode-render.js` (the swim and flight, and the corpse). Without
this, a man killed holding his pistol would still carry his MG 42 while his kit
lay beside him as a pickup.

The first-person view is unchanged. The chase body is hidden there, and the
`?gfx=1` own-shadow pass puts every mesh of the body on the shadow-only layer on
every frame, the copy included.

`soldier-dress.js` `weaponNodeOf` skips anything under a slung copy, so the gun
on the back is never taken for the gun in hand.

### Placement

This first placement was replaced on 2026-11-28 (below): a man with no pack
now wears the gun across his back.


The placement is in the spine bone's own frame. Every soldier shares it (Bip01:
X up the spine, Y out of the chest, Z to his left). The weapon's model frame is
also shared by every weapon (barrel along -Z, top +Y). This was read off the
MG 42 in hand and confirmed on the K98, No4, Bren, BAR, No4 sniper and Bazooka.

`SLING` = `{ bone: 'Bip01 Spine2', at: [-0.12, -0.09, -0.27], tilt: 0.2 }`:

- The gun's box sits 0.12 m down the spine and 0.27 m to his right.
- The gun's top face sits 0.09 m behind the bone, on his back. A deep gun stands
  further off the back rather than into it: with the box centred, the Bren's top
  magazine went into his back.
- The muzzle points up the back and leans 0.2 rad toward his right shoulder.
  The top of the gun is against his back.
- `Bip01 Spine2` is the bone the kits' `backpack` hangs on, so the gun keeps its
  place beside the pack in every stance.

The packs, in Spine2's frame (measured on El Alamein): the German and British
engineer's pack spans Z -0.20..0.17 (to his right is negative), Y -0.32..-0.05,
X -0.21..0.34. The British medic's spans Z -0.14..0.12. The scout's radio box
and the British assault's pack were checked by eye. A sweep of lean against
offset, counting the K98's vertices inside the engineer's pack box:

| lean (rad) | Z -0.20 | Z -0.25 | Z -0.28 |
|---|---|---|---|
| 0.3 | 110 | 25 | 0 |
| 0.2 | 101 | 0 | 0 |
| 0.1 | 74 | 0 | 0 |
| 0 | 35 | 0 | 0 |

With the earlier centred anchor the overlap counts were inconsistent between
bodies, so the box metric was used only for this sweep. The final placement was
checked by eye from every side.

### The MG 42's hold

`mg42-hold.js` `holdMg42` finds the left hand's target (`mg42Hold`), the bipod
legs (`mg42Leg`) and the drum (`mg42Drum`) by their marks anywhere under the
body. On a slung copy it found them too: the left hand of a man holding his knife
was pulled round to the gun on his back, and the bipod spread on a prone man. The
copy drops every `mg42*` mark, so it is the gun at rest with its legs folded, and
the hold reports no body (`__mg42Hold().body` is null) while the pistol is in
hand.

### How it was checked

- `tests/test_slung_weapon.py` (node harness `tests/slung_weapon_harness.mjs`).
  It covers: which items sling; the copy lands under `Bip01 Spine2` (spaces or
  underscores) behind him and to his right, muzzle up and leaning right, top
  against his back; no hold marks and no flash on the copy; hidden and shown
  with the weapon in hand; one copy at a time, off again when the primary is
  held; from the pose cache, only on the current body, with the cached pose left
  whole.
- The tests that load the changed files were run in two sets: 458 of 460 pass,
  then 260 of 260 (3 skipped) for the harnesses that load `foot-body.js`,
  `bot-visuals.js` or `netcode-render.js` through other modules. The two
  failures are a fog shader-chunk assertion (`test_viewmodel_muzzle`) and a
  texture-cache prefill count (`test_viewmodel_level_skin`), neither of which
  touches the sling. `scripts/verify.sh --skip-e2e` stopped in `test_effects`
  on a missing `bf1942/Kasserine_Pass` archive on this machine.
- In the browser on El Alamein (`?shots=1&mute=1`), close-up renders from behind,
  each side and the front:
  - Player, German MG 42 assault: the MG 42 is slung while the pistol or knife
    is in hand, and gone when slot 3 is back. Checked standing, crouched and
    prone, with the bipod folded and the left hand on the pistol.
  - Player, German engineer (pack): the K98 sits to the right of the pack.
  - Player, British assault (pack): the BAR sits to the right of the pack.
  - Bots: a British assault holding his Colt wore his Bren (through `wear`). The
    Bren, the No4 sniper by the British scout's radio pack and the Bazooka were
    hung on bots to judge them. All are upright and clear of the packs.

### Open

- Not exercised in the browser: a replay (recording `8t224pppqe`, Berlin, pid 1
  draws his knife at 27.00) and a LAN game with an MG 42 guest switching to his
  pistol.
- Long tubes (Bazooka, Panzerschreck) reach above the helmet and down to the
  knee. That looks right for a carried tube; the owner may want them shorter or
  across the back.
- Seen in the browser: the player on both sides standing, the Axis player
  crouched and prone, and a bot through the real `wear` path. Not seen: an
  MG 42 bot through `wear`, bots crouched or prone, the Allied player crouched
  or prone. They share the spine bone and the code path, so they should match.

## 2026-11-28: on his back, not beside his arm

### The problem

The owner tried it on Berlin with the German assault (no pack): the gun floated instead of being attached to the body. The first placement put every
gun 0.27 m to his right, which only made sense with a pack beside it. On a man
without one, that is past the edge of his torso: the StG 44 hung beside his
right arm, standing, crouched and prone.

### What changed

`SLING` now has two places, both in `Bip01 Spine2`'s frame:

| | at (down, behind, across) | lean | where |
|---|---|---|---|
| `bare` | -0.10, -0.11, -0.03 | 0.45 rad | diagonally across the middle of his back, muzzle over his right shoulder, stock at his left hip |
| `packed` | -0.12, -0.10, -0.25 | 0.1 rad | upright against the right side of the pack |

- Which one applies depends on whether a kit part hangs on the body's `backpack`
  bone. The kit is dressed after the body is built, and a kit picked up off the
  ground can add or remove the pack. So `showSling`, which runs every frame,
  checks the bone's children (a few nodes, no walk of the body) and moves the
  gun when that changes.
- The behind value is the coat itself. On Berlin, the German assault's skinned
  body puts the back of his coat 0.11-0.14 m behind the bone across the middle
  of his back. It was measured from the posed vertices
  (`SkinnedMesh.getVertexPosition`). At the old 0.08 m the gun's face sat about
  3 cm inside the coat. It now rests on it.

### How it was checked

- `tests/test_slung_weapon.py`, 8 tests:
  - with no pack, the gun's middle is within 8 cm of the spine and the muzzle
    leans right;
  - with a pack dressed on after the gun was hung, the next frame moves the gun
    more than 0.2 m to the right and nearly upright;
  - with the pack taken off, it moves back.
- In the browser on Berlin:
  - German assault holding his P38: StG 44 across his back, standing and prone.
    Prone, it lies flat on his back.
  - A German engineer bot with his pack: the gun stands against the pack's
    right side.

## 2026-11-28 (second pass): long items, between belt and head

### The problem

The owner, on Berlin: the bazooka still stuck out from the back.
Every item was centred at one height on `Bip01 Spine2`, so a long one reached far
below the belt. The Soviet AT's 1.54 m bazooka ended at his knees. When a
running man's torso leans forward (Spine2 about 25° from upright), everything
below the belt swings out behind his legs: that end stood about 0.4 m off him.

Two other findings from the same checks:

- In every pose, `Bip01 Spine3` sits a steady 22-24° ahead of Spine2. Standing,
  the back's surface in Spine2's frame is flat (0.11-0.14 m behind the bone)
  from the belt up to 0.2 m above the bone, and only curves forward at the
  shoulders. So staying on Spine2 is right.
- The copy forced every node of the weapon visible. Its parts now keep the
  visibility the pose gave them; only the copy itself is shown.

### What changed

`slingSpot(length, packBox)` picks the place from the item's own length (its
model box along the barrel) and the pack's box. The pack's box is read from the
dressed kit part's geometry in Spine2's frame, and read again whenever the pack
changes.

- Every item stays between `waist` (0.5 m down the spine from Spine2, his belt)
  and `crown` (0.45 m up). `leanFor` leans a longer item further across his back
  until its ends fit. The plain lean is 0.45 rad (the StG 44, the PPSh, the
  MP 40). The MG 42 gets about 0.74 rad, and the bazooka and Panzerschreck about
  0.95 rad, diagonally from his left hip to over his right shoulder.
- With a pack, a gun up to 1.3 m stands upright 0.05 m to the right of the pack's
  own box. It is raised if its foot would fall below his belt.
- With a pack, a longer tube lies diagonally across the back of the pack,
  resting on it (just behind the pack's far face).

### How it was checked

- `tests/test_slung_weapon.py`, 10 tests: for 0.94, 1.1, 1.22 and 1.54 m items,
  with and without the engineer's pack, the foot never goes below the belt, and
  the top never goes above the crown except beside a pack; longer items lean
  further; with a pack, rifles stand at the pack's side and tubes lie on its
  back.
- In the browser on Berlin, on running bots, the gun each was holding was
  hung on his own back:
  - German AT, Panzerschreck, no pack: diagonal and tight to the back.
  - German engineer, K98, pack: upright beside the pack.
  - The Panzerschreck on that engineer's pack: diagonal across the back of the
    pack.
  - Soviet medic, PPSh, no pack: diagonal on the back, stock at the left hip.
- The weapon switch itself did not go through in that test tab, so these were
  hung directly rather than through a switch. The switch path is unchanged from
  the first pass.


## The Kit Inspector slings the primary; tubes stand upright (2026-12-09)

- `kits.html` now hangs the kit's primary on his back while he holds anything else, through the game's own `slingPrimary`. Its dresser (`kit-worn.js`) marks its parts `kitPart` as `soldier-dress.js` does, so the sling finds his pack the same way.
- Reported: the bazooka and Panzerschreck floating off the back for the Japanese, Soviet, US and Marine anti-tank classes (and the French, Italians, British commandos and German elites), while the German and British ones, standing upright beside the rocket frame or PIAT carrier, looked right. Measured along the tube: laid diagonally over a pack it touched the pack's middle alone and stood 0.15 to 0.3 m off his shoulder and hip, and to stay between belt and head it leaned about 50 degrees, its ends 0.5 to 0.6 m out past his sides.
- Now every slung item stands upright beside a pack (the `over` placement and the `slingBeside` mark are gone), and a tube (past `besideMax`) on a man with no pack stands upright up his back, foot at his belt, muzzle over his head. Rifles and guns without a pack keep the diagonal.
- Checked in the Kit Inspector, every anti-tank class of the three packs: the tube spans the same envelope as the German one (0.10 to 0.36 m behind his spine, its foot at his belt).
