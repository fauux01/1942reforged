// What a drawn soldier wears: his kit's helmet, pack and pouches, hung on his
// own bones.
//
// A `BFSoldier` template declares a body, a head and two hands and nothing
// else, so every pose glb the extractor writes is bare-headed; the worn parts
// belong to the KIT, and the engine hangs each one off one of three bones of
// the wearer's skeleton (`A` under `Bip01 Head`, `backpack`, `HipPack`). The
// rotation per slot and a part's own offsets are `kit-graft.js`'s, pinned by
// eye (three automated checks once passed a graft with every helmet upside
// down), and this is only the three.js half: fetch `kits.json` and the part
// glbs once, clone a part onto the bone, and take it off again before the
// figure is disposed.
//
// One dresser for every soldier the map page draws -- the bots on foot, in
// their seats and as corpses (`bot-visuals.js`), the human on foot
// (`foot-body.js`) and seated (`seat-pose.js`) -- so they all wear their kits
// the same way. The soldier template itself (the level's `game.setTeamSkin`,
// British on El Alamein's Allied side, Japanese on Wake's Axis) is
// `kit-loadout.js`'s `soldierTemplateFor`; the pose glb it names already
// carries that nation's uniform and head.

import { bonePattern, kitForLevel, kitsByTemplate, wornGrafts } from './kit-graft.js';
import { baseKitName } from './kit-variants.js';
import { beltFrame, extraGrafts, hiddenWorn } from './kit-extras.js';
import { makeOpaque, ownSkins, skinOnto } from './kit-skin.js';
import { wearPagePaint } from './level-skin.js';

/** The flag a grafted part carries: its geometry and materials are the
 *  cache's, shared by every wearer, so disposing a figure must not free them. */
export const KIT_PART = 'kitPart';

export const isKitPart = obj => !!obj?.userData?.[KIT_PART];

/** The materials the page's shading made for a hung part, by part: kept
 *  beside the node, not in its `userData`, which three's `Object3D.copy`
 *  deep-copies through JSON (a copied figure serialised every material, 1 MB
 *  of the frame the human died in, `player-corpse.js`). A copy of the part
 *  has no entry, so freeing a copy never frees the original's materials. */
const OWN_MATERIALS = new WeakMap();

/**
 * Unhook every grafted part from `root`, so a traversal that frees geometry
 * and materials frees only the figure's own. Returns how many came off.
 */
export function undress(root) {
  if (!root) return 0;
  const parts = [];
  root.traverse(obj => { if (isKitPart(obj)) parts.push(obj); });
  for (const part of parts) {
    part.removeFromParent();
    // The materials the page's shading made for this wearer are his own; the
    // textures under them are the cache's and stay.
    for (const m of OWN_MATERIALS.get(part) ?? []) m.dispose();
    OWN_MATERIALS.delete(part);
  }
  return parts.length;
}

/** The kit parts hanging on `root` now, by slot: `{ head, back, hip }`. */
export function wornSlots(root) {
  const out = {};
  root?.traverse(obj => {
    if (isKitPart(obj)) out[obj.userData.kitSlot] = (out[obj.userData.kitSlot] ?? 0) + 1;
  });
  return out;
}

/**
 * The welded weapon's subtree on a pose glb's figure: the node named after
 * the weapon template (`extras.weapon`) that has the weapon's meshes under
 * it. Not simply the node of that name: `UsSoldier.ske` carries a bone called
 * `Thompson` under `Bip01 R Hand`, so a Thompson pose holds two `Thompson`
 * nodes, GLTFLoader keeps names unique by suffixing the second
 * (`Thompson_1`), and the lookup found the empty bone -- a Thompson carried
 * into a death or a swim was never stowed (`c_AsmHideWeapon`).
 *
 * Matched without regard to case, as the game resolves a template name. The
 * kit asks for `MP40` and FHSW's `Weapons.con` creates `Mp40`; the pose export
 * names the subtree after the second and records the first in
 * `extras.weapon`. A case-sensitive match found nothing on 36 of FHSW's pose
 * glbs and 74 of FHSWEurope's (MP40, MP40-II, SG44-ZF, Wz38m, katana and
 * more), so a third-person MP40 was never stowed for a swim or a death, and a
 * bot holding one showed no muzzle flash (`bot-rounds.js` `flash`).
 */
