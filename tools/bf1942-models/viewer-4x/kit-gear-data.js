// Local mod (features/german-field-gear): what each class of each nation
// wears beyond the game's own kit parts. DATA ONLY: `kit-extras.js` reads it,
// `soldier-dress.js` hangs it. To add gear:
//
//   1. a model: a glb under `models/` (one item, its origin where it hangs
//      from, y up). `split_field_gear.py` cuts a Blender file of several
//      items into these and marks the pieces that come and go;
//   2. an ITEM below: the model, the MOUNT it hangs on, a nudge and a turn,
//      and what it does in play (`behaviour`);
//   3. its id in a nation's LOADOUTS: under `all`, a class, or a variant.
//
// A new nation needs only a LOADOUTS entry (and its own items, or the
// German ones). The bones are every soldier's (the BF1942 Biped), so the
// mounts serve every nation; a body that needs them moved has its own row
// in MOUNT_OVERRIDES. Theatre versions (a tan canister in North Africa) are
// an item's `theatre` models, chosen by the kit row's `theatre`.
//
// Frames (metres, `[yaw, pitch, roll]` degrees as `kit-graft.js`
// `kitPartRotation`):
//   - `HipPack` (slot `hip`): +x forward, +y up, +z to his right. The bone
//     sits 16.5 cm to his LEFT of his pelvis: z 0.165 is his middle, z -0.025
//     his left hip, z 0.355 his right; the belt is at about y 0.02.
//   - `Bip01 Spine2` (slot `none`): X up the spine, Y out of his chest, Z to
//     his left (`slung-weapon.js` `SLING`).
//   - `backpack` (slot `back`): the game's pack frame.

/** Named places on the body. An item hangs at its mount plus its own
 *  `offset`, turned by the mount's `turn` and then its own `rotation`. */
export const MOUNTS = {
  // On the belt, going round from his left front.
  'belt.leftFront': { bone: 'HipPack', slot: 'hip', at: [0.11, 0.0, 0.0], turn: [0, 0, 0] },
  'belt.leftHip': { bone: 'HipPack', slot: 'hip', at: [-0.02, 0.0, -0.04], turn: [0, 0, 0] },
  'belt.leftBack': { bone: 'HipPack', slot: 'hip', at: [-0.12, 0.0, 0.02], turn: [0, 0, 0] },
  'belt.back': { bone: 'HipPack', slot: 'hip', at: [-0.16, 0.0, 0.165], turn: [0, 0, 0] },
  'belt.rightBack': { bone: 'HipPack', slot: 'hip', at: [-0.13, 0.0, 0.29], turn: [0, 0, 0] },
  'belt.rightHip': { bone: 'HipPack', slot: 'hip', at: [-0.02, 0.0, 0.37], turn: [0, 0, 0] },
  'belt.rightFront': { bone: 'HipPack', slot: 'hip', at: [0.11, 0.0, 0.33], turn: [0, 0, 0] },
  'belt.front': { bone: 'HipPack', slot: 'hip', at: [0.14, 0.0, 0.165], turn: [0, 0, 0] },
  // The game's own frames, as its kit parts use them.
  'hipPack': { bone: 'HipPack', slot: 'hip', at: [0, 0, 0], turn: [0, 0, 0] },
  'pack': { bone: 'backpack', slot: 'back', at: [0, 0, 0], turn: [0, 0, 0] },
  // Chest and back, on the upper spine.
  'chest': { bone: 'Bip01 Spine2', slot: 'none', at: [0.02, 0.15, 0], turn: [0, 0, 0] },
  'back': { bone: 'Bip01 Spine2', slot: 'none', at: [0, -0.14, 0], turn: [0, 0, 0] },
  // A part skinned to the whole body (`skinned: true`, kit-skin.js): bound to
  // the wearer's bones by name; the mount only names a bone he must have.
  'body': { bone: 'Bip01 Pelvis', slot: 'none', at: [0, 0, 0], turn: [0, 0, 0] },
};

/** A body whose mounts sit elsewhere: `{ nation: { mount: { at, turn } } }`. */
export const MOUNT_OVERRIDES = {
  // The Japanese hip pack's big front pouches: the belt's front is 7 cm
  // further out (the stick grenades hung inside them).
  Japanese: { 'belt.front': { at: [0.21, 0.0, 0.165] } },
  // The Marine engineer's pack is thinner than the others' big pack: the mine
  // strapped to it (`packMine`) stood 5 cm off it.
  'US Marines': { pack: { at: [0.058, 0, 0] } },
  // The commando is slimmer at the hip: the Bren wallet stood 4 cm off it.
  'British Commandos': { 'belt.rightHip': { at: [-0.02, 0.0, 0.35] } },
};

