// Run with node tests/match_options_harness.mjs from bf1942-models.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { installModuleHooks } from '../sim/env.mjs';

installModuleHooks(fileURLToPath(new URL('../viewer-4x', import.meta.url)));
const { matchBotTeams } = await import('../viewer-4x/bot-referee.js');
const { hardcoreHitDamage } = await import('../viewer-4x/soldier-death.js');
const { waveLiftAt } = await import('../viewer-4x/water-look.js');

for (const team of [1, 2]) {
  for (const n of [0, 1, 20, 63, 64, 256]) {
    const regular = Array.from({length:n}, (_, i) => i%2 ? 3-team : team);
    assert.deepEqual(matchBotTeams(n, team, null), regular);
    for (const pct of [0, 25, 50, 72, 100]) {
      const teams = matchBotTeams(n, team, pct);
      assert.equal(teams.length, n);
      assert.equal(teams.filter(t=>t===team).length, Math.round(n*pct/100));
    }
  }
}
assert.equal(hardcoreHitDamage(1, {bone:'Bip01_Head'}, 30), 30);
assert.equal(hardcoreHitDamage(12, {height:1}, 30), 30);
assert.equal(hardcoreHitDamage(8, null, 30), 8);
assert.equal(hardcoreHitDamage(0, {height:1.6}, 30), 0);

const u = {uTime:{value:0}, uWind:{value:{x:1,y:0}}, uSwell:{value:1}};
const lift = d => waveLiftAt(u, 0, 0, d);
const first = Math.PI/2/3.4;
assert.ok(lift(first)>lift(0));
u.uTime.value=Math.PI/3;
assert.ok(lift(0)>lift(first), 'crest travels into the shallows');
assert.equal(lift(-1), 0);
console.log('Team balance, hardcore hit rules and wave direction passed.');
