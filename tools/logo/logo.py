# SPDX-License-Identifier: AGPL-3.0-or-later
"""Logo der Unfallkarte: ein Kartenstapel.

Oben eine Karte mit Straßen und Unfallpunkten in den Schwere-Farben der Karte,
darunter dünne Ebenen in den Farben der Kontextebenen (Radinfrastruktur blau,
Tempo grün) und in der Markenfarbe Lila. Straßen und Unfälle sind erfunden: ein
Stadtausschnitt, der echt wirkt, aber keinen echten Ort und keinen echten Unfall
zeigt. Die Wortmarke ist aus Inter Display (SIL OFL) in Pfade umgewandelt und
liegt in wordmark.json, es braucht also keine Schrift.

Schreibt (Standard: public/):
  logo.svg                  Zeichen, hell und dunkel über prefers-color-scheme (Report)
  logo-light.svg            Zeichen nur hell, für die immer helle Legende der Karte
  logo-wordmark.svg         Zeichen und Wortmarke, hell und dunkel
  logo-wordmark-light.svg   Zeichen und Wortmarke nur hell (README, Share-Vorschau)
  logo-wordmark-dark.svg    Zeichen und Wortmarke nur dunkel (README im Dark Mode)
  favicon.svg               fürs Browser-Tab kräftiger gezeichnet, hell und dunkel

Die PNGs (favicon-32.png, apple-touch-icon.png) rendert danach tools/logo/icons.mjs;
beides zusammen: `npm run logo`.

    uv --directory pipeline run python ../tools/logo/logo.py --out ../public
"""

import argparse
import json
from pathlib import Path

from shapely import affinity
from shapely.geometry import LineString, Polygon, box
from shapely.ops import unary_union

HERE = Path(__file__).resolve().parent

# Farben der Karte: Schwere (js/styleConfig.js), Radinfrastruktur, Tempo 30, dazu das Lila
# des alten Favicons, für hellen Grund dunkler gemacht (4,6:1 auf Weiß).
RED, BLUE, GREEN = "#e41a1c", "#377eb8", "#4daf4a"  # Getötete, Schwer-, Leichtverletzte
RADWEG, TEMPO, LILA, LILA_DARK = "#174ed9", "#31a354", "#825be1", "#ac92eb"
INK, INK_DARK = "#1f2937", "#f3f4f6"
SEVERITY = {1: RED, 2: BLUE, 3: GREEN}

# Der erfundene Ausschnitt, 660 × 660 m (x Ost, y Nord, Meter).
HALF = 330.0
MAIN = [                                          # Hauptstraßen
    [(-340, -70), (-150, -40), (20, -15), (180, 5), (340, 30)],
    [(95, -340), (60, -160), (20, -15), (-25, 130), (-70, 340)],
    [(20, -15), (140, 90), (240, 190), (340, 280)],
]
SIDE = [                                          # Nebenstraßen
    [(-340, 120), (-180, 135), (-25, 130), (205, 155)],
    [(-340, -230), (-120, -215), (70, -205), (340, -190)],
    [(-215, -340), (-195, -130), (-170, 120), (-150, 340)],
    [(230, -340), (225, -100), (200, 8)],
    [(-340, 260), (-120, 240), (-48, 236)],
    [(125, -203), (226, -110)],
    [(40, 340), (55, 240), (62, 139)],
]
# Unfälle (x, y, Kategorie 1–3): an Kreuzungen dichter, entlang der Hauptstraßen
# unregelmäßig, wenige in Nebenstraßen; ein Unfall mit Getöteten an der Hauptkreuzung.
ACCIDENTS = [
    (20.0, -15.0, 1),
    (-183.9, -45.4, 2), (-63.3, -27.2, 3), (105.2, -4.4, 3), (265.5, 18.4, 3),
    (68.7, -204.5, 2), (43.6, -100.6, 3), (-22.2, 120.8, 3), (-49.0, 241.9, 3),
    (91.5, 47.6, 3), (193.4, 143.4, 2), (302.5, 246.3, 3),
    (-250.4, 128.4, 3), (219.0, -196.7, 3), (210.1, -35.8, 3), (176.5, -155.6, 3),
]

DARK_RULES = f"""  .sheet {{ fill: #374151 }}
  .street {{ fill: #6b7280 }}
  .edge {{ fill: #4b5563 }}
  .dot {{ stroke: #111827 }}
  .word {{ fill: {INK_DARK} }}
  .accent {{ fill: {LILA_DARK} }}"""
STYLE = {
    "auto": f"<style>\n@media (prefers-color-scheme: dark) {{\n{DARK_RULES}\n}}\n</style>\n",
    "light": "",
    "dark": f"<style>\n{DARK_RULES}\n</style>\n",
}


def n(v):
    s = f"{v:.1f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def path_d(geom, tol=0.12):
    """Polygon(e) als SVG-Pfad."""
    parts = []
    if geom.geom_type == "Polygon":
        polys = [geom]
    else:
        polys = [g for g in getattr(geom, "geoms", []) if g.geom_type == "Polygon"]
    for p in polys:
        p = p.simplify(tol)
        for ring in (p.exterior, *p.interiors):
            pts = list(ring.coords)[:-1]
            if len(pts) >= 3:
                parts.append("M" + "L".join(f"{n(x)} {n(y)}" for x, y in pts) + "Z")
    return "".join(parts)


