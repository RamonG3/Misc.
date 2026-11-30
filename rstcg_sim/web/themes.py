"""Colour themes for the Arena (THEMES_BRIEF.md): writes every theme's palette into web/arena.src.html.

    python web/themes.py            # rewrite the block between /*__THEMES__*/ and /*__THEMES_END__*/
    python web/themes.py --check    # exit 1 if the block is out of date

Every chrome colour in the page is a token, --k-<its Classic hex>: r,g,b (the :root block lists them, Classic's values).
A theme is a family remap in CIE LCh, the way the RuneScape Kingdoms companion's themes were made: each token belongs to a
family (B surfaces, A chrome and accents, T text, C the red call-to-action buttons), and a theme gives each family a new
hue and a chroma multiplier while **lightness is held**, so every contrast ratio carries over almost unchanged. A few
tokens are set by hand (`keep`: stays Classic; or their own hue). The output is plain CSS, one block per theme, every
token explicit: nothing is worked out in the browser.

The names, notes and prices are in web/packs.js THEMES (the server sells them); this file only knows the colours.
"""
import math
import re
import sys
from pathlib import Path

SRC = Path(__file__).with_name('arena.src.html')

# hue in degrees (LCh), chroma multiplier, chroma added
THEMES = {
    'necromancy': {'B': (300, 1.6, 2), 'A': (190, 0.75), 'T': (285, 1.0, 4), 'C': (318, 0.95),
                   'tok': {'8f8268': (200, 1.6, 4)}},
    'dungeon':    {'B': (25, 0.25), 'A': (32, 1.25, 12), 'T': (30, 0.12), 'C': (32, 1.05),
                   'tok': {'f3d27a': ('rgb', (240, 236, 232)), 'c9a54b': ('rgb', (204, 48, 48))}},
    'ranged':     {'B': (112, 2.4, 3), 'A': (58, 1.05), 'T': (88, 1.0), 'C': (118, 0.85)},
    'magic':      {'B': (255, 0.55, 2), 'A': (290, 0.95, 10), 'T': (270, 0.35, 1), 'C': (292, 0.95)},
    'firecape':   {'B': (22, 0.35), 'A': (54, 2.0, 12), 'T': (68, 1.9, 4), 'C': (38, 1.3),
                   'tok': {'f3d27a': (74, 1.3)}},
    'saradomin':  {'B': (262, 3.2, 4), 'A': (276, 1.15, 8), 'T': (262, 0.35, 1), 'C': (280, 1.0),
                   'tok': {'f3d27a': 'keep', 'fff1c4': 'keep', 'ffd76a': 'keep'}},
    'guthix':     {'B': (148, 2.6, 3), 'A': (72, 1.05), 'T': (110, 0.9), 'C': (155, 0.85)},
    'zamorak':    {'B': (335, 2.1, 3), 'A': (30, 1.3, 8), 'T': (15, 1.1, 4), 'C': (28, 1.05),
                   'tok': {'f3d27a': 'keep', 'ffd76a': 'keep', 'c9a54b': ('rgb', (196, 56, 70))}},
    'zaros':      {'B': (300, 4.6, 7), 'A': (312, 1.2, 12), 'T': (292, 0.5, 2), 'C': (305, 1.0),
                   'tok': {'f3d27a': 'keep', 'ffd76a': 'keep', '8f8268': (185, 1.8, 6)}},
}

# ---- the families: the same rule convert-time used (web/arena.src.html's tokens are only ever these) ----
KEEP = {'3b342d', 'e0a64a', 'ff9d2e', 'ffc27a', 'ffd28a', 'ffe08a', 'b08a2e', 'fff25e', 'ffe2b8', '5b4c35', 'f2d816', 'a89a00'}
CTA = {'b5532f', '7a2618', '4d150d', 'f38c3c'}


def family(hx):
    if hx in CTA:
        return 'C'
    r, g, b = (int(hx[i:i + 2], 16) / 255 for i in (0, 2, 4))
    mx, mn = max(r, g, b), min(r, g, b)
    light = (mx + mn) / 2
    if mx == mn:
        hue = 0
    elif mx == r:
        hue = (60 * (g - b) / (mx - mn)) % 360
    elif mx == g:
        hue = 60 * (b - r) / (mx - mn) + 120
    else:
        hue = 60 * (r - g) / (mx - mn) + 240
    ch = mx - mn
    if 0.01 < light < 0.32 and (15 <= hue <= 52 or ch < 0.04):
        return 'B'
    if 25 <= hue <= 56 and ch >= 0.28 and 0.30 <= light <= 0.93:
        return 'A'
    if 25 <= hue <= 56 and light >= 0.45 and ch < 0.28:
        return 'T'
    return 'B'          # anything else listed as a token is a surface


