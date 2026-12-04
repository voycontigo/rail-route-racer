#!/usr/bin/env python3
"""Generates the GBA graphics (cells at every board size, piece icons, train sprites,
title, font) as C arrays. Art is drawn 8x supersampled with PIL and scaled down."""
import math
import sys
from PIL import Image, ImageDraw, ImageFont

OUT = sys.argv[1] if len(sys.argv) > 1 else "build"
SS = 8  # supersampling

# Cell sizes used for each board size (board fits in 160x160) + panel icon size
CELL_SIZES = {3: 32, 4: 32, 5: 32, 6: 26, 7: 22, 8: 20, 9: 17, 10: 16}
ICON = 26
SIZES = sorted(set(CELL_SIZES.values()) | {ICON})

GRASS_A = (124, 192, 124)
GRASS_B = (116, 184, 116)
TRACK_BG = (232, 220, 192)
SLEEPER = (109, 76, 65)
RAIL = (62, 39, 35)
EARTH = (139, 90, 43)
STONE = (198, 138, 85)
ROCK_BG = (140, 148, 156)
KEY = (255, 0, 255)  # transparent in overlays

def bgr555(rgb):
    r, g, b = rgb[:3]
    return (r >> 3) | ((g >> 3) << 5) | ((b >> 3) << 10)

def canvas(bg):
    im = Image.new("RGB", (100 * SS, 100 * SS), bg)
    return im, ImageDraw.Draw(im)

S = lambda v: int(round(v * SS))

def grass_tufts(d, seed):
    import random
    rnd = random.Random(seed)
    for _ in range(5):
        x, y = rnd.uniform(12, 88), rnd.uniform(12, 88)
        col = (98, 168, 98)
        d.line([S(x), S(y), S(x - 3), S(y - 6)], fill=col, width=S(2))
        d.line([S(x), S(y), S(x + 3), S(y - 6)], fill=col, width=S(2))

def rails_straight(d, vertical):
    for i in range(6):
        p = 8 + i * 17
        box = [S(26), S(p - 3.5), S(74), S(p + 3.5)] if vertical else [S(p - 3.5), S(26), S(p + 3.5), S(74)]
        d.rectangle(box, fill=SLEEPER)
    for o in (36, 64):
        box = [S(o - 3), 0, S(o + 3), S(100)] if vertical else [0, S(o - 3), S(100), S(o + 3)]
        d.rectangle(box, fill=RAIL)

def rails_curve(d, corner):
    cx, cy = corner  # corner point in 0..100 coords
    # sleepers: radial bars
    for i in range(5):
        a0 = math.radians(9 + i * 18)
        for sx, sy in [(1, 1)]:
            pass
        ang = a0
        # direction from corner into the cell
        dx = -1 if cx > 50 else 1
        dy = -1 if cy > 50 else 1
        ux, uy = math.cos(ang) * dx, math.sin(ang) * dy
        vx, vy = -uy, ux
        r0, r1 = 26, 74
        w = 3.5
        pts = [(cx + ux * r0 + vx * w, cy + uy * r0 + vy * w), (cx + ux * r1 + vx * w, cy + uy * r1 + vy * w),
               (cx + ux * r1 - vx * w, cy + uy * r1 - vy * w), (cx + ux * r0 - vx * w, cy + uy * r0 - vy * w)]
        d.polygon([(S(x), S(y)) for x, y in pts], fill=SLEEPER)
    for r in (36, 64):
        d.ellipse([S(cx - r - 3), S(cy - r - 3), S(cx + r + 3), S(cy + r + 3)], outline=RAIL, width=S(6))

def track(kind):
    im, d = canvas(TRACK_BG)
    if kind == "straight_v": rails_straight(d, True)
    elif kind == "straight_h": rails_straight(d, False)
    else:
        corner = {"curve_br": (100, 100), "curve_bl": (0, 100), "curve_tr": (100, 0), "curve_tl": (0, 0)}[kind]
        rails_curve(d, corner)
    return im

def tunnel(vertical):
    im, d = canvas(EARTH)
    for x, y, r in [(12, 14, 3), (86, 18, 3), (16, 86, 2.5), (84, 84, 3), (50, 10, 2), (50, 90, 2)]:
        d.ellipse([S(x - r), S(y - r), S(x + r), S(y + r)], fill=(115, 72, 35))
    # rails through the middle
    for i in range(6):
        p = 8 + i * 17
        d.rectangle([S(p - 3.5), S(38), S(p + 3.5), S(62)], fill=(92, 58, 30))
    for o in (42, 58):
        d.rectangle([0, S(o - 2.5), S(100), S(o + 2.5)], fill=RAIL)
    R = 27
    for side in (0, 100):
        d.ellipse([S(side - R), S(50 - R), S(side + R), S(50 + R)], fill=(10, 10, 10), outline=STONE, width=S(6))
    if vertical:
        im = im.rotate(90)
    return im

