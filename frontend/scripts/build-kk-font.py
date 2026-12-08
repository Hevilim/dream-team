#!/usr/bin/env python3
"""
Builds src/assets/fonts/unbounded-kz.woff2: the Kazakh letters that Unbounded does not ship.

Unbounded (v1.701, Google Fonts) covers Russian and has "і", but none of
  ә ғ қ ң ө ұ ү һ  /  Ә Ғ Қ Ң Ө Ұ Ү Һ.
Falling back to another typeface for single letters makes Kazakh headings look broken, so this
script derives the 16 glyphs from Unbounded's own outlines, at all three masters (wght 200 / 400 /
900), and writes them into a tiny variable companion font used through `unicode-range`:

  exact copies (same shape by convention):  ә Ә = ə Ə,  ө Ө = ɵ Ɵ,  һ = h,  Ү = Y
  built from Unbounded parts:               ғ Ғ = г Г + the crossbar of н Н
                                            ң Ң = н Н + the tail of ц Ц
                                            қ Қ = к К + the tail of ц Ц
                                            ү   = v + a descending stem
                                            ұ Ұ = ү Ү + a bar
                                            Һ   = h fitted to cap height

Unbounded is licensed under the SIL Open Font License 1.1 (see src/assets/fonts/OFL.txt); the
derived font carries the same licence and a different family name.

Usage:
  pip install fonttools brotli
  curl -L -o Unbounded.ttf "https://github.com/google/fonts/raw/main/ofl/unbounded/Unbounded%5Bwght%5D.ttf"
  python3 scripts/build-kk-font.py Unbounded.ttf src/assets/fonts/unbounded-kz.woff2
"""
import sys

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables.TupleVariation import TupleVariation

SRC, OUT = sys.argv[1], sys.argv[2]
MASTERS = (400, 200, 900)  # default first

src = TTFont(SRC)
cmap = src.getBestCmap()


def outline(ch, wght):
    """Decomposed contours of a character at a weight: (contours, advance).
    A contour is a list of segments ('l', [(x, y)]) or ('q', [(x, y), ...])."""
    gs = src.getGlyphSet(location={'wght': wght})
    glyph = gs[cmap[ord(ch)]]
    pen = DecomposingRecordingPen(gs)
    glyph.draw(pen)
    contours, cur = [], None
    for op, pts in pen.value:
        if op == 'moveTo':
            cur = [('m', [pts[0]])]
        elif op == 'lineTo':
            cur.append(('l', [pts[0]]))
        elif op == 'qCurveTo':
            cur.append(('q', list(pts)))
        elif op in ('closePath', 'endPath'):
            contours.append(cur)
            cur = None
        else:
            raise ValueError(op)
    return contours, glyph.width


def points(contours):
    return [p for c in contours for _, pts in c for p in pts]


def bounds(contours):
    xs = [p[0] for p in points(contours)]
    ys = [p[1] for p in points(contours)]
    return min(xs), min(ys), max(xs), max(ys)


def poly(*pts):
    """Closed polygon contour, clockwise like the source outlines."""
    return [('m', [pts[0]])] + [('l', [p]) for p in pts[1:]]


def rect(x0, y0, x1, y1):
    return poly((x0, y0), (x0, y1), (x1, y1), (x1, y0))


def shift(contours, dx):
    return [[(op, [(x + dx, y) for x, y in pts]) for op, pts in c] for c in contours]


def scale_y(contours, k):
    return [[(op, [(x, y * k) for x, y in pts]) for op, pts in c] for c in contours]


def tail_of(tse, wght):
    """Measurements of the descending tail of ц / Ц at a weight."""
    c, adv = outline(tse, wght)
    pts = points(c)
    x_max = max(p[0] for p in pts)
    y_min = min(p[1] for p in pts)
    # inner edge of the tail: the x of the lowest points that is not x_max
    tail_left = min(p[0] for p in pts if p[1] == y_min)
    # the right stem's outer edge: the first point (top right corner of the stem)
    stem_right = pts[0][0]
    # thickness of the bottom bar: y of the point where the tail starts
    bar = max(p[1] for p in pts if p[0] == x_max)
    return dict(ext=x_max - stem_right, width=x_max - tail_left, depth=y_min, bar=bar, adv=adv)