/**
 * The catalogue. `glb` under `models/`; `theatre` the model by the kit's
 * theatre; `mount`, `offset` and `rotation` where it hangs; `behaviour`:
 *   - `hideWhenHeld`: the whole item goes while that item is in his hands
 *     (a regular expression on the weapon's name: the P38 in its holster);
 *   - `count`: `{ weapon, index }`, shown while he has more than `index` of
 *     that weapon left (a grenade on the belt);
 * `hideNodes`: a pattern for nodes of the model left unseen (a weapon's
 * projectile copy, drawn over its body);
 * `scale`: the model drawn at that size (a pistol made to fit the game's
 * holster);
 * `opaque: true`: its materials made solid and lit (an extract that marked
 * them blended and unlit);
 * `skinned: true`: a part rigged in Blender on the Biped, bound to the
 * wearer's own bones so it bends with him (mount `body`; `offset` and
 * `rotation` unused);
 * `onlyIfWorn: 'back'`: hung only on a kit that wears a part in that slot
 * (the mine strapped to a pack, on an engineer who has one);
 * `onlyIfKit`: a pattern on the kit's name: gear for one kit's own item
 * (the German assault's Panzerfaust, not other German assault kits');
 * `count.nodes`: the count shows and hides those nodes of the model, not
 * the whole item (the Panzerfaust's warhead, its tube left on his back);
 * `onlyIfPrimary`: a pattern on the kit's primary weapon (`kits.json`
 * `primary`): gear for one gun, kept off a kit of the same nation and class
 * that carries another (Road to Rome's British assault has a BAR);
 * `onlyIfNone: 'hip'`: hung only on a kit that wears nothing in that slot
 * (a hip pack for the holster, on a class whose kit has none);
 * and inside a model, pieces marked by `split_field_gear.py` go by
 * themselves: the knife while a knife is drawn, the drums and rockets as
 * the MG 42's spare drums and the Panzerschreck's spare rockets run out.
 */
