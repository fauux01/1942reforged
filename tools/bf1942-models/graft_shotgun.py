#!/usr/bin/env python3
"""Secret Weapons' shotgun (`Shotgun`) for the vanilla tree's Allied engineers.

    python3 graft_shotgun.py                 # the 4x tree, viewer-4x
    python3 graft_shotgun.py --tree ./viewer

Asked for on 2026-12-15: xpack2's shotgun (the British commando engineer's
Winchester) as an extra weapon for the British, US Army and US Marine
engineers (`kit-swaps.js` `adds`, features/sw-shotgun). Everything here is
the game's own: the xpack2 archives hold the weapon, and the vanilla
soldiers' first-person arms and skeletons hold it as the commando does.

1. the 3P model: xpack2's `Shotgun.glb`, its texture paths one tree up;
2. the first person: `extract_viewmodel.py --mod xpack2` for the British and
   Marine soldiers (the US soldier is a painted pair on the British rig, as
   the extractor writes it), merged into `viewmodels/index.json`;
3. the third person: `extract_pose.py --mod xpack2` for the three, their
   grip's gait glb and its `gaits.json` rows;
4. the sounds: xpack2's `Shotgun` row in `sounds/weapons.json` and its mp3s;
5. the weapon bar's icon: xpack2's sprite, listed in vanilla's and Road to
   Rome's `hud.json`;
6. the damage: the pellet's material (259), its attack row and its
   projectile row in vanilla's and Road to Rome's `damage.json` (vanilla's
   tables know neither, so the pellet would strike for nothing).

Mod trees inherit vanilla's models, so the xpack1 and xpack2 levels find the
same files. Idempotent; run `optimise_mesh.py --mesh-root viewer-4x` over the
glbs it wrote.
"""

from __future__ import annotations

import argparse
import copy
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from graft_ads_glb import read_glb, write_glb
from graft_mg42 import load, save

HERE = Path(__file__).resolve().parent
NAME = "Shotgun"
SOLDIERS = ("BritishSoldier", "USSoldier", "USMarineSoldier")
# Any soldier can pick up an engineer's dropped kit, so every vanilla soldier
# gets a third-person pose, as the Panzerfaust has.
POSE_SOLDIERS = (*SOLDIERS, "CanadianSoldier", "GermanSoldier", "GermanDesertSoldier",
                 "JapaneseSoldier", "RussianSoldier")
XP2 = "xpack2"


def extract(script: str, out: Path, soldiers=SOLDIERS) -> None:
    pairs = [x for s in soldiers for x in (s, NAME)]
    out.mkdir(parents=True, exist_ok=True)
    run = subprocess.run([sys.executable, str(HERE / script), "--mod", XP2, *pairs, "--out", str(out)],
                         cwd=HERE, capture_output=True, text=True)
    if run.returncode:
        raise SystemExit(f"{script} failed\n{run.stderr[-1200:]}")


def store_uris(donors, depth: str) -> dict:
    """Image name (lower case) -> the store path the tree's own glbs already
    use for it, re-rooted to `depth` (the `textures/` prefix a glb at the
    destination needs)."""
    uris = {}
    for path in donors:
        doc, _ = read_glb(path)
        for img in doc.get("images", []):
            uri = img.get("uri", "")
            if img.get("name") and "textures/" in uri:
                uris.setdefault(img["name"].lower(), depth + uri[uri.index("textures/"):])
    return uris


def share(path: Path, uris: dict) -> None:
    """A fresh extract's embedded images pointed at the store copies
    (`graft_m1carbine.share_images`'s rule: the extractor's own decode is not
    always the store's byte for byte, and `optimise_mesh.py` refuses a key
    that holds other pixels). Unknown images stay for `optimise_mesh.py`."""
    doc, binary = read_glb(path)
    for img in doc.get("images", []):
        uri = uris.get(str(img.get("name", "")).lower())
        if "bufferView" in img and uri:
            img.pop("bufferView")
            img["uri"] = uri
            img["mimeType"] = "image/webp" if uri.endswith(".webp") else "image/jpeg"
    for tex in doc.get("textures", []):
        src = tex.get("source")
        if src is not None and doc["images"][src].get("uri", "").endswith(".webp"):
            tex.setdefault("extensions", {})["EXT_texture_webp"] = {"source": tex.pop("source")}
    if any("EXT_texture_webp" in t.get("extensions", {}) for t in doc.get("textures", [])):
        for key in ("extensionsUsed", "extensionsRequired"):
            if "EXT_texture_webp" not in doc.setdefault(key, []):
                doc[key].append("EXT_texture_webp")
    used = sorted({a["bufferView"] for a in doc.get("accessors", []) if "bufferView" in a}
                  | {i["bufferView"] for i in doc.get("images", []) if "bufferView" in i})
    packed, remap, views = bytearray(), {}, []
    for old in used:
        v = doc["bufferViews"][old]
        start = v.get("byteOffset", 0)
        while len(packed) % 4:
            packed.append(0)
        views.append({**v, "byteOffset": len(packed)})
        packed.extend(binary[start:start + v["byteLength"]])
        remap[old] = len(views) - 1
    doc["bufferViews"] = views
    for item in [*doc.get("accessors", []), *doc.get("images", [])]:
        if "bufferView" in item:
            item["bufferView"] = remap[item["bufferView"]]
    doc["buffers"] = [{"byteLength": len(packed)}]
    write_glb(path, doc, packed)


