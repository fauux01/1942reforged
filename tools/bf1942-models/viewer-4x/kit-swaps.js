// Local mod (INVENTION): weapons from other games in this one's kits
// (features/m91-sniper). The owner, 2026-11-16: "extract the Nagant M91/30
// sniper and try to merge it into the soviet sniper class in our game".
//
// Battlefield Vietnam's M91/30 sniper (`M91`: its model, its first-person rig
// over our own sleeves and hands, its animations and its shell-at-a-time
// reload, magazine-change.js) stands in for the No4Sniper in the Soviet scout
// kit. Applied to the loadouts file as it arrives, so every reader (the spawn
// screen, the kit bar, the bots) sees the same kit; a re-extracted file is
// patched the same way. `?m91=0` keeps the shipped kit.
import { TANK_GUNS } from './ballistics.js';

const params = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); } })();

// Secret Weapons' Commando engineer's class picture, the Auto-5 kit (graft_shotgun.py `ICONS`).
const SHOTGUN_KIT_ICON = 'kits/Kit_AlliesEngineer_Auto5.tga';
export const KIT_SWAPS = {
  on: params.get('m91') !== '0',
  /** Every kit of a nation (the loadouts' `nation`) -> { shipped weapon: its
   *  stand-in }. Battlefield Vietnam's `TT33` (its Model 54, a Tokarev TT-33)
   *  for the Colt every Soviet class carries (the owner, 2026-11-17: "add the
   *  Model 54 from BF vietnam to the soviet classes ... call it Tokarev
   *  TT-33"). `?tt33=0` keeps the Colt. */
  nations: {
    Soviet: {
      ...(params.get('tt33') === '0' ? {} : { Colt: 'TT33' }),
      // Battlefield Vietnam's entrenching shovel for the knife, as a melee:
      // the knife's stab grafted onto it (graft_fire_arms.py), its own dig
      // left out (the owner, 2026-11-17: "only would want it as a cool melee
      // instead of just a knife"). `?shovel=0` keeps the knife.
      ...(params.get('shovel') === '0' ? {} : { KnifeAllies: 'NVAShovel' }),
      // The owner's PPSh-41 (2026-11-29, `graft_ppsh41.py`, features/ppsh41)
      // for the MP18 (vanilla's Soviet medic): the MP18's rig, poses and bots'
      // AI row, the owner's gun and drum. `?ppsh=0` keeps the MP18.
      ...(params.get('ppsh') === '0' ? {} : { Mp18: 'PPSh41' }),
    },
  },
  /**
   * Items added to a class, in the next free slot: `weapon` by the kit's
   * nation (`*` for the rest), only in `kits` when given. The owner, 2026-11-17: Battlefield Vietnam's
   * `BouncingBetty` for every side's scout ("the bouncing betty would be
   * renamed German S-mine"), the same mine under another name for the
   * others, and its `SGrenade` as the medics' smoke grenade (`?smine=0`,
   * `?smoke=0` leave them out). The assets are built from Battlefield
   * Vietnam's (bounding-mine.js, smoke-screens.js).
   */
  adds: [
    // The scouts' mine takes their grenades' place, in its slot, with the
    // landmine's icon for now (the owner, 2026-11-17: "remove grenades of
    // snipers, just give them anti personel mines").
    ...(params.get('smine') === '0' ? [] : [{ cls: 'Scout', weapon: { German: 'SMine', '*': 'BoundingMine' },
      icon: 'Weapon/Icon_landmine.tga', replaces: ['GrenadeAllies', 'GrenadeAxis'] }]),
    ...(params.get('smoke') === '0' ? [] : [{ cls: 'Medic', weapon: { '*': 'SmokeGrenade' }, icon: 'Weapon/Icon_grenadeallies.tga',
      // Its bar icon is the kit's own grenade's until it has its own (the
      // owner, 2026-11-17: "just use the normal grenade as a placeholder").
      iconLike: ['GrenadeAllies', 'GrenadeAxis'] }]),
    // The owner's Panzerfaust (2026-12-14, `graft_panzerfaust.py`,
    // features/panzerfaust) for the German assault, in slot 5 beside his
    // stick grenades: one throwaway shot, as German infantry carried them
    // late in the war ("carry a couple of grenades and the panzerfaust").
    // The anti-tank kit keeps its Panzerschreck. `?panzerfaust=0` leaves it out.
    ...(params.get('panzerfaust') === '0' ? [] : [{ cls: 'Assault', kits: ['German_Assault', 'German_Assault_Desert'],
      weapon: { German: 'Panzerfaust' }, icon: 'Weapon/Icon_panzerfaust.tga' }]),
  ],
  /** Kit -> { shipped weapon: its stand-in }. */
  kits: {
    Rus_Scout: { No4Sniper: 'M91' },
    // The owner's unscoped M91 (2026-11-16, graft_ads_glb.py): the Soviet
    // engineer's rifle, aimed down its iron sights.
    Rus_Engineer: { No4: 'M91Iron' },
    // The M1 Garand for the US Army engineer's No. 4 (2026-12-08,
    // features/m3-grease-gun), as the Marine engineer carries it: vanilla,
    // Secret Weapons and Road to Rome's Italian-front kit. The Marine's rig
    // over the US soldier's sleeves (`graft_us_garand.py`). `?garand=0`
    // keeps the No. 4.
    ...(params.get('garand') === '0' ? {} : { US_Engineer: { No4: 'M1Garand' }, It_US_Engineer: { No4: 'M1Garand' } }),
  },
  /** Kit -> items taken out of it (its slot, its bar icon). */
  removes: {},
  /** Kit -> its class-screen picture, for a kit whose gun changed (the
   *  owner's render of 2026-12-15: the Soviet medic with the PPSh-41). */
  kitIcons: {
    ...(params.get('ppsh') === '0' ? {} : { Rus_Medic: 'Kits/Icon_medic_ppsh41.tga' }),
  },
  /**
   * A class's second kit, picked on the class screen with a switch on the
   * class's row, as Battlefield 2 gave each class two (the owner,
   * 2026-11-27: "a little button that switch the assault class from the
   * standard one to the special MG42 one"; kit-variants.js). Base kit ->
   * the variant: its `id`, the switch's two words (`base`, `label`), the
   * swaps and removals that make it from the base, its class-screen picture
   * (`kitIcon`) and the share of the base kit's bots that take it
   * (`botShare`). Written into the loadouts as `<base>__<id>`.
   *
   * The owner's carried MG 42 (2026-11-26, `graft_mg42.py`,
   * features/mg42-lmg): the Bren's handling, the stationary MG 42's round,
   * no grenades ("remove the grenades ... we gotta nerf this guy").
   * `?mg42=0` leaves the assault with its StG 44 alone.
   */
  variants: {
    ...(params.get('mg42') === '0' ? {} : Object.fromEntries(['German_Assault', 'German_Assault_Desert'].map(base => [base, {
      id: 'mg42', base: 'StG 44', label: 'MG 42',
      // Built from the base after its additions: the Panzerfaust goes with
      // the grenades (the gunner carries neither).
      swaps: { Sg44: 'MG42LMG' }, removes: ['GrenadeAxis', 'Panzerfaust'],
      kitIcon: 'Kits/Icon_assault_mg42.tga', botShare: 0.4,
    }]))),
    // The owner's M1 Carbine (2026-12-04, `graft_m1carbine.py`,
    // features/m1-carbine): "add this into an American class that makes
    // sense". The engineer's, as the carbine went to the engineers, gunners
    // and others whose hands were full with other work: in place of the US
    // Army engineer's No. 4 (vanilla, Road to Rome's Italian-front kit,
    // Secret Weapons) and the Marine engineer's M1 Garand. The rest of the
    // kit stays. No class picture of its own yet. `?carbine=0` leaves the
    // engineers with their rifles alone.
    //
    // Secret Weapons' shotgun (2026-12-15, `graft_shotgun.py`,
    // features/sw-shotgun): the US engineers' other second kit. A class has
    // two choices, never three, so each US map gives the engineer the Garand
    // and one of these, by its `levels`: the shotgun for the Pacific islands
    // and the close fighting of the hedgerows and the raids, the carbine for
    // the open Army fronts and the carrier maps (chosen with the owner,
    // 2026-12-15). `?shotgun=0` leaves it out.
    ...Object.fromEntries(['US_Engineer', 'It_US_Engineer', 'USMarine_Engineer'].map(base => {
      // Made from the base as it stands: the Garand, unless `?garand=0`.
      const rifle = base !== 'USMarine_Engineer' && params.get('garand') === '0' ? ['No4', 'No. 4'] : ['M1Garand', 'M1 Garand'];
      return [base, [
        ...(params.get('carbine') === '0' ? [] : [{ id: 'carbine', base: rifle[1], label: 'M1 Carbine', swaps: { [rifle[0]]: 'M1Carbine' },
          kitIcon: 'Kits/Icon_engineer_m1carbine.tga', botShare: 0.4, levels: ['omaha_beach', 'battle_of_the_bulge', 'market_garden', 'anzio', 'salerno', 'gothic_line', 'coral_sea', 'midway'] }]),
        ...(params.get('shotgun') === '0' ? [] : [{ id: 'shotgun', base: rifle[1], label: 'Shotgun', swaps: { [rifle[0]]: 'Shotgun' },
          kitIcon: SHOTGUN_KIT_ICON, botShare: 0.3, levels: ['guadalcanal', 'iwo_jima', 'wake', 'invasion_of_the_philippines', 'bocage', 'eagles_nest', 'mimoyecques', 'peenemunde', 'gavutu', 'gavutu_night'] }]),
      ]];
    })),
    // The British engineer's only second kit, on every map: the shotgun for
    // his No. 4.
    ...(params.get('shotgun') === '0' ? {} : Object.fromEntries(['GB_Engineer', 'It_GB_Engineer'].map(base => [base,
      { id: 'shotgun', base: 'No. 4', label: 'Shotgun', swaps: { No4: 'Shotgun' }, kitIcon: SHOTGUN_KIT_ICON, botShare: 0.3 }]))),
    // The M3 Grease Gun (2026-12-08, `graft_m3greasegun.py`,
    // features/m3-grease-gun): the US medics' second gun in place of the
    // Thompson, on the late-war maps only (`levels`, the levels' folder
    // names; kit-variants.js `levelVariants`). `?m3=0` leaves the medics
    // with their Thompsons alone.
    ...(params.get('m3') === '0' ? {} : Object.fromEntries(['US_Medic', 'USMarine_Medic'].map(base => [base, {
      // As common among the medic bots as the Thompson (`even`: not held
      // under the base kit's count, kit-variants.js).
      id: 'm3', base: 'Thompson', label: 'M3 Grease Gun', swaps: { Thompson: 'M3GreaseGun' },
      kitIcon: 'Kits/Icon_medic_m3greasegun.tga', botShare: 0.5, even: true,
      levels: ['bocage', 'market_garden', 'battle_of_the_bulge', 'iwo_jima', 'gothic_line', 'eagles_nest',
        'mimoyecques', 'peenemunde'],
    }]))),
    // The M2 flamethrower (2026-12-09, `graft_m2flamethrower.py`,
    // features/m2-flamethrower): the US assault's second kit in place of the
    // BAR, its tanks for his pack (`kit-gear-data.js` `m2Tanks`), on the
    // Pacific maps only (asked for on 2026-12-09: the Marines' weapon there).
    // Few bots take it, always fewer than the BAR (kit-variants.js).
    // `?m2=0` leaves the assault with its BAR alone.
    ...(params.get('m2') === '0' ? {} : Object.fromEntries(['Us_Assault', 'UsMarine_Assault'].map(base => [base, {
      id: 'm2', base: 'BAR', label: 'M2 Flamethrower', swaps: { Bar1918: 'M2Flamethrower' },
      kitIcon: 'Kits/Icon_assault_m2flamethrower.tga', botShare: 0.2,
      levels: ['guadalcanal', 'iwo_jima', 'wake', 'midway', 'coral_sea', 'invasion_of_the_philippines', 'gavutu', 'gavutu_night'],
    }]))),
  },
  /** A stand-in whose bots handle it as another weapon than the one it
   *  replaced (the AI tables' row): the MG 42 as the Bren, not the StG 44. */
  aiLike: { MG42LMG: 'BrenLMG', Panzerfaust: 'Panzershreck' },
  /** A whole AI row for a stand-in a tree's tables lack, left alone where
   *  the tree has its own (xpack2's commando's shotgun): xpack2's
   *  `ShotgunAI` row, selected by the key of the weapon it replaces. */
  aiRows: {
    Shotgun: { aiTemplate: 'ShotgunAI', burst: 0, deviation: 5, deviationCorrectionTime: 10, indirect: 0, minRange: 0, maxRange: 50,
      weaponActivate: 'PIMenuSelect3', weaponFire: 'PIFire',
      strength: { Infantry: 8, LightArmour: 0, HeavyArmour: 0, NavalArmour: 0, Submarine: 0, Air: 1 }, soundSphereRadius: 150, healing: false },
  },
  /** Over a stand-in's borrowed AI row (`aiLike`): the M2 flamethrower is
   *  used from 25 m in (a bot walks in to 22 m, and never fires farther:
   *  `closeOnly`), on men and light hulls (features/m2-flamethrower). */
  aiOver: {
    // The Panzerfaust in the grenades' slot, used out to its 80 m hole.
    Panzerfaust: { weaponActivate: 'PIMenuSelect5', maxRange: 80 },
    M2Flamethrower: { maxRange: 25, closeOnly: true, strength: { Infantry: 6, LightArmour: 2, HeavyArmour: 0, NavalArmour: 0, Submarine: 0, Air: 0 } } },
};

