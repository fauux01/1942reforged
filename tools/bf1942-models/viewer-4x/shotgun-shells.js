// Local mod (features/sw-shotgun, "Shells"): the shotgun's two loads, the
// owner's ask on 2026-12-15 ("realistic bullet speeds, spreads ... a switch
// where you can switch shotgun shell type ... slugs for longer distances").
//
// Retail's xpack2 shotgun throws five pellets on fixed barrel turns, a ring
// about 1.1 degrees out with nothing in the middle, which at 25 m frames a
// man's chest and misses him. Here, in the human's hands:
//
//   - 00 buckshot: nine 8.4 mm balls, spread about a common point as a 2-D
//     normal of `sigma` radians (2.8 cm of pattern a metre, a cylinder-bore
//     trench gun's), the weapon's own deviation moving the whole pattern;
//     each ball 5 on a chest (`mods`, x the material's 5), falling to 40 %
//     between 30 and 60 m. Six on the torso kill a 30 HP man.
//   - a 28 g Foster slug: one round, a tighter cone, harder recoil, 32.5 on
//     the chest and 40 on the head inside 60 m, so a body hit kills there.
//
// Speed and drag are `ballistics.js` `MUZZLE`'s (`Shotgun` and
// `ShotgunSlug`). The two loads are two kit ammo entries, each with its own
// tube and spares; B swaps them through the arms' reload, which moves no round.
// Bots keep retail's five-pellet shell. `?shells=0` keeps retail's too.

import * as THREE from './vendor/three.module.js';

const params = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); } })();

export const SHELLS = {
  on: params.get('shells') !== '0',
  /** The key that swaps the load (`KeyboardEvent.code`); no soldier map binds B. */
  key: 'KeyB',
  /** The retail pellet's attacker material, copied for both loads' other rows. */
  baseMaterial: 259,
  kinds: {
    buck: {
      label: 'Buck', pellets: 9, sigma: 0.007, spreadScale: 1, ballisticAs: 'Shotgun',
      material: 9001,
      damage: { minDamage: 0.4, distToStartLoseDamage: 30, distToMinDamage: 60 },
      // x the material's 5: head 9, chest 5, limbs 3 a ball.
      mods: { 40: 1.8, 41: 1.0, 42: 0.6 },
      // 18 spare shells behind the tube's 6: 24 carried.
      spares: 3,
    },
    slug: {
      label: 'Slug', pellets: 1, sigma: 0, spreadScale: 0.6, ballisticAs: 'ShotgunSlug',
      material: 9002,
      damage: { minDamage: 0.6, distToStartLoseDamage: 60, distToMinDamage: 120 },
      // x 5: head 40, chest 32.5, limbs 15.
      mods: { 40: 8, 41: 6.5, 42: 3 },
      recoil: 1.6,
      // As many as the buckshot: a tube of 6 and 3 refills, 24.
      magazine: { size: 6, magazines: 4 },
    },
  },
};

/** Whether `name` is the weapon these loads are for. */
export function isShotgun(name) {
  return /^shotgun$/i.test(String(name ?? ''));
}

/** The two loads' attacker materials in a level's damage tables, made once
 *  from the retail pellet's rows with the soldier rows replaced. */
export function ensureShellMaterials(guns) {
  const materials = guns?.materials;
  const modifiers = guns?.modifiers;
  if (!materials || !modifiers) return false;
  const base = materials[SHELLS.baseMaterial] ?? { damage: 5, friction: 1 };
  const baseMods = modifiers[SHELLS.baseMaterial] ?? {};
  for (const kind of Object.values(SHELLS.kinds)) {
    if (materials[kind.material]) continue;
    materials[kind.material] = { ...base, damage: 5, attGroup: kind.material, defGroup: kind.material,
      label: `Shotgun ${kind.label}` };
    modifiers[kind.material] = { ...baseMods, ...Object.fromEntries(Object.entries(kind.mods).map(([k, v]) => [String(k), v])) };
  }
  return true;
}

