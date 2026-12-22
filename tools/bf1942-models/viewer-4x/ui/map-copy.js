// The words and pictures the new front end shows around a level: where and
// when it is fought, a line under its name, each side's objective, the nations'
// names and flags, the kit items' display names and the loading screen's tips.
//
// None of this is the game's data. The theatre, place and year are the
// historical setting of each retail level; the tagline and the objectives are
// written for the new screens (Berlin's are the owner's own, from the Figma
// file). Each level's picture is the owner's (2026-11-15, `~/Claude/loading-new`),
// in two sizes named by the level's directory: `assets/art/<dir>.jpg` (2400 px,
// the loading screen) and `assets/preview/<dir>.jpg` (1280 px, the menu). A
// level not in `ART` shows Berlin's.
//
// Shared by `play/sp-menu.js` (the menu), `progress.js` (the loading screen),
// `ui/briefing-modern.js` and `ui/deploy-modern.js`. Asset URLs resolve against
// this module, so the menu (`play/`) and the level page (the viewer root) get
// the same files.

const asset = rel => new URL(`./assets/${rel}`, import.meta.url).href;

import { FIELD_NOTES, MAP_NOTES } from './field-notes.js';
import { CAMPAIGN_BRIEFINGS } from './campaign-briefings.js';

// Local mod (features/reforged-logo): the owner's own mark, "1942 Reforged"
// (2026-11-18: "replace this with all the battlefield 1942 logos"), in place
// of the retail wordmark (`logo.png`, kept beside it). The fan notice still
// says what this is: an unofficial remake of Battlefield 1942.
export const LOGO_URL = asset('logo-reforged.webp');
export const LOGO_ALT = '1942 Reforged';

/** Team numbers as the page has them: 1 Axis, 2 Allied. */
export const AXIS = 1;
export const ALLIED = 2;

const NATIONS = {
  rus: { name: 'Soviet Union', the: true, adj: 'Soviet', faction: 'Allied forces' },
  ger: { name: 'Germany', the: false, adj: 'German', faction: 'Axis forces' },
  us: { name: 'United States', the: true, adj: 'American', faction: 'Allied forces' },
  brit: { name: 'United Kingdom', the: true, adj: 'British', faction: 'Allied forces' },
  jp: { name: 'Japan', the: false, adj: 'Japanese', faction: 'Axis forces' },
  it: { name: 'Italy', the: false, adj: 'Italian', faction: 'Axis forces' },
  fre: { name: 'France', the: true, adj: 'French', faction: 'Allied forces' },
  // Patch 1.6's army (Liberation of Caen): `CanadianSoldier` flies `conp_can`.
  can: { name: 'Canada', the: false, adj: 'Canadian', faction: 'Allied forces' },
};

/** A nation's display facts, by the hud pack's nation code (`rus`, `ger`...).
 *  An unknown code gets its team's generic name. */
export function nationInfo(code, team = null) {
  const known = NATIONS[String(code ?? '').toLowerCase()];
  if (known) return { code, ...known, flag: asset(`flags/${code}.webp`) };
  const axis = team === AXIS;
  return { code: null, name: axis ? 'Axis' : 'Allies', the: !axis, adj: axis ? 'Axis' : 'Allied',
           faction: axis ? 'Axis forces' : 'Allied forces', flag: null };
}

/** "the Soviet Union", "Germany". */
export const nationWithArticle = info => (info.the ? `the ${info.name}` : info.name);

const E = 'Eastern Front';
const W = 'Western Front';
const A = 'North Africa';
const P = 'Pacific';
const I = 'Italian Campaign';

/** Per level directory: theatre, place, year, and optionally a tagline and
 *  each side's objective (keyed by team). */