# ---- sRGB <-> CIE LCh (D65) ----
def _lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _gam(c):
    return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


WX, WY, WZ = 0.95047, 1.0, 1.08883


def to_lch(rgb):
    r, g, b = (_lin(v / 255) for v in rgb)
    x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / WX
    y = (0.2126 * r + 0.7152 * g + 0.0722 * b) / WY
    z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / WZ
    f = lambda t: t ** (1 / 3) if t > 216 / 24389 else (24389 / 27 * t + 16) / 116
    fx, fy, fz = f(x), f(y), f(z)
    L, a, bb = 116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)
    return L, math.hypot(a, bb), math.degrees(math.atan2(bb, a)) % 360


def from_lch(L, C, h):
    a, bb = C * math.cos(math.radians(h)), C * math.sin(math.radians(h))
    fy = (L + 16) / 116
    fx, fz = fy + a / 500, fy - bb / 200
    inv = lambda t: t ** 3 if t ** 3 > 216 / 24389 else (116 * t - 16) / (24389 / 27)
    x, y, z = inv(fx) * WX, inv(fy) * WY, inv(fz) * WZ
    r = 3.2406 * x - 1.5372 * y - 0.4986 * z
    g = -0.9689 * x + 1.8758 * y + 0.0415 * z
    b = 0.0557 * x - 0.2040 * y + 1.0570 * z
    return r, g, b


def lch_rgb(L, C, h):
    # hold L and the hue; take chroma down until the colour is inside sRGB
    for _ in range(60):
        r, g, b = from_lch(L, C, h)
        if all(-0.0005 <= v <= 1.0005 for v in (r, g, b)):
            break
        C *= 0.94
    return tuple(max(0, min(255, round(_gam(max(0, min(1, v))) * 255))) for v in (r, g, b))


def remap(hx, spec):
    rgb = tuple(int(hx[i:i + 2], 16) for i in (0, 2, 4))
    rule = spec.get('tok', {}).get(hx) or spec[family(hx)]
    if rule == 'keep':
        return rgb
    if rule[0] == 'rgb':
        return rule[1]
    hue, mult = rule[0], rule[1]
    add = rule[2] if len(rule) > 2 else 0
    L, C, _ = to_lch(rgb)
    return lch_rgb(L, C * mult + add, hue)


NAMED = ('--gold: rgb(var(--k-c9a54b)); --gold-hi: rgb(var(--k-f3d27a)); --gold-pale: rgb(var(--k-fff1c4)); '
         '--parch: rgb(var(--k-f1e7cf)); --ink: rgb(var(--k-2a2420)); --cream: rgb(var(--k-e9dfc7)); '
         '--muted: rgb(var(--k-cdbf9f)); --faint: rgb(var(--k-8f8268));')


def tokens(src):
    root = src[src.index(':root {'):]
    root = root[:root.index('}')]
    return re.findall(r'--k-([0-9a-f]{6}):', root)


def block(src):
    toks = tokens(src)
    out = ['\n/* the themes (made by web/themes.py; do not edit by hand). [data-theme] works on any element, so a swatch or a\n'
           '   preview can wear one; the page sets it on <html>. The named colours are declared again so they follow. */']
    for tid, spec in THEMES.items():
        vals = ' '.join('--k-%s: %d,%d,%d;' % ((hx,) + remap(hx, spec)) for hx in toks)
        out.append(f'[data-theme="{tid}"] {{ {vals}\n  {NAMED} }}')
    # Classic, for a swatch or preview inside a themed page
    vals = ' '.join('--k-%s: %d,%d,%d;' % (hx, int(hx[0:2], 16), int(hx[2:4], 16), int(hx[4:6], 16)) for hx in toks)
    out.append(f'[data-theme="classic"] {{ {vals}\n  {NAMED} }}\n')
    return '\n'.join(out)


def main():
    src = SRC.read_text(encoding='utf-8')
    a, b = src.index('/*__THEMES__*/') + len('/*__THEMES__*/'), src.index('/*__THEMES_END__*/')
    new = block(src)
    if '--check' in sys.argv:
        sys.exit(0 if src[a:b] == new else 1)
    SRC.write_text(src[:a] + new + src[b:], encoding='utf-8', newline='\n')
    print(f'{len(THEMES)} themes, {len(tokens(src))} tokens each')


if __name__ == '__main__':
    main()
