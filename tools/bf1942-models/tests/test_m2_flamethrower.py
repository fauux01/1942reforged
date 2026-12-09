"""The M2 flamethrower (features/m2-flamethrower).

- the hose (`m2-hose.js` `layCurve`): as long as the hose from end to end
  while the ends are nearer than that, stretched past it, never broken;
- the hold (`ppsh-hold.js`, the pose's hand nodes and `carry`): the gun at
  the hip, below the shoulder, with the right palm on the rear grip and the
  left on the front grip, standing and kneeling;
- the fire data in the built weapon file: the gel round, its body and trail,
  its burning gel, one tank of about 8 s with no reload and no heat, and
  no idle fidgets on the first-person arms; firing held steady under a slow
  rumble, with a climb the gunner holds down;
- the stream's light and lens: a gel round lights as the stream (`flame`),
  not as a cannon, and the lens rises fast and falls slower;
- the Kit Inspector's floor, which its rounds land on (`kit-fire-fx.js`);
- the drawn gun's nozzle the chase view's stream starts at (`m2-hose.js` `nozzleOf`),
  and the stream running out along that barrel before it bends to the aim;
- the stream holding together when rounds fly on a slower tick than the
  frames are drawn (the map's 30 Hz sim), with one nozzle fireball a pull.

The node parts skip where node or the built tree is missing.
"""

from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
VIEWER = HERE / "viewer-4x"
POSE = VIEWER / "models" / "poses" / "USSoldier__M2Flamethrower.pose.glb"
WEAPON = VIEWER / "models" / "M2Flamethrower.glb"
FP = VIEWER / "models" / "viewmodels" / "BritishSoldier__M2Flamethrower.fp.glb"

CURVE = r"""
const THREE = await import('./vendor/three.module.js');
const { layCurve } = await import('./m2-hose.js');
const V = (...a) => new THREE.Vector3(...a);
const out = [];
for (const far of [0.3, 0.5, 1.4]) {
  const pts = Array.from({ length: 25 }, () => V()), run = new Float32Array(25);
  const len = layCurve(V(0, 1, 0), V(0, 1.1, far / 2), V(0, 1.2, far), V(0, -0.3, 1).normalize(),
                       V(0, -0.2, 1).normalize(), 0.9, pts, run);
  out.push({ far, len, first: pts[0].toArray(), last: pts[24].toArray() });
}
console.log(JSON.stringify(out));
"""

HOLD = r"""
import { readFileSync } from 'node:fs';
globalThis.self = globalThis;
globalThis.Image = class { set src(v) { this.height = 1; setTimeout(() => this.onload && this.onload()); } };
globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
const THREE = await import('./vendor/three.module.js');
const { GLTFLoader } = await import('./vendor/loaders/GLTFLoader.js');
THREE.ImageBitmapLoader.prototype.load = function (u, onLoad) { const t = { width: 1, height: 1, close() {} }; setTimeout(() => onLoad(t)); return t; };
THREE.TextureLoader.prototype.load = function (u, onLoad) { const t = new THREE.Texture(); setTimeout(() => onLoad && onLoad(t)); return t; };
const { holdPpsh } = await import('./ppsh-hold.js');
console.warn = () => {};
const buf = readFileSync(process.argv[2]);
const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '/x/', res, rej));
const scene = gltf.scene;
const get = n => scene.getObjectByName(n.replace(/ /g, '_')) || scene.getObjectByName(n);
const mixer = new THREE.AnimationMixer(scene);
mixer.clipAction(gltf.animations.find(a => a.name === process.argv[3])).play();
mixer.setTime(0);
scene.updateMatrixWorld(true);
for (let k = 0; k < 3; k++) holdPpsh(scene, { dt: 1 });
scene.updateMatrixWorld(true);
const body = get('M2FlamethrowerComplex');
const inv = body.matrixWorld.clone().invert();
const at = n => new THREE.Vector3().setFromMatrixPosition(get(n).matrixWorld).applyMatrix4(inv).toArray();
const world = n => new THREE.Vector3().setFromMatrixPosition(get(n).matrixWorld).toArray();
const palm = s => { const a = at(`Bip01 ${s} Hand`), b = at(`Bip01 ${s} Finger2`); return a.map((v, i) => (v + b[i]) / 2); };
console.log(JSON.stringify({ refs: body.userData.m2Refs, L: palm('L'), R: palm('R'),
  gunY: new THREE.Vector3().setFromMatrixPosition(body.matrixWorld).y, shoulderY: world('Bip01 R UpperArm')[1] }));
"""


