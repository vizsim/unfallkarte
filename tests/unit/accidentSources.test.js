// Vertragstest OHNE Browser: `npm run test:unit` (node --test).
//
// Die Unfall-Quellen kommen bewusst ohne Manifest aus — ihre Dateinamen stehen als
// Konstante im Frontend (ACCIDENT_SOURCES). Damit hat der Pfad zwei Fetches weniger,
// handelt sich aber eine Gefahr ein: benennt die Pipeline eine Datei um, merkt das
// Frontend es erst an einer leeren Karte. Dieser Test hält beide Seiten zusammen.
//
// Der Import funktioniert browserlos, weil resolveSources.js auf oberster Ebene nichts
// Browsereigenes anfasst (`location` steckt in einer Funktion hinter globalThis?.).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { ACCIDENT_SOURCES, LAZY_ACCIDENT_SOURCES, sourceEncoding } from "../../js/mapdata/resolveSources.js";

// Auch die erst bei Bedarf angelegten Unfall-Quellen (Merkmals-Cluster) folgen dem Vertrag.
const ALL = { ...ACCIDENT_SOURCES, ...LAZY_ACCIDENT_SOURCES };

const YAML = new URL("../../pipeline/config/sources.yaml", import.meta.url);

/**
 * Minimal-Parser: liest `<key>:`-Werte (z. B. file, encoding) je Datensatz-Block aus sources.yaml.
 * Bewusst kein YAML-Paket — `npm run test:unit` soll ohne Abhängigkeiten laufen, und
 * gebraucht wird genau eine Sorte Zeile (zwei Ebenen Einrückung, keine Anker/Listen).
 */
function fieldFromSourcesYaml(key) {
  const values = {};
  let current = null;
  const pattern = new RegExp(`^ {4}${key}:\\s*"?([^"\\s]+)"?\\s*$`);
  for (const line of readFileSync(YAML, "utf8").split("\n")) {
    const dataset = line.match(/^ {2}([A-Za-z0-9_]+):\s*$/);
    if (dataset) { current = dataset[1]; continue; }
    const value = line.match(pattern);
    if (value && current) values[current] = value[1];
  }
  return values;
}
const filesFromSourcesYaml = () => fieldFromSourcesYaml("file");

test("Dateinamen der Unfall-Quellen stimmen mit sources.yaml überein", () => {
  const files = filesFromSourcesYaml();
  // Der Parser selbst muss etwas gefunden haben, sonst wäre der Test still immer grün.
  assert.ok(Object.keys(files).length > 5, `sources.yaml lieferte nur ${Object.keys(files).length} Einträge`);

  for (const [sourceId, { manifestId, file }] of Object.entries(ALL)) {
    assert.equal(
      files[manifestId], file,
      `Quelle "${sourceId}": Frontend sagt "${file}", sources.yaml sagt "${files[manifestId]}"`,
    );
  }
});

// Das Format der Unfall-Quellen steht (anders als bei den Kontext-Ebenen) im Code: es muss zu
// `encoding` in sources.yaml passen, sonst liest MapLibre MLT als MVT oder umgekehrt.
test("Kachelformat der Unfall-Quellen stimmt mit sources.yaml überein", () => {
  const encodings = fieldFromSourcesYaml("encoding");
  assert.ok(Object.values(encodings).includes("mlt"), "sources.yaml lieferte kein encoding: mlt");
  for (const [sourceId, { manifestId, encoding }] of Object.entries(ALL)) {
    assert.equal(encoding, encodings[manifestId],
      `Quelle "${sourceId}": Frontend sagt encoding ${encoding}, sources.yaml ${encodings[manifestId]}`);
  }
});

test("jede Unfall-Quelle nennt eine Manifest-ID, die es in sources.yaml gibt", () => {
  const files = filesFromSourcesYaml();
  for (const [sourceId, { manifestId }] of Object.entries(ALL)) {
    assert.ok(manifestId in files, `Quelle "${sourceId}" zeigt auf unbekanntes Dataset "${manifestId}"`);
  }
});

// Kontext-Ebenen nehmen Dateinamen UND Format aus dem Manifest (sources.yaml -> manifest.json ->
// addSource). Nur "mlt" darf durchkommen; ein Tippfehler oder ein unbekanntes Format soll MVT
// bleiben, statt MapLibre ein Format vorzusetzen, das es nicht kennt.
test("sourceEncoding reicht nur mlt durch", () => {
  assert.equal(sourceEncoding({ file: "osm/x_mlt.pmtiles", encoding: "mlt" }), "mlt");
  assert.equal(sourceEncoding({ file: "osm/x.pmtiles" }), undefined);
  assert.equal(sourceEncoding({ file: "osm/x.pmtiles", encoding: "MLT" }), undefined);
  assert.equal(sourceEncoding({ file: "osm/x.pmtiles", encoding: "mvt" }), undefined);
  assert.equal(sourceEncoding(undefined), undefined);
});