def crossbar_of(en, wght):
    """y range of the crossbar of н / Н (its third contour)."""
    c, _ = outline(en, wght)
    _, y0, _, y1 = bounds([c[2]])
    return y0, y1


def with_bar_on_stem(base, stem_x0, stem_x1, y0, y1, adv):
    """Adds a horizontal bar through a vertical stem; shifts right when the bar would leave the box."""
    over = (stem_x1 - stem_x0) * 0.62
    bar = rect(stem_x0 - over, y0, stem_x1 + over, y1)
    out = base + [bar]
    dx = max(0, 28 - (stem_x0 - over))
    return shift(out, dx), adv + dx


def build(ch, wght):
    """Returns (contours, advance) for a Kazakh letter at a weight."""
    lower = ch.islower()
    en, tse = ('н', 'ц') if lower else ('Н', 'Ц')

    if ch in 'әӘөӨһҮ':
        return outline({'ә': 'ə', 'Ә': 'Ə', 'ө': 'ɵ', 'Ө': 'Ɵ', 'һ': 'h', 'Ү': 'Y'}[ch], wght)

    if ch == 'Һ':
        c, adv = outline('h', wght)
        cap = bounds(outline('Н', wght)[0])[3]
        return scale_y(c, cap / bounds(c)[3]), adv

    if ch in 'ғҒ':
        c, adv = outline('г' if lower else 'Г', wght)
        pts = points(c)
        xs = sorted({p[0] for p in pts if p[1] == 0})  # the stem's foot
        y0, y1 = crossbar_of(en, wght)
        return with_bar_on_stem(c, xs[0], xs[-1], y0, y1, adv)

    if ch in 'ңҢ':
        c, adv = outline(en, wght)
        t = tail_of(tse, wght)
        r = bounds([c[1]])[2]  # right stem, outer edge
        x1 = r + t['ext']
        tail = poly(
            (r - 4, 0), (r - 4, t['bar']), (x1, t['bar']), (x1, t['depth']),
            (x1 - t['width'], t['depth']), (x1 - t['width'], 0),
        )
        pe_adv = outline('п' if lower else 'П', wght)[1]
        return c + [tail], adv + (t['adv'] - pe_adv)

    if ch in 'қҚ':
        c, adv = outline('к' if lower else 'К', wght)
        t = tail_of(tse, wght)
        leg = c[1]
        foot = sorted(p for p in points([leg]) if p[1] == 0)  # the leg's end on the baseline
        top = sorted(p for p in points([leg]) if p[1] != 0)  # where the leg meets the arm
        r = foot[-1][0]
        # x of the leg's right edge at the height of the bar
        upper = top[-1]
        xa = r + (upper[0] - r) * (t['bar'] / upper[1])
        x1 = r + t['width'] * 0.72
        tail = poly(
            (foot[0][0] + (r - foot[0][0]) * 0.5, 0), (xa - 2, t['bar']), (x1, t['bar']),
            (x1, t['depth']), (x1 - t['width'], t['depth']), (x1 - t['width'], 0),
        )
        return c + [tail], adv + t['width'] * 0.72

    if ch in 'үұ':
        c, adv = outline('v', wght)
        apex = sorted(p[0] for p in points(c) if p[1] == 0)
        notch = min(p[1] for p in points(c) if p[1] > 0)
        depth = bounds(outline('р', wght)[0])[1]
        out = c + [rect(apex[0], depth, apex[-1], notch)]
        if ch == 'ү':
            return out, adv
        y0, y1 = crossbar_of('н', wght)
        thick = (y1 - y0) * 0.62
        mid = depth * 0.5
        return with_bar_on_stem(out, apex[0], apex[-1], mid - thick / 2, mid + thick / 2, adv)

    if ch == 'Ұ':
        c, adv = outline('Y', wght)
        x0, y0s, x1, y1s = bounds([c[0]])  # the stem
        y0, y1 = crossbar_of('Н', wght)
        thick = (y1 - y0) * 0.9
        mid = y1s * 0.5
        return with_bar_on_stem(c, x0, x1, mid - thick / 2, mid + thick / 2, adv)

    raise ValueError(ch)


