// Local mod (features/german-field-gear): the modular kit gear. What each
// nation's classes wear is DATA, in `kit-gear-data.js` (mounts, the item
// catalogue, the loadouts); this reads it for one kit, hands
// `soldier-dress.js` the parts to hang (`extraGrafts`), and once a frame
// makes the pieces that come and go follow play (`updateGear`): the P38
// leaves its holster and the knife its frog while drawn, the MG 42's spare
// drums, the Panzerschreck's spare rockets and the stick grenades go as they
// are used.
//
// `?canister=0` leaves the gas mask canister off, `?fieldgear=0` the rest.

import { kitPartRotation, quatMul, slotRotation } from './kit-graft.js';
import { baseKitName } from './kit-variants.js';
import { ITEMS, LOADOUTS, MOUNTS, MOUNT_OVERRIDES } from './kit-gear-data.js';
import { layHose, restHose } from './m2-hose.js';

const params = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); } })();

export const KIT_EXTRAS = {
  /** Items with `switch: 'canister'`. */
  canister: params.get('canister') !== '0',
  /** Every other item. */
  gear: params.get('fieldgear') !== '0',
};

/** The item ids a kit wears: its nation's `all`, its class's, and its
 *  variant's changes. `row` is the kit's `kits.json` row. */
/** The variant's row of `LOADOUTS[nation].variants` for `kitName`, or null. */
function variantChange(kitName, row) {
  const variant = String(kitName ?? '').includes('__') ? String(kitName).split('__').pop() : null;
  return variant ? LOADOUTS[row?.nation]?.variants?.[variant] ?? null : null;
}

/** The game kit's worn slots a variant takes off (`hideWorn`: the BAR
 *  gunner's pack under the M2's tanks), as `kit-graft.js` `wornGrafts` takes them. */
export function hiddenWorn(kitName, row) {
  const slots = variantChange(kitName, row)?.hideWorn;
  return slots?.length ? new Set(slots) : null;
}

export function loadoutOf(kitName, row) {
  const nation = LOADOUTS[row?.nation];
  if (!nation) return [];
  // A variant's row in the Kit Inspector names its class "Assault (MG 42)".
  const cls = String(row?.class ?? '').replace(/ \(.*\)$/, '');
  const ids = [...(nation.all ?? []), ...(nation[cls] ?? [])];
  const change = variantChange(kitName, row);
  const out = ids.filter(id => !(change?.remove ?? []).includes(id));
  for (const id of change?.add ?? []) if (!out.includes(id)) out.push(id);
  return out;
}

/** One item as a graft: `{ glb, bone, slot, position, quaternion, id }`. */
export function itemGraft(id, { nation = null, theatre = null, move = null } = {}) {
  const item = ITEMS[id] && move ? { ...ITEMS[id], ...move } : ITEMS[id];
  if (!item) return null;
  const base = MOUNTS[item.mount];
  if (!base) return null;
  const mount = { ...base, ...(MOUNT_OVERRIDES[nation]?.[item.mount] ?? {}) };
  const glb = (theatre && item.theatre?.[theatre]) || item.glb;
  const at = mount.at ?? [0, 0, 0], off = item.offset ?? [0, 0, 0];
  let q = slotRotation(mount.slot);
  if (mount.turn?.some(Boolean)) q = quatMul(q, kitPartRotation(mount.turn));
  if (item.rotation?.some(Boolean)) q = quatMul(q, kitPartRotation(item.rotation));
  return { glb, bone: mount.bone, slot: id, id, position: [at[0] + off[0], at[1] + off[1], at[2] + off[2]], quaternion: q,
           hideNodes: item.hideNodes ?? null, skinned: !!item.skinned,
           opaque: !!item.opaque, scale: item.scale ?? 1,
           // On the belt (not in the game's hip pack): hung on `beltFrame`.
           belt: /^belt\./.test(item.mount) };
}

/** Where `HipPack` hangs off `Bip01 Spine` in every vanilla and Road to Rome
 *  pose and 171 of Secret Weapons' 186: his left hip. Its other 15, the
 *  poses for the BrenLMG, the two knives, the Gewehr 43 and the shotgun, put
 *  it on his right hip, turned 16 degrees (and 12 cm further back for the
 *  last two), so the commando
 *  assault's whole belt stood 10 to 27 cm off his right side, and any
 *  commando's or elite's would jump there with his knife drawn. */
const BELT_FRAME = {
  position: [-0.032821331173181534, 0.03025263361632824, 0.16122795641422272],
  quaternion: [0.6563976050891545, 0.7485409292855698, -0.0619111068386721, 0.07068044331472859],
};

/** The belt's own frame beside `hipBone`: the bone's usual place, whatever
 *  the pose does with the bone. The belt's items hang on it; the game's hip
 *  pack and the pistol in its holster stay on the bone, as the game draws
 *  them. Made once per figure, an empty node the undress leaves. */