/** Each stand-in's own icon in the weapon bar (the owner's renders,
 *  2026-11-21: "can you add these to the game inventory slots"), over the
 *  icon of the weapon it replaced or the placeholder it was added with. The
 *  pictures are `graft_weapon_icons.py`'s, listed in every tree's `hud.json`.
 *  `?weaponicons=0` keeps the old ones. */
export const ICONS = params.get('weaponicons') === '0' ? {} : {
  TT33: 'Weapon/Icon_tt33.tga',
  NVAShovel: 'Weapon/Icon_nvashovel.tga',
  M91: 'Weapon/Icon_m91_scope.tga',
  M91Iron: 'Weapon/Icon_m91.tga',
  SMine: 'Weapon/Icon_smine.tga',
  BoundingMine: 'Weapon/Icon_smine.tga',
  SmokeGrenade: 'Weapon/Icon_smokegrenade.tga',
  // The owner's render, 2026-11-27 (graft_weapon_icons.py).
  MG42LMG: 'Weapon/Icon_mg42lmg.tga',
  // The Marine kits' own Garand icon, for the US Army engineer's Garand,
  // which takes the No. 4's slot and icon (`kits`).
  M1Garand: 'Weapon/icon_m1_garand.tga',
  // The owner's renders, 2026-12-15 (graft_weapon_icons.py).
  Panzerfaust: 'Weapon/Icon_panzerfaust.tga',
  PPSh41: 'Weapon/Icon_ppsh41.tga',
  M1Carbine: 'Weapon/Icon_m1carbine.tga',
  M3GreaseGun: 'Weapon/Icon_m3greasegun.tga',
  M2Flamethrower: 'Weapon/Icon_m2flamethrower.tga',
};

