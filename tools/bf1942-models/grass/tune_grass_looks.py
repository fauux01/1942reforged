"""Grass looks that sit on each level's ground the way Bocage's does.

The owner, 2026-12-05: "go through the maps using the grasstuner and try to
get the grass more closely resembling the ground texture so the grass looks
less out of place, more inegrated".

The grass's colour (grass.js, the cell's `tint`) is

    pre  = mix(colour, ground * gain, ground_blend)
    tint = mix(pre, lum(pre) * straw, clamp(painted_dry + dry, 0, 1) * 0.9)

with `ground` the baked terrain colour under the tuft (linear). Bocage is the
level the owner tuned and published; its grass, measured over where it
grows, comes out `L` times as bright as its ground. For every other level
this measures the ground under its grass the same way and sets the grass's
own `colour` to that ground's hue (a little greener on a green level, as
measured, none on a dry one), scaled so the mean tint is `L` times the
ground's brightness, the climate's dryness kept, the ground blend and
brightness Bocage's, a little blur. Snow levels keep their dead-grass look
(their grass grows on the bare patches; the ground measured is mostly snow).
A first try matched Bocage's ratio channel by channel: its ground is so dark
and so short of blue that it turned other levels' grass blue.

    python3 grass/tune_grass_looks.py            # print the table
    python3 grass/tune_grass_looks.py --write    # and write grass.js
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import make_grass_maps as mg  # noqa: E402
import make_paint_refs as pr  # noqa: E402

GRASS_JS = Path(__file__).resolve().parents[1] / "viewer-4x" / "grass.js"
REFERENCE = "bocage"
KEEP = {"bocage", "iwo_jima"}          # the owner's own tuning, published
BLEND = 0.8                           # how much of the ground's colour (Bocage's)
GAIN = 1.15                           # its brightness (Bocage's)
SKIP_CLIMATES = {"winter"}
CAP = 0.9                             # the brightest a colour channel goes
GREENER = {"green": (0.95, 1.08, 0.85), "tropical": (0.95, 1.08, 0.85), "urban": (0.98, 1.04, 0.92),
           "dry": (1.0, 1.03, 0.95), "desert": (1.0, 1.0, 1.0)}
BLUR = 1.0                            # a mip softer than the bake (grass.js `blur`)
STRAW = np.array([1.55, 1.25, 0.55])
LUM = np.array([0.3, 0.59, 0.11])
GRID = 4                              # sample every 4 m


def linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def entry(key: str, text: str) -> tuple[re.Match, dict]:
    m = re.search(r"\n  " + re.escape(key) + r": \{[^\n]*\n(    [^\n]*\n)+  \},", text)
    body = m.group(0)
    look = {}
    for k, v in re.findall(r"(\w+): (\[[^\]]*\]|-?[\d.]+)", body):
        look[k] = json.loads(v)
    return m, look


def ground_under_grass(name: str):
    d = pr.level_dir(name)
    scene = json.loads((d / "scene.json").read_text())
    world = float(scene["worldSize"])
    size = int(round(world))
    col = mg.colour_tiles(d, world, size)[::GRID, ::GRID]
    g = np.asarray(Image.open(d / "terrain" / "grass.png").convert("RGB"), np.float32) / 255
    g = g[::GRID, ::GRID]
    w = g[..., 0] * (col.max(axis=-1) > 0)
    keep = w > 0.05
    return linear(col[keep]), w[keep], g[..., 2][keep]


def mean_tint(colour, gain, blend, dry, ground, w, painted):
    pre = (1 - blend) * np.asarray(colour)[None, :] + blend * gain * ground
    d = np.clip(painted + dry, 0, 1)[:, None] * 0.9
    tint = pre * (1 - d) + (pre @ LUM)[:, None] * STRAW[None, :] * d
    return (tint * w[:, None]).sum(0) / w.sum()


def solve(ground, w, painted, dry, gmean, lum_target, nudge):
    """`colour` = the ground's hue (nudged) times k, k so the mean tint's
    brightness is `lum_target`: the tint is linear in k."""
    hue = gmean * np.asarray(nudge)
    t0 = mean_tint(np.zeros(3), GAIN, BLEND, dry, ground, w, painted) @ LUM
    t1 = mean_tint(hue, GAIN, BLEND, dry, ground, w, painted) @ LUM
    k = (lum_target - t0) / max(t1 - t0, 1e-6)
    c = hue * max(k, 0.0)
    # Too bright to reach on sand: scaled down as a whole, its hue kept.
    top = c.max()
    if top > CAP:
        c = c * (CAP / top)
    return np.clip(c, 0.005, CAP)


def main(write: bool) -> int:
    text = GRASS_JS.read_text()
    _, ref = entry(REFERENCE, text)
    ground, w, painted = ground_under_grass(REFERENCE)
    gmean = (ground * w[:, None]).sum(0) / w.sum()
    tint = mean_tint(ref["colour"], ref["gain"], ref["ground"], ref.get("dry", 0.0), ground, w, painted)
    L = float((tint @ LUM) / (gmean @ LUM))
    print(f"{REFERENCE}: ground {np.round(gmean, 3)} grass {np.round(tint, 3)}  L {L:.2f}")
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from paint_levels import CLIMATE_OF
    for name in pr.levels():
        key = name.split("/")[-1]
        climate = CLIMATE_OF.get(key, "green")
        if key in KEEP or climate in SKIP_CLIMATES or f"\n  {key}: {{" not in text:
            continue
        m, look = entry(key, text)
        ground, w, painted = ground_under_grass(name)
        if w.sum() < 1:
            continue
        gmean = (ground * w[:, None]).sum(0) / w.sum()
        dry = look.get("dry", 0.0)
        before = mean_tint(look["colour"], look["gain"], look["ground"], dry, ground, w, painted)
        target = gmean * np.asarray(GREENER[climate]) * L
        colour = solve(ground, w, painted, dry, gmean, L * float(gmean @ LUM), GREENER[climate])
        after = mean_tint(colour, GAIN, BLEND, dry, ground, w, painted)
        # How far the grass's hue and brightness are from the ground's (0 the same).
        hue = lambda t: float(np.abs(t / t.sum() - target / target.sum()).sum())
        bright = lambda t: float(t @ LUM / (target @ LUM))
        print(f"{key:28s} {climate:8s} ground {np.round(gmean, 3)}  hue off {hue(before):.2f} -> {hue(after):.2f}"
              f"  brightness {bright(before):.2f} -> {bright(after):.2f}  colour {np.round(colour, 3)}")
        if write:
            body = m.group(0)
            new = re.sub(r"colour: \[[^\]]*\]", "colour: [" + ", ".join(f"{c:.3f}" for c in colour) + "]", body, count=1)
            new = re.sub(r"ground: [\d.]+", f"ground: {BLEND}", new, count=1)
            new = re.sub(r"gain: [\d.]+", f"gain: {GAIN}", new, count=1)
            if "blur:" not in new:
                new = re.sub(r"(gain: [\d.]+,)", rf"\1 blur: {BLUR},", new, count=1)
            text = text.replace(body, new)
    if write:
        GRASS_JS.write_text(text)
        print("grass.js written")
    return 0


if __name__ == "__main__":
    raise SystemExit(main("--write" in sys.argv))
