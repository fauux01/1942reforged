// The modular kit gear's table (viewer-4x/kit-gear-data.js) read through
// kit-extras.js: what each German kit wears, and the table's own integrity.
// Run by tests/test_kit_gear.py.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const tree = path.join(here, '..', 'viewer-4x');
const url = f => pathToFileURL(path.join(tree, f)).href;
const { ITEMS, LOADOUTS, MOUNTS } = await import(url('kit-gear-data.js'));
const { beltFrame, extraGrafts, loadoutOf } = await import(url('kit-extras.js'));
const kits = JSON.parse(fs.readFileSync(path.join(tree, 'models', 'kits.json'), 'utf8')).kits;
const row = name => kits.find(k => k.template === name);
const ids = name => extraGrafts(name, row(name.split('__')[0])).map(g => g.id);
const missing = [];
for (const [nation, table] of Object.entries(LOADOUTS)) {
  const lists = [table.all ?? [], ...Object.entries(table).filter(([k]) => k !== 'all' && k !== 'variants').map(([, v]) => v),
    ...Object.values(table.variants ?? {}).flatMap(v => [v.add ?? [], v.remove ?? [], Object.keys(v.move ?? {})])];
  for (const id of lists.flat()) if (!ITEMS[id]) missing.push(`${nation}: no item ${id}`);
}
for (const [id, item] of Object.entries(ITEMS)) {
  if (!MOUNTS[item.mount]) missing.push(`${id}: no mount ${item.mount}`);
  for (const glb of [item.glb, ...Object.values(item.theatre ?? {})]) {
    if (!fs.existsSync(path.join(tree, 'models', glb))) missing.push(`${id}: no models/${glb}`);
  }
}
console.log(JSON.stringify({
  missing,
  assault: ids('German_Assault'),
  mg42: ids('German_Assault__mg42'),
  medic: ids('German_Medic'),
  desertCanister: extraGrafts('German_Assault_Desert', row('German_Assault_Desert')).find(g => g.id === 'gasMaskCanister')?.glb,
  // The gunner's moved items (a variant's `move`) against the assault's own.
  placed: Object.fromEntries(['German_Assault', 'German_Assault__mg42'].map(k => [k, Object.fromEntries(
    extraGrafts(k, row(k.split('__')[0])).filter(g => /breadBag|canteen|mg42DrumCarrier/.test(g.id))
      .map(g => [g.id, g.position.map(v => +v.toFixed(3))]))])),
  nobody: loadoutOf('X_Assault', { nation: 'Nowhere', class: 'Assault' }),
  // The shared belt on the other nations.
  others: Object.fromEntries(['GB_Assault', 'GB_Medic', 'US_Engineer', 'Rus_Assault', 'Jap_Assault', 'German_Engineer',
    'German_Scout', 'German_Medic_Desert', 'German_Medic'].map(k => [k, ids(k)])),
  // The scouts' mines, the medics' smoke grenade, the engineers' wrench and mine.
  more: Object.fromEntries(['German_Scout', 'GB_Scout', 'German_Medic', 'US_Medic', 'German_Engineer', 'US_Engineer', 'GB_Engineer']
    .map(k => [k, ids(k)])),
  japGrenade: extraGrafts('Jap_Assault', row('Jap_Assault')).find(g => g.id === 'stickGrenade1')?.position,
  // Every vanilla kit's extra parts (the nations' own gear, 2026-12-03).
  every: Object.fromEntries(kits.map(k => [k.template, ids(k.template)])),
  nationOf: Object.fromEntries(kits.map(k => [k.template, k.nation])),
  classOf: Object.fromEntries(kits.map(k => [k.template, k.class])),
  // The holstered pistols' turn and size (butt forward in the game's holster).
  holsters: Object.fromEntries(Object.entries(ITEMS).filter(([id]) => /^holstered/.test(id))
    .map(([id, item]) => [id, { rotation: item.rotation, scale: item.scale ?? 1 }])),
  // Which items hang on the belt's own frame, and that frame on a stand-in
  // skeleton (kit-extras.js `beltFrame`: Secret Weapons' poses that move the
  // bone to his right hip).
  beltItems: Object.fromEntries(extraGrafts('GB_Assault', row('GB_Assault')).map(g => [g.id, g.belt])),
  beltFrame: (() => {
    class Node {
      constructor() { this.children = []; this.userData = {}; this.parent = null;
        this.position = { set: (...a) => { this.p = a; } }; this.quaternion = { set: (...a) => { this.q = a; } }; }
      add(c) { this.children.push(c); c.parent = this; }
    }
    const spine = new Node(), hip = new Node();
    spine.add(hip);
    const a = beltFrame(hip), b = beltFrame(hip);
    return { position: a.p, quaternion: a.q, sibling: a.parent === spine, once: a === b && spine.children.length === 2 };
  })(),
  // Road to Rome's British assault (a BAR) and Secret Weapons' commandos.
  mods: Object.fromEntries(['xpack1', 'xpack2'].flatMap(mod => {
    const file = path.join(tree, 'models', 'mods', mod, 'kits.json');
    if (!fs.existsSync(file)) return [];
    return JSON.parse(fs.readFileSync(file, 'utf8')).kits.filter(k => /British/.test(k.nation))
      .map(k => [`${mod}:${k.nation}:${k.class}`, extraGrafts(k.template, k).map(g => g.id)]);
  })),
}));