const LEVELS = {
  berlin: { theatre: E, place: 'Germany', year: 1945, tagline: 'Close quarters. Every street counts.',
            objective: { [ALLIED]: 'Capture all German outposts to secure final victory.',
                         [AXIS]: 'Hold the city. Every outpost you keep slows the Soviet advance.' } },
  kharkov: { theatre: E, place: 'Soviet Union', year: 1942, tagline: 'A city that changed hands again and again.' },
  kursk: { theatre: E, place: 'Soviet Union', year: 1943, tagline: 'The greatest tank battle ever fought.' },
  stalingrad: { theatre: E, place: 'Soviet Union', year: 1942, tagline: 'Not one step back.' },
  battle_of_the_bulge: { theatre: W, place: 'Belgium', year: 1944, tagline: 'Snow, fog and steel in the Ardennes.' },
  bocage: { theatre: W, place: 'France', year: 1944, tagline: 'The hedgerows hide everything. Trust nothing.' },
  market_garden: { theatre: W, place: 'Netherlands', year: 1944, tagline: 'Hold the bridges until the armour arrives.' },
  omaha_beach: { theatre: W, place: 'France', year: 1944, tagline: 'Get off the beach.' },
  battle_of_britain: { theatre: W, place: 'England', year: 1940, tagline: 'The few against the many.' },
  liberation_of_caen: { theatre: W, place: 'France', year: 1944, tagline: 'Canadian armour against the ruins of Caen.' },
  eagles_nest: { theatre: W, place: 'Germany', year: 1945, tagline: 'Storm the fortress above the clouds.' },
  essen: { theatre: W, place: 'Germany', year: 1943, tagline: 'Strike at the heart of the Ruhr.' },
  hellendoorn: { theatre: W, place: 'Netherlands', year: 1945, tagline: 'Village by village through the Dutch countryside.' },
  kbely_airfield: { theatre: W, place: 'Czechoslovakia', year: 1945, tagline: 'Seize the airfield before the last jets take off.' },
  mimoyecques: { theatre: W, place: 'France', year: 1944, tagline: 'Silence the super-gun before it fires on London.' },
  peenemunde: { theatre: W, place: 'Germany', year: 1943, tagline: 'Destroy the rocket works on the Baltic coast.' },
  telemark: { theatre: W, place: 'Norway', year: 1943, tagline: 'Sabotage the heavy water in the dead of night.' },
  aberdeen: { theatre: A, place: 'Libya', year: 1942, tagline: 'Armour against armour in the open desert.' },
  battleaxe: { theatre: A, place: 'Libya', year: 1941, tagline: 'Break the line at Halfaya Pass.' },
  el_alamein: { theatre: A, place: 'Egypt', year: 1942, tagline: 'The desert\'s turning point.' },
  gazala: { theatre: A, place: 'Libya', year: 1942, tagline: 'Minefields, boxes and a line in the sand.' },
  tobruk: { theatre: A, place: 'Libya', year: 1941, tagline: 'The fortress port that would not fall.' },
  raid_on_agheila: { theatre: A, place: 'Libya', year: 1942, tagline: 'Strike fast, deep behind the lines.' },
  coral_sea: { theatre: P, place: 'Coral Sea', year: 1942, tagline: 'Carriers that never saw each other.' },
  guadalcanal: { theatre: P, place: 'Solomon Islands', year: 1942, tagline: 'The whole island hinges on one airfield.' },
  invasion_of_the_philippines: { theatre: P, place: 'Philippines', year: 1941, tagline: 'Off the beaches and into the jungle.' },
  iwo_jima: { theatre: P, place: 'Japan', year: 1945, tagline: 'Black sand, hidden guns, and Suribachi above.' },
  midway: { theatre: P, place: 'Midway Atoll', year: 1942, tagline: 'One morning that turned the Pacific.' },
  wake: { theatre: P, place: 'Wake Island', year: 1941, tagline: 'A lonely atoll in the middle of the Pacific.' },
  gavutu: { theatre: P, place: 'Solomon Islands', year: 1942, tagline: 'Two islands, one causeway, and a hill full of caves.' },
  gavutu_night: { theatre: P, place: 'Solomon Islands', year: 1942, tagline: 'Across the causeway by the light of a burning fuel dump.' },
  anzio: { theatre: I, place: 'Italy', year: 1944, tagline: 'Hold the beachhead. Break out for Rome.' },
  baytown: { theatre: I, place: 'Italy', year: 1943, tagline: 'The first step onto the mainland.' },
  cassino: { theatre: I, place: 'Italy', year: 1944, tagline: 'The abbey on the hill holds the road to Rome.' },
  husky: { theatre: I, place: 'Sicily', year: 1943, tagline: 'The invasion of Sicily begins at dawn.' },
  salerno: { theatre: I, place: 'Italy', year: 1943, tagline: 'Hold the landings against the counterattack.' },
  santo_croce: { theatre: I, place: 'Italy', year: 1944, tagline: 'Take the high ground in the Italian hills.' },
  gothic_line: { theatre: I, place: 'Italy', year: 1944, tagline: 'The last line across the Apennines.' },
};