/** A standard normal draw (Box-Muller) from `rand`. */
function normal(rand) {
  const u = Math.max(rand(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

/**
 * One pull's pellet turns, in radians: `[pitch, yaw]` each. The whole
 * pattern sits on one deviation draw (the engine's square law, `total` in
 * hundredths of a radian), and each pellet is off that point by a normal of
 * `sigma`, held inside 3 sigma.
 */
export function pelletTurns(kind, total, rand = Math.random) {
  const reach = (total * kind.spreadScale) / 100;
  const cx = (2 * rand() - 1) * reach;
  const cy = (2 * rand() - 1) * reach;
  const out = [];
  for (let i = 0; i < kind.pellets; i++) {
    let gx = normal(rand) * kind.sigma;
    let gy = normal(rand) * kind.sigma;
    const r = Math.hypot(gx, gy);
    if (r > 3 * kind.sigma && r > 0) { gx *= 3 * kind.sigma / r; gy *= 3 * kind.sigma / r; }
    out.push([cy + gy, cx + gx]);
  }
  return out;
}

const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

/**
 * Fit the loads onto a freshly raised shotgun `hw` (its gun group made).
 * `kitAmmo` is the soldier's (`kit-ammo.js`), `guns` the page's. Returns the
 * shells state (also `hw.shells`), or null for any other weapon.
 */
export function installShells(hw, { kitAmmo, guns, startReload = null }) {
  if (!SHELLS.on || !hw?.group || !isShotgun(hw.name) || !kitAmmo) return null;
  ensureShellMaterials(guns);
  const group = hw.group;
  const buckAmmo = hw.ammo;
  // The buck tube's spares, once a life: 24 shells, not retail's 30.
  if (!buckAmmo.shellsFitted) {
    buckAmmo.shellsFitted = true;
    buckAmmo.spares = Math.min(buckAmmo.spares, SHELLS.kinds.buck.spares);
    buckAmmo.mags = Math.min(buckAmmo.mags, buckAmmo.spares);
  }
  const slugAmmo = kitAmmo.entry(`${hw.name}#slug`, SHELLS.kinds.slug.magazine);
  // Pellet 0 is the first barrel itself, so the flash bound to it still
  // lights; the others are bare turns beside it.
  const first = group.muzzles[0];
  const pellets = [first];
  // A pooled rig (arms-rig.js `checkoutRig`) comes back with the last raise's.
  for (let i = 1; i < SHELLS.kinds.buck.pellets; i++) {
    const name = `${first.name} pellet ${i}`;
    let p = first.parent.getObjectByName(name);
    if (!p) {
      p = new THREE.Object3D();
      p.name = name;
      first.parent.add(p);
    }
    p.position.copy(first.position);
    pellets.push(p);
  }
  const ownSpread = group.spreadDeg;
  const baseStats = group.stats;
  const baseData = hw.data;
  const state = {
    kind: buckAmmo.shellKind ?? 'buck',
    /** Whether the swap's reload is still running (hand-fire.js `startReload` `keep`). */
    get switching() { return hw.reload > 0 && !!hw.reloadKeep; },
    get label() { return SHELLS.kinds[this.kind].label; },
  };
  const specOf = kind => ({
    // The retail template stays: its row carries the round's timeToLive.
    ...(baseStats.projectile ?? {}), material: kind.material,
    damage: { ...(baseStats.projectile?.damage ?? {}), ...kind.damage },
  });
  const specs = { buck: specOf(SHELLS.kinds.buck), slug: specOf(SHELLS.kinds.slug) };
  function apply() {
    const kind = SHELLS.kinds[state.kind];
    buckAmmo.shellKind = state.kind;
    hw.ammo = state.kind === 'slug' ? slugAmmo : buckAmmo;
    group.muzzles = pellets.slice(0, kind.pellets);
    group.stats = Object.create(baseStats, { projectile: { value: specs[state.kind], enumerable: true } });
    group.ballisticAs = kind.ballisticAs;
    hw.data = kind.recoil && baseData?.recoil
      ? Object.create(baseData, { recoil: { value: {
        ...baseData.recoil,
        up: (baseData.recoil.up ?? []).map(v => v * kind.recoil),
        leftRight: (baseData.recoil.leftRight ?? []).map(v => v * kind.recoil),
      }, enumerable: true } })
      : baseData;
  }
  // shortcut: a round is priced by `group.stats` when it lands, so one in
  // flight across a swap takes the new load's price; the swap's reload is
  // longer than any pellet's flight inside its damage range.
  // The deviation is spent on the whole pattern here, not per pellet.
  group.spreadDeg = () => 0;
  group.beforePull = () => {
    // A level loaded since the raise brings fresh tables.
    ensureShellMaterials(guns);
    const kind = SHELLS.kinds[state.kind];
    const turns = pelletTurns(kind, ownSpread?.() || 0, guns?.rand ?? Math.random);
    turns.forEach(([pitch, yaw], i) => {
      pellets[i].quaternion.setFromEuler(_euler.set(pitch, yaw, 0));
    });
  };
  /** Swap the load, with the arms' reload and no round lost: refused
   *  mid-reload, mid-fire-cycle, or with none of the other load left. */
  state.toggle = () => {
    if (hw.reload > 0) return false;
    const next = state.kind === 'buck' ? 'slug' : 'buck';
    const ammo = next === 'slug' ? slugAmmo : buckAmmo;
    if (!(ammo.rounds > 0) && !(ammo.mags > 0)) return false;
    if (startReload && !startReload({ keep: true })) return false;
    state.kind = next;
    apply();
    return true;
  };
  apply();
  hw.shells = state;
  return state;
}