export const ITEMS = {
  gasMaskCanister: {
    glb: 'German_gasmask_canister.kit.glb', theatre: { 'North Africa': 'German_gasmask_canister_desert.kit.glb' },
    // Behind him, right of his spine, the bread bag to its right.
    mount: 'belt.back', offset: [-0.03, -0.27, 0.03], rotation: [0, 0, 0], switch: 'canister',
  },
  // The game's own parts, for a class that had none. Every nation's hip pack
  // carries the same pistol holster at the bone's origin.
  germanHipPack: { glb: 'German_hippack.kit.glb', mount: 'hipPack', offset: [0, 0, 0], rotation: [0, 0, 0], onlyIfNone: 'hip' },
  britishHipPack: { glb: 'British_hippack.kit.glb', mount: 'hipPack', offset: [0, 0, 0], rotation: [0, 0, 0], onlyIfNone: 'hip' },
  // Secret Weapons' Heer elite gear (`models/mods/xpack2`, on the live site
  // with the expansion's models): the medic's pack with its medkit under it,
  // and the commando pack the elite assault and anti-tank carry.
  // Their pack's material came out of the extract blended and unlit (it
  // drew pale and see-through): `opaque` makes it solid and lit.
  eliteMedicPack: { glb: 'mods/xpack2/GermanElite_Medic_backpack.kit.glb', mount: 'pack', offset: [0, 0, 0], rotation: [0, 0, 0], opaque: true },
  commandoPack: { glb: 'mods/xpack2/BritCommando_BackPack.kit.glb', mount: 'pack', offset: [0, 0, 0], rotation: [0, 0, 0], opaque: true },
  germanBigPack: {
    glb: 'Bacpac_Big_ger.kit.glb', theatre: { 'North Africa': 'BacpacBig_Desert_ger.kit.glb' },
    mount: 'pack', offset: [0, 0, 0], rotation: [0, 0, 0],
  },
  // The owner's field gear (`split_field_gear.py`, `models/gear/`).
  // Turned half round so its belt loop is against him (the model's loop is
  // on its -z side), and 1.5 cm in: it had stood off his hip.
  bayonetFrog: { glb: 'gear/German_bayonet_frog.kit.glb', mount: 'belt.leftHip', offset: [-0.08, -0.29, 0.015], rotation: [180, 0, 0] },
  entrenchingTool: { glb: 'gear/German_entrenching_tool.kit.glb', mount: 'belt.leftBack', offset: [-0.06, -0.41, -0.03], rotation: [0, 0, -20] },
  // At his right rear, turned 50 degrees to follow his hip round (its face
  // to the back-right), the canteen on its flap, 7 cm out along that face.
  breadBag: { glb: 'gear/German_bread_bag.kit.glb', mount: 'belt.rightBack', offset: [0, -0.27, 0.02], rotation: [-50, 0, 0] },
  canteen: { glb: 'gear/German_canteen.kit.glb', mount: 'belt.rightBack', offset: [-0.073, -0.24, 0.042], rotation: [-50, 0, 0] },
  messTin: { glb: 'gear/German_mess_tin.kit.glb', mount: 'belt.back', offset: [0, 0.04, -0.06], rotation: [90, 0, 0] },
  // Flat on his left hip in front of the bayonet frog, its buckled side out
  // (turned half round: the model's own front faced the body).
  mapCase: { glb: 'gear/German_map_case.kit.glb', mount: 'belt.leftFront', offset: [-0.07, -0.3, -0.05], rotation: [180, 0, 0] },
  binocularCase: { glb: 'gear/German_binocular_case.kit.glb', mount: 'chest', offset: [-0.12, 0, 0.03], rotation: [-90, -90, 0] },
  // On his back, rockets up, its foot at the belt. Offsets are in the pack
  // bone's own frame (the `back` slot's half-turn turns the item only).
  rocketFrame: { glb: 'gear/German_rocket_frame.kit.glb', mount: 'pack', offset: [-0.1, 0, 0.22], rotation: [90, 0, -90] },
  // The assault's Panzerfaust (`kit-swaps.js` `adds`, features/panzerfaust)
  // on his back, on the left of his pack: the slung primary stands on its
  // right (`slung-weapon.js`). Its own model, gone while in his hands; its
  // warhead (`count.nodes`) gone once fired, the empty tube left on his back.
  panzerfaust: {
    glb: 'Panzerfaust.glb', mount: 'back', offset: [-0.15, -0.06, 0.13], rotation: [-90, 0, 0],
    onlyIfKit: /^German_Assault(_Desert)?(__|$)/, hideNodes: /projectile|trail|^Em_|fume|muzzle/i,
    behaviour: { hideWhenHeld: /^Panzerfaust$/i, count: { weapon: 'Panzerfaust', index: 0, nodes: /rocket/i } },
  },
  // The gunner's ammunition belt over his left shoulder and across his
  // chest (the owner's, 2026-11-30, modelled by Codex on our skeleton).
  mg42AmmoBelt: { glb: 'gear/German_mg42_ammo_belt.kit.glb', mount: 'body', offset: [0, 0, 0], rotation: [0, 0, 0], skinned: true },
  // On his right hip, in front of the bread bag.
  mg42DrumCarrier: { glb: 'gear/German_mg42_drum_carrier.kit.glb', mount: 'belt.rightHip', offset: [0.04, -0.15, 0.01], rotation: [0, 0, 0] },
  // Across his back, right shoulder to left hip, as the slung gun lies.
  mg42SpareBarrel: { glb: 'gear/German_mg42_spare_barrel.kit.glb', mount: 'back', offset: [-0.19, -0.03, 0.19], rotation: [-45, -90, 0] },
  // The pistol in its holster, and stick grenades behind the belt.
  // In the hip pack's holster (its third piece, at the bone's origin), barrel
  // down, flat to his hip, butt forward: the holster's narrow foot is under
  // its rear half and its wide top runs forward, cut for a cross-draw on the
  // left hip (until 2026-12-03 the butt pointed back, out of the holster).
  // Every nation's hip pack has the same holster, 11 cm across the top and
  // 20 cm deep: a pistol (15 by 22 cm barrel down) drawn at 0.8 sits in it
  // under the flap.
  holsteredP38: { glb: 'WalterP38.glb', mount: 'hipPack', offset: [-0.015, 0.066, -0.02], rotation: [90, -90, 0], scale: 0.8, behaviour: { hideWhenHeld: /^WalterP38$/i } },
  stickGrenade1: { glb: 'GrenadeAxis.glb', mount: 'belt.front', offset: [0, 0, -0.06], rotation: [0, 0, 12], behaviour: { count: { weapon: 'GrenadeAxis', index: 0 } } },
  stickGrenade2: { glb: 'GrenadeAxis.glb', mount: 'belt.front', offset: [0, 0, 0.05], rotation: [0, 0, -12], behaviour: { count: { weapon: 'GrenadeAxis', index: 1 } } },
  // The Japanese medic's hip pack has no big front pouches: his grenades
  // without the Japanese belt front's 7 cm push (`MOUNT_OVERRIDES`), which
  // left them 4 cm off his belt.
  stickGrenadeNear1: { glb: 'GrenadeAxis.glb', mount: 'belt.front', offset: [-0.07, 0, -0.06], rotation: [0, 0, 12], behaviour: { count: { weapon: 'GrenadeAxis', index: 0 } } },
  stickGrenadeNear2: { glb: 'GrenadeAxis.glb', mount: 'belt.front', offset: [-0.07, 0, 0.05], rotation: [0, 0, -12], behaviour: { count: { weapon: 'GrenadeAxis', index: 1 } } },
  // The other nations' pistols in the same holster (the Colt, and the
  // Soviets' TT-33 stand-in, `kit-swaps.js`), and their grenades on the belt.
  holsteredColt: { glb: 'Colt.glb', mount: 'hipPack', offset: [-0.027, 0.038, -0.02], rotation: [90, -90, 0], scale: 0.8, behaviour: { hideWhenHeld: /^Colt$/i } },
  holsteredTT33: { glb: 'TT33.glb', mount: 'hipPack', offset: [-0.026, 0.04, -0.02], rotation: [90, -90, 0], scale: 0.8, behaviour: { hideWhenHeld: /^TT33$/i } },
  grenadeAllies1: { glb: 'GrenadeAllies.glb', mount: 'belt.front', offset: [0, -0.04, -0.07], rotation: [0, 0, 0], behaviour: { count: { weapon: 'GrenadeAllies', index: 0 } } },
  grenadeAllies2: { glb: 'GrenadeAllies.glb', mount: 'belt.front', offset: [0, -0.04, 0.07], rotation: [0, 0, 0], behaviour: { count: { weapon: 'GrenadeAllies', index: 1 } } },
  // The Soviet medic's bag covers his left front: his two grenades beside
  // it, between the bag and the smoke grenade (in their usual place the first
  // sat half inside the bag).
  grenadeAlliesBeside1: { glb: 'GrenadeAllies.glb', mount: 'belt.front', offset: [0, -0.04, -0.02], rotation: [0, 0, 0], behaviour: { count: { weapon: 'GrenadeAllies', index: 0 } } },
  grenadeAlliesBeside2: { glb: 'GrenadeAllies.glb', mount: 'belt.front', offset: [0, -0.04, 0.075], rotation: [0, 0, 0], behaviour: { count: { weapon: 'GrenadeAllies', index: 1 } } },
  // The scouts' bounding mines in their grenades' place on the belt front
  // (the German S-mine, the others' the same mine, `kit-swaps.js` `adds`),
  // and the medics' smoke grenade on the right front: the weapons' own models
  // (their projectile copy hidden, `hideNodes`), going as they are used.
  sMine1: { glb: 'SMine.glb', mount: 'belt.front', offset: [0.02, -0.12, -0.06], rotation: [0, 0, 0], hideNodes: /projectile|trail/i, behaviour: { count: { weapon: 'SMine', index: 0 } } },
  sMine2: { glb: 'SMine.glb', mount: 'belt.front', offset: [0.02, -0.12, 0.06], rotation: [0, 0, 0], hideNodes: /projectile|trail/i, behaviour: { count: { weapon: 'SMine', index: 1 } } },
  boundingMine1: { glb: 'BoundingMine.glb', mount: 'belt.front', offset: [0.02, -0.12, -0.06], rotation: [0, 0, 0], hideNodes: /projectile|trail/i, behaviour: { count: { weapon: 'BoundingMine', index: 0 } } },
  boundingMine2: { glb: 'BoundingMine.glb', mount: 'belt.front', offset: [0.02, -0.12, 0.06], rotation: [0, 0, 0], hideNodes: /projectile|trail/i, behaviour: { count: { weapon: 'BoundingMine', index: 1 } } },
  smokeGrenade: { glb: 'SmokeGrenade.glb', mount: 'belt.rightFront', offset: [0.02, -0.08, 0], rotation: [0, 0, 0],
    // Its thrown smoke trail (`SGrenade trail`) is a mesh of its own.
    hideNodes: /projectile|trail/i, behaviour: { count: { weapon: 'SmokeGrenade', index: 0 } } },
  // The engineer's wrench (the repair pack's model) hung head up flat against
  // his right hip (turned a quarter: the model is thin across its x), hidden while it is in his hand; and one anti-tank mine
  // strapped flat to the outside of his pack (the owner, 2026-11-30: "the
  // wrench on the engineer class ... and maybe one vehicle mine on the
  // outside, just to try"), gone once he has laid them all.
  wrench: { glb: 'RepairPack.glb', mount: 'belt.rightHip', offset: [0.05, -0.22, -0.02], rotation: [90, 0, 0], behaviour: { hideWhenHeld: /^RepairPack$/i } },
  packMine: { glb: 'Landmine.glb', mount: 'pack', offset: [-0.22, 0, 0.05], rotation: [0, 0, -90], onlyIfWorn: 'back',
    hideNodes: /projectile|trail/i, behaviour: { count: { weapon: 'Landmine', index: 0 } } },
  // ---- The other nations' own gear (the owner's sets, 2026-12-03:
  // `kit-models/<nation>/`, `split_field_gear.py` `WHOLE`). Each model
  // stands on its origin, y up, its outer face +z. On the belt a yaw of 0
  // turns that face to his right; -50 to his right rear, -90 behind him,
  // -135 to his left rear, 180 to his left, 90 forward.
  // US and US Marines.
  usCanteen: { glb: 'gear/US_canteen.kit.glb', mount: 'belt.rightBack', offset: [0, -0.22, 0.02], rotation: [-50, 0, 0] },
  // The M1910 shovel hangs blade up in its carrier behind the knife frog, the
  // T-handle down (turned over 2026-12-03: it had hung blade down), the blade
  // turned 50 degrees to lie flat on the belt where it rounds his back (square
  // to his side, its back edge stood out 15 cm).
  usShovel: { glb: 'gear/US_t_handle_shovel.kit.glb', mount: 'belt.leftBack', offset: [-0.007, 0.046, -0.005], rotation: [50, 0, 172] },
  // On his right hip (the front is the game's own pouches; a chest item is
  // hidden by his arms while he aims).
  usBarBelt: { glb: 'gear/US_bar_belt_section.kit.glb', mount: 'belt.rightHip', offset: [0.02, -0.14, 0.02], rotation: [0, 0, 0], onlyIfPrimary: /^Bar1918$/i },
  // Hanging long from his right hip (on his back it stood off the pack).
  usBazookaBag: { glb: 'gear/US_bazooka_bag.kit.glb', mount: 'belt.rightHip', offset: [0.02, -0.46, 0.03], rotation: [0, 0, 0] },
  usToolKit: { glb: 'gear/US_cs34_tool_kit.kit.glb', mount: 'belt.rightFront', offset: [0, -0.18, 0], rotation: [45, 0, 0] },
  usFirstAid: { glb: 'gear/US_jungle_first_aid.kit.glb', mount: 'belt.back', offset: [0.02, -0.15, 0], rotation: [-90, 0, 0] },
  // The scout's game radio is on his back: the handset in its cradle on his right hip.
  usScoutRadio: { glb: 'gear/US_scout_radio.kit.glb', mount: 'belt.rightHip', offset: [0.02, -0.27, 0.02], rotation: [0, 0, 0] },
  // The pack frame (`pack`): offset +x forward, +y across his back, +z down.
  // Centred on his back (it stood 13 cm to one side until 2026-12-03).
  usHaversack: { glb: 'gear/US_m1928_haversack.kit.glb', mount: 'pack', offset: [-0.1, -0.01, 0.22], rotation: [90, 0, -90], onlyIfNone: 'back' },
  // The engineer's anti-tank mine strapped to the haversack, as the others'
  // to their packs (`packMine`), gone once he has laid them all.
  haversackMine: { glb: 'Landmine.glb', mount: 'pack', offset: [-0.272, -0.01, 0.03], rotation: [0, 0, -90], onlyIfNone: 'back',
    hideNodes: /projectile|trail/i, behaviour: { count: { weapon: 'Landmine', index: 0 } } },
  // The M2 flamethrower's tanks (features/m2-flamethrower), on the pack frame
  // in place of the assault's own pack (its variant's `hideWorn`), and the
  // hose in the same file, laid to the gun each frame (`m2-hose.js`). The
  // model: y up, his back -z, the origin on the harness's middle.
  m2Tanks: { glb: 'gear/US_m2_flamethrower_tanks.kit.glb', mount: 'pack', offset: [0.07, 0, 0.1], rotation: [90, 0, -90] },
  // British, Canadian and the Secret Weapons commandos.
  brWaterBottle: { glb: 'gear/British_water_bottle.kit.glb', mount: 'belt.rightBack', offset: [0, -0.23, 0.02], rotation: [-50, 0, 0] },
  // Hung upright behind him, its head in the carrier at the belt and the
  // helve down (lying across the belt it was 51 cm wide: its helve stood out
  // past both hips, by the respirator bag and past his right hip).
  brEntrenchingTool: { glb: 'gear/British_entrenching_tool.kit.glb', mount: 'belt.back', offset: [-0.02, -0.26, 0.104], rotation: [-90, 0, 90] },
  // In the slung position, on his left side above the belt (hung from the
  // belt it covered the knife frog: the knife ran through it).
  brRespiratorBag: { glb: 'gear/British_respirator_bag.kit.glb', mount: 'belt.leftBack', offset: [0, 0.07, 0], rotation: [-135, 0, 0] },
  brBrenWallet: { glb: 'gear/British_bren_magazine_wallet.kit.glb', mount: 'belt.rightHip', offset: [0.02, -0.3, 0.03], rotation: [0, 0, 0], onlyIfPrimary: /^Bren/i },
  // Across his back, left shoulder to right hip, flat on his back under his
  // small pack (over it, its ends stood 8 to 20 cm off him). Not left hip to
  // right shoulder: that ran through the slung respirator and the e-tool.
  brBrenBarrelBag: { glb: 'gear/British_bren_spare_barrel_bag.kit.glb', mount: 'back', offset: [-0.28, 0, -0.27], rotation: [-135, -90, 0], onlyIfPrimary: /^Bren/i },
  piatCarrier: { glb: 'gear/British_piat_bomb_carrier.kit.glb', mount: 'pack', offset: [-0.055, 0, 0.22], rotation: [90, 0, -90], onlyIfNone: 'back' },
  // At the back of his belt, its face to the rear (at his left rear it
  // covered the knife frog).
  brEngineerSatchel: { glb: 'gear/British_engineer_satchel.kit.glb', mount: 'belt.back', offset: [-0.02, -0.24, -0.05], rotation: [-90, 0, 0] },
  // Strapped upright to the left side of his big pack, the head at the top
  // (its 42 cm head across the back of the belt ran into the satchel and the
  // water bottle). Leaning in 12 degrees: the pack narrows to its foot, and
  // stood straight the helve was 2 to 10 cm off it.
  brPickMattock: { glb: 'gear/British_pick_mattock.kit.glb', mount: 'pack', offset: [-0.09, -0.12, 0.24], rotation: [0, -78, 0], onlyIfWorn: 'back' },
  brWireCutters: { glb: 'gear/British_wire_cutters.kit.glb', mount: 'belt.rightFront', offset: [0, -0.26, 0], rotation: [45, 0, 0] },
  // Rolled across the top of the medic's small pack. Only the medic wears it:
  // the packs differ, and behind them it stood 8 cm off the medic's and ran
  // through the engineer's mine; under them it ran into the slung respirator.
  brGroundsheet: { glb: 'gear/British_groundsheet_roll.kit.glb', mount: 'back', offset: [0.285, -0.055, 0], rotation: [90, 0, 0], onlyIfWorn: 'back' },
  // On the entrenching tool's carrier at the back of his belt.
  brMessTins: { glb: 'gear/British_mess_tins.kit.glb', mount: 'belt.back', offset: [0.01, 0, 0], rotation: [-90, 0, 0] },
  // Soviet. The set came unpainted: stand-in colours (`split_field_gear.py` `PAINT`).
  sovFlask: { glb: 'gear/Soviet_flask.kit.glb', mount: 'belt.rightBack', offset: [0, -0.22, 0.02], rotation: [-50, 0, 0] },
  // Where the others' knife frog is (the spade is their melee), at his left
  // rear, upright (tilted, its handle ran up into the holster).
  sovSpade: { glb: 'gear/Soviet_short_spade.kit.glb', mount: 'belt.leftBack', offset: [-0.06, -0.4, -0.03], rotation: [0, 0, 0] },
  sovVeshmeshok: { glb: 'gear/Soviet_veshmeshok.kit.glb', mount: 'pack', offset: [-0.12, 0, 0.25], rotation: [90, 0, -90], onlyIfNone: 'back' },
  sovMessPot: { glb: 'gear/Soviet_mess_pot.kit.glb', mount: 'belt.back', offset: [-0.04, -0.13, 0], rotation: [-90, 0, 0] },
  sovDrumPouches: { glb: 'gear/Soviet_drum_pouches.kit.glb', mount: 'belt.back', offset: [-0.02, -0.15, 0], rotation: [-90, 0, 0] },
  sovAtWallet: { glb: 'gear/Soviet_at_crew_wallet.kit.glb', mount: 'belt.back', offset: [-0.02, -0.25, 0], rotation: [-90, 0, 0] },
  sovSapperBag: { glb: 'gear/Soviet_sapper_bag.kit.glb', mount: 'belt.back', offset: [-0.02, -0.22, -0.04], rotation: [-90, 0, 0] },
  sovRiflePouch: { glb: 'gear/Soviet_rifle_pouch.kit.glb', mount: 'belt.leftBack', offset: [0, -0.09, 0], rotation: [-135, 0, 0] },
  sovOptics: { glb: 'gear/Soviet_scout_optics.kit.glb', mount: 'belt.rightHip', offset: [0.02, -0.16, 0.02], rotation: [0, 0, 0] },
  // Japanese.
  jpWaterBottle: { glb: 'gear/Japanese_water_bottle.kit.glb', mount: 'belt.rightBack', offset: [0, -0.22, 0.02], rotation: [-50, 0, 0] },
  jpHaversack: { glb: 'gear/Japanese_haversack.kit.glb', mount: 'belt.back', offset: [-0.02, -0.23, 0], rotation: [-90, 0, 0] },
  // Upright at his left rear between the knife frog and the haversack (tilted,
  // its handle ran up through the holster; lower, it hung clear behind his
  // thigh).
  jpSpade: { glb: 'gear/Japanese_short_spade.kit.glb', mount: 'belt.leftBack', offset: [-0.07, -0.39, -0.03], rotation: [0, 0, 0] },
  jpFieldPack: { glb: 'gear/Japanese_field_pack.kit.glb', mount: 'pack', offset: [-0.1, 0, 0.22], rotation: [90, 0, -90], onlyIfNone: 'back' },
  // On the back of the field pack, low, against it (the pack's back is 17.7 cm
  // behind the bone).
  jpHango: { glb: 'gear/Japanese_hango_mess_tin.kit.glb', mount: 'pack', offset: [-0.215, 0, 0.1], rotation: [90, 0, -90], onlyIfNone: 'back' },
  jpLmgBag: { glb: 'gear/Japanese_lmg_magazine_bag.kit.glb', mount: 'belt.rightHip', offset: [0, -0.31, 0.02], rotation: [0, 0, 0], onlyIfPrimary: /^Type99/i },
  jpCrewSatchel: { glb: 'gear/Japanese_crew_satchel.kit.glb', mount: 'belt.rightHip', offset: [0, -0.26, 0.02], rotation: [0, 0, 0] },
  // Coiled on top of the engineer's big pack (behind it, the mine is there,
  // and it was left hanging when he had laid the mine), tipped back 35
  // degrees: the pack's top is flat for only 12 cm before it slopes down to
  // the mine, and lying flat the coil's back half stood over the slope.
  jpRope: { glb: 'gear/Japanese_engineer_rope.kit.glb', mount: 'pack', offset: [-0.09, 0.121, -0.222], rotation: [-35, 0, 0], onlyIfWorn: 'back' },
  // On his right hip (at his left rear it sat on the knife frog; the belt
  // front is the big pouches).
  jpCompass: { glb: 'gear/Japanese_compass_case.kit.glb', mount: 'belt.rightHip', offset: [0.02, -0.09, 0.02], rotation: [0, 0, 0] },
};

