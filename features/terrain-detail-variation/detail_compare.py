"""Top-down 192 m of flat ground: the detail grain as the terrain shader lays it
(the plain grid) and with DETAIL_BREAK (level-shading.js), same math."""
import sys
import numpy as np
from PIL import Image, ImageDraw
src, out = sys.argv[1], sys.argv[2]; SCALE = float(sys.argv[3]) if len(sys.argv) > 3 else 30
tex = np.asarray(Image.open(src).convert('RGB').resize((256, 256), Image.LANCZOS), np.float32) / 255
TILE_M, PX_M, SIZE_M = 8.0, 3.0, 192
n = int(SIZE_M * PX_M)
x = (np.arange(n) + 0.5) / PX_M
X, Z = np.meshgrid(x, x)
U, V = X / TILE_M, Z / TILE_M
def sample(u, v):
    i = (np.floor((u % 1) * 256).astype(int)) % 256
    j = (np.floor((v % 1) * 256).astype(int)) % 256
    return tex[j, i]
def h(px, pz):
    return np.modf(np.sin(px * 127.1 + pz * 311.7) * 43758.5453)[0] % 1.0
def noise(px, pz):
    ix, iz = np.floor(px), np.floor(pz); fx, fz = px - ix, pz - iz
    ux, uz = fx * fx * (3 - 2 * fx), fz * fz * (3 - 2 * fz)
    a = h(ix, iz) * (1 - ux) + h(ix + 1, iz) * ux
    b = h(ix, iz + 1) * (1 - ux) + h(ix + 1, iz + 1) * ux
    return a * (1 - uz) + b * uz
base = np.array([0.36, 0.45, 0.20])
grid = sample(U, V)
k = noise(X / SCALE, Z / SCALE) * 8
ia = np.floor(k)
oa = np.sin(np.stack([3 * ia, 7 * ia], -1)); ob = np.sin(np.stack([3 * (ia + 1), 7 * (ia + 1)], -1))
ga = sample(U + oa[..., 0], V + oa[..., 1]); gb = sample(U + ob[..., 0], V + ob[..., 1])
t = np.clip(((k % 1) - 0.1 * (ga - gb).sum(-1) - 0.2) / 0.6, 0, 1); w = (t * t * (3 - 2 * t))[..., None]
brk = ga * (1 - w) + gb * w
def ground(g): return np.clip(base + (g - 0.5) * 1.6, 0, 1)
a = Image.fromarray((ground(grid) * 255).astype(np.uint8)); b = Image.fromarray((ground(brk) * 255).astype(np.uint8))
canvas = Image.new('RGB', (n * 2 + 12, n + 28), (20, 20, 20)); canvas.paste(a, (0, 28)); canvas.paste(b, (n + 12, 28))
d = ImageDraw.Draw(canvas); d.text((6, 8), 'before: one tile in a grid', fill=(230, 230, 230)); d.text((n + 18, 8), 'after: offsets picked by a world noise', fill=(230, 230, 230))
canvas.save(out)