/** A stand-in's name where the game shows one (the kill line, `comms.js`):
 *  its own game's template name otherwise. */
export const DISPLAY_NAMES = {
  TT33: 'Tokarev TT-33',
  NVAShovel: 'MPL-50 shovel',
  SMine: 'German S-mine',
  BoundingMine: 'bounding mine',
  SmokeGrenade: 'smoke grenade',
  MG42LMG: 'MG 42',
  PPSh41: 'PPSh-41',
  M1Carbine: 'M1 Carbine',
  M3GreaseGun: 'M3 Grease Gun',
  M2Flamethrower: 'M2 flamethrower',
  Panzerfaust: 'Panzerfaust',
};

/** Words a stand-in takes from the BF1942 weapon it stands in for, over its
 *  own game's (the owner, 2026-11-16: "M91Iron should have one of these
 *  [the hip cross], sniper mosin shouldn't"): BF1942's snipers carry
 *  `CHTNone` and its iron-sighted rifles `CHTIcon`, where Battlefield Vietnam
 *  gives its M91 a cross (`crossHairType CHTCrossHair`). */
export const WEAPON_WORDS = {
  m91: { crossHair: 'CHTNone' },
  m91iron: { crossHair: 'CHTIcon' },
};

/** Local mod (the owner, 2026-11-24; features/tank-sight): under
 *  the real-flight law the bazooka carries no hip cross, as the snipers do
 *  ("remove the yellow crosshair like we do in the sniper"): their real
 *  rockets are aimed with the sights. */
