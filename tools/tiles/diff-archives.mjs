// diff-archives.mjs — zwei PMTiles-Archive Kachel für Kachel DEKODIERT vergleichen (MVT oder MLT):
// dieselben Kacheln, je Layer dieselben Features in derselben Reihenfolge (Geometrietyp, Geometrie,
// Attribute, id), dazu Kopf und `vector_layers` der Metadaten (die prüft contract.spec.js gegen das
// Frontend). Für Werkzeug- und Formatwechsel: tippecanoe → manby, MVT → MLT (docs/TODO.md).
//
//   node tools/tiles/diff-archives.mjs <a.pmtiles> <b.pmtiles> [--show=5] [--ignore-number-type]
//                                      [--mlt-decoder=<…/node_modules/@maplibre/mlt>]
//
// --ignore-number-type: Text, der genau eine Zahl ist ("5239940"), gilt als diese Zahl, und in den
// vector_layers zählen nur die Feldnamen. Für tippecanoe < 2.81, das FlatGeobuf-Ganzzahlen als Text
// schrieb („Read FlatGeobuf integer and float properties as numbers", 2.81.0) — so lässt sich
// zeigen, dass sich gegenüber einem alten Archiv NUR der Typ ändert.
//
// Exit 0 = gleich, 1 = Abweichungen. Kacheln mit gleichen Bytes nach dem Entpacken gelten ohne
// Dekodieren als gleich. „Nur Reihenfolge" = je Layer dieselben Features, anders sortiert — zählt
// als Abweichung (die Zeichenreihenfolge ändert sich), wird aber getrennt ausgewiesen.
// Normalisiert wird nur, was das Format vorgibt: MLT-Typen (Multi-*) auf Punkt/Linie/Fläche,
// Schlusspunkt geschlossener Ringe, fehlende Attribute = null. BigInt wird als Abweichung gemeldet.
// --mlt-decoder=<Paket-Ordner von @maplibre/mlt>: MLT mit einem ANDEREN Decoder lesen, etwa dem
// eines fremden Projekts, das dieselbe Datei lädt (routing_bulk: MapLibre 6.3 mit mlt 1.1.12).
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { decodeTile as ownDecodeTile, readArchive, TILE_TYPE_MLT, TILE_TYPE_MVT } from "../mlt/lib.mjs";

const { VectorTile } = await import("@mapbox/vector-tile");
const { PbfReader } = await import("pbf");
const { tileIdToZxy } = await import("pmtiles");

const args = process.argv.slice(2);
const [pathA, pathB] = args.filter((a) => !a.startsWith("--"));
const SHOW = Number(args.find((a) => a.startsWith("--show="))?.slice(7) ?? 5);
const LOOSE = args.includes("--ignore-number-type");
const DECODER_DIR = args.find((a) => a.startsWith("--mlt-decoder="))?.slice(14);
const decodeTile = DECODER_DIR
  ? (await import(pathToFileURL(join(DECODER_DIR, JSON.parse(readFileSync(join(DECODER_DIR, "package.json"))).main ?? "index.js")).href)).decodeTile
  : ownDecodeTile;
const decoderLabel = DECODER_DIR ? `@maplibre/mlt ${JSON.parse(readFileSync(join(DECODER_DIR, "package.json"))).version}` : "eigener Decoder";
if (!pathA || !pathB) {
  console.error("node tools/tiles/diff-archives.mjs <a.pmtiles> <b.pmtiles> [--show=5] [--ignore-number-type]");
  process.exit(2);
}

// ---------------------------------------------------------------- Kachel → vergleichbare Form
const KIND_MVT = { 1: "point", 2: "line", 3: "polygon" };
const KIND_MLT = { 0: "point", 1: "line", 2: "polygon", 3: "point", 4: "line", 5: "polygon" };

function geometry(kind, coords) {
  if (kind === "point") return coords.flat().map((p) => [p.x, p.y]);  // Multi-Punkte: eine Liste
  return coords.map((ring) => {
    const r = ring.map((p) => [p.x, p.y]);
    const closed = r.length > 1 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1];
    if (kind === "polygon" && closed) r.pop();
    return r;
  });
}

const numericText = (v) => typeof v === "string" && v !== "" && String(Number(v)) === v;
const value = (v) => (typeof v === "bigint" ? `BigInt(${v})` : LOOSE && numericText(v) ? Number(v) : v);
const props = (o) => Object.keys(o ?? {}).filter((k) => o[k] !== null && o[k] !== undefined)
  .sort().map((k) => [k, value(o[k])]);