export function weaponNodeOf(root, name, fallback = null) {
  if (!root || !name) return null;
  // A gun drawn with another's gait names that gun (the carried MG 42 with
  // the Bren's, `gaits.json` `weaponGrip`), and the pose holds its own: the
  // body's own weapon's node then. Without it the chase view's flash came off
  // the hidden first-person rig, in front of the camera (features/mg42-lmg).
  if (fallback && fallback !== name) return weaponNodeOf(root, name) ?? weaponNodeOf(root, fallback);
  const pattern = new RegExp(`^${String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(_\\d+)?$`, 'i');
  let best = null;
  let most = 0;
  root.traverse(obj => {
    if (!pattern.test(obj.name) || isKitPart(obj) || isSlung(obj)) return;
    let meshes = 0;
    obj.traverse(o => { if (o.isMesh) meshes++; });
    if (meshes > most) { best = obj; most = meshes; }
  });
  return best;
}

/** Under a slung copy of the primary (`slung-weapon.js` `SLUNG`): the gun
 *  on his back is never the one in his hands (features/slung-primary). */
function isSlung(obj) {
  for (let o = obj; o; o = o.parent) if (o.userData?.slungWeapon) return true;
  return false;
}

/** The bone a kit row names (`A`, `backpack`, `HipPack`), matched loosely. */
function boneNamed(root, want) {
  const pattern = bonePattern(want);
  let found = null;
  root.traverse(obj => { if (!found && !isKitPart(obj) && pattern.test(obj.name)) found = obj; });
  return found;
}

/**
 * `ctx`: `loader` (a GLTFLoader), `bases()` (the model roots to try, the
 * active mod's first and vanilla's after, so a mod that ships only its own
 * worn meshes falls back), `bust()`, and optionally `shade(node)`, the
 * page's level lighting for the wearer's copy of a part (the body it hangs on
 * is shaded the same way, and a part shaded once in the cache would keep the
 * first level's light through a level change), and `level()`, the level on
 * screen (`level.currentDir`), whose own copy of a kit is the one handed out
 * there (`kit-graft.js` `kitForLevel`).
 */
