// Local mod (features/bot-ai-worker): the hulls' nav maps, built on first
// use from the world (its collider, its extras, its flags): the land
// vehicles' (`vehicleNav`), the boats' and landing craft's (`waterNav`) and a
// search type's (`typeNav`). The units layer (bot-units.js) installs them on
// itself; the bots' AI worker on its own object, over its copy of the world,
// so it builds the same maps without the page's. Each map remembers the call
// that made it (`recipe`), which is what the page sends for a hull's map.

import { buildNavMap, searchTypeMaps } from './nav-grid.js';

const made = (nav, recipe) => {
  if (nav && !nav.recipe) Object.defineProperty(nav, 'recipe', { value: recipe, configurable: true });
  return nav;
};

/** Install the builders and their state (`navVehicle`, `navWater`,
 *  `navByMap`) on `units`; `worldOf()` is the world they read. */
export function installHullNavs(units, worldOf) {
  units.navVehicle ??= null;
  units.navWater ??= new Map();
  units.navByMap ??= new Map();

  /** The land vehicles' map (`ai.addSearchMap Tank0 ...`), built on first use. */
  units.vehicleNav = () => {
    const world = worldOf();
    if (units.navVehicle || !world) return units.navVehicle;
    const worldSize = world.extras?.worldSize || 2048;
    const sm = (world.extras?.ai?.searchMaps ?? []).find(m => /^Tank/i.test(m.name)) ?? null;
    const built = [...units.navByMap.values()].find(n => n && sm && n.searchMap === sm.name);
    if (built) return (units.navVehicle = built);
    const seeds = [];
    for (const spawn of world.extras?.objectSpawns ?? []) {
      if (spawn?.position) seeds.push([spawn.position[0], spawn.position[2]]);
    }
    for (const flag of world.flags ?? []) {
      for (const spawn of flag.spawns ?? []) if (spawn?.position) seeds.push([spawn.position[0], spawn.position[2]]);
    }
    const started = performance.now();
    units.navVehicle = buildNavMap(world.collider, worldSize, {
      waterLevel: world.collider?.waterLevel,
      waterDepth: sm?.waterDepth ?? 0.0,
      maxSlopeDeg: sm?.maxSlope ?? 30,
      brush: sm?.brush ?? 3.0,
      lowClip: sm?.lowClip ?? 0.3,
      hiClip: sm?.hiClip ?? 2.5,
      seeds,
    });
    console.log(`[bots] vehicle nav map (${sm?.name ?? 'Tank defaults'}): ${(performance.now() - started).toFixed(0)} ms`);
    return made(units.navVehicle, { fn: 'vehicleNav' });
  };

  /** The boats' and landing craft's maps (`ai.addSearchMap Boat2 1 ...` /
   *  `LandingCraft3`), built on first use: the water at least the map's depth
   *  deep, the shore kept off by the brush. */
  units.waterNav = (name = 'Boat') => {
    const world = worldOf();
    if (!world) return null;
    if (units.navWater.has(name)) return units.navWater.get(name);
    const maps = world.extras?.ai?.searchMaps ?? [];
    const re = new RegExp('^' + name, 'i');
    const sm = maps.find(m => re.test(m.name) && m.waterMap) ?? maps.find(m => re.test(m.name)) ?? null;
    if (!sm) { units.navWater.set(name, null); return null; }
    const built = [...units.navByMap.values()].find(n => n && n.searchMap === sm.name);
    if (built) { units.navWater.set(name, built); return built; }
    const worldSize = world.extras?.worldSize || 2048;
    const seeds = [];
    for (const spawn of world.extras?.objectSpawns ?? []) if (spawn?.position) seeds.push([spawn.position[0], spawn.position[2]]);
    const started = performance.now();
    const nav = buildNavMap(world.collider, worldSize, {
      waterLevel: world.collider?.waterLevel,
      waterMap: true,
      waterDepth: sm.waterDepth ?? 5.0,
      maxSlopeDeg: sm.maxSlope ?? 0,
      brush: sm.brush ?? 125.0,
      lowClip: sm.lowClip ?? 0.3,
      hiClip: sm.hiClip ?? 2.5,
      seeds,
    });
    console.log(`[bots] water nav map (${sm.name}): ${(performance.now() - started).toFixed(0)} ms`);
    units.navWater.set(name, made(nav, { fn: 'waterNav', arg: name }));
    return nav;
  };

  /**
   * The map of search type `vehicleNumber` (`aiTemplatePlugIn.vehicleNumber`,
   * `AITemplateMobile` +4): the type's own search map and strategic map
   * (`nav-baked.js searchTypeMaps`). The engine binds a unit to its map by
   * that number alone: `AIObjectMobile::init` 0x085d54b0 passes it to
   * `isVehicleUsed` / `isValidPosition`, and `BotMain::initPathfinding`
   * 0x0852a0d0 searches with it (the Mobile plug-in's template +4). So a
   * vanilla jeep (`vehicleNumber 0`) routes on the first search type (Tank0
   * on every vanilla level), not on `Car4`, which no vanilla unit names; the
   * XPack2 LVT4 and Schwimmwagen (4) route on the level's fifth type
   * (`Amphibius` where the level has one, `Car` elsewhere). `undefined`
   * when the level lists no search types (an older tree, or a level with no
   * `AI.con`): the caller keeps its own choice. Otherwise `{ nav, type }`,
   * `nav` null for a type with no map (the engine does no pathfinding).
   */
  units.typeNav = vehicleNumber => {
    const world = worldOf();
    const sm = world?.collider?.searchMaps ?? null;
    if (!Array.isArray(sm?.index?.searchTypes)) return undefined;
    const t = searchTypeMaps(sm, vehicleNumber);
    if (!t) return undefined;
    if (!t.row) return { nav: null, type: t.type, row: null };
    const key = t.type.map;
    if (units.navByMap.has(key)) return { nav: units.navByMap.get(key), type: t.type, row: t.row };
    // The map a name-based builder already made for the same row is shared,
    // so a hull's map is one object whoever asked for it first.
    const same = [units.navVehicle, ...units.navWater.values()]
      .find(n => n && n.searchMap === t.row.name && n.source === 'baked');
    let nav = same ?? null;
    if (!nav) {
      const worldSize = world.extras?.worldSize || 2048;
      const seeds = [];
      for (const spawn of world.extras?.objectSpawns ?? []) if (spawn?.position) seeds.push([spawn.position[0], spawn.position[2]]);
      const r = t.row;
      const started = performance.now();
      nav = buildNavMap(world.collider, worldSize, {
        waterLevel: world.collider?.waterLevel, waterMap: !!r.waterMap,
        waterDepth: r.waterDepth, maxSlopeDeg: r.maxSlope, brush: r.brush,
        lowClip: r.lowClip, hiClip: r.hiClip, seeds, strategic: t.strategic ?? undefined,
      });
      console.log(`[bots] ${t.type.name} nav map (${r.name}): ${(performance.now() - started).toFixed(0)} ms`);
    }
    units.navByMap.set(key, made(nav, { fn: 'typeNav', arg: vehicleNumber }));
    // The water maps are also the name-keyed ones the landing orders and the
    // test hooks look up (`waterNav('Boat')`, `waterNav('LandingCraft')`).
    if (t.row.waterMap) {
      const name = /^LandingCraft/i.test(t.row.name) ? 'LandingCraft' : /^Boat/i.test(t.row.name) ? 'Boat' : null;
      if (name && !units.navWater.get(name)) units.navWater.set(name, nav);
    }
    return { nav, type: t.type, row: t.row };
  };

  return units;
}

/** A recipe's map (`nav.recipe`), from `units`' builders. */
export function hullNavOf(units, recipe) {
  if (!recipe) return null;
  if (recipe.fn === 'vehicleNav') return units.vehicleNav();
  if (recipe.fn === 'waterNav') return units.waterNav(recipe.arg);
  if (recipe.fn === 'typeNav') return units.typeNav(recipe.arg)?.nav ?? null;
  return null;
}