const id = (v) => (v === undefined || v === null ? null : value(v));

/** Kachel → [{ name, extent, features: [JSON je Feature] }] in Kachel-Reihenfolge. */
function decode(bytes, tileType) {
  if (tileType === TILE_TYPE_MVT) {
    const tile = new VectorTile(new PbfReader(bytes));
    return Object.values(tile.layers).map((layer) => {
      const features = [];
      for (let i = 0; i < layer.length; i++) {
        const f = layer.feature(i);
        const kind = KIND_MVT[f.type];
        features.push(JSON.stringify([kind, id(f.id), geometry(kind, f.loadGeometry()), props(f.properties)]));
      }
      return { name: layer.name, extent: layer.extent, features };
    });
  }
  if (tileType === TILE_TYPE_MLT) {
    return decodeTile(new Uint8Array(bytes)).map((table) => ({
      name: table.name,
      extent: table.extent,
      features: table.getFeatures().map((f) => {
        const kind = KIND_MLT[f.geometry.type];
        return JSON.stringify([kind, id(f.id), geometry(kind, f.geometry.coordinates), props(f.properties)]);
      }),
    }));
  }
  throw new Error(`Kacheltyp ${tileType} nicht unterstützt`);
}

/** null = gleich; "order" = nur Reihenfolge; sonst die erste Abweichung als Text. Die Reihenfolge
 *  der LAYER einer Kachel zählt nicht (MapLibre zeichnet nach Style-Layern; tile-join ordnet nach den
 *  Bytes der Eingaben) — sie wird nur gezählt. Die der FEATURES zählt (Zeichenreihenfolge). */
let layerOrderOnly = 0;
function compare(a, b) {
  const names = (t) => t.map((l) => l.name).sort().join(",");
  if (names(a) !== names(b)) return `Layer ${names(b)} statt ${names(a)}`;
  if (a.map((l) => l.name).join() !== b.map((l) => l.name).join()) layerOrderOnly++;
  let orderOnly = false;
  for (const la of a) {
    const lb = b.find((l) => l.name === la.name);
    if (la.extent !== undefined && lb.extent !== undefined && la.extent !== lb.extent) {
      return `${la.name}: extent ${lb.extent} statt ${la.extent}`;
    }
    if (la.features.length !== lb.features.length) {
      return `${la.name}: ${lb.features.length} statt ${la.features.length} Features`;
    }
    const k = la.features.findIndex((f, j) => f !== lb.features[j]);
    if (k < 0) continue;
    const sorted = (fs) => [...fs].sort().join("\n");
    if (sorted(la.features) === sorted(lb.features)) { orderOnly = true; continue; }
    const [fa, fb] = [JSON.parse(la.features[k]), JSON.parse(lb.features[k])];
    const what = ["Typ", "id", "Geometrie", "Attribute"].filter((_, j) => JSON.stringify(fa[j]) !== JSON.stringify(fb[j]));
    const detail = what.includes("Attribute") ? ` ${JSON.stringify(fb[3])} statt ${JSON.stringify(fa[3])}` : "";
    return `${la.name}#${k}: ${what.join("+")} weicht ab${detail.slice(0, 300)}`;
  }
  return orderOnly ? "order" : null;
}

// ---------------------------------------------------------------- Archive
function tilesOf(archive) {
  const map = new Map();
  for (const e of archive.entries) for (let r = 0; r < e.runLength; r++) map.set(e.tileId + r, e);
  return map;
}

const A = readArchive(pathA);
const B = readArchive(pathB);
const out = [];
let differences = 0;

const mb = (n) => `${(n / 1e6).toFixed(1)} MB`;
out.push(`A ${pathA} (${mb(statSync(pathA).size)})`, `B ${pathB} (${mb(statSync(pathB).size)})`);
if (DECODER_DIR) out.push(`MLT-Decoder: ${decoderLabel} (${DECODER_DIR})`);

// Kopf
const HEAD = ["tileType", "tileCompression", "minZoom", "maxZoom", "minLon", "minLat", "maxLon", "maxLat", "centerZoom"];
const headDiff = HEAD.filter((k) => A.header[k] !== B.header[k]);
for (const k of headDiff) out.push(`Kopf ${k}: ${B.header[k]} statt ${A.header[k]}`);
differences += headDiff.filter((k) => !["tileType", "tileCompression"].includes(k)).length;

