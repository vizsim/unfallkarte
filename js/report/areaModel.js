// areaModel.js — Datenmodell des Reports für ein Gebiet (gezeichnet `sel=g:` oder Gemeinde
// `sel=ags:`). REIN: kein DOM, kein fetch. Eingabe sind die Zeilen der veröffentlichten
// GeoParquet-Datei (accidentExport.readBox) im Rechteck um das Gebiet plus Rand, Ausgabe ein
// einfaches Objekt für render/areaViews.js.
//
// Anders als model.js (Kreuzung, Einrichtung) liest das Gebiet keine Kacheln: die 36-Kachel-
// Grenze schafft große Gebiete nicht, und die Datei trägt mehr Spalten (Licht, Straßenzustand).
// Darum hier nur Unfälle; Straßen, Einrichtungen und Lärm bleiben den kleinen Auswahlen.
//
// „Stellen mit den meisten Unfällen": Kreise mit dem Radius des Kreuzungs-Reports (25 m) um die
// Unfallorte, gezählt wie dort (alle Unfälle im Kreis, auch knapp außerhalb des Gebiets) —
// der Link „Kreuzung analysieren →" zeigt so dieselbe Zahl. Neutral benannt: keine
// Unfallhäufung im Sinne der M Uko, keine Feststellung.
import { localProjection, dist } from "./geometry.js";
import { RADIUS } from "./reportLink.js";
import { BET } from "./model.js";
import { areaKm2, bboxOf, containsFn } from "../selection/areaGeometry.js";
import { coverageWarnings, fileColumn } from "../export/accidentExport.js";

/** Spalten, die der Report aus der Datei liest (ohne unfall_id, Schlüssel, Geometrie: ~70 %). */
export const REPORT_COLUMNS = [
  "UJAHR", "UMONAT", "USTUNDE", "UWOCHENTAG", "UKATEGORIE", "UART", "UTYP1", "ULICHTVERH", "USTRZUSTAND",
  ...Object.keys(BET).map(fileColumn), "ULAND", "XGCSWGS84", "YGCSWGS84",
];

/** Rand um das Gebiet, den der Report mitliest: Kreise um Stellen am Rand reichen hinaus. */
export const MARGIN_M = RADIUS.k.def + 15;

export const SPOTS = { r: RADIUS.k.def, limit: 10, min: 3 };

const n = (v) => (v == null || v === "" ? NaN : Number(v));
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const round5 = (v) => Math.round(v * 1e5) / 1e5;

/** Eine Zeile der Datei → kompakter Unfall (Werte wie in model.js). */
export function toAccident(row) {
  return {
    lng: n(row.XGCSWGS84), lat: n(row.YGCSWGS84), kat: n(row.UKATEGORIE), j: n(row.UJAHR), m: n(row.UMONAT),
    wt: n(row.UWOCHENTAG), h: n(row.USTUNDE), art: n(row.UART), typ: n(row.UTYP1), licht: n(row.ULICHTVERH),
    strz: n(row.USTRZUSTAND), land: row.ULAND ?? null,
    bet: Object.keys(BET).filter((k) => n(row[fileColumn(k)]) === 1),
  };
}

/** Zählungen eines Satzes Unfälle (Fenster). */
function tally(list) {
  const count = (f) => list.filter(f).length;
  const by = (key, keys) => Object.fromEntries(keys.map((k) => [k, count((a) => a[key] === Number(k))]));
  return {
    n: list.length,
    nSP: count((a) => a.kat <= 2),
    nT: count((a) => a.kat === 1),
    fr: count((a) => a.bet.includes("IstFuss") || a.bet.includes("IstRad")),
    bet: Object.fromEntries(Object.keys(BET).map((k) => [k, count((a) => a.bet.includes(k))])),
    byTyp: by("typ", range(1, 7)),
    byArt: by("art", range(0, 9)),
    hours: range(0, 23).map((h) => count((a) => a.h === h)),
    weekdays: by("wt", range(1, 7)),
    months: by("m", range(1, 12)),
    light: by("licht", [0, 1, 2]),
    surface: by("strz", [0, 1, 2]),
  };
}

/**
 * Stellen mit den meisten Unfällen im Zeitfenster: Kreise (Radius r) um Unfallorte im Gebiet,
 * höchstens `limit`, ohne Überlappung (Mittelpunkte ≥ 2 r auseinander), erst ab `min` Unfällen.
 * Gezählt werden alle Unfälle im Kreis — auch die im Rand außerhalb des Gebiets —, gemessen
 * in einer Projektion um die Stelle selbst, wie im Kreuzungs-Report.
 * @param {object[]} win    Unfälle im Zeitfenster (mit `inside`)
 */