const LAUNCHER_WORDS = { crossHair: 'CHTNone' };
// The bazooka and the Panzerfaust: the Panzerschreck keeps retail's cross
// and zoom for now.
const LAUNCHER = /^(bazooka|panzerfaust)/i;

/** `data` (a weapon's words, `hw.data`) with its `WEAPON_WORDS` over it. */
export function weaponWords(name, data) {
  let words = KIT_SWAPS.on ? WEAPON_WORDS[String(name ?? '').toLowerCase()] : null;
  if (TANK_GUNS.on && LAUNCHER.test(String(name ?? ''))) words = { ...(words ?? {}), ...LAUNCHER_WORDS };
  return words && data ? { ...data, ...words } : data;
}

/** Every `[base kit, variant]` of `KIT_SWAPS.variants`, whose value is one
 *  variant or a list of them (each list's `levels` apart). */
export function variantList() {
  return Object.entries(KIT_SWAPS.variants ?? {}).flatMap(([base, v]) => [].concat(v).map(x => [base, x]));
}

/** Every model a swap, an added item or a second kit brings in. */
export function swapModels() {
  const out = new Set();
  for (const swaps of [...Object.values(KIT_SWAPS.nations), ...Object.values(KIT_SWAPS.kits)]) {
    for (const to of Object.values(swaps)) out.add(to);
  }
  for (const add of KIT_SWAPS.adds) for (const w of Object.values(add.weapon)) out.add(w);
  for (const [, v] of variantList()) for (const to of Object.values(v.swaps)) out.add(to);
  return out;
}

