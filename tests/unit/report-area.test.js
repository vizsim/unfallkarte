// Analyse-Report für Gebiete (gezeichnet sel=g:, Gemeinde sel=ags:) — browserlos:
// Datenmodell (js/report/areaModel.js), Geometrie (js/selection/areaGeometry.js) und Ansichten
// (js/report/render/areaViews.js). Kernaussagen: Löcher und Exklaven zählen richtig, die
// „Stellen" zählen wie der Kreuzungs-Report, und für Gebiete gibt es keinen Rechtsteil.
import { test } from "node:test";
import assert from "node:assert/strict";
import { asyncBufferFromFile, parquetMetadataAsync } from "hyparquet";

import { REPORT_COLUMNS, buildAreaModel, ratePer10k, toAccident, topSpots } from "../../js/report/areaModel.js";
import { areaKm2, bboxOf, containsFn, growBbox, pointInGeometry, zoomForBbox } from "../../js/selection/areaGeometry.js";
import { buildModel } from "../../js/report/model.js";
import { localProjection } from "../../js/report/geometry.js";
import { formatReportLink } from "../../js/report/reportLink.js";
import { areaAnnex, areaPrintDoc, renderAreaReport } from "../../js/report/render/areaViews.js";
import { DOTS_MAX } from "../../js/report/render/areaMap.js";

const DATA_YEARS = [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
const YEARS = { from: 2023, to: 2025 };
const LAT = 52.5;
const LNG = 13.4;
const P = localProjection(LAT, LNG);
/** Meter östlich/nördlich des Ursprungs → [lng, lat]. */
const at = (x, y) => P.lngLat([x, y]);

/** Quadrat [x0,y0]–[x1,y1] in Metern als Ring in Länge/Breite. */
const square = (x0, y0, x1, y1) => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1), at(x0, y0)];

// Gebiet: 1 km × 1 km mit Loch (200 m × 200 m in der Mitte) und eine Exklave 2 km östlich.
const AREA = {
  type: "MultiPolygon",
  coordinates: [
    [square(0, 0, 1000, 1000), square(400, 400, 600, 600)],
    [square(2000, 0, 2200, 200)],
  ],
};

let seq = 0;
function row(x, y, { j = 2024, kat = 3, typ = 2, fuss = 0, rad = 0, sonst = 0, land = "11" } = {}) {
  const [lng, lat] = at(x, y);
  seq += 1;
  return {
    XGCSWGS84: lng, YGCSWGS84: lat, UJAHR: j, UMONAT: (seq % 12) + 1, USTUNDE: seq % 24, UWOCHENTAG: (seq % 7) + 1,
    UKATEGORIE: kat, UART: 5, UTYP1: typ, ULICHTVERH: seq % 3, USTRZUSTAND: 0,
    IstRad: rad, IstPKW: 1, IstFuss: fuss, IstKrad: 0, IstGkfz: 0, IstSonstige: sonst, ULAND: land,
  };
}

const LATEST = {
  abdeckung: { 11: [2018, 2019, 2020, 2021, 2022, 2023, 2025] },   // 2024 fehlt (erfunden)
  schluessel: { ULAND: { 11: "Berlin" } },
};

test("Gebietsgeometrie: Loch, Exklave, Fläche, Rand, Zoom", () => {
  const inside = containsFn(AREA);
  assert.equal(inside(...at(100, 100)), true);
  assert.equal(inside(...at(500, 500)), false, "im Loch");
  assert.equal(inside(...at(2100, 100)), true, "in der Exklave");
  assert.equal(inside(...at(1500, 100)), false, "zwischen den Teilen");
  // 1 km² − 0,04 km² + 0,04 km² = 1 km²
  assert.ok(Math.abs(areaKm2(AREA) - 1) < 0.005, String(areaKm2(AREA)));
  const b = bboxOf(AREA);
  const g = growBbox(b, 40);
  assert.ok(Math.abs(P.xy([g[0], g[1]])[0] - P.xy([b[0], b[1]])[0] + 40) < 0.5, "40 m nach Westen");
  const z = zoomForBbox(b);
  assert.ok(z > 12 && z < 15, String(z));
});