def graft_3p(tree: Path) -> Path:
    doc, binary = read_glb(tree / "models" / "mods" / XP2 / f"{NAME}.glb")
    for img in doc.get("images", []):
        if img.get("uri", "").startswith("../../../textures/"):
            img["uri"] = img["uri"].replace("../../../textures/", "../textures/", 1)
    out = tree / "models" / f"{NAME}.glb"
    write_glb(out, doc, binary)
    return out


def graft_fp(tree: Path, scratch: Path) -> list[Path]:
    vm = tree / "models" / "viewmodels"
    extract("extract_viewmodel.py", scratch)
    made = load(scratch / "index.json")
    written = []
    xp2 = tree / "models" / "mods" / XP2 / "viewmodels"
    for rig in made["rigs"]:
        soldier = rig.split("__")[0]
        shutil.copyfile(scratch / f"{rig}.fp.glb", vm / f"{rig}.fp.glb")
        share(vm / f"{rig}.fp.glb", store_uris([*sorted(vm.glob(f"{soldier}__*.fp.glb")),
                                                *sorted(xp2.glob(f"*__{NAME}.fp.glb"))], "../../"))
        written.append(vm / f"{rig}.fp.glb")
    index = load(vm / "index.json")
    for rig in made["rigs"]:
        if rig not in index["rigs"]:
            index["rigs"].append(rig)
    index["pairs"].update(made.get("pairs", {}))
    save(vm / "index.json", index)
    return written


# Kit-gear frames the xpack2 skeleton animates and vanilla's does not: played
# on a vanilla soldier they swing his gear off him (the Marine engineer's hip
# pack hung in the air beside him). Vanilla poses leave them at rest.
GEAR_FRAMES = {"HipPack", "backpack"}


def strip_gear_tracks(path: Path, reference: Path | None = None) -> None:
    """Drop the gear frames' tracks, and take their rest from `reference`, a
    vanilla pose of the same soldier: xpack2's rest mirrors the hip pack."""
    doc, binary = read_glb(path)
    names = [n.get("name", "") for n in doc.get("nodes", [])]
    for anim in doc.get("animations", []):
        anim["channels"] = [c for c in anim["channels"] if names[c["target"]["node"]] not in GEAR_FRAMES]
    if reference is not None:
        rest = {n.get("name"): n for n in read_glb(reference)[0].get("nodes", []) if n.get("name") in GEAR_FRAMES}
        for node in doc.get("nodes", []):
            ref = rest.get(node.get("name"))
            if ref is None:
                continue
            for key in ("translation", "rotation", "scale"):
                node.pop(key, None)
                if key in ref:
                    node[key] = ref[key]
    write_glb(path, doc, binary)


def graft_poses(tree: Path, scratch: Path) -> list[Path]:
    poses = tree / "models" / "poses"
    extract("extract_pose.py", scratch, POSE_SOLDIERS)
    written = []
    index = load(poses / "index.json")
    for soldier in POSE_SOLDIERS:
        stem = f"{soldier}__{NAME}"
        shutil.copyfile(scratch / f"{stem}.pose.glb", poses / f"{stem}.pose.glb")
        vanilla = [p for p in sorted(poses.glob(f"{soldier}__*.pose.glb")) if NAME not in p.name]
        strip_gear_tracks(poses / f"{stem}.pose.glb", vanilla[0] if vanilla else None)
        share(poses / f"{stem}.pose.glb", store_uris(
            [p for p in sorted(poses.glob(f"{soldier}__*.pose.glb")) if NAME not in p.name]
            + sorted((tree / "models" / "mods" / XP2 / "poses").glob(f"*__{NAME}.pose.glb")), "../../"))
        written.append(poses / f"{stem}.pose.glb")
        if stem not in index["glb"]:
            index["glb"].append(stem)
    save(poses / "index.json", index)
    made = load(scratch / "gaits" / "gaits.json")
    grip = made["weaponGrip"][NAME]
    gait = made["grips"][grip]
    shutil.copyfile(scratch / "gaits" / Path(gait).name, poses / "gaits" / Path(gait).name)
    strip_gear_tracks(poses / "gaits" / Path(gait).name)
    written.append(poses / "gaits" / Path(gait).name)
    gaits = load(poses / "gaits" / "gaits.json")
    gaits["grips"][grip] = gait
    gaits["weaponGrip"][NAME] = grip
    save(poses / "gaits" / "gaits.json", gaits)
    return written


