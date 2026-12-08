#!/usr/bin/env python3
"""Give a weapon glb another weapon's firing: its `fireArms` (the round it
fires, its rate, its magazine) and, on a first-person rig, its `weaponStats`,
keeping the base's own model, clips and camera.

    python3 graft_fire_arms.py BASE.glb DONOR.glb OUT.glb [--keep view,zoom]
        [--clip fire:0.0-1.2:0.6 --clip proneFire:0.0-1.2:0.6]

Made for Battlefield Vietnam's `NVAShovel` as the Soviet classes' melee
(features/m91-sniper, 2026-11-17): its own fire deploys a ditch, and the
owner wanted it as "a cool melee instead of just a knife", so it takes
`KnifeAllies`'s stab. `--keep` names the base's `weaponStats` keys kept over
the donor's (its camera position, by default). `--clip NAME:FROM-TO:SECONDS`
cuts a clip down to `FROM..TO` (seconds of the base's clip) and plays it in
`SECONDS`: the shovel's fire clip is a five-second dig, of which one stroke is
the swing. Standard library only.
"""

from __future__ import annotations

import argparse
import struct
from pathlib import Path

from graft_ads_glb import accessor_bytes, append_accessor, extras_of, read_glb, write_glb


def weapon_node(doc: dict) -> dict | None:
    for node in doc["nodes"]:
        if (node.get("extras") or {}).get("templateKind") == "HandFireArms":
            return node
    return None


def floats(doc: dict, binary: bytes, index: int) -> list[float]:
    raw = accessor_bytes(doc, binary, index)
    return list(struct.unpack(f"<{len(raw) // 4}f", raw))


def cut_clip(doc: dict, binary: bytearray, name: str, t0: float, t1: float, seconds: float) -> None:
    """Keep `t0..t1` of animation `name`, retimed to `seconds`: keys outside
    the window dropped, the window's ends sampled in (linear for positions and
    scales, nearest for rotations' ends, which the window is cut to anyway)."""
    clip = next((a for a in doc.get("animations", []) if a.get("name") == name), None)
    if clip is None:
        raise SystemExit(f"no clip {name!r}")
    scale = seconds / max(1e-6, t1 - t0)
    done: dict[int, int] = {}
    for sampler in clip["samplers"]:
        key = sampler["input"]
        times = floats(doc, binary, key)
        n = len(times)
        out_acc = doc["accessors"][sampler["output"]]
        width = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[out_acc["type"]]
        values = floats(doc, binary, sampler["output"])
        rows = [values[i * width:(i + 1) * width] for i in range(n)]

        def at(t: float) -> list[float]:
            if t <= times[0]:
                return rows[0]
            for i in range(1, n):
                if t <= times[i]:
                    a, b = times[i - 1], times[i]
                    k = (t - a) / max(1e-9, b - a)
                    return [rows[i - 1][j] + (rows[i][j] - rows[i - 1][j]) * k for j in range(width)]
            return rows[-1]

        kt = [t0] + [t for t in times if t0 < t < t1] + [t1]
        kv = [at(t) for t in kt]
        if width == 4:   # renormalise interpolated quaternions
            kv = [[c / (sum(x * x for x in q) ** 0.5 or 1) for c in q] for q in kv]
        new_t = [(t - t0) * scale for t in kt]
        t_src = dict(doc["accessors"][key])
        t_src.update(count=len(new_t), min=[min(new_t)], max=[max(new_t)])
        sampler["input"] = append_accessor(doc, binary, t_src, struct.pack(f"<{len(new_t)}f", *new_t), None)
        v_src = dict(out_acc)
        v_src["count"] = len(kv)
        v_src.pop("min", None)
        v_src.pop("max", None)
        flat = [c for row in kv for c in row]
        sampler["output"] = append_accessor(doc, binary, v_src, struct.pack(f"<{len(flat)}f", *flat), None)
        done[key] = sampler["input"]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("base", type=Path)
    ap.add_argument("donor", type=Path)
    ap.add_argument("out", type=Path)
    ap.add_argument("--keep", default="view", help="comma-separated weaponStats keys kept from the base")
    ap.add_argument("--clip", action="append", default=[], help="NAME:FROM-TO:SECONDS")
    args = ap.parse_args()

    base, base_bin = read_glb(args.base)
    donor, _ = read_glb(args.donor)
    bw, dw = weapon_node(base), weapon_node(donor)
    if bw is None or dw is None or "fireArms" not in (dw.get("extras") or {}):
        raise SystemExit("no HandFireArms node with fireArms in the donor, or none in the base")
    bw["extras"]["fireArms"] = dw["extras"]["fireArms"]
    be, de = extras_of(base), extras_of(donor)
    if "weaponStats" in de:
        keep = {k for k in args.keep.split(",") if k}
        stats = dict(de["weaponStats"])
        for k in keep:
            if k in (be.get("weaponStats") or {}):
                stats[k] = be["weaponStats"][k]
            else:
                stats.pop(k, None)
        be["weaponStats"] = stats
    for spec in args.clip:
        name, window, seconds = spec.split(":")
        t0, t1 = (float(v) for v in window.split("-"))
        cut_clip(base, base_bin, name, t0, t1, float(seconds))
    write_glb(args.out, base, base_bin)
    print(f"{args.out}: {dw.get('name')}'s fireArms on {bw.get('name')}"
          f"{', clips cut: ' + ', '.join(args.clip) if args.clip else ''}")


if __name__ == "__main__":
    main()