// Metadaten: vector_layers sind Vertrag, der Rest nur zur Info (generator u. ä. weichen erwartbar ab)
const fieldsOf = (l) => (LOOSE ? Object.keys(l.fields ?? {}).sort() : Object.fromEntries(Object.entries(l.fields ?? {}).sort()));
const layersOf = (m) => JSON.stringify((m.vector_layers ?? []).map((l) => ({ ...l, fields: fieldsOf(l) }))
  .sort((x, y) => x.id.localeCompare(y.id)));
if (layersOf(A.metadata) !== layersOf(B.metadata)) {
  differences++;
  out.push(`Metadaten vector_layers weichen ab:\n  A ${layersOf(A.metadata).slice(0, 600)}\n  B ${layersOf(B.metadata).slice(0, 600)}`);
}
const keys = (m) => Object.keys(m).sort().join(",");
if (keys(A.metadata) !== keys(B.metadata)) out.push(`Info: Metadaten-Schlüssel A [${keys(A.metadata)}] B [${keys(B.metadata)}]`);

// Kacheln
const ta = tilesOf(A);
const tb = tilesOf(B);
const zooms = new Map();
const z = (tid) => tileIdToZxy(tid)[0];
const stat = (zoom) => zooms.get(zoom) ?? zooms.set(zoom, { a: 0, b: 0, bytesA: 0, bytesB: 0, sameBytes: 0, equal: 0, order: 0, diff: 0, missing: 0, extra: 0 }).get(zoom);
const shown = [];
for (const [tid, e] of ta) {
  const s = stat(z(tid));
  s.a++; s.bytesA += e.length;
  const eb = tb.get(tid);
  if (!eb) { s.missing++; if (shown.length < SHOW) shown.push(`${tileIdToZxy(tid).join("/")}: fehlt in B`); continue; }
  const [ba, bb] = [A.tile(e), B.tile(eb)];
  if (A.header.tileType === B.header.tileType && Buffer.compare(ba, bb) === 0) { s.sameBytes++; continue; }
  const r = compare(decode(ba, A.header.tileType), decode(bb, B.header.tileType));
  if (r === null) s.equal++;
  else if (r === "order") s.order++;
  else { s.diff++; if (shown.length < SHOW) shown.push(`${tileIdToZxy(tid).join("/")}: ${r}`); }
}
for (const [tid, e] of tb) {
  const s = stat(z(tid));
  s.b++; s.bytesB += e.length;
  if (!ta.has(tid)) { s.extra++; if (shown.length < SHOW) shown.push(`${tileIdToZxy(tid).join("/")}: nur in B`); }
}

out.push("z  Kacheln A/B  gleiche Bytes  dekodiert gleich  nur Reihenfolge  abweichend  fehlt/extra  gespeichert A → B");
let sum = { a: 0, bytesA: 0, bytesB: 0 };
for (const [zoom, s] of [...zooms].sort((x, y) => x[0] - y[0])) {
  differences += s.order + s.diff + s.missing + s.extra;
  sum = { a: sum.a + s.a, bytesA: sum.bytesA + s.bytesA, bytesB: sum.bytesB + s.bytesB };
  const pct = s.bytesA ? ` (${(((s.bytesB / s.bytesA) - 1) * 100).toFixed(1)} %)` : "";
  out.push(`${String(zoom).padStart(2)} ${`${s.a}/${s.b}`.padStart(12)} ${String(s.sameBytes).padStart(13)} ${String(s.equal).padStart(17)} `
    + `${String(s.order).padStart(16)} ${String(s.diff).padStart(11)} ${`${s.missing}/${s.extra}`.padStart(12)}  ${mb(s.bytesA)} → ${mb(s.bytesB)}${pct}`);
}
if (layerOrderOnly) out.push(`Info: in ${layerOrderOnly} Kacheln stehen die Layer in anderer Reihenfolge (zählt nicht)`);
if (shown.length) out.push("Erste Abweichungen:", ...shown.map((s) => `  ${s}`));
out.push(differences === 0
  ? `GLEICH: ${sum.a} Kacheln, gespeichert ${mb(sum.bytesA)} → ${mb(sum.bytesB)}`
  : `ABWEICHEND: ${differences} Befunde (Kopf, Metadaten, Kacheln)`);
console.log(out.join("\n"));
A.close(); B.close();
process.exit(differences === 0 ? 0 : 1);
