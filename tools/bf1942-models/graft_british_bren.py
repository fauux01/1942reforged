#!/usr/bin/env python3
"""Local mod: the British assault kit carries the Bren LMG on the vanilla levels.

    python3 graft_british_bren.py                    # the 4x tree, viewer-4x
    python3 graft_british_bren.py --tree ./viewer

Retail vanilla hands the British assault kit (`GB_Assault`) the American
BAR 1918. Secret Weapons ships the Bren (`BrenLMG`) but only on its
Commandos. This graft gives the vanilla British the Bren on every level that
dresses them (El Alamein, Tobruk, Gazala, Battleaxe, Aberdeen, Battle of
Britain), for the player and the bots alike. It is a deliberate deviation
from retail; `features/british-bren/README.md` has the why.

What it does, idempotently:

1. Exports the Bren through the XPack2 chain (it inherits bf1942, so the
   vanilla `BritishSoldier` is there) into a scratch folder: the weapon glb,
   the soldier poses and first-person rigs for the soldiers that can hold it
   on those levels (the British, and the Germans who pick up a dropped kit),
   its grip's gait bundle and its sounds.
2. Copies those files into the tree (textures into the shared store), never
   replacing a file the tree already has except the Bren's own.
3. Merges the rows into the tree's indexes: `models.json`,
   `poses/index.json`, `poses/gaits/gaits.json`, `viewmodels/index.json`,
   `sounds/weapons.json`, `damage.json`, `kits.json`.
4. Swaps the kit in `maps/_shared/loadouts.json` (items, slot 3, icons, the
   kit photograph) and adds the Bren's AI weapon row from XPack2's.
5. Copies the two HUD sprites (`icon_brenlmg`, `kit_alliesassault_bren`) from
   the XPack2 HUD and adds them, and the Bren's kill-message name, to the
   vanilla HUD tables.

Re-run it after `extract_loadouts.py`, `extract_kits.py` or any vanilla
re-extraction that rewrites those files.
"""
from __future__ import annotations

import argparse
import gzip
import json
import struct
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
WEAPON = "BrenLMG"
REPLACES = "Bar1918"
KIT = "GB_Assault"
SOLDIERS = ("BritishSoldier", "GermanDesertSoldier", "GermanSoldier")
ICON = "Weapon/Icon_BrenLmg.tga"
KIT_ICON = "kits/Kit_AlliesAssault_Bren.dds"
SPRITES = ("icon_brenlmg", "kit_alliesassault_bren")
# The bones a soldier's worn kit hangs on (the hip pouches, the pack).
# Secret Weapons' Bren states key both, mirrored left to right against the
# vanilla skeleton (`HipPack` at z -0.161 where vanilla has +0.161), so on a
# vanilla British soldier the pouches swing out by the right arm. The graft
# keeps vanilla's rest for them and drops the Bren's tracks.
KIT_BONES = ("HipPack", "backpack")


def run(*args: str) -> None:
    print("+", " ".join(args), flush=True)
    subprocess.run([sys.executable, *args], cwd=HERE, check=True)


def load(path: Path):
    return json.loads(path.read_text())


def save(path: Path, data) -> None:
    """Write `data` back in the file's own indent, so a diff shows only the
    rows that changed."""
    second = path.read_text().split("\n", 2)[1] if path.exists() else ""
    indent = (len(second) - len(second.lstrip(" "))) or None
    path.write_text(json.dumps(data, indent=indent) + "\n")


def read_glb(path: Path) -> tuple[dict, bytes]:
    data = path.read_bytes()
    n = struct.unpack("<I", data[12:16])[0]
    return json.loads(data[20:20 + n]), data[20 + n:]


def write_glb(path: Path, doc: dict, rest: bytes) -> None:
    """Rewrite the JSON chunk and keep the binary chunk as it was; the
    `.gz` beside it is rewritten to match."""
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    body = struct.pack("<I4s", len(js), b"JSON") + js + rest
    out = struct.pack("<4sII", b"glTF", 2, 12 + len(body)) + body
    path.write_bytes(out)
    gz = path.with_name(path.name + ".gz")
    if gz.exists():
        gz.write_bytes(gzip.compress(out, 9, mtime=0))