test("containsFn (Streifen-Index) = pointInGeometry, auch mit Löchern, Exklaven und Zacken", () => {
  // Stern mit 400 Zacken, Loch in der Mitte, Exklave — dazu 20.000 Zufallspunkte (fester Seed).
  const star = Array.from({ length: 801 }, (_, i) => {
    const a = (i / 800) * 2 * Math.PI;
    const r = i % 2 ? 0.01 : 0.004;
    return [LNG + r * Math.cos(a), LAT + r * Math.sin(a)];
  });
  star[800] = star[0];
  const hole = [[LNG - 0.001, LAT - 0.001], [LNG + 0.001, LAT - 0.001], [LNG + 0.001, LAT + 0.001], [LNG - 0.001, LAT + 0.001], [LNG - 0.001, LAT - 0.001]];
  const geom = { type: "MultiPolygon", coordinates: [[star, hole], AREA.coordinates[1]] };
  const fast = containsFn(geom);
  let seed = 42;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let hits = 0;
  for (let i = 0; i < 20_000; i++) {
    const x = LNG - 0.012 + rnd() * 0.05;
    const y = LAT - 0.012 + rnd() * 0.024;
    const want = pointInGeometry(x, y, geom);
    assert.equal(fast(x, y), want, `${x},${y}`);
    hits += want;
  }
  assert.ok(hits > 1000 && hits < 19_000, String(hits));
});

test("Zeile der Datei → Unfall: IstSonstige heißt im Modell IstSonstig", () => {
  const a = toAccident(row(1, 1, { sonst: 1, fuss: 1 }));
  assert.deepEqual(a.bet.sort(), ["IstFuss", "IstPKW", "IstSonstig"]);
  assert.equal(a.land, "11");
});

test("Report-Spalten gibt es alle in der veröffentlichten Datei (Fixture)", async () => {
  const file = await asyncBufferFromFile("tests/fixtures/export/unfallorte/unfallorte_2016-2025_2026-10-01.parquet");
  const names = new Set((await parquetMetadataAsync(file)).schema.slice(1).map((s) => s.name));
  for (const c of REPORT_COLUMNS) assert.ok(names.has(c), c);
});

test("Gebietsmodell: Zeitfenster, Loch, Exklave, Abdeckung", () => {
  const rows = [
    row(100, 100, { j: 2023, kat: 1, fuss: 1 }),
    row(150, 120, { j: 2024, kat: 2, rad: 1 }),
    row(900, 900, { j: 2025 }),
    row(500, 500, { j: 2024 }),          // im Loch
    row(2100, 100, { j: 2025 }),         // Exklave
    row(-20, 500, { j: 2025 }),          // Rand, außerhalb
    row(300, 300, { j: 2019 }),          // vor dem Fenster
    row(300, 300, { j: 2016 }),          // nur in der Datei, nicht in der Karte
  ];
  const AM = buildAreaModel({ rows, geometry: AREA, years: YEARS, dataYears: DATA_YEARS, latest: LATEST });
  const A = AM.accidents;
  assert.equal(A.n, 4);
  assert.equal(A.nSP, 2);
  assert.equal(A.nT, 1);
  assert.equal(A.fr, 2);
  assert.equal(A.all.length, 5, "alle Jahre der Karte im Gebiet, ohne 2016");
  assert.deepEqual(A.byYear[2019], { 1: 0, 2: 0, 3: 1 });
  assert.equal(A.byYear[2016], undefined);
  assert.ok(Math.abs(A.perYear - 4 / 3) < 1e-9);
  assert.deepEqual(AM.lands, ["11"]);
  assert.equal(AM.coverage.length, 1);
  assert.match(AM.coverage[0], /Berlin: für 2024/);
  assert.equal(ratePer10k(30, 3, 10_000), 10);
  assert.equal(ratePer10k(30, 3, 0), null);
});

