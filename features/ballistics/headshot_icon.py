"""The headshot icon: a skull with a red crosshair and a gold impact, in the
style of BF1942's HUD glyphs (heavy black outline, painted fills). Transparent."""
import math, sys
from PIL import Image, ImageDraw, ImageFilter, ImageChops

S = 1024                     # drawn at this size, then scaled down
OUT = sys.argv[1]

def layer():
    return Image.new('L', (S, S), 0)

def skull_mask():
    m = layer(); d = ImageDraw.Draw(m)
    # Cranium: a wide dome.
    d.ellipse([170, 110, 854, 700], fill=255)
    # Cheeks narrowing to the jaw.
    d.polygon([(230, 520), (794, 520), (720, 770), (304, 770)], fill=255)
    # Jaw block with rounded corners.
    d.rounded_rectangle([300, 690, 724, 900], radius=70, fill=255)
    return m

def holes_mask():
    m = layer(); d = ImageDraw.Draw(m)
    # Eye sockets: tilted ovals.
    for cx, tilt in ((372, -1), (652, 1)):
        e = Image.new('L', (S, S), 0); ed = ImageDraw.Draw(e)
        ed.ellipse([cx - 112, 400, cx + 112, 590], fill=255)
        e = e.rotate(14 * tilt, center=(cx, 495), resample=Image.BICUBIC)
        m = ImageChops.lighter(m, e)
    d = ImageDraw.Draw(m)
    # Nose: an inverted heart-ish triangle.
    d.polygon([(512, 600), (462, 700), (512, 680), (562, 700)], fill=255)
    # Teeth gaps: dark slots in the jaw, and the mouth line.
    d.rectangle([336, 760, 688, 776], fill=255)          # the mouth line
    for x in (392, 452, 512, 572, 632):                   # the gaps between teeth
        d.polygon([(x - 7, 770), (x + 7, 770), (x + 4, 868), (x - 4, 868)], fill=255)
    return m

def dilate(m, r):
    return m.filter(ImageFilter.MaxFilter(r * 2 + 1)) if r > 0 else m

def vertical_gradient(top, bottom):
    g = Image.new('RGB', (1, S))
    for y in range(S):
        t = y / (S - 1)
        g.putpixel((0, y), tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)))
    return g.resize((S, S))

def radial_highlight(cx, cy, r, color, strength):
    m = layer(); d = ImageDraw.Draw(m)
    for i in range(40, 0, -1):
        rr = r * i / 40
        d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=int(255 * strength * (1 - i / 40) ** 0.7))
    return m

img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
black = Image.new('RGBA', (S, S), (8, 8, 8, 255))

# --- the skull --------------------------------------------------------------
skull = skull_mask()
holes = holes_mask()
outline = dilate(skull, 9).filter(ImageFilter.MaxFilter(23))           # thick black rim
img.paste(black, (0, 0), outline)
bone = vertical_gradient((242, 238, 226), (168, 160, 148))
img.paste(bone, (0, 0), skull)
# Shading on the right and under the cranium, a highlight on the dome.
shade = layer(); sd = ImageDraw.Draw(shade)
sd.ellipse([520, 140, 980, 760], fill=120)
shade = ImageChops.multiply(shade.filter(ImageFilter.GaussianBlur(60)), skull)
img.paste(Image.new('RGBA', (S, S), (60, 52, 46, 255)), (0, 0), shade)
hl = ImageChops.multiply(radial_highlight(380, 260, 230, None, 0.85), skull)
img.paste(Image.new('RGBA', (S, S), (255, 255, 250, 255)), (0, 0), hl)
# Painted grain: blotches and a fine noise, as the game's hand-painted icons.
import random
random.seed(42)
grime = layer(); gd = ImageDraw.Draw(grime)
for _ in range(90):
    x, y, r = random.randint(180, 840), random.randint(120, 900), random.randint(14, 60)
    gd.ellipse([x - r, y - r, x + r, y + r], fill=random.randint(20, 70))
