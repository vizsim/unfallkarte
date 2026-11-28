// Analyse-Report für ein gezeichnetes Gebiet (sel=g:) mit der Export-Fixture
// (tests/fixtures/export/, synthetische Unfälle in Kreuzberg, Köln, Hamburg …) — ohne Netz zu
// data.vizsim.de. Die erwarteten Zahlen rechnet der Test selbst aus der Fixture-Datei
// (hyparquet in Node): Report = Punkt-in-Polygon über dieselben Zeilen.
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { asyncBufferFromFile, parquetReadObjects } from "hyparquet";
import { decompress } from "fzstd";
import { encodeAreaPolyline } from "../../js/utils/linkCodec.js";
import { containsFn } from "../../js/selection/areaGeometry.js";
import { windowSums } from "../../js/selection/municipalities.js";
import { expectNoErrors, parseExportCSV, serveExportFixture } from "./helpers.js";

const FIXTURE = "tests/fixtures/export/unfallorte/unfallorte_2016-2025_2026-10-01.parquet";
// Kreuzberg mit dem Kottbusser Tor (dicht) und einem Teil der Streuung drumherum.
const AREA = { type: "Polygon", coordinates: [[[13.405, 52.492], [13.428, 52.492], [13.428, 52.507], [13.405, 52.507], [13.405, 52.492]]] };
const YEARS = { from: 2023, to: 2025 };
const QUERY = `rv=1&sel=g:${encodeAreaPolyline(AREA)}&jahr=23-25`;
const compressors = { ZSTD: (input, outputLength) => decompress(input, new Uint8Array(outputLength)) };
const LEGAL_TEXT = /§|StVO|Rechtsberatung|Nr\. 6|Weg [ABC]\b|Kandidat|zuständig|Landesregeln|Regelwerk|Brief|Maßnahme|Rechtliche Einordnung|Gegenargument|Schwerpunkt/;

async function expected() {
  const file = await asyncBufferFromFile(FIXTURE);
  const rows = await parquetReadObjects({ file, columns: ["UJAHR", "UKATEGORIE", "XGCSWGS84", "YGCSWGS84"], compressors });
  const inside = containsFn(AREA);
  const win = rows.filter((r) => r.UJAHR >= YEARS.from && r.UJAHR <= YEARS.to && inside(r.XGCSWGS84, r.YGCSWGS84));
  return { n: win.length, nSP: win.filter((r) => r.UKATEGORIE <= 2).length };
}

async function openAreaReport(page, query = QUERY) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/i.test(m.text())) errors.push(m.text()); });
  const log = await serveExportFixture(page);
  await page.goto(`/report.html?${query}`);
  await page.waitForFunction(() => ["true", "error", "confirm"].includes(document.documentElement.dataset.reportReady), null, { timeout: 60_000 });
  expect(await page.evaluate(() => document.documentElement.dataset.reportReady)).toBe("true");
  return { errors, log };
}