/** Local mod (features/gavutu-tanambogo): the briefings of levels made here, which the game never
 *  shipped, in the shape of `ui/campaign-briefings.js` (that file is generated: do not add them there). */
const LOCAL_BRIEFINGS = {
  gavutu: {
    allied: {
      campaign: 'On the morning of 7 August 1942 the US went ashore in the Solomons. Across the sound from Guadalcanal lie Gavutu and Tanambogo, two small islands joined by a stone causeway. The Japanese Navy has made them a seaplane base: flying boats and float fighters moored off the slipway, a wharf, workshops and fuel stores, and a garrison dug into the caves of Hill 148.\n\nThe naval bombardment has burned the seaplanes at their moorings, but the defenders in the caves are untouched. Marine paratroopers, fighting as infantry, will go in by landing craft at midday, covered by two destroyers and dive bombers from the Enterprise. There is no room to manoeuvre here: every flag is a strongpoint, and every cave must be cleared.',
      objectives: 'Land at the slipway beach and take it, then push up Hill 148 and across the causeway to Tanambogo. Capture every Japanese flag to break the garrison.',
    },
    axis: {
      campaign: 'Gavutu and Tanambogo are the home of the Yokohama Air Group, the flying boats that watch the eastern Solomons. This morning the American fleet appeared out of the rain and its guns set the seaplanes burning in the harbour. Now their landing craft are coming.\n\nThe garrison is small, but it is well prepared. The caves of Hill 148 and Tanambogo have been dug deep into the coral, and the causeway between the islands can be held by a handful of men. Every hour we hold here is an hour the fleet at Rabaul can use to strike back.',
      objectives: 'Hold the islands. Keep the Americans off the slipway beach, fight for every cave, and hold the causeway. Each flag we keep drains their strength.',
    },
    map: 'gavutu.jpg',
  },
  gavutu_night: {
    allied: {
      campaign: 'By evening on 7 August the Marines hold Gavutu, at a heavy price. Across the causeway, Tanambogo is still in Japanese hands: a first landing at dusk was beaten back when a burning fuel dump lit the boats up for every gun on the island. Japanese soldiers are still hiding in Gavutu\'s caves, waiting for the dark.\n\nThere will be no waiting for morning. The assault goes across the causeway tonight, under the lamps of the old seaplane base and the glow of the fires. Keep your heads down on the causeway, and watch the caves behind you.',
      objectives: 'Take Tanambogo, and hold Gavutu through the night. Clear the caves behind our lines before they cut the causeway.',
    },
    axis: {
      campaign: 'Gavutu has fallen, but the Americans have not finished it. Our men still hold the caves under Hill 148, and Tanambogo has thrown back their first landing. The fires on the shore light every boat that comes near.\n\nTonight the Americans will try the causeway. Hold Tanambogo, and let the men in Gavutu\'s caves strike them from behind. If the islands are still ours at dawn, the fleet from Rabaul will finish what we started.',
      objectives: 'Hold Tanambogo and the causeway. Retake the flags on Gavutu from the caves, and bleed the Americans until dawn.',
    },
    map: 'gavutu.jpg',
  },
};

/** The levels with their own picture (`assets/art/` and `assets/preview/`). */
const ART = new Set([
  'aberdeen', 'anzio', 'battle_of_britain', 'battle_of_the_bulge', 'battleaxe', 'baytown', 'berlin',
  'bocage', 'cassino', 'coral_sea', 'eagles_nest', 'el_alamein', 'essen', 'gazala', 'gothic_line',
  'gavutu', 'gavutu_night', 'guadalcanal', 'hellendoorn', 'husky', 'invasion_of_the_philippines', 'iwo_jima', 'kbely_airfield',
  // liberation_of_caen: Bocage's pictures copied in as a placeholder until the owner's own.
  'kharkov', 'kursk', 'liberation_of_caen', 'market_garden', 'midway', 'mimoyecques', 'omaha_beach', 'peenemunde',
  'raid_on_agheila', 'salerno', 'santo_croce', 'stalingrad', 'telemark', 'tobruk', 'wake',
]);
const PLACEHOLDER = 'berlin';