export function createSoldierDress(ctx) {
  const manifests = new Map();     // base -> Promise<Map<kit, row>>
  const parts = new Map();         // glb -> Promise<scene | null>

  function kitsIndex(base) {
    if (!manifests.has(base)) {
      manifests.set(base, fetch(`${base}/kits.json${ctx.bust()}`)
        .then(r => (r.ok ? r.json() : null))
        .then(kitsByTemplate, () => new Map()));
    }
    return manifests.get(base);
  }

  /** The kit row for `kitName`: the first base that knows it, as the level
   *  on screen hands it out (its own copy's worn parts and bag). */
  async function kitRow(kitName) {
    if (!kitName) return null;
    // A class's second kit (kit-variants.js) wears its base kit's helmet and
    // pack and drops its bag: the extracted files know only the game's kits.
    for (const name of new Set([kitName, baseKitName(kitName)])) {
      const key = String(name).toLowerCase();
      for (const base of ctx.bases()) {
        const row = (await kitsIndex(base)).get(key);
        if (row) return { row: kitForLevel(row, ctx.level?.()), base };
      }
    }
    return null;
  }

  function loadPart(glb, bases) {
    const key = `${bases.join('|')}|${glb}`;
    if (!parts.has(key)) {
      parts.set(key, (async () => {
        for (const base of bases) {
          try {
            const gltf = await ctx.loader.loadAsync(`${base}/${glb}${ctx.bust()}`);
            return gltf.scene;
          } catch { /* not in this tree: the next base */ }
        }
        return null;
      })());
    }
    return parts.get(key);
  }

  /**
   * Hang `kitName`'s worn parts on `root`'s bones. `still()` is asked after
   * every await, so a figure disposed while its parts were in flight is not
   * dressed after the fact. Resolves to the number of parts hung.
   */
  async function dress(root, kitName, still = () => true) {
    const found = await kitRow(kitName);
    if (!found || !root || !still()) return 0;
    const bases = [found.base, ...ctx.bases().filter(b => b !== found.base)];
    let hung = 0;
    // Local mod (kit-extras.js, kit-gear-data.js): the modular kit gear,
    // parts the game's kits never had, hung the same way after the kit's own.
    for (const graft of [...wornGrafts(found.row, hiddenWorn(kitName, found.row)), ...extraGrafts(kitName, found.row)]) {
      const source = await loadPart(graft.glb, bases);
      // The level's paint over the part (`level-skin.js`: a winter level's
      // white helmet), on the cached part every wearer copies.
      if (source) await wearPagePaint(source);
      if (!source || !still()) continue;
      const onBone = boneNamed(root, graft.bone);
      if (!onBone) continue;             // no such bone on this figure: silently bare
      // Local mod (kit-extras.js `beltFrame`): the belt's items on the belt,
      // where a Secret Weapons pose moves the bone to his other hip.
      const bone = graft.belt ? beltFrame(onBone) : onBone;
      // Local mod (kit-skin.js): a part rigged on the Biped is bound to this
      // figure's own bones, not hung from one.
      const node = graft.skinned ? skinOnto(root, source) : source.clone(true);
      // A skin inside the part (the M2 tanks' hose) comes out of `clone` on the
      // source's bones, outside this body: a copy of the body (his corpse)
      // then had none, and measuring it threw every frame (the frozen death
      // camera). Bound to the part's own bones of the same name.
      if (!node) continue;
      if (!graft.skinned) ownSkins(node);
      if (!graft.skinned) {
        node.quaternion.set(...graft.quaternion);
        node.position.set(...graft.position);
        // Local mod (kit-gear-data.js `scale`): the pistol drawn to fit the holster.
        if (graft.scale && graft.scale !== 1) node.scale.setScalar(graft.scale);
      }
      node.userData[KIT_PART] = true;
      node.userData.kitSlot = graft.slot;
      node.traverse(obj => { if (obj.isMesh) obj.frustumCulled = false; });
      // Local mod: a part's baked effect emitters (the SW rocket pack's two
      // `Em_RocketPack_mesh` flame cones, `e_JetFire_m1`) are particle
      // templates, not geometry to wear: the effect player draws them while
      // the part burns (`rocket-flame.js`). Hung as they were, the cones burned
      // under every pack wearer standing still. `gun-groups.js` hides a hull's
      // the same way.
      node.traverse(obj => { if (obj.userData?.effect) obj.visible = false; });
      // Local mod (kit-gear-data.js `hideNodes`): a weapon worn as gear loses
      // its projectile copy (and its emitters): taken off, not hidden, so no
      // gun code that walks the body finds and shows them.
      if (graft.hideNodes) {
        const off = [];
        node.traverse(obj => { if (graft.hideNodes.test(obj.name)) off.push(obj); });
        for (const obj of off) obj.removeFromParent();
      }
      // Local mod (kit-gear-data.js `opaque`): solid and lit (kit-skin.js).
      if (graft.opaque) makeOpaque(node);
      if (ctx.shade) {
        const shared = new Set();
        source.traverse(obj => { for (const m of [obj.material].flat()) if (m) shared.add(m); });
        ctx.shade(node);
        const own = new Set();
        node.traverse(obj => {
          for (const m of [obj.material].flat()) if (m && !shared.has(m)) own.add(m);
        });
        OWN_MATERIALS.set(node, [...own]);
      }
      bone.add(node);
      hung++;
    }
    return hung;
  }

  return { dress, kitRow, undress };
}