test("Gebiet aus dem Link: Zahlen = Punkt-in-Polygon über die Datei, Stellen, kein Rechtsteil", async ({ page }) => {
  const want = await expected();
  expect(want.n, "Fixture: Unfälle im Gebiet").toBeGreaterThan(50);
  const { errors, log } = await openAreaReport(page);

  await expect(page.locator("#view-report h1")).toHaveText("Gezeichnetes Gebiet");
  await expect(page.locator("#view-report .eyebrow").first()).toHaveText(/^Analyse-Report · Gebiet · \d/);
  const got = await page.evaluate(() => { const A = window.__report.app.E.AM.accidents; return { n: A.n, nSP: A.nSP }; });
  expect(got).toEqual(want);
  await expect(page.locator("details.sec .no")).toHaveText(["2", "3", "4"]);
  expect(await page.locator("#view-report").innerText()).not.toMatch(LEGAL_TEXT);
  // Nur Teile der Datei gelesen (Range), nie die ganze Datei.
  expect(log.filter((l) => l.name.endsWith(".parquet") && !l.range), "Parquet ohne Range gelesen").toHaveLength(0);

  // Stellen: die erste liegt am Kottbusser Tor, der Link öffnet den Kreuzungs-Report dort.
  const first = page.locator("details.sec").nth(1).locator("tbody tr").first();
  const href = await first.locator("a", { hasText: "Kreuzung analysieren" }).getAttribute("href");
  expect(href).toMatch(/^\.\/report\.html\?rv=1&sel=k:52\.\d{5},13\.\d{5}&jahr=23-25$/);
  const [, lat, lng] = /k:([\d.]+),([\d.]+)/.exec(href).map(Number);
  expect(Math.abs(lat - 52.499)).toBeLessThan(0.0006);
  expect(Math.abs(lng - 13.4183)).toBeLessThan(0.0008);

  // „In der Karte" trägt das Gebiet wieder als sel=g: (gleiche Zeichenkette).
  const mapHref = await page.locator("a.btn", { hasText: "In der Karte" }).getAttribute("href");
  expect(new URL(mapHref).searchParams.get("sel")).toBe(decodeURIComponent(`g:${encodeAreaPolyline(AREA)}`));
  // Brief gibt es für Gebiete nicht; der Link in der Adresszeile ist der Report-Link.
  await expect(page.locator("#tab-brief")).toBeHidden();
  expect(new URL(page.url()).search).toBe(`?${QUERY}`);
  expectNoErrors(errors);
});

test("Gebiet: Jahre ändern rechnet neu, Download = Unfälle im Gebiet und Zeitfenster, Druck", async ({ page }) => {
  const { errors } = await openAreaReport(page);
  const n = await page.evaluate(() => window.__report.app.E.AM.accidents.n);
  await page.locator("#rep-from").selectOption("2021");
  await expect.poll(() => page.evaluate(() => window.__report.app.E.AM.accidents.n)).toBeGreaterThan(n);
  expect(new URL(page.url()).searchParams.get("jahr")).toBe("21-25");
  await page.locator("#rep-from").selectOption("2023");
  await expect.poll(() => page.evaluate(() => window.__report.app.E.AM.accidents.n)).toBe(n);

  await page.locator("details.sec").last().locator("summary").first().click();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator('[data-dl="csv"]').click()]);
  const rows = parseExportCSV(readFileSync(await dl.path(), "utf8"));
  expect(rows).toHaveLength(n);
  expect(rows.every((r) => ["2023", "2024", "2025"].includes(r.UJAHR))).toBe(true);
  expect(Object.keys(rows[0])).toContain("unfall_id");

  await page.locator('[data-go="pdf"]').first().click();
  await expect(page.locator("#view-pdf article.doc h1")).toHaveText("Gezeichnetes Gebiet");
  await expect(page.locator("#view-pdf article.doc")).toContainText("Stellen mit den meisten Unfällen");
  expect(await page.locator("#view-pdf").innerText()).not.toMatch(LEGAL_TEXT);
  expectNoErrors(errors);
});

test("Gebiet ohne Unfälle und kaputter Gebietslink: kein Absturz", async ({ page }) => {
  const empty = { type: "Polygon", coordinates: [[[8.0, 49.0], [8.01, 49.0], [8.01, 49.01], [8.0, 49.0]]] };
  const { errors } = await openAreaReport(page, `rv=1&sel=g:${encodeAreaPolyline(empty)}&jahr=23-25`);
  expect(await page.evaluate(() => window.__report.app.E.AM.accidents.n)).toBe(0);
  await expect(page.locator("details.sec").nth(1)).toContainText("Keine Stelle mit 3 oder mehr Unfällen");
  expectNoErrors(errors);

  await page.goto("/report.html?rv=1&sel=g:_p~iF&jahr=23-25");
  await expect(page.locator(".empty-state h2")).toHaveText("Noch keine Stelle gewählt");
  await expect(page.locator(".empty-state .notice")).toContainText("beschädigt");
});