/**
 * The swap models this tree does not serve (`models/<name>.glb` answers 404).
 * They are built by hand from other games and the owner's own models, so a
 * tree extracted from the retail game alone has none of them; their swaps
 * are then left out and the kit keeps its retail weapon. Anything but a 404
 * counts as there.
 */
export async function missingModels(base = 'models') {
  const names = [...swapModels()];
  const gone = await Promise.all(names.map(name => fetch(`${base}/${name}.glb`, { method: 'HEAD' })
    .then(r => r.status === 404, () => false)));
  return new Set(names.filter((_, i) => gone[i]));
}

/** Patch a loadouts file (`_shared/loadouts.json`) in place; returns it. */
export function applyKitSwaps(data, missing = new Set()) {
  if (!KIT_SWAPS.on || !data?.kits) return data;
  const have = swaps => Object.fromEntries(Object.entries(swaps).filter(([, to]) => !missing.has(to)));
  // A nation's swaps go to each of its kits, under the kit's own.
  const perKit = new Map(Object.entries(KIT_SWAPS.kits).map(([k, s]) => [k, have(s)]));
  for (const [kitName, kit] of Object.entries(data.kits)) {
    const own = KIT_SWAPS.nations[kit?.nation];
    if (own) perKit.set(kitName, { ...have(own), ...(perKit.get(kitName) ?? {}) });
  }
  // The added items, each in the kit's next free slot.
  for (const [kitName, kit] of Object.entries(data.kits)) {
    for (const add of KIT_SWAPS.adds) {
      if (kit?.class !== add.cls || (add.kits && !add.kits.includes(kitName))) continue;
      const weapon = add.weapon[kit.nation] ?? add.weapon['*'];
      if (!weapon || missing.has(weapon) || kit.items?.includes(weapon)) continue;
      // The bots handle an added weapon as its `aiLike` (the Panzerfaust as the Panzerschreck).
      const aiLike = KIT_SWAPS.aiLike?.[weapon];
      if (aiLike && data.aiWeapons?.[aiLike] && !data.aiWeapons[weapon]) data.aiWeapons[weapon] = data.aiWeapons[aiLike];
      if (data.aiWeapons && !data.aiWeapons[weapon] && KIT_SWAPS.aiRows?.[weapon]) data.aiWeapons[weapon] = { ...KIT_SWAPS.aiRows[weapon] };
      // In the place of the first item it replaces, else in the next slot.
      const old = (add.replaces ?? []).find(r => kit.items?.includes(r));
      const like = (add.iconLike ?? []).map(n => kit.weapons?.find?.(w => w?.weapon === n)?.icon).find(Boolean);
      const icon = like ?? add.icon;
      // The weapon bar reads the kit's own `weaponIcons` list (soldier-hud.js
      // `kitWeaponIcons`), not `weapons`, so both take the item's icon.
      if (old) {
        kit.items = kit.items.map(i => (i === old ? weapon : i));
        const oldIcon = kit.weapons?.find?.(w => w?.weapon === old)?.icon;
        if (oldIcon && Array.isArray(kit.weaponIcons)) {
          kit.weaponIcons = kit.weaponIcons.map(i => (i === oldIcon ? icon : i));
        }
        if (Array.isArray(kit.weapons)) {
          kit.weapons = kit.weapons.map(w => (w?.weapon === old ? { ...w, weapon, icon } : w));
        }
        if (kit.primary === old) kit.primary = weapon;
        continue;
      }
      if (Array.isArray(kit.items)) kit.items.push(weapon);
      if (Array.isArray(kit.weapons)) {
        const slot = add.slot ?? Math.max(0, ...kit.weapons.map(w => w?.slot ?? 0)) + 1;
        kit.weapons.push({ slot, weapon, icon });
      }
      if (Array.isArray(kit.weaponIcons)) kit.weaponIcons = [...kit.weaponIcons, icon];
    }
  }
  // The items taken out: from the kit's list, its slots and its bar icons.
  for (const [kitName, gone] of Object.entries(KIT_SWAPS.removes ?? {})) {
    const kit = data.kits[kitName];
    if (!kit) continue;
    const out = new Set(gone);
    const icons = new Set((kit.weapons ?? []).filter(w => out.has(w?.weapon)).map(w => w.icon).filter(Boolean));
    if (Array.isArray(kit.items)) kit.items = kit.items.filter(i => !out.has(i));
    if (Array.isArray(kit.weapons)) kit.weapons = kit.weapons.filter(w => !out.has(w?.weapon));
    if (Array.isArray(kit.weaponIcons)) kit.weaponIcons = kit.weaponIcons.filter(i => !icons.has(i));
  }
  for (const [kitName, icon] of Object.entries(KIT_SWAPS.kitIcons ?? {})) {
    const kit = data.kits[kitName];
    if (kit) kit.kitIcon = { ...(kit.kitIcon ?? {}), icon };
  }
  for (const [kitName, swaps] of perKit) {
    const kit = data.kits[kitName];
    if (!kit) continue;
    const swap = name => swaps[name] ?? name;
    if (kit.primary) kit.primary = swap(kit.primary);
    if (Array.isArray(kit.items)) kit.items = kit.items.map(swap);
    if (Array.isArray(kit.weapons)) kit.weapons = kit.weapons.map(w => (w?.weapon in swaps ? { ...w, weapon: swaps[w.weapon] } : w));
    // The bots' handling of the stand-in: the weapon it replaces, as the
    // shipped AI tables have no row for a weapon from another game.
    for (const [from, to] of Object.entries(swaps)) {
      const like = KIT_SWAPS.aiLike?.[to] ?? from;
      if (data.aiWeapons?.[like] && !data.aiWeapons[to]) data.aiWeapons[to] = data.aiWeapons[like];
    }
  }
  // The classes' second kits, each made from its base as the base now
  // stands (`variants`), before the icons below give the stand-ins theirs.
  for (const [baseName, v] of variantList()) {
    const base = data.kits[baseName];
    if (!base || Object.values(v.swaps).some(to => missing.has(to))) continue;
    const name = `${baseName}__${v.id}`;
    const kit = JSON.parse(JSON.stringify(base));
    const swap = n => v.swaps[n] ?? n;
    const out = new Set(v.removes ?? []);
    const outIcons = new Set((kit.weapons ?? []).filter(w => out.has(w?.weapon)).map(w => w.icon).filter(Boolean));
    if (kit.primary) kit.primary = swap(kit.primary);
    if (Array.isArray(kit.items)) kit.items = kit.items.filter(i => !out.has(i)).map(swap);
    if (Array.isArray(kit.weapons)) kit.weapons = kit.weapons.filter(w => !out.has(w?.weapon)).map(w => (w?.weapon in v.swaps ? { ...w, weapon: v.swaps[w.weapon] } : w));
    if (Array.isArray(kit.weaponIcons)) kit.weaponIcons = kit.weaponIcons.filter(i => !outIcons.has(i));
    if (v.kitIcon) kit.kitIcon = { ...(kit.kitIcon ?? {}), icon: v.kitIcon };
    kit.variantOf = baseName;
    kit.variant = v.id;
    data.kits[name] = kit;
    base.variants = [...(base.variants ?? []).filter(x => x.id !== v.id),
      { id: v.id, kit: name, label: v.label, base: v.base, botShare: v.botShare ?? 0, ...(v.even ? { even: true } : {}), ...(v.levels ? { levels: v.levels } : {}) }];
    for (const [from, to] of Object.entries(v.swaps)) {
      const row = KIT_SWAPS.aiRows?.[to];
      if (row && data.aiWeapons && !data.aiWeapons[to]) {
        data.aiWeapons[to] = { ...row, weaponActivate: data.aiWeapons[from]?.weaponActivate ?? row.weaponActivate };
      }
      const like = KIT_SWAPS.aiLike?.[to] ?? from;
      if (data.aiWeapons?.[like] && !data.aiWeapons[to]) data.aiWeapons[to] = data.aiWeapons[like];
    }
  }
  for (const [w, over] of Object.entries(KIT_SWAPS.aiOver ?? {})) {
    if (data.aiWeapons?.[w]) data.aiWeapons[w] = { ...data.aiWeapons[w], ...over };
  }
  // The stand-ins' own icons. `weaponIcons` is the kit's icons in slot order
  // with the icon-less items (the Detonator) left out: the bar's list.
  for (const kit of Object.values(data.kits)) {
    if (!Array.isArray(kit?.weapons)) continue;
    const listed = kit.weapons.filter(w => w?.icon);
    kit.weapons = kit.weapons.map(w => {
      const icon = ICONS[w?.weapon];
      if (!icon || icon === w.icon) return w;
      const at = listed.indexOf(w);
      if (at >= 0 && Array.isArray(kit.weaponIcons) && kit.weaponIcons[at] === w.icon) kit.weaponIcons[at] = icon;
      return { ...w, icon };
    });
  }
  return data;
}