def node_run(script: str, *args: str) -> object:
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        for name in ("ppsh-hold.js", "seat-ik.js", "m2-hose.js"):
            shutil.copyfile(VIEWER / name, work / name)
        os.symlink(VIEWER / "vendor", work / "vendor")
        (work / "package.json").write_text('{"type":"module"}\n')
        (work / "run.mjs").write_text(script)
        proc = subprocess.run(["node", str(work / "run.mjs"), *args], capture_output=True, text=True, timeout=120)
        if proc.returncode:
            raise AssertionError(proc.stderr)
        return json.loads(proc.stdout)


@unittest.skipIf(shutil.which("node") is None, "no node")
class HoseTests(unittest.TestCase):
    def test_the_hose_keeps_its_length_and_stretches_past_it(self) -> None:
        for row in node_run(CURVE):
            self.assertAlmostEqual(math.dist(row["first"], [0, 1, 0]), 0, places=5)
            self.assertAlmostEqual(math.dist(row["last"], [0, 1.2, row["far"]]), 0, places=5)
            if row["far"] < 0.8:
                self.assertAlmostEqual(row["len"], 0.9, delta=0.01, msg=row)
            else:
                self.assertGreater(row["len"], 0.9, row)


STREAM = r"""
const { flashKindOf, FLASH } = await import('VIEWER/combat-light.js');
const { lensStep } = await import('VIEWER/flame-lens.js');
const { FLAME_JET } = await import('VIEWER/blast-tiers.js');
const { slicesFor } = await import('VIEWER/flame-stream.js');
const { floorCollider } = await import('VIEWER/kit-fire-fx.js');
const { nozzleOf } = await import('VIEWER/m2-hose.js');
const THREE = await import('VIEWER/vendor/three.module.js');
// A drawn M2 at (1, 2, 3) turned a quarter left: its nozzle 0.5 m out along -Z
// lands at (0.5, 2, 3) pointing -X.
const root = new THREE.Group(), gun = new THREE.Group();
gun.position.set(1, 2, 3); gun.rotation.y = Math.PI / 2; gun.userData.m2Refs = { Muzzle_exit: [0, 0, -0.5] };
root.add(gun);
const nozzle = nozzleOf(root), none = nozzleOf(new THREE.Group());
const floor = floorCollider(0);
const fall = floor.cast(0, 2, 0, 0, -0.6, 0.8, 10), rising = floor.cast(0, 2, 0, 0, 0.6, 0.8, 10), short = floor.cast(0, 2, 0, 0, -0.6, 0.8, 1);
const always = () => 0;
const near = slicesFor(4, 1 / 60, 0, always), far = slicesFor(4, 1 / 60, 0.8, always);
const gel = { roundOfFire: 10, velocity: 30, projectile: { kind: 'shell', flameGel: { size: 1.4, seconds: 15 } } };
let up = 0, down = 1;
for (let i = 0; i < 6; i++) { up = lensStep(up, 1, 1 / 60); down = lensStep(down, 0, 1 / 60); }
console.log(JSON.stringify({ kind: flashKindOf(gel), shell: flashKindOf({ velocity: 30, projectile: { kind: 'shell' } }),
  flame: FLASH.kinds.flame, up, down, jet: FLAME_JET.on, near, far,
  floor: fall && { t: fall.t, y: fall.y, z: fall.z, kind: fall.kind }, rising, short, nozzle, none }));
"""