def rock():
    im, d = canvas(ROCK_BG)
    d.rectangle([0, 0, S(100), S(100)], fill=(132, 140, 148))
    poly = [(22, 70), (18, 46), (34, 24), (60, 18), (80, 34), (84, 62), (66, 80), (38, 82)]
    d.polygon([(S(x + 2), S(y + 4)) for x, y in poly], fill=(96, 104, 112))
    d.polygon([(S(x), S(y)) for x, y in poly], fill=(160, 174, 184), outline=(110, 120, 130), width=S(3))
    d.polygon([(S(x), S(y)) for x, y in [(34, 26), (58, 20), (52, 34), (38, 40)]], fill=(196, 206, 214))
    d.line([S(50), S(46), S(62), S(66)], fill=(110, 120, 130), width=S(3))
    d.line([S(50), S(46), S(38), S(58)], fill=(110, 120, 130), width=S(3))
    return im

def station(start):
    im, d = canvas(GRASS_A if start else GRASS_B)
    roof = (27, 94, 32) if start else (183, 28, 28)
    wall = (165, 214, 167) if start else (248, 187, 208)
    door = (46, 125, 50) if start else (198, 40, 40)
    d.rectangle([S(16), S(46), S(84), S(90)], fill=wall, outline=roof, width=S(3))
    d.polygon([(S(8), S(48)), (S(50), S(12)), (S(92), S(48))], fill=roof)
    d.rectangle([S(66), S(16), S(76), S(34)], fill=roof)
    d.rectangle([S(43), S(62), S(57), S(90)], fill=door)
    for wx in (24, 64):
        d.rectangle([S(wx), S(54), S(wx + 12), S(66)], fill=(255, 241, 118), outline=roof, width=S(2))
    d.rectangle([S(30), S(48), S(70), S(56)], fill=(255, 255, 255), outline=roof, width=S(1.5))
    return im

def coal_overlay():
    im = Image.new("RGB", (100 * SS, 100 * SS), KEY)
    d = ImageDraw.Draw(im)
    # a pile of coal in the middle of the cell, big enough to read at 16 px
    for x, y, r in [(36, 62, 17), (64, 62, 17), (50, 40, 17), (50, 70, 15)]:
        d.ellipse([S(x - r), S(y - r), S(x + r), S(y + r)], fill=(40, 40, 44), outline=(8, 8, 10), width=S(4))
    for x, y in [(44, 34), (30, 56), (58, 56)]:
        d.ellipse([S(x - 5), S(y - 4), S(x + 5), S(y + 3)], fill=(120, 120, 130))
    return im

def grass(alt, seed):
    im, d = canvas(GRASS_B if alt else GRASS_A)
    grass_tufts(d, seed)
    return im

def down(im, size, key=False):
    if key:
        # keep the key colour crisp: nearest for mask, lanczos for colour
        mask = im.convert("RGB").point(lambda v: v).resize((size, size), Image.NEAREST)
        col = im.resize((size, size), Image.LANCZOS)
        px = []
        for y in range(size):
            for x in range(size):
                m = mask.getpixel((x, y))
                px.append(0x8000 if m == KEY else bgr555(col.getpixel((x, y))))
        return px
    sm = im.resize((size, size), Image.LANCZOS)
    return [bgr555(sm.getpixel((x, y))) for y in range(size) for x in range(size)]

CELLS = [
    ("grass_a", lambda: grass(False, 1)), ("grass_b", lambda: grass(True, 2)),
    ("straight_v", lambda: track("straight_v")), ("straight_h", lambda: track("straight_h")),
    ("curve_br", lambda: track("curve_br")), ("curve_bl", lambda: track("curve_bl")),
    ("curve_tr", lambda: track("curve_tr")), ("curve_tl", lambda: track("curve_tl")),
    ("tunnel_h", lambda: tunnel(False)), ("tunnel_v", lambda: tunnel(True)),
    ("rock", rock), ("station_start", lambda: station(True)), ("station_end", lambda: station(False)),
]

