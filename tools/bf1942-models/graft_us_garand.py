#!/usr/bin/env python3
"""The M1 Garand for the US Army soldier (`USSoldier`), into a viewer tree.

    python3 graft_us_garand.py                 # the 4x tree, viewer-4x
    python3 graft_us_garand.py --tree ./viewer

The owner asked, 2026-12-08, for the M1 Garand as the US engineer's rifle in
place of the No. 4 (`kit-swaps.js` `kits`, features/m3-grease-gun). The game
ships the Garand for the US Marine and the Japanese only, so the US soldier
has neither a first-person rig nor a pose for it:

1. the first person: the Marine's rig (`USMarineSoldier__M1Garand`), paired
   to the US soldier with his sleeves and skin (`index.json` `pairs`);
2. the third person: `poses/USSoldier__M1Garand.pose.glb`, made by
   `extract_pose.py USSoldier M1Garand` in a scratch folder, its embedded
   images pointed at the store copies the tree already holds.

Idempotent; run `optimise_mesh.py --mesh-root viewer-4x` over the pose after.
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from graft_ads_glb import read_glb, write_glb
from graft_m1carbine import share_images
from graft_mg42 import load, save

HERE = Path(__file__).resolve().parent
SOLDIER, WEAPON = "USSoldier", "M1Garand"
RIG = f"USMarineSoldier__{WEAPON}"
PAIR = {"rig": RIG, "textures": {"texture/Marine_sleeves.dds": "texture/Ame1_sleeve_T.dds"},
        "skin": f"soldiers/{SOLDIER}.skin.glb"}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--tree", type=Path, default=HERE / "viewer-4x")
    tree = ap.parse_args().tree.resolve()
    vm, poses = tree / "models" / "viewmodels", tree / "models" / "poses"
    index = load(vm / "index.json")
    if RIG not in index["rigs"]:
        raise SystemExit(f"no {RIG} rig in {vm / 'index.json'}")
    index["pairs"][f"{SOLDIER}__{WEAPON}"] = dict(PAIR)
    save(vm / "index.json", index)
    print("paired", f"{SOLDIER}__{WEAPON}", "->", RIG)

    scratch = Path(tempfile.mkdtemp(prefix="us-garand-"))
    try:
        run = subprocess.run([sys.executable, str(HERE / "extract_pose.py"), SOLDIER, WEAPON, "--out", str(scratch)],
                             cwd=HERE, capture_output=True, text=True)
        made = scratch / f"{SOLDIER}__{WEAPON}.pose.glb"
        if run.returncode or not made.exists():
            raise SystemExit(f"extract_pose.py {SOLDIER} {WEAPON} failed\n{run.stderr[-800:]}")
        doc, binary = read_glb(made)
        binary = share_images(doc, binary, poses, SOLDIER, donor=WEAPON, skip=f"{SOLDIER}__{WEAPON}")
        out = poses / made.name
        write_glb(out, doc, binary)
        print("wrote", out.relative_to(tree))
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    pose_index = load(poses / "index.json")
    if f"{SOLDIER}__{WEAPON}" not in pose_index["glb"]:
        pose_index["glb"].append(f"{SOLDIER}__{WEAPON}")
        save(poses / "index.json", pose_index)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