LETTERS = 'әғқңөұүһӘҒҚҢӨҰҮҺ'
names = {ch: 'uni%04X' % ord(ch) for ch in LETTERS}
order = ['.notdef'] + [names[ch] for ch in LETTERS]


def to_glyph(contours):
    pen = TTGlyphPen(None)
    for c in contours:
        for op, pts in c:
            pts = [(round(x), round(y)) for x, y in pts]
            if op == 'm':
                pen.moveTo(pts[0])
            elif op == 'l':
                pen.lineTo(pts[0])
            else:
                pen.qCurveTo(*pts)
        pen.closePath()
    return pen.glyph(dropImpliedOnCurves=False)


glyphs, advances, variations = {}, {}, {}
empty = TTGlyphPen(None).glyph()
glyphs['.notdef'], advances['.notdef'] = empty, (500, 0)

for ch in LETTERS:
    per_master = {}
    for w in MASTERS:
        contours, adv = build(ch, w)
        g = to_glyph(contours)
        per_master[w] = (g, round(adv))
    base, base_adv = per_master[400]
    base.flags[0] |= 0x40  # OVERLAP_SIMPLE: contours overlap on purpose
    glyphs[names[ch]] = base
    xmin = min(x for x, _ in base.coordinates)
    advances[names[ch]] = (base_adv, xmin)
    tuples = []
    for w, region in ((200, (-1.0, -1.0, 0.0)), (900, (0.0, 1.0, 1.0))):
        g, adv = per_master[w]
        assert len(g.coordinates) == len(base.coordinates), (ch, w)
        assert list(g.endPtsOfContours) == list(base.endPtsOfContours), (ch, w)
        deltas = [
            (a[0] - b[0], a[1] - b[1]) for a, b in zip(g.coordinates, base.coordinates)
        ]
        deltas += [(0, 0), (adv - base_adv, 0), (0, 0), (0, 0)]  # phantom points
        tuples.append(TupleVariation({'wght': region}, deltas))
    variations[names[ch]] = tuples

fb = FontBuilder(unitsPerEm=src['head'].unitsPerEm, isTTF=True)
fb.setupGlyphOrder(order)
fb.setupCharacterMap({ord(ch): names[ch] for ch in LETTERS})
fb.setupGlyf(glyphs)
fb.setupHorizontalMetrics(advances)
hhea, os2 = src['hhea'], src['OS/2']
fb.setupHorizontalHeader(ascent=hhea.ascent, descent=hhea.descent, lineGap=hhea.lineGap)
fb.setupNameTable({
    'familyName': 'Unbounded KZ',
    'styleName': 'Regular',
    'copyright': 'Copyright 2022 The Unbounded Project Authors '
                 '(https://github.com/googlefonts/unbounded). Kazakh letters derived for DreamTeam.',
    'licenseDescription': 'This Font Software is licensed under the SIL Open Font License, '
                          'Version 1.1.',
    'licenseInfoURL': 'https://scripts.sil.org/OFL',
})
fb.setupOS2(
    sTypoAscender=os2.sTypoAscender, sTypoDescender=os2.sTypoDescender,
    sTypoLineGap=os2.sTypoLineGap, usWinAscent=os2.usWinAscent, usWinDescent=os2.usWinDescent,
    sCapHeight=os2.sCapHeight, sxHeight=os2.sxHeight, fsSelection=os2.fsSelection,
    usWeightClass=400,
)
fb.setupPost()
fb.setupFvar([('wght', 200, 400, 900, 'Weight')], [])
fb.setupGvar(variations)
fb.font['avar'] = src['avar']  # same weight mapping as Unbounded
fb.font.flavor = 'woff2'
fb.save(OUT)
print('wrote', OUT)