export function beltFrame(hipBone) {
  const spine = hipBone?.parent;
  if (!spine) return hipBone;
  let frame = spine.children.find(c => c.userData?.beltFrame);
  if (!frame) {
    frame = new hipBone.constructor();
    frame.name = 'kitBeltFrame';
    frame.userData.beltFrame = true;
    frame.position.set(...BELT_FRAME.position);
    frame.quaternion.set(...BELT_FRAME.quaternion);
    spine.add(frame);
  }
  return frame;
}

/** The extra parts `kitName` wears. `row`, the kit's own row (the base
 *  kit's for a variant), names its nation, class and theatre, and keeps an
 *  item off a kit that wears its glb already. */
export function extraGrafts(kitName, row = null) {
  if (!kitName || !row) return [];
  const own = new Set((row.worn ?? []).map(w => String(w.glb).toLowerCase()));
  const out = [];
  const moves = variantChange(kitName, row)?.move ?? {};
  for (const id of loadoutOf(kitName, row)) {
    const item = ITEMS[id];
    if (!item || !(item.switch === 'canister' ? KIT_EXTRAS.canister : KIT_EXTRAS.gear)) continue;
    // A hip pack for the holster, only where the kit has none of its own.
    if (item.onlyIfNone && (row.worn ?? []).some(w => w.slot === item.onlyIfNone)) continue;
    if (item.onlyIfWorn && !(row.worn ?? []).some(w => w.slot === item.onlyIfWorn)) continue;
    // Gear for one gun, only on a kit that carries it (the Bren's wallet on
    // the British assault, not on Road to Rome's, who has a BAR).
    if (item.onlyIfPrimary && !item.onlyIfPrimary.test(String(row.primary ?? ''))) continue;
    if (item.onlyIfKit && !item.onlyIfKit.test(kitName)) continue;
    const g = itemGraft(id, { nation: row.nation, theatre: row.theatre, move: moves[id] });
    if (!g || own.has(g.glb.toLowerCase())) continue;
    out.push(g);
  }
  return out;
}

/** The marked pieces' weapons (`split_field_gear.py`): a piece shows while
 *  he has more spares of it than its index. */
const COUNTED = { drums: 'MG42LMG', rockets: 'Panzershreck', piatBombs: 'Bazooka' };
/** The marked pieces that leave while a weapon is in his hands: the knife
 *  from its frog, the Soviet spade from its carrier (their melee,
 *  `kit-swaps.js`). */
const HELD = { knife: /^knife/i, shovel: /shovel/i };

const GEAR = new WeakMap();

/** The pieces on `root` that come and go, gathered again when its parts change. */
function gearOf(root) {
  let parts = 0;
  root.traverse(o => { if (o.userData?.kitSlot) parts++; });
  const cached = GEAR.get(root);
  if (cached && cached.parts === parts) return cached.list;
  const list = [];
  root.traverse(o => {
    const item = o.userData?.kitSlot ? ITEMS[o.userData.kitSlot] : null;
    const b = item?.behaviour;
    if (b?.hideWhenHeld) list.push({ node: o, held: b.hideWhenHeld });
    if (b?.count) {
      const at = b.count.nodes ? [] : [o];
      if (b.count.nodes) o.traverse(c => { if (c !== o && b.count.nodes.test(c.name)) at.push(c); });
      for (const node of at) list.push({ node, weapon: b.count.weapon, index: b.count.index });
    }
    const heldBy = HELD[o.userData?.gearHide];
    if (heldBy) list.push({ node: o, held: heldBy });
    const counted = COUNTED[o.userData?.gearCount];
    if (counted) list.push({ node: o, weapon: counted, index: o.userData.gearIndex | 0, spareOnly: true });
  });
  GEAR.set(root, { parts, list });
  return list;
}

/**
 * Once a frame for a body near the camera. `held` is the item in his hands;
 * `ammo(weapon)` answers `{ rounds, spare }` for an item of his kit, or null
 * when it is not known (the piece then stays).
 */
export function updateGear(root, { held = null, ammo = () => null } = {}) {
  if (!root || !(KIT_EXTRAS.canister || KIT_EXTRAS.gear)) return;
  const name = String(held ?? '');
  // The M2's hose from his tanks to the gun in his hands (m2-hose.js).
  if (/^M2Flamethrower$/i.test(name)) layHose(root); else restHose(root);
  for (const g of gearOf(root)) {
    let show = true;
    if (g.held) show = !g.held.test(name);
    else if (g.weapon) {
      const a = ammo(g.weapon);
      if (a) {
        // A carried spare is a drum or a rocket on him; a grenade in his
        // hand is one off the belt.
        const inHand = name.toLowerCase() === g.weapon.toLowerCase();
        const left = g.spareOnly ? a.spare : a.spare + (inHand ? 0 : a.rounds);
        show = g.index < left;
      }
    }
    if (g.node.visible !== show) g.node.visible = show;
  }
}