const key = dir => String(dir ?? '').toLowerCase().replace(/[^a-z0-9_]/g, '');

/** A level's setting and copy. `dir` is the level directory (`berlin`) or its
 *  map name (`Berlin`); `nations` is `{ [AXIS]: code, [ALLIED]: code }`. */
export function levelCopy(dir, nations = {}) {
  const row = LEVELS[key(dir)] || {};
  const objective = team => {
    const own = row.objective?.[team];
    if (own) return own;
    // The game's own campaign objectives for the side, where the level has
    // them (ui/campaign-briefings.js, 2026-11-17).
    const game = campaignBriefing(dir, team).objectives;
    if (game) return game;
    const enemy = nationInfo(nations[team === AXIS ? ALLIED : AXIS], team === AXIS ? ALLIED : AXIS);
    return `Capture the ${enemy.adj} control points and drain their tickets to zero.`;
  };
  return {
    theatre: row.theatre || null,
    place: row.place || null,
    year: row.year || null,
    tagline: row.tagline || null,
    objective,
    art: asset(`art/${ART.has(key(dir)) ? key(dir) : PLACEHOLDER}.jpg`),
    preview: asset(`preview/${ART.has(key(dir)) ? key(dir) : PLACEHOLDER}.jpg`),
  };
}

/**
 * The game's single-player campaign briefing for a level and side, as it
 * shipped (`ui/campaign-briefings.js`, extracted by
 * `extract_campaign_briefings.py`): `{ map, campaign, objectives, hints }`,
 * each null where the level has none. `map` is the briefing map's URL.
 */
export function campaignBriefing(dir, team) {
  const row = CAMPAIGN_BRIEFINGS[key(dir)] || LOCAL_BRIEFINGS[key(dir)] || {};
  const side = row[team === AXIS ? 'axis' : 'allied'] || {};
  return {
    map: row.map ? asset(`briefing/${row.map}`) : null,
    campaign: side.campaign || null,
    objectives: side.objectives || null,
    hints: side.hints || null,
  };
}

/** "EASTERN FRONT / GERMANY, 1945" pieces, whatever of them there are. */
export function settingLine(copy) {
  const where = [copy.place, copy.year].filter(Boolean).join(', ');
  return [copy.theatre, where].filter(Boolean);
}

/** Title case for the game's upper-case level names: "OPERATION MARKET
 *  GARDEN" -> "Operation Market Garden". */