TICKS = r"""
// The map flies rounds on a 30 Hz tick and draws at 120 Hz: the stream must
// stay one line, not a ball a round.
const THREE = await import('VIEWER/vendor/three.module.js');
const { createFlameStream } = await import('VIEWER/flame-stream.js');
let clock = 0;
const xs = [], bursts = [];
// While the trigger is held and the stream is grown: the slices between the
// nozzle and 20 m.
let steady = false;
const fx = { flameJet: x => { if (steady && x > 1 && x < 20) xs.push(x); }, flameBurst: x => bursts.push(x) };
const group = {};
const stream = createFlameStream({ fx, muzzleOf: () => [[0, 0, 0], [1, 0, 0]], own: () => false, now: () => clock });
const shots = [];
for (let frame = 0; frame < 120; frame++) {
  clock = frame / 120;
  if (frame % 4) continue;                  // no tick this frame
  const dt = 1 / 30;
  if (frame % 12 === 0 && frame < 96) shots.push({ flame: {}, group, age: 0, mesh: { position: new THREE.Vector3() }, velocity: new THREE.Vector3(42, 0, 0) });
  steady = frame >= 48 && frame < 96;
  for (const s of shots) { s.age += dt; s.mesh.position.x = 42 * s.age; stream.round(s); }
}
const late = xs.sort((a, b) => a - b);
let gap = 0;
for (let i = 1; i < late.length; i++) gap = Math.max(gap, late[i] - late[i - 1]);
console.log(JSON.stringify({ gap, bursts: bursts.length, slices: xs.length }));
"""


BARREL = r"""
// The gun at the hip, 0.6 m under the eye and tipped 15 degrees down; the
// round leaves the eye level. The stream's first metres run along the barrel.
const THREE = await import('VIEWER/vendor/three.module.js');
const { createFlameStream } = await import('VIEWER/flame-stream.js');
const a = 15 * Math.PI / 180, dir = [Math.cos(a), -Math.sin(a), 0];
const early = [];
const fx = { flameJet: (x, y, z, vx, vy, vz, age) => { if (age < 0.05) early.push([x, y, vx, vy]); }, flameBurst() {} };
const stream = createFlameStream({ fx, muzzleOf: () => [[0, 1, 0], dir], own: () => false, now: () => 0 });
const shot = { flame: {}, group: {}, age: 0, mesh: { position: new THREE.Vector3(0, 1.6, 0) }, velocity: new THREE.Vector3(42, 0, 0) };
for (let i = 0; i < 4; i++) { shot.age += 1 / 60; shot.mesh.position.x = 42 * shot.age; stream.round(shot); }
// Off the barrel's line: the distance from (x, y) to the line through (0, 1) along dir.
const off = early.map(([x, y]) => Math.abs((y - 1) * dir[0] - x * dir[1]));
console.log(JSON.stringify({ n: early.length, off: Math.max(...off), dip: early.map(e => e[3] / e[2]) }));
"""


BURNING = r"""
const { createBurning, BURN } = await import('VIEWER/burning.js');
function run({ clip = 0, water = 99 }) {
  const hp = new Map([[1, 100]]), locked = [], log = [];
  let t = 0;
  const b = createBurning({
    hpOf: id => (hp.get(id) > 0 ? hp.get(id) : null),
    bill: (id, lose, by) => { hp.set(id, hp.get(id) - lose); log.push(by); },
    agony: () => clip, lock: (id, on) => locked.push([+t.toFixed(3), on]), doused: () => t >= water,
  });
  b.ignite(1, 7);
  while (t < 8 && hp.get(1) > 0 && b.burning(1)) { t += 1 / 30; b.tick(1 / 30); }
  b.tick(1 / 30);
  return { dead: hp.get(1) <= 0, t: +t.toFixed(2), locked, by: [...new Set(log)], left: hp.get(1), still: b.burning(1) };
}
// The floor: a fire ten times as hot still leaves him the agony.
BURN.hp *= 10;
const hot = run({ clip: 2.5 });
BURN.hp /= 10;
// A hook that throws: logged, and he burns to death without the agony.
const hp2 = new Map([[1, 100]]);
const quiet = console.warn; console.warn = () => {};
const broken = createBurning({ hpOf: id => (hp2.get(id) > 0 ? hp2.get(id) : null), bill: (id, l) => hp2.set(id, hp2.get(id) - l),
  agony: () => { throw new Error('boom'); }, lock() {}, doused: () => false });
broken.ignite(1, 7); let threw = false, bt = 0;
try { while (bt < 8 && hp2.get(1) > 0) { bt += 1 / 30; broken.tick(1 / 30); } } catch { threw = true; }
console.warn = quiet;
console.log(JSON.stringify({ plain: run({}), agony: run({ clip: 2.5 }), wet: run({ water: 1 }), hot, threw, brokenDead: hp2.get(1) <= 0, BURN }));
"""