def sound_files(row) -> set[str]:
    """Every mp3 a `weapons.json` row names, at any depth."""
    out = set()
    if isinstance(row, dict):
        for k, v in row.items():
            if k == "file" and isinstance(v, str):
                out.add(v)
            else:
                out |= sound_files(v)
    elif isinstance(row, list):
        for v in row:
            out |= sound_files(v)
    return out


def graft_sound(tree: Path) -> Path:
    src_dir, dst_dir = tree / "models" / "mods" / XP2 / "sounds", tree / "models" / "sounds"
    row = load(src_dir / "weapons.json")["weapons"][NAME]
    for f in sorted(sound_files(row)):
        if (src_dir / f).is_file() and not (dst_dir / f).is_file():
            shutil.copyfile(src_dir / f, dst_dir / f)
    manifest = load(dst_dir / "weapons.json")
    manifest["weapons"][NAME] = copy.deepcopy(row)
    save(dst_dir / "weapons.json", manifest)
    return dst_dir / "weapons.json"


# The weapon bar's icon and the deploy screen's class picture (xpack2's Commando
# engineer's, the Auto-5's kit: kit-swaps.js `kitIcon`).
ICONS = ("icon_shotgun", "kit_alliesengineer_auto5")


def graft_icon(tree: Path) -> list[Path]:
    src = tree / "maps" / "mods" / XP2 / "_shared" / "hud"
    sprites = {name: load(src / "hud.json")["sprites"][name] for name in ICONS}
    shared = tree / "maps" / "_shared" / "hud"
    for sprite in sprites.values():
        shutil.copyfile(src / sprite["file"], shared / sprite["file"])
    written = []
    for manifest in (shared / "hud.json", tree / "maps" / "mods" / "xpack1" / "_shared" / "hud" / "hud.json"):
        if manifest.is_file():
            hud = load(manifest)
            for name, sprite in sprites.items():
                hud["sprites"][name] = copy.deepcopy(sprite)
            save(manifest, hud)
            written.append(manifest)
    return written


def graft_damage(tree: Path) -> list[Path]:
    src = load(tree / "maps" / "mods" / XP2 / "_shared" / "damage.json")
    proj = f"{NAME.lower()}projectile"
    mat = str(src["projectiles"][proj]["material"])
    written = []
    for path in (tree / "maps" / "_shared" / "damage.json", tree / "maps" / "mods" / "xpack1" / "_shared" / "damage.json"):
        if not path.is_file():
            continue
        dmg = load(path)
        dmg["materials"][mat] = copy.deepcopy(src["materials"][mat])
        dmg["modifiers"][mat] = copy.deepcopy(src["modifiers"][mat])
        dmg["projectiles"][proj] = copy.deepcopy(src["projectiles"][proj])
        # Written as the extractor writes it, compact.
        path.write_text(json.dumps(dmg, separators=(",", ":")))
        written.append(path)
    return written


# The xpack2 bundles the shotgun's rigs hang off their muzzle and eject port,
# which the vanilla library lacks: without them the page leaves the baked
# casing parked at the port for its second of life (round-launch.js
# `playMuzzleBundles`). Baked alone into `_shared/effects-grafts.glb`, which
# the page reads behind the mod's own (effects.js `setGrafts`).
GRAFT_BUNDLES = ("e_shell_Shotgun", "e_MuzzShotgun")
SHELL_SCRIPT = "objects/effects/common/sounds/shells.ssc"


def graft_effects(tree: Path, scratch: Path) -> list[Path]:
    names = [x for n in GRAFT_BUNDLES for x in ("--name", n)]
    run = subprocess.run([sys.executable, str(HERE / "extract_effects.py"), "--mod", XP2, "--only", *names,
                          "--no-sound", "--out", str(scratch)], cwd=HERE, capture_output=True, text=True)
    if run.returncode:
        raise SystemExit(f"extract_effects.py failed\n{run.stderr[-1200:]}")
    shared = tree / "maps" / "_shared"
    out = shared / "effects-grafts.glb"
    shutil.copyfile(scratch / "effects.glb", out)
    # The casing's sound: shells.ssc, which the vanilla manifest already carries.
    sounds = shared / "effects.sounds.json"
    manifest = json.loads(sounds.read_text())
    if SHELL_SCRIPT in manifest.get("scripts", {}):
        manifest["bundles"]["e_shell_shotgun"] = {"name": "e_shell_Shotgun", "script": SHELL_SCRIPT,
                                                  "scripts": [SHELL_SCRIPT]}
        sounds.write_text(json.dumps(manifest, separators=(",", ":")))
    return [out, sounds]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--tree", type=Path, default=HERE / "viewer-4x")
    tree = ap.parse_args().tree.resolve()
    scratch = Path(tempfile.mkdtemp(prefix="sw-shotgun-"))
    try:
        outs = [graft_3p(tree), *graft_fp(tree, scratch / "vm"), *graft_poses(tree, scratch / "pose"),
                graft_sound(tree), *graft_icon(tree), *graft_damage(tree),
                *graft_effects(tree, scratch / "effects")]
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    for out in outs:
        print("wrote", out.relative_to(tree))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