def keep_kit_bones(path: Path, reference: Path | None) -> int:
    """Drop every animation channel on the kit bones, and where `reference`
    (the same soldier's vanilla pose) is given, set their rest from it.
    Returns the number of channels dropped."""
    doc, rest = read_glb(path)
    ids = {i for i, n in enumerate(doc["nodes"]) if n.get("name") in KIT_BONES}
    if reference is not None:
        ref, _ = read_glb(reference)
        by = {n.get("name"): n for n in ref["nodes"]}
        for i in ids:
            node, src = doc["nodes"][i], by[doc["nodes"][i]["name"]]
            for key in ("translation", "rotation", "scale"):
                if key in src:
                    node[key] = src[key]
                else:
                    node.pop(key, None)
    dropped = 0
    for anim in doc.get("animations", []):
        keep = [c for c in anim["channels"] if c["target"].get("node") not in ids]
        dropped += len(anim["channels"]) - len(keep)
        used = sorted({c["sampler"] for c in keep})
        remap = {old: new for new, old in enumerate(used)}
        anim["samplers"] = [anim["samplers"][i] for i in used]
        for c in keep:
            c["sampler"] = remap[c["sampler"]]
        anim["channels"] = keep
    write_glb(path, doc, rest)
    return dropped


def fix_kit_bones(tree: Path, new: Path) -> None:
    for pose in sorted((new / "poses").glob(f"*__{WEAPON}.pose.glb")):
        soldier = pose.name.split("__")[0]
        ref = tree / "models/poses" / f"{soldier}__{REPLACES}.pose.glb"
        print(pose.name, "kit bones:", keep_kit_bones(pose, ref), "tracks dropped")
    gait = new / "poses/gaits" / f"{WEAPON}.gait.glb"
    print(gait.name, "kit bones:", keep_kit_bones(gait, None), "tracks dropped")


def copy_tree(src: Path, dst: Path, replace: callable) -> int:
    """Copy every file under `src` into `dst`; an existing file is kept
    unless `replace(name)` says it is the Bren's own."""
    n = 0
    for f in src.rglob("*"):
        if not f.is_file() or f.name.endswith(".json"):
            continue
        target = dst / f.relative_to(src)
        if target.exists() and not replace(f.name):
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(f, target)
        n += 1
    return n


def extract(scratch: Path) -> Path:
    models = scratch / "models"
    pairs = [x for s in SOLDIERS for x in (s, WEAPON)]
    run("extract_models.py", WEAPON, "--mod", "XPack2", "--out", str(models))
    run("extract_pose.py", *pairs, "--mod", "XPack2", "--out", str(models / "poses"))
    run("extract_viewmodel.py", *pairs, "--mod", "XPack2", "--out", str(models / "viewmodels"), "-j", "3")
    run("extract_weapon_sounds.py", WEAPON, "--mod", "XPack2", "--out", str(models / "sounds"))
    return models