CHAR = r"""
const THREE = await import('VIEWER/vendor/three.module.js');
const { createBurnBody, CHAR } = await import('VIEWER/burn-body.js');
const shared = new THREE.MeshStandardMaterial({ color: 0x80a060 });
const body = () => { const g = new THREE.Group(); const b = new THREE.Bone(); b.name = 'Bip01 Spine2'; g.add(b, new THREE.Mesh(new THREE.BoxGeometry(), shared)); return g; };
const world = new THREE.Scene(), a = body(), other = body();
world.add(a, other);
const killed = [];
const bb = createBurnBody({ fx: { burn: () => ({ kill: () => killed.push(1) }) } });
bb.char(a);
for (let i = 0; i < 120; i++) bb.tick(1 / 30);
const mine = a.children[1].material, theirs = other.children[1].material;
world.remove(a); bb.tick(1 / 30);
console.log(JSON.stringify({ mine: Math.max(mine.color.r, mine.color.g, mine.color.b), theirs: theirs.color.getHex(), sharedSame: theirs === shared,
  killed: killed.length, left: bb.count(), charred: a.userData.charred === true }));
"""


BOTS = r"""
const { botVariantKit } = await import('VIEWER/kit-variants.js');
const { outOfReach } = await import('VIEWER/bot-aim.js');
const { weaponAiOf } = await import('VIEWER/bot-fire.js');
const { KIT_SWAPS } = await import('VIEWER/kit-swaps.js');
const m2 = KIT_SWAPS.variants.UsMarine_Assault, m3 = KIT_SWAPS.variants.USMarine_Medic;
const loadouts = { kits: {
  UsMarine_Assault: { variants: [{ id: 'm2', kit: 'A__m2', botShare: m2.botShare, levels: m2.levels }] }, A__m2: {},
  USMarine_Medic: { variants: [{ id: 'm3', kit: 'M__m3', botShare: m3.botShare, even: m3.even, levels: m3.levels }] }, M__m3: {},
} };
// 40 dealings of six of each class on Iwo Jima, and on Omaha Beach.
let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const count = (kit, level) => { let v = 0, n = 0; for (let d = 0; d < 40; d++) { const tally = { base: 0, variant: 0 };
  for (let i = 0; i < 6; i++) { n++; if (botVariantKit(loadouts, kit, rnd, tally, level) !== kit) v++; } } return v / n; };
const w = weaponAiOf({ maxRange: KIT_SWAPS.aiOver.M2Flamethrower.maxRange, closeOnly: KIT_SWAPS.aiOver.M2Flamethrower.closeOnly });
const bot = d => ({ weapons: [w], weaponIndex: 0, position: [0, 0, 0], targetPosition: [d, 0, 0] });
console.log(JSON.stringify({ m2Iwo: count('UsMarine_Assault', 'iwo_jima'), m2Omaha: count('UsMarine_Assault', 'omaha_beach'),
  m3Iwo: count('USMarine_Medic', 'iwo_jima'), near: outOfReach(bot(15)), far: outOfReach(bot(35)),
  rifle: outOfReach({ weapons: [weaponAiOf({ maxRange: 60 })], weaponIndex: 0, position: [0, 0, 0], targetPosition: [200, 0, 0] }) }));
"""