/** Erfundene Gemeinde mit dem Umriss von AREA; der Steckbrief wie in admin.py aus der Fixture. */
async function fixtureMunicipality() {
  const file = await asyncBufferFromFile(FIXTURE);
  const rows = await parquetReadObjects({ file, columns: ["UJAHR", "UKATEGORIE", "IstFuss", "IstRad", "XGCSWGS84", "YGCSWGS84"], compressors });
  const inside = containsFn(AREA);
  const unfaelle = {};
  for (const r of rows.filter((x) => inside(x.XGCSWGS84, x.YGCSWGS84))) {
    const y = (unfaelle[r.UJAHR] ??= [0, 0, 0, 0]);
    y[r.UKATEGORIE - 1] += 1;
    if (r.IstFuss === 1 || r.IstRad === 1) y[3] += 1;
  }
  return {
    ags: "11000000", name: "Berlin", bez: "Kreisfreie Stadt",
    kreis: { ags: "11000", name: "Berlin", bez: "Kreisfreie Stadt" }, land: { ags: "11", name: "Berlin" },
    ewz: 3_700_000, flaeche_km2: 891.12, stand: "2025-12-31", bbox: [13.405, 52.492, 13.428, 52.507], unfaelle,
    quelle: { geometrie: "© BKG (2026) CC BY 4.0, Datenquellen: …", einwohner: "© BKG (2026) dl-de/by-2-0, Datenquellen: …", veraenderung: "Daten verändert: …" },
    geometry: AREA,
  };
}

test("Gemeinde aus dem Link: Umriss aus der JSON, Kopf mit Einwohnern, Zahlen = Steckbrief der Pipeline", async ({ page }) => {
  const doc = await fixtureMunicipality();
  await page.route(/\/admin\/municipalities\/11000000\.json$/, (route) => route.fulfill({
    status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(doc),
  }));
  const { errors } = await openAreaReport(page, "rv=1&sel=ags:11000000&jahr=23-25");
  await expect(page.locator("#view-report h1")).toHaveText("Berlin");
  await expect(page.locator("#view-report .eyebrow").first()).toHaveText("Analyse-Report · Gemeinde · 891,1 km²");
  await expect(page.locator("#view-report .metaline").first()).toContainText("3.700.000 Einwohner (31.12.2025)");
  await expect(page.locator(".notice")).toContainText("Stadtstaat eine einzige Gemeinde");
  await expect(page.locator(".glance")).toContainText("je 10.000 Einwohner und Jahr");
  // Vorschau in der Karte (Steckbrief) und Report (Datei, Punkt-in-Polygon) zählen gleich.
  const n = await page.evaluate(() => window.__report.app.E.AM.accidents.n);
  expect(n).toBe(windowSums(doc, YEARS).n);
  expect(await page.locator("#view-report").innerText()).not.toMatch(LEGAL_TEXT);
  await page.locator("details.sec").last().locator("summary").first().click();
  await expect(page.locator("details.sec").last()).toContainText("© BKG (2026) CC BY 4.0");
  // In die Karte nur als Ausschnitt (eine Gemeinde ist kein gezeichnetes Gebiet).
  const mapHref = await page.locator("a.btn", { hasText: "In der Karte" }).getAttribute("href");
  expect(new URL(mapHref).searchParams.get("sel")).toBeNull();
  expect(new URL(mapHref).searchParams.get("map")).toMatch(/^1[34]\.\d\d\/52\.49\d+\/13\.41\d+$/);
  expectNoErrors(errors);
});

test("Gemeinde, die es nicht (mehr) gibt: verständliche Meldung statt Absturz", async ({ page }) => {
  await page.route(/\/admin\/municipalities\/16077001\.json$/, (route) => route.fulfill({ status: 404, body: "" }));
  await serveExportFixture(page);
  await page.goto("/report.html?rv=1&sel=ags:16077001&jahr=23-25");
  await page.waitForFunction(() => ["true", "error"].includes(document.documentElement.dataset.reportReady));
  await expect(page.locator("#view-report .notice")).toContainText("gibt es im Gebietsstand der Karte nicht");
});
