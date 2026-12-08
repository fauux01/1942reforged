#!/usr/bin/env python3
"""Share a first-person rig's wrist roll with the forearm, so the sleeve turns
with the hand.

    python3 rig_wrist_roll.py RIG.fp.glb OUT.fp.glb --share 0.6

BF1942's first-person arms are three meshes: the sleeves skinned to the
forearms, and each hand its own mesh skinned to the hand and finger bones
only. The skeleton has no twist bones. So a clip that rolls a hand far about
the forearm's axis turns the hand inside a sleeve that stays put, and the
wrist reads wrung. BF1942's own clips keep that roll small. Battlefield
Vietnam's M91 clips, whose left hand works the bolt, roll the left hand up
to about 150 degrees against its bind pose (BF1942's No4: never past -32),
which is what the owner saw on the Soviet Mosin's reload (2026-11-16).

Per frame, per side: the hand's roll about the forearm-to-hand axis, against
the bind pose and beyond the clip set's idle roll (the `idle` clip's mean), is
measured; `share` of it is moved onto the forearm (its local rotation times a
roll about that axis) and taken back off the hand (the inverse roll, in the
forearm's frame, before the hand's own rotation). The roll's axis passes
through the hand's origin, so the hand ends exactly where the clip put it
(the gun's grip, the bolt, the fingers): only the forearm and the sleeve on
it turn. Needs each clip to key a side's hand and forearm rotations on the
same frames, as `extract_viewmodel.py` bakes them.

Standard library and numpy.
"""

from __future__ import annotations

import argparse
import math
import struct
from pathlib import Path

import numpy as np

from graft_ads_glb import accessor_bytes, append_accessor, read_glb, write_glb


def qmul(a, b):
    x1, y1, z1, w1 = a
    x2, y2, z2, w2 = b
    return np.array([w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2, w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2,
                     w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2, w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2])


def qinv(q):
    return np.array([-q[0], -q[1], -q[2], q[3]])


def axis_angle(axis, angle):
    s = math.sin(angle / 2)
    return np.array([axis[0] * s, axis[1] * s, axis[2] * s, math.cos(angle / 2)])


def mat_to_quat(m):
    tr = m.trace()
    if tr > 0:
        s = math.sqrt(tr + 1) * 2
        return np.array([(m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s, 0.25 * s])
    i = int(np.argmax([m[0, 0], m[1, 1], m[2, 2]]))
    if i == 0:
        s = math.sqrt(1 + m[0, 0] - m[1, 1] - m[2, 2]) * 2
        return np.array([0.25 * s, (m[0, 1] + m[1, 0]) / s, (m[0, 2] + m[2, 0]) / s, (m[2, 1] - m[1, 2]) / s])
    if i == 1:
        s = math.sqrt(1 + m[1, 1] - m[0, 0] - m[2, 2]) * 2
        return np.array([(m[0, 1] + m[1, 0]) / s, 0.25 * s, (m[1, 2] + m[2, 1]) / s, (m[0, 2] - m[2, 0]) / s])
    s = math.sqrt(1 + m[2, 2] - m[0, 0] - m[1, 1]) * 2
    return np.array([(m[0, 2] + m[2, 0]) / s, (m[1, 2] + m[2, 1]) / s, 0.25 * s, (m[1, 0] - m[0, 1]) / s])


def twist(q, axis):
    """The roll (radians) of `q` about the unit `axis`, in (-pi, pi]."""
    angle = 2 * math.atan2(float(np.dot(q[:3], axis)), float(q[3]))
    return (angle + math.pi) % (2 * math.pi) - math.pi


def floats(doc, binary, index):
    acc = doc["accessors"][index]
    n = {"SCALAR": 1, "VEC3": 3, "VEC4": 4, "MAT4": 16}[acc["type"]]
    return np.frombuffer(accessor_bytes(doc, binary, index), dtype="<f4").reshape(-1, n).astype(np.float64)


def bind_world(doc, binary, node):
    for skin in doc["skins"]:
        if node in skin["joints"]:
            ibm = floats(doc, binary, skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
            return np.linalg.inv(ibm[skin["joints"].index(node)])
    raise SystemExit(f"node {node} is in no skin")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("rig", type=Path)
    ap.add_argument("out", type=Path)
    ap.add_argument("--share", type=float, default=0.6, help="share of the extra roll the forearm takes (0..1)")
    ap.add_argument("--sides", default="LR")
    args = ap.parse_args()

    doc, binary = read_glb(args.rig)
    names = [n.get("name") for n in doc["nodes"]]
    for side in args.sides:
        hand = names.index(f"Bip01 {side} Hand")
        fore = names.index(f"Bip01 {side} Forearm")
        rel = np.linalg.inv(bind_world(doc, binary, fore)) @ bind_world(doc, binary, hand)
        rot = rel[:3, :3] / np.linalg.norm(rel[:3, :3], axis=0)
        q_bind = mat_to_quat(rot)
        axis = np.array(doc["nodes"][hand]["translation"], dtype=np.float64)
        axis /= np.linalg.norm(axis)

        def roll_of(q):
            return twist(qmul(q, qinv(q_bind)), axis)

        channels = {}
        for clip in doc["animations"]:
            found = {}
            for ch in clip["channels"]:
                if ch["target"]["path"] == "rotation" and ch["target"]["node"] in (hand, fore):
                    found[ch["target"]["node"]] = clip["samplers"][ch["sampler"]]
            if hand in found and fore in found:
                channels[clip["name"]] = (found[hand], found[fore])
        idle = channels.get("idle")
        base = float(np.mean([roll_of(q) for q in floats(doc, binary, idle[0]["output"])])) if idle else 0.0
        peak = 0.0
        for name, (s_hand, s_fore) in channels.items():
            qh = floats(doc, binary, s_hand["output"])
            qf = floats(doc, binary, s_fore["output"])
            if len(qh) != len(qf):
                print(f"  {side} {name}: hand and forearm keys differ ({len(qh)} / {len(qf)}), left as is")
                continue
            new_h, new_f = qh.copy(), qf.copy()
            for i in range(len(qh)):
                extra = roll_of(qh[i]) - base
                extra = (extra + math.pi) % (2 * math.pi) - math.pi
                peak = max(peak, abs(extra))
                move = axis_angle(axis, extra * args.share)
                new_f[i] = qmul(qf[i], move)
                new_h[i] = qmul(qinv(move), qh[i])
            for sampler, data in ((s_hand, new_h), (s_fore, new_f)):
                src = doc["accessors"][sampler["output"]]
                sampler["output"] = append_accessor(doc, binary, src, data.astype("<f4").tobytes(), None)
        print(f"  {side}: idle roll {math.degrees(base):.0f} deg, largest extra {math.degrees(peak):.0f} deg,"
              f" {args.share:.0%} of it to the forearm, {len(channels)} clips")
    write_glb(args.out, doc, binary)
    print(f"{args.out}")


if __name__ == "__main__":
    main()