@unittest.skipIf(shutil.which("node") is None, "node is missing")
class BotTests(unittest.TestCase):
    def test_bots_take_the_m2_rarely_in_the_pacific_and_the_m3_often(self) -> None:
        got = node_run(BOTS.replace("VIEWER/", VIEWER.as_uri() + "/"))
        self.assertGreater(got["m2Iwo"], 0.03, got)
        self.assertLess(got["m2Iwo"], 0.25, got)
        self.assertEqual(got["m2Omaha"], 0, got)
        self.assertGreater(got["m3Iwo"], 0.35, got)

    def test_the_m2_bot_fires_only_close(self) -> None:
        got = node_run(BOTS.replace("VIEWER/", VIEWER.as_uri() + "/"))
        self.assertFalse(got["near"], got)
        self.assertTrue(got["far"], got)
        self.assertFalse(got["rifle"], got)


VIEW = r"""
const THREE = await import('VIEWER/vendor/three.module.js');
const { createBurnView, BURN_VIEW } = await import('VIEWER/burn-view.js');
const cam = new THREE.PerspectiveCamera();
const v = createBurnView(null);
const idle = v.view(cam, 1 / 60);
v.start(3);
const pitch = () => new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ').x;
const bows = [];
for (let i = 0; i < 180; i++) { const undo = v.view(cam, 1 / 60); if (i % 60 === 59) bows.push(pitch()); undo(); }
const back = cam.quaternion.angleTo(new THREE.Quaternion());
v.stop();
console.log(JSON.stringify({ idle, bows, back, after: v.view(cam, 1 / 60), bow: BURN_VIEW.bow }));
"""


@unittest.skipIf(shutil.which("node") is None, "node is missing")
class BurnTests(unittest.TestCase):
    def test_the_burning_view_bows_his_head_for_the_draw_only(self) -> None:
        got = node_run(VIEW.replace("VIEWER/", VIEWER.as_uri() + "/"))
        self.assertIsNone(got["idle"])
        self.assertIsNone(got["after"])
        # Bowed further as the agony runs, near the full bow at its end.
        self.assertLess(got["bows"][-1], got["bows"][0], got)
        self.assertLess(got["bows"][-1], -0.8 * got["bow"], got)
        # And put back after each draw.
        self.assertLess(got["back"], 1e-6, got)

    def test_a_man_alight_burns_to_death(self) -> None:
        got = node_run(BURNING.replace("VIEWER/", VIEWER.as_uri() + "/"))
        plain, agony, wet = got["plain"], got["agony"], got["wet"]
        # No clip: dead in about 3 s wherever he goes, credited to who lit him.
        self.assertTrue(plain["dead"], plain)
        self.assertLess(plain["t"], 3.5, plain)
        self.assertEqual(plain["by"], [7])
        # With the agony: locked once it starts, dead as it ends, unlocked after.
        self.assertTrue(agony["dead"], agony)
        start = got["BURN"]["agonyAfter"]
        self.assertAlmostEqual(agony["t"], start + 2.5, delta=0.1)
        self.assertEqual([on for _, on in agony["locked"]], [True, False], agony)
        # However hot the fire, he lives to play the agony, and dies at its end.
        self.assertAlmostEqual(got["hot"]["t"], start + 2.5, delta=0.1)
        # A hook that throws does not stop the burning, or throw out of it.
        self.assertFalse(got["threw"])
        self.assertTrue(got["brokenDead"])
        # Water puts him out, alive.
        self.assertFalse(wet["dead"], wet)
        self.assertFalse(wet["still"], wet)

    def test_charring_is_his_own(self) -> None:
        got = node_run(CHAR.replace("VIEWER/", VIEWER.as_uri() + "/"))
        self.assertLess(got["mine"], 0.06, got)
        # Another man in the same kit keeps the kit's own, uncharred.
        self.assertTrue(got["sharedSame"], got)
        self.assertEqual(got["theirs"], 0x80a060, got)
        self.assertTrue(got["charred"], got)
        # His fires go out and his materials go with his body.
        self.assertGreaterEqual(got["killed"], 1, got)
        self.assertEqual(got["left"], 0, got)