test("Stellen: ohne Überlappung, ab 3 Unfällen, deterministisch, Rand zählt mit", () => {
  const rows = [];
  // A: 5 Unfälle an einem Knoten am Westrand, dazu 1 knapp außerhalb (10 m westlich).
  for (let i = 0; i < 5; i++) rows.push(row(5, 300, { kat: i === 0 ? 2 : 3 }));
  rows.push(row(-5, 300));
  // B: 30 m neben A, 4 Unfälle — überlappt A und fällt weg.
  for (let i = 0; i < 4; i++) rows.push(row(35, 300));
  // C: 3 Unfälle 300 m weiter; D: 2 Unfälle (unter der Schwelle).
  for (let i = 0; i < 3; i++) rows.push(row(400, 800, { typ: 6 }));
  for (let i = 0; i < 2; i++) rows.push(row(800, 200));
  const AM = buildAreaModel({ rows, geometry: AREA, years: YEARS, dataYears: DATA_YEARS });
  const s = AM.spots;
  assert.equal(s.length, 2, JSON.stringify(s));
  assert.equal(s[0].n, 6, "A: 5 + 1 knapp außerhalb (B liegt 30 m weg)");
  assert.equal(s[0].inside, 5);
  assert.equal(s[1].n, 3);
  assert.equal(s[1].typ, 6);
  assert.deepEqual(AM.spots, buildAreaModel({ rows: [...rows].reverse(), geometry: AREA, years: YEARS, dataYears: DATA_YEARS }).spots,
    "Reihenfolge der Zeilen ändert nichts");
  assert.deepEqual(topSpots([]), []);
});

test("Zahl je Stelle = Kreuzungs-Report mit Standardradius am selben Punkt", () => {
  const rows = [];
  for (let i = 0; i < 6; i++) rows.push(row(300 + i * 4, 300 + i * 3, { j: 2023 + (i % 3), kat: (i % 3) + 1 }));
  for (let i = 0; i < 3; i++) rows.push(row(330, 310));
  const AM = buildAreaModel({ rows, geometry: AREA, years: YEARS, dataYears: DATA_YEARS });
  const spot = AM.spots[0];
  const features = rows.map((r) => ({ type: "Point", coordinates: [r.XGCSWGS84, r.YGCSWGS84], properties: { ...r, IstSonstig: r.IstSonstige } }));
  const M = buildModel({ raw: { accidents: { status: "ok", features } }, sel: { kind: "k", lat: spot.lat, lng: spot.lng }, r: 25, years: YEARS, dataYears: DATA_YEARS });
  assert.equal(M.accidents.n, spot.n);
  assert.equal(M.accidents.nSP, spot.nSP);
  // Der Link der Tabelle trägt genau diese (gerundete) Stelle.
  assert.match(formatReportLink({ sel: { kind: "k", lat: spot.lat, lng: spot.lng }, years: YEARS }), new RegExp(`sel=k:${spot.lat.toFixed(5)},${spot.lng.toFixed(5)}&`));
});

// Was im Gebiets-Report nie vorkommen darf: Rechtsteil (wie report-views.test.js) und „Schwerpunkt".
const LEGAL = [/§/, /StVO/, /Rechtsberatung/, /Nr\. 6/, /Weg [ABC]/, /Kandidat/, /zuständig/i, /Landesregeln/, /Regelwerk/,
  /Brief/, /Behörde/, /Maßnahme/, /Tempo 30/, /Rechtliche Einordnung/, /Gegenargument/, /Schwerpunkt/i];

function view({ doc = null, rows } = {}) {
  const AM = buildAreaModel({ rows, geometry: AREA, years: YEARS, dataYears: DATA_YEARS, latest: LATEST, areaKm2: doc?.flaeche_km2 ?? null });
  return {
    st: { years: YEARS }, AM, doc, dataYears: DATA_YEARS, link: "https://example.org/report.html?rv=1&sel=ags:11000000", mapLink: "./index.html?v=2",
    warnings: [], today: "28.11.2026", citation: "Datenquelle: Unfallatlas …", latestVersion: "2026-10-03", meta: {}, mapWidth: 700,
  };
}

const ROWS = () => Array.from({ length: 40 }, (_, i) => row(50 + (i % 8) * 40, 100 + Math.floor(i / 8) * 150, { j: 2023 + (i % 3), kat: (i % 3) + 1, rad: i % 2 }));