# ── Sprites (16x16, 4bpp, shared palette) ──
SPR_PAL = [(255, 0, 255), (20, 20, 20), (211, 47, 47), (150, 25, 25), (38, 50, 56), (255, 193, 7),
           (30, 136, 229), (21, 90, 160), (67, 160, 71), (36, 110, 40), (33, 33, 33), (245, 245, 245),
           (187, 222, 251), (255, 245, 157), (200, 200, 200), (90, 90, 90)]

def sprite_from(draw_fn):
    im = Image.new("RGB", (16 * SS, 16 * SS), SPR_PAL[0])
    d = ImageDraw.Draw(im)
    draw_fn(d, lambda v: int(round(v * SS)))
    sm = im.resize((16, 16), Image.NEAREST if False else Image.BOX)
    idx = []
    for y in range(16):
        for x in range(16):
            c = sm.getpixel((x, y))
            # nearest palette colour; mostly-key pixels stay transparent
            best = min(range(16), key=lambda i: sum((a - b) ** 2 for a, b in zip(c, SPR_PAL[i])))
            idx.append(best)
    return idx

def loco(d, s):  # pointing right (+x), top-down
    d.rectangle([s(1), s(4), s(14), s(12)], fill=SPR_PAL[4])          # chassis
    d.rectangle([s(5), s(5), s(15), s(11)], fill=SPR_PAL[2])          # boiler
    d.rectangle([s(1), s(3.5), s(6), s(12.5)], fill=SPR_PAL[3])       # cab
    d.rectangle([s(1.5), s(4.5), s(5.5), s(11.5)], fill=SPR_PAL[1])   # cab roof
    d.ellipse([s(10.5), s(6.5), s(13.5), s(9.5)], fill=SPR_PAL[1])    # chimney
    d.ellipse([s(7), s(7), s(9), s(9)], fill=SPR_PAL[5])              # dome
    d.rectangle([s(14.5), s(7), s(16), s(9)], fill=SPR_PAL[13])       # lamp

def wagon(body, dark):
    def f(d, s):
        d.rectangle([s(2), s(4), s(14), s(12)], fill=SPR_PAL[dark])
        d.rectangle([s(3), s(5), s(13), s(11)], fill=SPR_PAL[body])
        d.rectangle([s(4.5), s(6.5), s(11.5), s(9.5)], fill=SPR_PAL[10])
    return f

def puff(d, s):
    d.ellipse([s(3), s(3), s(13), s(13)], fill=SPR_PAL[11])
    d.ellipse([s(5), s(5), s(9), s(9)], fill=SPR_PAL[14])

SPRITES = [("loco", loco), ("wagon_blue", wagon(6, 7)), ("wagon_green", wagon(8, 9)), ("puff", puff)]

# ── Title ──
def title_image():
    W, H = 200, 44
    im = Image.new("RGB", (W * 4, H * 4), KEY)
    d = ImageDraw.Draw(im)
    f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 37 * 4)
    text = "TRENES"
    bbox = d.textbbox((0, 0), text, font=f)
    tx = (W * 4 - (bbox[2] - bbox[0])) // 2 - bbox[0]
    ty = (H * 4 - (bbox[3] - bbox[1])) // 2 - bbox[1]
    d.text((tx + 10, ty + 12), text, font=f, fill=(30, 60, 90))
    d.text((tx, ty), text, font=f, fill=(255, 213, 79), stroke_width=12, stroke_fill=(183, 28, 28))
    mask = im.resize((W, H), Image.NEAREST)
    col = im.resize((W, H), Image.LANCZOS)
    px = []
    for y in range(H):
        for x in range(W):
            px.append(0x8000 if mask.getpixel((x, y)) == KEY else bgr555(col.getpixel((x, y))))
    return W, H, px

# ── Font (variable width, 1bpp, 11 px tall) ──
FONT_CHARS = [chr(c) for c in range(32, 127)] + list("áéíóúñÁÉÍÓÚÑ¡¿ü")
def font():
    f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf", 10)
    H = 13
    glyphs = {}
    for ch in FONT_CHARS:
        w = max(1, int(round(f.getlength(ch))))
        im = Image.new("L", (w + 2, H), 0)
        dr = ImageDraw.Draw(im)
        dr.fontmode = "1"          # hinted monochrome: crisp pixels, dots kept
        dr.text((0, 0), ch, font=f, fill=255)
        rows = []
        for y in range(H):
            bits = 0
            for x in range(w + 1):
                if im.getpixel((x, y)) > 127:
                    bits |= 1 << x
            rows.append(bits)
        glyphs[ch] = (w + 1 if ch != " " else 4, rows)
    # tiny sizes drop the dot of "!" when hinted: draw it as an upside-down "¡"
    inv = glyphs["\u00a1"][1]
    top = min(i for i, r in enumerate(inv) if r)
    bot = max(i for i, r in enumerate(inv) if r)
    bang = [0] * H
    for i in range(top, bot + 1):
        bang[top + bot - i - 1] = inv[i]
    glyphs["!"] = (glyphs["!"][0], bang)
    return H, glyphs