@unittest.skipIf(shutil.which("node") is None, "node is missing")
class StreamTests(unittest.TestCase):
    def test_the_stream_leaves_along_the_barrel(self) -> None:
        got = node_run(BARREL.replace("VIEWER/", VIEWER.as_uri() + "/"))
        self.assertGreater(got["n"], 0, got)
        self.assertLess(got["off"], 0.2, got)
        # Its flames move the barrel's way (tipped down), not the eye's (level).
        self.assertTrue(all(d < -0.2 for d in got["dip"]), got)

    def test_the_stream_holds_together_on_a_slower_tick(self) -> None:
        got = node_run(TICKS.replace("VIEWER/", VIEWER.as_uri() + "/"))
        self.assertLess(got["gap"], 1.0, got)
        # One fireball off the nozzle for the pull, not one a round.
        self.assertEqual(got["bursts"], 1, got)

    def test_the_stream_lights_warm_and_the_lens_follows_it(self) -> None:
        got = node_run(STREAM.replace("VIEWER/", VIEWER.as_uri() + "/"))
        self.assertEqual(got["kind"], "flame")
        self.assertEqual(got["shell"], "cannon")
        self.assertLess(got["flame"]["power"], 3)
        self.assertTrue(got["jet"])
        # 0.1 s in: most of the way up, still most of the way lit going down.
        self.assertGreater(got["up"], 0.6)
        self.assertGreater(got["down"], 0.75)
        # The short-lived streaks off the nozzle are drawn denser than the
        # fuel balls further out, so both read as one line.
        self.assertGreater(got["near"], got["far"])
        self.assertGreaterEqual(got["far"], 1)
        # The Kit Inspector's floor: a round going down meets it, one going
        # up or not reaching it does not.
        self.assertAlmostEqual(got["floor"]["t"], 2 / 0.6, places=4)
        self.assertEqual(got["floor"]["y"], 0)
        self.assertEqual(got["floor"]["kind"], "terrain")
        self.assertIsNone(got["rising"])
        self.assertIsNone(got["short"])
        # The chase view's stream starts at the drawn gun's own nozzle.
        for a, b in zip(got["nozzle"][0] + got["nozzle"][1], [0.5, 2, 3, -1, 0, 0]):
            self.assertAlmostEqual(a, b, places=5)
        self.assertIsNone(got["none"])


@unittest.skipIf(shutil.which("node") is None or not POSE.exists(), "node or the built pose is missing")
class HoldTests(unittest.TestCase):
    def test_carried_at_the_hip_with_both_hands_on_the_grips(self) -> None:
        for stance in ("stand", "crouch"):
            got = node_run(HOLD, str(POSE), stance)
            refs = got["refs"]
            # Carried low: the gun well under the shoulder.
            self.assertLess(got["gunY"], got["shoulderY"] - 0.2, (stance, got))
            # The right palm round the rear grip, the left round the front
            # (each grip about 10 cm long, hanging under the tube).
            self.assertLess(math.dist(got["R"], refs["Grip_rear"]), 0.12, (stance, got["R"]))
            self.assertLess(math.dist(got["L"], refs["Grip_front"]), 0.12, (stance, got["L"]))