const SMALL_WORDS = new Set(['of', 'the', 'for', 'on', 'at', 'in', 'and']);
export function titleCase(text) {
  return String(text ?? '').trim().toLowerCase().split(/\s+/)
    .map((word, i) => (i > 0 && SMALL_WORDS.has(word) ? word
      : word.replace(/(^|-)([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase())))
    .join(' ');
}

const ITEMS = {
  Bar1918: 'BAR 1918', Bazooka: 'Bazooka', Binoculars: 'binoculars', Breda: 'Breda',
  BrenLMG: 'Bren LMG', Colt: 'pistol', CommandoKnife: 'knife', DP: 'DP light machine gun',
  Detonator: 'detonator', EliteKnife: 'knife', ExpPack: 'explosives', Gewehr42: 'Gewehr 42',
  Gewehr43_zf4: 'scoped Gewehr 43', GrenadeAllies: 'grenades', GrenadeAxis: 'grenades',
  K98: 'Kar98k', K98Bayonet: 'Kar98k', K98RifleGrenade: 'rifle grenade', K98Sniper: 'scoped Kar98k',
  KnifeAllies: 'knife', KnifeAxis: 'knife', Landmine: 'mines', M1Garand: 'M1 Garand',
  MedPack: 'medic pack', Mp18: 'MP18', Mp40: 'MP40', No4: 'Lee-Enfield', No4Bayonet: 'Lee-Enfield',
  No4Sniper: 'scoped Lee-Enfield', M91: 'scoped Mosin-Nagant', M91Iron: 'Mosin-Nagant', MG42LMG: 'MG 42', PPSh41: 'PPSh-41', TT33: 'Tokarev TT-33', NVAShovel: 'MPL-50 shovel',
  SMine: 'German S-mine', BoundingMine: 'bounding mine', SmokeGrenade: 'smoke grenade', Panzershreck: 'Panzerschreck', RepairPack: 'repair pack',
  Sg44: 'StG 44', Shotgun: 'shotgun', Stengun: 'Sten', Thompson: 'Thompson', Type5: 'Type 5',
  Type99: 'Type 99', WalterP38: 'pistol',
};

/** A kit's items as a short line: the knife left out, duplicates folded. */
export function loadoutLine(items = []) {
  const out = [];
  for (const item of items) {
    const name = ITEMS[item] ?? String(item).replace(/([a-z])([A-Z0-9])/g, '$1 $2');
    if (name === 'knife' || out.includes(name)) continue;
    out.push(name);
  }
  return out.join('  ·  ');
}

/** A level's game mode as the screens name it: the singleplayer layer
 *  (`SinglePlayer`, `CoOp`) is Conquest with bots. */
export function modeLabel(mode) {
  const m = String(mode ?? '').toLowerCase();
  if (!m || m === 'singleplayer' || m === 'coop' || m === 'conquest') return 'Conquest';
  if (m === 'ctf') return 'Capture the Flag';
  if (m === 'tdm') return 'Team Deathmatch';
  if (m === 'objective' || m === 'objectivemode') return 'Objective';
  return mode;
}

/** The class names, by the deploy screen's row keys. */
export const CLASS_NAMES = {
  scout: 'Scout', assault: 'Assault', antitank: 'Anti-tank', medic: 'Medic', engineer: 'Engineer',
  slot5: 'Specialist',
};

/** The loading screen's field manual. */
export const TIPS = [
  { title: 'Own the streets.', body: 'Capture outposts to give your team more places to spawn. Keep one defended as you push forward.' },
  { title: 'Bleed their tickets.', body: 'Holding more control points than the enemy drains their tickets. A team at zero loses the round.' },
  { title: 'Stay with the medic.', body: 'Medics heal you and themselves. Stand still beside one when you are hurt.' },
  { title: 'Engineers keep armour alive.', body: 'A damaged tank can be repaired in the field. Engineers also lay mines that stop vehicles cold.' },
  { title: 'Spot for the guns.', body: 'Scouts can call artillery onto anything they see through their binoculars.' },
];

/** The level's key for its own field notes (`MAP_NOTES`): lower case,
 *  `_` for spaces, "Operation " and "Island" dropped ("Wake Island" is
 *  `wake`, "Operation Market Garden" `market_garden`). */
export function notesKey(level) {
  const k = String(level ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_').replace(/[^a-z0-9_]/g, '')
    .replace(/^operation_/, '').replace(/_island$/, '');
  if (MAP_NOTES[k]) return k;
  return Object.keys(MAP_NOTES).find(key => k.includes(key)) ?? null;
}

/** A field note for the loading screen: `{ title, body, topic, key }`.
 *  On a level with its own notes (`MAP_NOTES`), the first (`first`) is one
 *  of them and after that about a third are; a level's notes are never shown
 *  on another. Never `avoid` (the key just shown) twice running. */
export function tipFor(seed = Math.random() * 1e6, level = null, avoid = null, first = false) {
  const own = MAP_NOTES[notesKey(level)] ?? null;
  const general = [...TIPS.map(t => ({ ...t, topic: 'Basics' })), ...FIELD_NOTES];
  let pick = null;
  for (let tries = 0; tries < 4 && (!pick || pick.key === avoid); tries++) {
    const r = Math.abs(Math.sin(seed + tries * 12.9898) * 43758.5453) % 1;
    if (own && (first || r < 0.35)) {
      const i = Math.floor((first ? r : r / 0.35) * own.length) % own.length;
      pick = { ...own[i], topic: levelTitle(notesKey(level)), key: `m${i}` };
    } else {
      const i = Math.floor(((r - (own ? 0.35 : 0)) / (own ? 0.65 : 1)) * general.length) % general.length;
      pick = { ...general[i], key: `g${i}` };
    }
  }
  return pick;
}

function levelTitle(key) {
  const names = { market_garden: 'Market Garden', omaha_beach: 'Omaha Beach', wake: 'Wake Island', iwo_jima: 'Iwo Jima',
    el_alamein: 'El Alamein', battleaxe: 'Battleaxe' };
  return names[key] ?? String(key ?? '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}