/** The belt every nation shares for now (the owner, 2026-11-30: "grenades,
 *  pistol holster and pistol, knife and knife holder ... the same as
 *  germans"; their own gear to come): the frog with the knife, the pistol in
 *  the holster, and grenades for the classes whose kit carries them (not the
 *  engineer; the scout's mine takes his, `kit-swaps.js` `adds`). */
function belt({ pistol, grenades, knife = true, hipPack = null, medicGrenades = grenades }, own = {}) {
  const nades = grenades;
  const base = {
    all: [...(knife ? ['bayonetFrog'] : []), pistol],
    Assault: [...nades], 'Anti-tank': [...nades],
    Medic: [...(hipPack ? [hipPack] : []), ...medicGrenades, 'smokeGrenade'],
    Scout: ['boundingMine1', 'boundingMine2'],
    Engineer: ['wrench', 'packMine'],
  };
  // The nation's own gear after the shared belt (2026-12-03).
  for (const [cls, ids] of Object.entries(own)) base[cls] = [...(base[cls] ?? []), ...ids];
  return base;
}
const ALLIED = { pistol: 'holsteredColt', grenades: ['grenadeAllies1', 'grenadeAllies2'] };

/** Each nation's own gear by class (the owner's sets, 2026-12-03), hung
 *  after the shared belt. A pack (`onlyIfNone: 'back'`) only where the
 *  game's kit has nothing on its back; gear for one gun (`onlyIfPrimary`)
 *  only on the kit that carries it. */