@unittest.skipIf(not WEAPON.exists(), "the built weapon is missing")
class FireDataTests(unittest.TestCase):
    def test_the_gun_lobs_burning_gel_from_one_tank(self) -> None:
        sys.path.insert(0, str(HERE))
        from graft_ads_glb import extras_of, read_glb
        doc, _ = read_glb(WEAPON)
        fa = next(n["extras"]["fireArms"] for n in doc["nodes"] if "fireArms" in n.get("extras", {}))
        p = fa["projectile"]
        self.assertEqual(p["kind"], "shell")
        self.assertGreater(p["flameGel"]["seconds"], 0)
        self.assertLess(fa["velocity"], 50)
        # One tank, no spare: about 8 s of fire, never reloaded, no heat.
        self.assertEqual(fa["numOfMag"], 1)
        self.assertTrue(7 <= fa["magSize"] / fa["roundOfFire"] <= 10)
        self.assertNotIn("heatAddWhenFire", fa)
        self.assertNotIn("zoom", extras_of(doc).get("weapon") or {})
        fp, _ = read_glb(FP)
        clips = extras_of(fp).get("clips", {})
        self.assertIn("fire", clips)
        self.assertFalse([k for k in clips if k.startswith("idle") and k[4:].isdigit()])
        # A hose: firing holds the aim pose under a slow rumble (no rate over
        # 20 rad/s, where the Thompson's buzzed at 700 to 2000), and the aim
        # climbs and stays up for the gunner to hold down.
        self.assertEqual(clips["fire"]["upperClip"], clips["idle"]["upperClip"])
        rates = [v[1] for b in clips["fire"]["cameraShake"] for k, v in b.items() if isinstance(v, list)]
        self.assertTrue(rates and max(rates) <= 20, rates)
        ws = extras_of(fp)["weaponStats"]["recoil"]
        self.assertTrue(ws["hasForce"])
        self.assertFalse(ws["goBack"])
        # No zoom, so no ADS: a hose has no sights.
        self.assertNotIn("zoom", extras_of(fp)["weaponStats"])
        names = {n.get("name"): n for n in doc["nodes"]}
        self.assertIn("projectileMesh", names["M2Flamethrower projectile"]["extras"])
        self.assertIn("projectileTrail", names["M2Flamethrower trail"]["extras"])
        self.assertNotIn("tracer", fa)


# A kit part copied with `clone` (the M2 tanks) keeps its hose on the source's
# bones until `ownSkins`; a copy of the body (his corpse) then had empty bone
# slots and measuring it threw every frame: the frozen death camera.
OWN_SKINS = r"""
const THREE = await import('VIEWER/vendor/three.module.js');
const { ownSkins } = await import('VIEWER/kit-skin.js');
const { clone } = await import('VIEWER/vendor/utils/SkeletonUtils.js');
const src = new THREE.Group();
const bones = [new THREE.Bone(), new THREE.Bone()];
bones.forEach((b, i) => { b.name = 'Hose_0' + (i + 1); src.add(b); });
const g = new THREE.BufferGeometry();
g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
g.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
const mesh = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial()); mesh.name = 'M2Hose';
src.add(mesh); mesh.bind(new THREE.Skeleton(bones));
const inside = (root, b) => { for (let p = b; p; p = p.parent) if (p === root) return true; return false; };
const measure = root => { const body = clone(root); body.updateMatrixWorld(true);
  try { new THREE.Box3().setFromObject(body, true); return true; } catch { return false; } };
const before = src.clone(true);
const part = src.clone(true); ownSkins(part);
const hose = part.children.find(c => c.isSkinnedMesh);
console.log(JSON.stringify({ before: measure(before), after: measure(part),
  own: hose.skeleton.bones.every(b => inside(part, b)), source: bones.every(b => inside(src, b)) }));
"""


@unittest.skipIf(shutil.which("node") is None, "no node")
class OwnSkinsTests(unittest.TestCase):
    def test_a_copied_part_skins_to_its_own_bones(self) -> None:
        got = node_run(OWN_SKINS.replace("VIEWER/", VIEWER.as_uri() + "/"))
        self.assertFalse(got["before"])
        self.assertTrue(got["after"])
        self.assertTrue(got["own"])
        self.assertTrue(got["source"])


if __name__ == "__main__":
    unittest.main()