export function topSpots(win, { r = SPOTS.r, limit = SPOTS.limit, min = SPOTS.min } = {}) {
  if (!win.length) return [];
  const proj = localProjection(win[0].lat, win[0].lng);
  const pts = win.map((a) => ({ a, p: proj.xy([a.lng, a.lat]) }));
  const cell = r * 1.01;
  const grid = new Map();
  const key = (cx, cy) => `${cx},${cy}`;
  for (const q of pts) {
    const k = key(Math.floor(q.p[0] / cell), Math.floor(q.p[1] / cell));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(q);
  }
  const near = (p, rr) => {
    const out = [];
    const cx = Math.floor(p[0] / cell);
    const cy = Math.floor(p[1] / cell);
    const reach = Math.ceil(rr / cell);
    for (let dx = -reach; dx <= reach; dx++) {
      for (let dy = -reach; dy <= reach; dy++) {
        for (const q of grid.get(key(cx + dx, cy + dy)) ?? []) if (dist(p, q.p) <= rr + 0.5) out.push(q.a);
      }
    }
    return out;
  };
  // Kandidaten: jeder Unfallort im Gebiet einmal (viele liegen auf demselben Knoten).
  const seen = new Map();
  for (const { a } of pts) {
    if (!a.inside) continue;
    const lat = round5(a.lat);
    const lng = round5(a.lng);
    const k = `${lat},${lng}`;
    if (!seen.has(k)) seen.set(k, { lat, lng });
  }
  // Genau zählen wie im Kreuzungs-Report: Projektion um die Stelle selbst. Die gemeinsame
  // Projektion dient nur der Suche (2 m Reserve deckt ihre Abweichung im Gebiet ab).
  const order = (x, y) => y.n - x.n || y.nSP - x.nSP || y.lat - x.lat || x.lng - y.lng;
  const ranked = [...seen.values()].map((c) => {
    const pr = localProjection(c.lat, c.lng);
    const list = near(proj.xy([c.lng, c.lat]), r + 2).filter((a) => Math.hypot(...pr.xy([a.lng, a.lat])) <= r);
    return { ...c, list, n: list.length, nSP: list.filter((a) => a.kat <= 2).length };
  }).filter((s) => s.n >= min).sort(order);
  // Ohne Überlappung: eine Kreuzung zählt nur einmal, auch wenn viele Unfallorte an ihr liegen.
  const picked = [];
  for (const s of ranked) {
    if (picked.length >= limit) break;
    const ps = proj.xy([s.lng, s.lat]);
    if (!picked.some((o) => dist(ps, proj.xy([o.lng, o.lat])) < 2 * r)) picked.push(s);
  }
  return picked.slice(0, limit).map((s, idx) => {
    const typs = {};
    for (const a of s.list) typs[a.typ] = (typs[a.typ] ?? 0) + 1;
    const top = Object.entries(typs).sort((x, y) => y[1] - x[1] || Number(x[0]) - Number(y[0]))[0];
    return {
      rank: idx + 1, lat: s.lat, lng: s.lng, n: s.n, nSP: s.nSP,
      nT: s.list.filter((a) => a.kat === 1).length,
      fr: s.list.filter((a) => a.bet.includes("IstFuss") || a.bet.includes("IstRad")).length,
      typ: top ? Number(top[0]) : null,
      inside: s.list.filter((a) => a.inside).length,
    };
  });
}

/**
 * @param {object} a
 * @param {object[]} a.rows         Zeilen der Datei im Rechteck um das Gebiet (+ MARGIN_M)
 * @param {object} a.geometry       GeoJSON Polygon/MultiPolygon
 * @param {{from: number, to: number}} a.years  Zeitfenster
 * @param {number[]} a.dataYears    Jahre der Karte (ältere stehen nur in der Datei)
 * @param {object} [a.latest]       latest.json (Abdeckung der Länder)
 * @param {number} [a.areaKm2]      Fläche, wenn bekannt (Gemeinde: amtlich aus der Pipeline)
 */
export function buildAreaModel({ rows, geometry, years, dataYears, latest = null, areaKm2: known = null }) {
  const bbox = bboxOf(geometry);
  const center = { lng: (bbox[0] + bbox[2]) / 2, lat: (bbox[1] + bbox[3]) / 2 };
  const inside = containsFn(geometry);
  const yearSet = new Set(dataYears);
  const all = rows.map(toAccident)
    .filter((a) => a.kat >= 1 && a.kat <= 3 && yearSet.has(a.j) && Number.isFinite(a.lng) && Number.isFinite(a.lat))
    .map((a) => ({ ...a, inside: inside(a.lng, a.lat) }));
  const inArea = all.filter((a) => a.inside);
  const inWindow = (a) => a.j >= years.from && a.j <= years.to;
  const win = inArea.filter(inWindow);
  const byYear = Object.fromEntries(dataYears.map((y) => [y, { 1: 0, 2: 0, 3: 0 }]));
  for (const a of inArea) byYear[a.j][a.kat]++;
  const nYears = years.to - years.from + 1;
  const T = tally(win);
  const lands = [...new Set(inArea.map((a) => a.land).filter(Boolean))].sort();
  const windowYears = range(years.from, years.to);
  const coverage = latest ? coverageWarnings(lands.map((l) => ({ ULAND: l })), latest, windowYears) : [];
  return {
    geometry, bbox, center,
    areaKm2: known ?? areaKm2(geometry),
    lands,
    accidents: { ...T, all: inArea, win, byYear, nYears, perYear: T.n / nYears },
    spots: topSpots(all.filter(inWindow)),
    coverage,
  };
}

/** Unfälle je 10.000 Einwohner und Jahr (Gemeinde); null ohne Einwohnerzahl. */
export function ratePer10k(n, nYears, ewz) {
  if (!(ewz > 0) || !(nYears > 0)) return null;
  return (n / nYears / ewz) * 10_000;
}