const US = {
  all: ['usCanteen', 'usShovel'],
  Assault: ['usBarBelt'],
  'Anti-tank': ['usBazookaBag'],
  Engineer: ['usToolKit', 'usHaversack', 'haversackMine'],
  Medic: ['usFirstAid'],
  Scout: ['usScoutRadio'],
};
// The flamethrower (`kit-swaps.js` `variants`, id `m2`): the tanks for the
// BAR gunner's pack and belt.
const US_FLAMER = { m2: { add: ['m2Tanks'], remove: ['usBarBelt'], hideWorn: ['back'] } };
const US_MARINES = { ...US, all: [...US.all, 'usFirstAid'], Medic: [] };
const BRITISH = {
  all: ['brWaterBottle'],
  // The respirator haversack slung on the left, but not on the engineer,
  // whose big pack fills that place.
  // The Bren gunner's barrel bag lies where the others' groundsheet does.
  Assault: ['brRespiratorBag', 'brEntrenchingTool', 'brBrenWallet', 'brBrenBarrelBag'],
  'Anti-tank': ['brRespiratorBag', 'brEntrenchingTool', 'piatCarrier', 'brMessTins'],
  Engineer: ['brEngineerSatchel', 'brPickMattock', 'brWireCutters'],
  Medic: ['brRespiratorBag', 'brEntrenchingTool', 'brGroundsheet'],
  Scout: ['brRespiratorBag', 'brEntrenchingTool', 'brMessTins'],
};
const SOVIET = {
  all: ['sovFlask', 'sovSpade'],
  Assault: ['sovVeshmeshok', 'sovMessPot'],
  'Anti-tank': ['sovAtWallet'],
  // The sapper bag fills his back: no rifle pouch beside it.
  Engineer: ['sovSapperBag'],
  Medic: ['sovVeshmeshok', 'sovDrumPouches'],
  Scout: ['sovOptics', 'sovRiflePouch', 'sovMessPot'],
};
const JAPANESE = {
  all: ['jpWaterBottle', 'jpHaversack'],
  Assault: ['jpFieldPack', 'jpHango', 'jpLmgBag', 'jpSpade'],
  'Anti-tank': ['jpFieldPack', 'jpHango', 'jpCrewSatchel'],
  Engineer: ['jpSpade', 'jpRope'],
  Medic: ['jpFieldPack', 'jpHango'],
  Scout: ['jpCompass'],
};