test("Ansichten Gebiet und Gemeinde: kein Rechtsteil, Namen escaped, Kopf, Anhang", () => {
  const doc = {
    ags: "11000000", name: "Berlin <b>", bez: "Kreisfreie Stadt", kreis: { ags: "11000", name: "Berlin <b>", bez: "Kreisfreie Stadt" },
    land: { ags: "11", name: "Berlin" }, ewz: 3_700_000, flaeche_km2: 891.1, stand: "2025-12-31",
    quelle: { geometrie: "© BKG (2026) CC BY 4.0, Datenquellen: …", einwohner: "© BKG (2026) dl-de/by-2-0, Datenquellen: …", veraenderung: "verändert" },
  };
  for (const V of [view({ rows: ROWS() }), view({ rows: ROWS(), doc })]) {
    const html = renderAreaReport(V) + areaPrintDoc(V);
    for (const re of LEGAL) assert.doesNotMatch(html, re, String(re));
    assert.doesNotMatch(html, /<b>"/);
    assert.match(html, /Stellen mit den meisten Unfällen/);
    assert.match(html, /data-dl="geojson"/);
    assert.match(html, /Berlin: für 2024 enthält der Unfallatlas keine Daten/);
  }
  const g = renderAreaReport(view({ rows: ROWS() }));
  assert.match(g, /<h1>Gezeichnetes Gebiet<\/h1>/);
  assert.match(g, /Analyse-Report · Gebiet · 1,00 km²/);
  const a = renderAreaReport(view({ rows: ROWS(), doc }));
  assert.match(a, /<h1>Berlin &lt;b&gt;<\/h1>/);
  assert.match(a, /3\.700\.000 Einwohner \(31\.12\.2025\)/);
  assert.match(a, /Gebietsstand 31\.12\.2025/);
  assert.match(a, /je 10\.000 Einwohner und Jahr/);
  assert.match(a, /Stadtstaat eine einzige Gemeinde/);
  assert.match(a, /© BKG \(2026\) CC BY 4\.0/);
  const annex = areaAnnex(view({ rows: ROWS(), doc }));
  assert.equal(annex.auswahl.ags, "11000000");
  assert.equal(annex.unfaelle.n, 40);
});

test("Karte: Punkte bis DOTS_MAX, darüber ein Raster", () => {
  const few = renderAreaReport(view({ rows: ROWS() }));
  assert.equal((few.match(/<circle [^>]*var\(--sev/g) ?? []).length, 40);
  const many = Array.from({ length: DOTS_MAX + 1 }, (_, i) => row(10 + (i % 97) * 10, 10 + Math.floor(i / 97) * 10));
  const big = renderAreaReport(view({ rows: many }));
  assert.equal((big.match(/<circle [^>]*var\(--sev/g) ?? []).length, 0);
  assert.match(big, /je Zelle/);
});

test("Gemeinde: Steckbrief → Vorschau im Zeitfenster; Laden mit klaren Fehlern", async () => {
  const { loadMunicipality, windowSums } = await import("../../js/selection/municipalities.js");
  const doc = { ags: "09777118", unfaelle: { 2022: [1, 1, 1, 0], 2023: [0, 2, 5, 3], 2025: [1, 0, 4, 2] } };
  assert.deepEqual(windowSums(doc, YEARS), { n: 12, nSP: 3, fr: 5 });
  assert.deepEqual(windowSums(doc, null), { n: 15, nSP: 5, fr: 5 });
  assert.deepEqual(windowSums({}, YEARS), { n: 0, nSP: 0, fr: 0 });

  await assert.rejects(loadMunicipality("123"), /Ungültiger Gemeindeschlüssel/);
  const urls = [];
  const ok = (body) => async (url) => { urls.push(url); return { ok: true, status: 200, json: async () => body }; };
  assert.equal((await loadMunicipality("09777118", { fetchImpl: ok(doc) })).ags, "09777118");
  assert.equal(urls[0], "https://tiles.vizsim.de/file/unfallkarte-data-v2/admin/municipalities/09777118.json", "ohne data/-Baum direkt B2");
  await loadMunicipality("09777118", { fetchImpl: ok(doc) });
  assert.equal(urls.length, 1, "einmal je Sitzung");
  const gone = async () => ({ ok: false, status: 404 });
  await assert.rejects(loadMunicipality("16077001", { fetchImpl: gone }), /gibt es im Gebietsstand der Karte nicht/);
  await assert.rejects(loadMunicipality("16077001", { fetchImpl: gone }), /Gebietsstand/, "Fehler bleiben nicht im Cache hängen");
});