grime = ImageChops.multiply(grime.filter(ImageFilter.GaussianBlur(14)), skull)
img.paste(Image.new('RGBA', (S, S), (96, 82, 64, 255)), (0, 0), grime)
noise = Image.effect_noise((S, S), 40).filter(ImageFilter.GaussianBlur(1.2))
noise = ImageChops.multiply(noise.point(lambda v: max(0, v - 150)), skull)
img.paste(Image.new('RGBA', (S, S), (70, 62, 52, 255)), (0, 0), noise)
# The holes: near-black with a red ember at the back of each eye.
holes = ImageChops.multiply(holes, skull)
img.paste(Image.new('RGBA', (S, S), (16, 10, 10, 255)), (0, 0), holes)
for cx in (372, 652):
    ember = ImageChops.multiply(radial_highlight(cx, 505, 70, None, 0.6), holes)
    img.paste(Image.new('RGBA', (S, S), (140, 24, 18, 255)), (0, 0), ember)

# --- the crosshair ----------------------------------------------------------
cx, cy, R = 512, 285, 150
ring = layer(); rd = ImageDraw.Draw(ring)
rd.ellipse([cx - R, cy - R, cx + R, cy + R], outline=255, width=40)
for ang in (0, 90, 180, 270):
    a = math.radians(ang)
    x0, y0 = cx + math.cos(a) * (R - 55), cy + math.sin(a) * (R - 55)
    x1, y1 = cx + math.cos(a) * (R + 80), cy + math.sin(a) * (R + 80)
    rd.line([(x0, y0), (x1, y1)], fill=255, width=40)
img.paste(black, (0, 0), dilate(ring, 6).filter(ImageFilter.MaxFilter(17)))
red = vertical_gradient((240, 60, 44), (150, 14, 10))
img.paste(red, (0, 0), ring)
# A glint along the ring's upper left, as the X icon's red has.
glint = ImageChops.multiply(ring, radial_highlight(cx - 90, cy - 100, 150, None, 0.75))
img.paste(Image.new('RGBA', (S, S), (255, 170, 150, 255)), (0, 0), glint)

# --- the impact: a gold star where the round went in ---------------------------
star = layer(); st = ImageDraw.Draw(star)
pts = []
for i in range(16):
    a = math.radians(i * 22.5 - 90)
    r = 78 if i % 2 == 0 else 30
    pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
st.polygon(pts, fill=255)
img.paste(black, (0, 0), star.filter(ImageFilter.MaxFilter(25)))
gold = vertical_gradient((255, 236, 120), (232, 140, 20))
img.paste(gold, (0, 0), star)
core = ImageChops.multiply(radial_highlight(cx, cy, 44, None, 1.0), star)
img.paste(Image.new('RGBA', (S, S), (255, 252, 230, 255)), (0, 0), core)
hole = layer(); ImageDraw.Draw(hole).ellipse([cx - 20, cy - 20, cx + 20, cy + 20], fill=255)
img.paste(Image.new('RGBA', (S, S), (20, 8, 6, 255)), (0, 0), hole)

# --- out ------------------------------------------------------------------------
bbox = img.getbbox()
pad = 24
side = max(bbox[2] - bbox[0], bbox[3] - bbox[1]) + 2 * pad
sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
sq.paste(img.crop(bbox), ((side - (bbox[2] - bbox[0])) // 2, (side - (bbox[3] - bbox[1])) // 2))
for size in (256, 64):
    sq.resize((size, size), Image.LANCZOS).save(f'{OUT}/icon_headshot_{size}.png', optimize=True)
# A look at it at the sizes the HUD draws, on the game's dark panel grey.
sheet = Image.new('RGBA', (256 + 64 + 32 + 16 + 5 * 12, 256), (58, 58, 58, 255))
x = 8
for size in (256, 64, 32, 16):
    im = sq.resize((size, size), Image.LANCZOS)
    sheet.alpha_composite(im, (x, (256 - size) // 2)); x += size + 12
sheet.save(f'{OUT}/preview.png')