def merge_models(tree: Path, new: Path) -> None:
    m = tree / "models"
    fix_kit_bones(tree, new)
    # Files: the Bren's own are replaced, the shared ones (the lower-body
    # gait, the painted soldier skins) are the vanilla tree's and stay.
    own = lambda name: WEAPON.lower() in name.lower()
    print("files copied:", copy_tree(new, m, own))
    print("textures copied:", copy_tree(new.parent / "textures", tree / "textures", lambda _: False))

    rows = load(m / "models.json")
    row = next(r for r in load(new / "models.json") if r["name"] == WEAPON)
    row["factions"] = ["British"]
    rows = [r for r in rows if r.get("name") != WEAPON] + [row]
    save(m / "models.json", rows)

    idx = load(m / "poses/index.json")
    idx["glb"] = sorted(set(idx["glb"]) | set(load(new / "poses/index.json")["glb"]))
    save(m / "poses/index.json", idx)

    gaits = load(m / "poses/gaits/gaits.json")
    ng = load(new / "poses/gaits/gaits.json")
    gaits["grips"][WEAPON] = ng["grips"][WEAPON]
    gaits["weaponGrip"][WEAPON] = ng["weaponGrip"][WEAPON]
    save(m / "poses/gaits/gaits.json", gaits)

    rigs = load(m / "viewmodels/index.json")
    nr = load(new / "viewmodels/index.json")
    rigs["rigs"] = sorted(set(rigs["rigs"]) | set(nr["rigs"]))
    rigs["pairs"].update(nr["pairs"])
    save(m / "viewmodels/index.json", rigs)

    snd = load(m / "sounds/weapons.json")
    snd["weapons"][WEAPON] = load(new / "sounds/weapons.json")["weapons"][WEAPON]
    save(m / "sounds/weapons.json", snd)

    dmg = load(m / "damage.json")
    bren = [w for w in load(new / "damage.json")["weapons"] if w.get("name") == WEAPON]
    dmg["weapons"] = [w for w in dmg["weapons"] if w.get("name") != WEAPON] + bren
    save(m / "damage.json", dmg)

    kits = load(m / "kits.json")
    for kit in kits["kits"]:
        if kit.get("template") == KIT:
            kit["primary"] = WEAPON
            kit["items"] = [{"template": WEAPON if i["template"] == REPLACES else i["template"]}
                            for i in kit["items"]]
    save(m / "kits.json", kits)


def merge_maps(tree: Path) -> None:
    shared = tree / "maps/_shared"
    x2 = tree / "maps/mods/xpack2/_shared"

    lo = load(shared / "loadouts.json")
    kit = lo["kits"][KIT]
    swap = lambda w: WEAPON if w == REPLACES else w
    kit["primary"] = swap(kit["primary"])
    kit["items"] = [swap(w) for w in kit["items"]]
    for slot in kit["weapons"]:
        if slot["weapon"] == REPLACES:
            slot["weapon"], slot["icon"] = WEAPON, ICON
    # One Bren, no BAR: a loadouts file that already held the Bren and still
    # listed the BAR (found 2026-11-30: GB_Assault carried both, two weapons
    # in slot 3, the BAR slung on his back while he held the Bren) keeps the
    # first of each and drops the BAR.
    kit["items"] = list(dict.fromkeys(w for w in kit["items"] if w != REPLACES))
    seen = set()
    kit["weapons"] = [w for w in kit["weapons"]
                      if w["weapon"] != REPLACES and not (w["weapon"] in seen or seen.add(w["weapon"]))]
    kit["weaponIcons"] = [ICON if "bar1918" in i.lower() else i for i in kit["weaponIcons"]]
    kit["kitIcon"]["icon"] = KIT_ICON
    lo["aiWeapons"][WEAPON] = load(x2 / "loadouts.json")["aiWeapons"][WEAPON]
    save(shared / "loadouts.json", lo)

    hud = load(shared / "hud/hud.json")
    x2hud = load(x2 / "hud/hud.json")
    for name in SPRITES:
        hud["sprites"][name] = x2hud["sprites"][name]
        shutil.copy2(x2 / "hud" / x2hud["sprites"][name]["file"], shared / "hud" / x2hud["sprites"][name]["file"])
    save(shared / "hud/hud.json", hud)

    chat = load(shared / "hud/chat-layout.json")
    chat["names"][WEAPON] = load(x2 / "hud/chat-layout.json")["names"][WEAPON]
    save(shared / "hud/chat-layout.json", chat)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--tree", type=Path, default=HERE / "viewer-4x")
    ap.add_argument("--keep", type=Path, default=None,
                    help="extract into this folder and keep it (default: a temporary one)")
    args = ap.parse_args()
    tree = args.tree.resolve()
    if args.keep:
        args.keep.mkdir(parents=True, exist_ok=True)
        merge_models(tree, extract(args.keep.resolve()))
    else:
        with tempfile.TemporaryDirectory() as tmp:
            merge_models(tree, extract(Path(tmp)))
    merge_maps(tree)
    print(f"{KIT}: {REPLACES} -> {WEAPON} in {tree}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
