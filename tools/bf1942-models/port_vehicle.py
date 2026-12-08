#!/usr/bin/env python3
"""Bring one vehicle of another mod's tree into the vanilla 4x tree.

    python3 port_vehicle.py BF110 --from-mod xpack1 \
        --effect e_BF110Fire=e_Bf109Fire --effect e_ScrapMetal_BF110=e_ScrapMetal_Plane \
        --effect em_BF110Damage=em_Bf109Damage --material 128=213

Made for Road to Rome's Bf 110 on El Alamein (features/bot-air-war,
2026-11-17: "can you add the bf-110 from the rome expansion pack to replace
one of the bf-109 planes on el alamein?"). The vanilla page reads its models
from `models/` and its shared tables from `maps/_shared/`, so a vehicle the
mod's tree has and vanilla's does not is copied across:

* `models/mods/<mod>/<T>*.glb` (with `.gz` and `.report.json`) into
  `models/`, each glb's texture paths moved from the mod tree's depth
  (`../../../textures/`) to `models/`'s (`../textures/`; the store is one
  folder for every tree), and the effect names `--effect OLD=NEW` renamed:
  an effect bundle the mod's `effects.glb` has and vanilla's does not is
  drawn by vanilla's nearest one instead.
* The rows that name the template (its lower-cased name inside the key)
  from the mod tree's `collision-meshes.json`, `part-mobility.json`,
  `damage.json` (projectiles), `vehicle-ai.json`, `vehicle-sounds.json`
  and `effects.sounds.json`, added to vanilla's where missing; nothing
  vanilla has is overwritten.
* `--material OLD=NEW`: a damage material id the mod's table numbers its own
  way, moved to vanilla's (every `material` field in the glbs and the copied
  damage rows). Road to Rome files the Bf 110's guns under 128, which is an
  Allied light tank in its table and nothing in vanilla's; the Bf 109's
  guns' 213 stands in.
* Every sample those rows name (`.../sounds/<file>.mp3`) that vanilla's
  `maps/_shared/sounds/` lacks.

Re-exporting the vanilla tree rewrites those files; run this again after.
Standard library only (and `graft_ads_glb.py`'s glb reader).
"""

from __future__ import annotations

import argparse
import gzip
import json
import re
import shutil
from pathlib import Path

from graft_ads_glb import read_glb, write_glb

HERE = Path(__file__).resolve().parent
VIEWER = HERE / "viewer-4x"


def remap_materials(node, table: dict[int, int]):
    if isinstance(node, dict):
        return {k: (table.get(v, v) if k == "material" and isinstance(v, (int, float)) and int(v) == v else remap_materials(v, table))
                for k, v in node.items()}
    if isinstance(node, list):
        return [remap_materials(v, table) for v in node]
    return node


def rename_strings(node, table: dict[str, str]):
    if isinstance(node, dict):
        return {k: rename_strings(v, table) for k, v in node.items()}
    if isinstance(node, list):
        return [rename_strings(v, table) for v in node]
    if isinstance(node, str):
        return table.get(node, node)
    return node


def port_models(template: str, mod: str, effects: dict[str, str], materials: dict[int, int]) -> list[str]:
    src = VIEWER / "models" / "mods" / mod
    out = VIEWER / "models"
    done = []
    for path in sorted(src.glob(f"{template}.*")) + sorted(src.glob(f"{template}_*")):
        if path.suffix == ".gz":
            continue
        target = out / path.name
        if path.suffix == ".glb":
            doc, binary = read_glb(path)
            for image in doc.get("images", []):
                uri = image.get("uri", "")
                if uri.startswith("../../../textures/"):
                    image["uri"] = "../textures/" + uri[len("../../../textures/"):]
            if effects:
                doc = rename_strings(doc, effects)
            if materials:
                doc = remap_materials(doc, materials)
            write_glb(target, doc, binary)
            with open(target, "rb") as s, gzip.open(target.with_name(target.name + ".gz"), "wb", 9) as d:
                shutil.copyfileobj(s, d)
        else:
            shutil.copy2(path, target)
        done.append(target.name)
    return done


def names_template(key: str, value, low: str) -> bool:
    return low in key.lower() or (isinstance(value, dict) and low in str(value.get("template", "")).lower())


def merge_keyed(dst: dict, src: dict, low: str) -> list[str]:
    added = []
    for k, v in src.items():
        if k not in dst and names_template(k, v, low):
            dst[k] = v
            added.append(k)
    return added


def port_tables(template: str, mod: str, effects: dict[str, str], materials: dict[int, int]) -> tuple[dict, set[str]]:
    low = template.lower()
    src_dir = VIEWER / "maps" / "mods" / mod / "_shared"
    dst_dir = VIEWER / "maps" / "_shared"
    report: dict[str, list[str]] = {}
    samples: set[str] = set()

    def load(d: Path, name: str):
        return json.loads((d / name).read_text())

    def save(name: str, data) -> None:
        (dst_dir / name).write_text(json.dumps(data, separators=(",", ":")))

    for name, sections in (("collision-meshes.json", ("meshes", "geometries", "mobility")),
                           ("part-mobility.json", ("mobility",)),
                           ("damage.json", ("projectiles",)),
                           ("vehicle-ai.json", ("vehicles",)),
                           ("effects.sounds.json", ("scripts", "bundles", "silent"))):
        src, dst = load(src_dir, name), load(dst_dir, name)
        added = []
        for sec in sections:
            if isinstance(src.get(sec), dict) and isinstance(dst.get(sec), dict):
                got = merge_keyed(dst[sec], remap_materials(src[sec], materials) if name == "damage.json" else src[sec], low)
                added += [f"{sec}.{k}" for k in got]
                for k in got:
                    samples |= set(re.findall(r"sounds/([^\"/]+\.mp3)", json.dumps(dst[sec][k])))
        if added:
            save(name, dst)
        report[name] = added

    name = "vehicle-sounds.json"
    src, dst = load(src_dir, name), load(dst_dir, name)
    have = {str(e.get("template", "")).lower() for e in dst["vehicles"]}
    added = []
    for e in src["vehicles"]:
        if str(e.get("template", "")).lower() == low and low not in have:
            e = rename_strings(e, effects)
            dst["vehicles"].append(e)
            added.append(e["template"])
            samples |= set(re.findall(r"sounds/([^\"/]+\.mp3)", json.dumps(e)))
    if added:
        save(name, dst)
    report[name] = added
    return report, samples


def port_samples(mod: str, samples: set[str]) -> list[str]:
    src = VIEWER / "maps" / "mods" / mod / "_shared" / "sounds"
    dst = VIEWER / "maps" / "_shared" / "sounds"
    copied = []
    for name in sorted(samples):
        if (dst / name).exists() or not (src / name).exists():
            continue
        shutil.copy2(src / name, dst / name)
        copied.append(name)
    return copied


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("template")
    ap.add_argument("--from-mod", required=True)
    ap.add_argument("--effect", action="append", default=[], help="OLD=NEW effect bundle rename")
    ap.add_argument("--material", action="append", default=[], help="OLD=NEW damage material id")
    args = ap.parse_args()
    effects = dict(e.split("=", 1) for e in args.effect)
    materials = {int(a): int(b) for a, b in (m.split("=", 1) for m in args.material)}
    models = port_models(args.template, args.from_mod, effects, materials)
    tables, samples = port_tables(args.template, args.from_mod, effects, materials)
    copied = port_samples(args.from_mod, samples)
    print(json.dumps({"models": models, "tables": tables, "samples": copied}, indent=1))


if __name__ == "__main__":
    main()