def main():
    import os
    os.makedirs(OUT, exist_ok=True)
    c, h = [], []
    c.append('#include "assets.h"\n')
    # cells per size
    for size in SIZES:
        for name, fn in CELLS:
            px = down(fn(), size)
            c.append(f"const unsigned short cell_{name}_{size}[{size*size}] = {{" + ",".join(map(str, px)) + "};\n")
        px = down(coal_overlay(), size, key=True)
        c.append(f"const unsigned short cell_coal_{size}[{size*size}] = {{" + ",".join(map(str, px)) + "};\n")
    # lookup tables
    names = [n for n, _ in CELLS] + ["coal"]
    h.append("#pragma once\n")
    h.append(f"enum {{ {', '.join('ART_' + n.upper() for n in names)}, ART_COUNT }};\n")
    h.append(f"#define ICON_SIZE {ICON}\n")
    h.append("typedef struct { int size; const unsigned short* art[ART_COUNT]; } CellSet;\n")
    h.append(f"extern const CellSet cell_sets[{len(SIZES)}];\n#define CELL_SET_COUNT {len(SIZES)}\n")
    sets = []
    for size in SIZES:
        sets.append("{" + f"{size},{{" + ",".join(f"cell_{n}_{size}" for n in names) + "}}")
    c.append(f"const CellSet cell_sets[{len(SIZES)}] = {{" + ",".join(sets) + "};\n")
    # sprites: 4bpp tiles (2x2 tiles per 16x16, 1D mapping order)
    h.append("extern const unsigned short spr_pal[16];\n")
    c.append("const unsigned short spr_pal[16] = {" + ",".join(str(bgr555(p)) for p in SPR_PAL) + "};\n")
    for name, fn in SPRITES:
        idx = sprite_from(fn)
        words = []
        for ty in range(2):
            for tx in range(2):
                for y in range(8):
                    for x in range(0, 8, 4):
                        v = 0
                        for k in range(4):
                            v |= idx[(ty * 8 + y) * 16 + tx * 8 + x + k] << (4 * k)
                        words.append(v)
        h.append(f"extern const unsigned short spr_{name}[64];\n")
        c.append(f"const unsigned short spr_{name}[64] = {{" + ",".join(map(str, words)) + "};\n")
    W, H, px = title_image()
    h.append(f"#define TITLE_W {W}\n#define TITLE_H {H}\nextern const unsigned short title_img[{W*H}];\n")
    c.append(f"const unsigned short title_img[{W*H}] = {{" + ",".join(map(str, px)) + "};\n")
    FH, glyphs = font()
    h.append(f"#define FONT_H {FH}\nextern const unsigned char font_w[256];\nextern const unsigned short font_rows[256][{FH}];\n")
    fw = [0] * 256
    rows = [[0] * FH for _ in range(256)]
    for ch, (w, r) in glyphs.items():
        code = ord(ch) if ord(ch) < 256 else None
        if code is None:
            continue
        fw[code] = w
        rows[code] = r
    c.append("const unsigned char font_w[256] = {" + ",".join(map(str, fw)) + "};\n")
    c.append(f"const unsigned short font_rows[256][{FH}] = {{" + ",".join("{" + ",".join(map(str, r)) + "}" for r in rows) + "};\n")
    # sine table Q12, 256 steps per turn
    h.append("extern const short sin_lut[256];\n")
    c.append("const short sin_lut[256] = {" + ",".join(str(int(round(math.sin(i * 2 * math.pi / 256) * 4096))) for i in range(256)) + "};\n")
    open(f"{OUT}/assets.c", "w").write("".join(c))
    open(f"{OUT}/assets.h", "w").write("".join(h))
    # preview sheet for checking the art
    prev = Image.new("RGB", (len(CELLS) * 34 + 40, 40), (255, 255, 255))
    for i, (name, fn) in enumerate(CELLS):
        prev.paste(fn().resize((32, 32), Image.LANCZOS), (i * 34, 4))
    prev = prev.resize((prev.width * 3, prev.height * 3), Image.NEAREST)
    prev.save(f"{OUT}/preview.png")

if __name__ == "__main__":
    main()