def iso(s, cx, cy):
    """Meter -> isometrische Ebene um (cx, cy); Nordost zeigt nach oben."""
    m = [s, -s, -s / 2, -s / 2, cx, cy]
    return (
        lambda g: affinity.affine_transform(g, m),
        lambda x, y: (s * (x - y) + cx, -s * (x + y) / 2 + cy),
    )


def rhombus(cx, cy, a):
    return Polygon([(cx, cy - a / 2), (cx + a, cy), (cx, cy + a / 2), (cx - a, cy)])


def sheets(cx, cy, a, t, p):
    """Die dünnen Ebenen unter der Karte (nur ihre sichtbaren Kanten) und die Kante der Karte."""
    out = []
    upper = [rhombus(cx, cy + t, a)]
    for i, colour in enumerate((RADWEG, TEMPO, LILA), start=1):
        o = i * p + t
        band = rhombus(cx, cy + o, a).difference(rhombus(cx, cy + o - t, a))
        for u in upper:
            band = band.difference(u)
        out.append(f'<path d="{path_d(band, 0.01)}" fill="{colour}"/>')
        upper.append(rhombus(cx, cy + o, a))
    edge = rhombus(cx, cy + t, a).difference(rhombus(cx, cy, a))
    out.append(f'<path class="edge" d="{path_d(edge, 0.01)}" fill="#b9c0ca"/>')
    return out


def mark(favicon=False):
    """Das Zeichen in einer 256 × 256-Fläche."""
    # Kartenebene a, Mitte (cx, cy), Ebenenstärke t und -abstand p; das Favicon kräftiger.
    if favicon:
        a, (cx, cy), (t, p) = 120.0, (128.0, 92.0), (10.0, 19.0)
    else:
        a, (cx, cy), (t, p) = 112.0, (128.0, 104.0), (4.5, 10.0)
    geo, pt = iso(a / (2 * HALF), cx, cy)
    area = box(-HALF, -HALF, HALF, HALF)
    main = unary_union([LineString(c).buffer(10, join_style="round") for c in MAIN])
    main = main.intersection(area)
    side = unary_union([LineString(c).buffer(5, join_style="round") for c in SIDE])
    side = side.intersection(area).difference(main)
    out = sheets(cx, cy, a, t, p)
    out.append(f'<path class="sheet" d="{path_d(rhombus(cx, cy, a), 0.01)}" fill="#dde2e8"/>')
    if not favicon:
        out.append(
            f'<path class="street" d="{path_d(geo(side))}" fill="#ffffff" fill-opacity="0.8"/>')
    out.append(f'<path class="street" d="{path_d(geo(main))}" fill="#ffffff"/>')
    r, w = (9.5, 1.8) if favicon else (4.8, 0.9)
    for x, y, kat in sorted(ACCIDENTS, key=lambda a: -a[2]):     # Grün zuerst, Rot obenauf
        px, py = pt(x, y)
        out.append(f'<circle class="dot" cx="{n(px)}" cy="{n(py)}" r="{n(r)}" '
                   f'fill="{SEVERITY[kat]}" stroke="#ffffff" stroke-width="{n(w)}"/>')
    return out


def svg(width, height, body, theme, viewbox=None):
    viewbox = viewbox or f"0 0 {n(width)} {n(height)}"
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{viewbox}" width="{n(width)}" '
            f'height="{n(height)}" role="img" aria-label="Unfallkarte">\n'
            f'<title>Unfallkarte</title>\n{STYLE[theme]}{body}\n</svg>\n')


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, default=Path("public"),
                    help="Zielordner (Standard: public)")
    out = ap.parse_args().out
    out.mkdir(parents=True, exist_ok=True)
    word = json.loads((HERE / "wordmark.json").read_text(encoding="utf-8"))
    m = "\n".join(mark())
    lockup = (m + f'\n<path class="word" d="{word["unfall"]}" fill="{INK}"/>'
              f'\n<path class="accent" d="{word["karte"]}" fill="{LILA}"/>')
    favicon = "\n".join(mark(favicon=True))
    ww, wh = word["width"], word["height"]
    files = {
        "logo.svg": svg(256, 256, m, "auto"),
        "logo-light.svg": svg(256, 256, m, "light"),
        "logo-wordmark.svg": svg(ww, wh, lockup, "auto"),
        "logo-wordmark-light.svg": svg(ww, wh, lockup, "light"),
        "logo-wordmark-dark.svg": svg(ww, wh, lockup, "dark"),
        "favicon.svg": svg(256, 256, favicon, "auto", viewbox="4 4 248 248"),
    }
    for name, text in files.items():
        (out / name).write_text(text, encoding="utf-8")
        print(f"{out / name}: {len(text.encode()):,} Bytes")


if __name__ == "__main__":
    main()