/**
 * Who wears what, by the kit row's `nation` and `class` (`kits.json`):
 * `all` for every class of the nation, then each class's own, then a class's
 * second kit (`kit-variants.js`, `German_Assault__mg42`) by its id, which
 * `add`s and `remove`s from its base class's list, and can `move` an item
 * (`{ id: { mount, offset, rotation } }`, replacing the item's own) to make
 * room for what it adds. An item the kit already
 * wears (the same glb in its own row) is not hung twice.
 */
export const LOADOUTS = {
  German: {
    all: ['gasMaskCanister', 'bayonetFrog', 'breadBag', 'canteen', 'holsteredP38'],
    // The assault: Secret Weapons' commando pack (its Heer elite wear it).
    Assault: ['entrenchingTool', 'messTin', 'commandoPack', 'stickGrenade1', 'stickGrenade2',
      ...(typeof location !== 'undefined' && new URLSearchParams(location.search).get('panzerfaust') === '0' ? [] : ['panzerfaust'])],
    'Anti-tank': ['entrenchingTool', 'rocketFrame', 'stickGrenade1', 'stickGrenade2'],
    // No grenades in the engineer's kit.
    Engineer: ['entrenchingTool', 'wrench', 'packMine'],
    // The medic: Secret Weapons' elite medic pack with its medkit (the owner:
    // "at least the medkit look to the stock german medic") and the hip pack,
    // for the holster.
    Medic: ['germanHipPack', 'eliteMedicPack', 'stickGrenade1', 'stickGrenade2', 'smokeGrenade'],
    // The radio is on his back, so no mess tin there.
    Scout: ['germanHipPack', 'mapCase', 'binocularCase', 'sMine1', 'sMine2'],
    variants: {
      // The gunner: no grenades in his kit (`kit-swaps.js` `variants`).
      mg42: {
        add: ['mg42DrumCarrier', 'mg42SpareBarrel', 'mg42AmmoBelt'], remove: ['commandoPack', 'stickGrenade1', 'stickGrenade2', 'panzerfaust'],
        // His right hip is the drum carrier's. His back is stacked as a
        // gunner's in the owner's reference photo (2026-11-30): the gas mask
        // canister lying across it high, on top of the mess tin and over the
        // spare barrel (8 cm out: at the coat it ran through both); the mess
        // tin under it at the belt; the bread bag and canteen below the belt.
        move: {
          breadBag: { mount: 'belt.back', offset: [-0.03, -0.27, 0.07], rotation: [-90, 0, 0] },
          canteen: { mount: 'belt.back', offset: [-0.10, -0.24, 0.04], rotation: [-90, 0, 0] },
          gasMaskCanister: { mount: 'belt.back', offset: [-0.08, 0.25, -0.13], rotation: [0, 90, 0] },
        },
      },
    },
  },
  British: belt({ ...ALLIED, hipPack: 'britishHipPack' }, BRITISH),
  Canadian: belt({ ...ALLIED, hipPack: 'britishHipPack' }, BRITISH),
  // Secret Weapons' British commandos: the British set.
  'British Commandos': belt({ ...ALLIED, hipPack: 'britishHipPack' }, BRITISH),
  US: { ...belt(ALLIED, US), variants: US_FLAMER },
  'US Marines': { ...belt(ALLIED, US_MARINES), variants: US_FLAMER },
  // The shovel is the Soviets' melee (`kit-swaps.js`), so no knife frog: the
  // spade's carrier is on every Soviet's belt instead.
  Soviet: belt({ ...ALLIED, pistol: 'holsteredTT33', knife: false,
    medicGrenades: ['grenadeAlliesBeside1', 'grenadeAlliesBeside2'] }, SOVIET),
  // The Japanese kits carry the P38 and the stick grenade.
  Japanese: belt({ pistol: 'holsteredP38', grenades: ['stickGrenade1', 'stickGrenade2'],
    medicGrenades: ['stickGrenadeNear1', 'stickGrenadeNear2'] }, JAPANESE),
};
