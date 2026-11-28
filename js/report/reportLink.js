// reportLink.js — Report-Link <-> Auswahl. REIN: kein DOM, kein window (wie permalinkFormat.js),
// damit `npm run test:unit` es browserlos prüfen kann.
//
//   report.html?rv=1&sel=<art>:<daten>[&r=<m>][&b=<m>][&jahr=<jj-jj>][&land=<xx>][&rw=<version>][&map=<z/lat/lng>]
//
// Vertrag mit geteilten Links (Konzept § 3.2): benannte Parameter, Kürzel werden NIE neu
// vergeben, nur ergänzt. Eigene Eingaben (Rolle, Beobachtung, Name) stehen nie im Link.
// Anders als der Karten-Permalink schreibt der Report `jahr` IMMER aus: ein Link, den jemand
// einer Behörde schickt, soll auch nach dem nächsten Datenjahr dieselben Zahlen zeigen.
//
// Jahre (17-19_25) und Gebiete (Polyline) kodiert wie der Karten-Permalink — aus linkCodec.js.
// Bewusst NICHT aus permalinkFormat.js: das hängt an der Layer-Registry, und die Registry-Popups
// importieren diesen Link (Einstiege aus der Karte) — der Kreis ließ im Bündel
// `registryPermalinkKeys` undefiniert. tests/unit/report-link.test.js hält beide Links gleich.
import { decodeAreaPolyline, decodePolyline, encodeAreaPolyline, encodePolyline, packYears, unpackYears } from "../utils/linkCodec.js";

export { decodePolyline, encodePolyline, unpackYears };

export const REPORT_LINK_VERSION = "1";

/** Auswahlarten. `k`, `e` und `g` sind umgesetzt, `s`/`ags` sind reserviert (Stufe 2/3). */
export const SEL_KINDS = { k: "kreuzung", e: "einrichtung", s: "strassenzug", g: "gebiet", ags: "gemeinde" };
export const SUPPORTED_KINDS = ["k", "e", "g"];
/** Flächen statt Stellen: eigener Report (areaModel.js), ohne Radius und ohne Rechtsteil. */
export const AREA_KINDS = ["g", "ags"];

/** Radius je Art (Konzept § 3.3): Kreuzung 15–100 m, Einrichtung 50–300 m. */
export const RADIUS = { k: { def: 25, min: 15, max: 100 }, e: { def: 150, min: 50, max: 300 } };
export const BUFFER = { def: 20, min: 15, max: 50 };

export const LAND_CODES = ["bw", "by", "be", "bb", "hb", "hh", "he", "mv", "ni", "nw", "rp", "sl", "sn", "st", "sh", "th"];

const OID = /^(node|way|relation)\/\d{1,15}$/;
const NUM = /^-?\d{1,3}(\.\d+)?$/;
// Grober Rahmen um Deutschland: außerhalb gibt es keine Daten, der Link ist aber nicht kaputt.
const DE_BBOX = { minLat: 47.2, maxLat: 55.1, minLng: 5.8, maxLng: 15.1 };

const round5 = (v) => Number(v).toFixed(5);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function parseLatLng(raw, warnings) {
  const [a, b, ...rest] = String(raw).split(",");
  if (rest.length || !NUM.test(a ?? "") || !NUM.test(b ?? "")) return null;
  const lat = Number(a);
  const lng = Number(b);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat < DE_BBOX.minLat || lat > DE_BBOX.maxLat || lng < DE_BBOX.minLng || lng > DE_BBOX.maxLng) {
    warnings.push("Die Koordinate liegt außerhalb Deutschlands – dort gibt es keine Daten.");
  }
  return { lat, lng };
}

function parseSel(raw, warnings) {
  if (!raw) return null;
  const idx = raw.indexOf(":");
  if (idx < 1) return null;
  const kind = raw.slice(0, idx);
  const data = raw.slice(idx + 1);
  if (kind === "k") {
    const p = parseLatLng(data, warnings);
    return p && { kind, ...p };
  }
  if (kind === "e") {
    const [oid, at] = data.split("@");
    const p = at != null ? parseLatLng(at, warnings) : null;
    if (!OID.test(oid ?? "") || !p) return null;
    return { kind, oid, ...p };
  }
  if (kind === "s") {
    try {
      const pts = decodePolyline(data);
      return pts.length >= 2 ? { kind, points: pts } : null;
    } catch {
      return null;
    }
  }
  if (kind === "g") {
    // Gleiche Zeichenkette wie `sel=g:` im Karten-Permalink (linkCodec.js).
    const geometry = decodeAreaPolyline(data);
    if (!geometry) return null;
    const [lng, lat] = geometry.coordinates[0][0];
    if (lat < DE_BBOX.minLat || lat > DE_BBOX.maxLat || lng < DE_BBOX.minLng || lng > DE_BBOX.maxLng) {
      warnings.push("Das Gebiet liegt außerhalb Deutschlands – dort gibt es keine Daten.");
    }
    return { kind, geometry };
  }
  if (kind === "ags") return /^\d{8}$/.test(data) ? { kind, ags: data } : null;
  return null;
}

/**
 * Link lesen. Liefert immer ein Objekt; `sel` ist null, wenn der Link keine (gültige) Auswahl
 * trägt — dann zeigt die Seite die Auswahlkarte. `warnings` sind für die Nutzerin gedacht.
 * @param {string} search  location.search (mit oder ohne "?")
 * @param {{ years?: number[] }} [opts]  verfügbare Datenjahre (für Voreinstellung und Grenzen)
 */
export function parseReportLink(search, { years = [] } = {}) {
  const params = new URLSearchParams(String(search ?? "").replace(/^\?/, ""));
  const warnings = [];
  const version = params.get("rv");
  if (version != null && version !== REPORT_LINK_VERSION) {
    warnings.push(`Unbekannte Link-Version rv=${version} – gelesen wird, was bekannt ist.`);
  }

  const rawSel = params.get("sel");
  const sel = parseSel(rawSel, warnings);
  if (rawSel && !sel) warnings.push("Die Auswahl im Link ist unvollständig oder beschädigt.");
  if (sel && !SUPPORTED_KINDS.includes(sel.kind)) {
    warnings.push(`Auswahlart „${SEL_KINDS[sel.kind]}“ kommt erst in einer späteren Stufe.`);
  }

  let r = null;
  if (sel && RADIUS[sel.kind]) {
    const lim = RADIUS[sel.kind];
    const raw = params.get("r");
    r = lim.def;
    if (raw != null) {
      const v = Number(raw);
      if (Number.isFinite(v)) {
        r = clamp(Math.round(v), lim.min, lim.max);
        if (r !== Math.round(v)) warnings.push(`Radius auf ${r} m begrenzt (${lim.min}–${lim.max} m).`);
      }
    }
  }
  let b = null;
  if (sel?.kind === "s") {
    const v = Number(params.get("b") ?? BUFFER.def);
    b = clamp(Number.isFinite(v) ? Math.round(v) : BUFFER.def, BUFFER.min, BUFFER.max);
  }

  // Jahre: wie der Karten-Permalink kodiert; der Report braucht einen zusammenhängenden Bereich.
  let yearRange = null;
  const rawJahr = params.get("jahr");
  if (rawJahr && rawJahr !== "-") {
    const ys = unpackYears(rawJahr).map((c) => (/^\d{2}$/.test(c) ? 2000 + Number(c) : NaN)).filter(Number.isFinite);
    if (ys.length) {
      let from = Math.min(...ys);
      let to = Math.max(...ys);
      if (ys.length !== to - from + 1) warnings.push(`Der Report wertet Jahre zusammenhängend aus: ${from}–${to}.`);
      if (years.length) {
        const lo = Math.min(...years);
        const hi = Math.max(...years);
        if (from < lo || to > hi) {
          from = clamp(from, lo, hi);
          to = clamp(to, lo, hi);
          warnings.push(`Jahre auf den vorhandenen Datenbereich ${lo}–${hi} begrenzt.`);
        }
      }
      yearRange = { from, to };
    }
  }
  if (!yearRange && years.length) {
    const hi = Math.max(...years);
    yearRange = { from: Math.max(Math.min(...years), hi - 2), to: hi };
  }

  const landRaw = (params.get("land") ?? "").toLowerCase();
  const land = LAND_CODES.includes(landRaw) || landRaw === "bund" ? landRaw : null;
  if (landRaw && !land) warnings.push(`Unbekanntes Land „${landRaw}“ – ermittelt wird es aus der Lage.`);

  const rw = params.get("rw");
  let map = null;
  const rawMap = params.get("map");
  if (rawMap) {
    const [z, la, lo] = rawMap.split("/").map(Number);
    if ([z, la, lo].every(Number.isFinite)) map = { zoom: z, lat: la, lng: lo };
  }

  return { version: version ?? null, sel, r, b, years: yearRange, land, rw: rw || null, map, warnings };
}

/** Jahresbereich wie der Karten-Permalink: ab 3 Jahren am Stück als Bereich (23-25), sonst 24_25. */
export function packYearRange(from, to) {
  const codes = [];
  for (let y = from; y <= to; y++) codes.push(String(y).slice(-2));
  return packYears(codes);
}

/**
 * Link schreiben (Query ohne "?"). Radius nur, wenn er von der Voreinstellung abweicht;
 * Jahre immer (siehe Kopf).
 */
export function formatReportLink({ sel, r, b, years, land, rw, map }) {
  const pairs = [["rv", REPORT_LINK_VERSION]];
  if (sel) {
    if (sel.kind === "k") pairs.push(["sel", `k:${round5(sel.lat)},${round5(sel.lng)}`]);
    else if (sel.kind === "e") pairs.push(["sel", `e:${sel.oid}@${round5(sel.lat)},${round5(sel.lng)}`]);
    else if (sel.kind === "s") pairs.push(["sel", `s:${encodeURIComponent(encodePolyline(sel.points))}`]);
    else if (sel.kind === "g") pairs.push(["sel", `g:${encodeAreaPolyline(sel.geometry)}`]);
    else if (sel.kind === "ags") pairs.push(["sel", `ags:${sel.ags}`]);
    const lim = RADIUS[sel.kind];
    if (lim && r != null && r !== lim.def) pairs.push(["r", String(Math.round(r))]);
    if (sel.kind === "s" && b != null && b !== BUFFER.def) pairs.push(["b", String(Math.round(b))]);
  }
  if (years) pairs.push(["jahr", packYearRange(years.from, years.to)]);
  if (land) pairs.push(["land", land]);
  if (rw) pairs.push(["rw", rw]);
  if (map) pairs.push(["map", [map.zoom.toFixed(2), round5(map.lat), round5(map.lng)].join("/")]);
  return pairs.map(([k, v]) => `${k}=${v}`).join("&");
}

/** Link in die Karte (Permalink v2) an die Stelle der Auswahl, mit denselben Jahren; ein
 *  gezeichnetes Gebiet (`area`, GeoJSON-Polygon) steht dort wieder als `sel=g:`. */
export function mapLinkFor({ lat, lng, zoom = 17, years, area = null }) {
  const pairs = [["v", "2"], ["map", [zoom.toFixed(2), round5(lat), round5(lng)].join("/")]];
  if (years) pairs.push(["jahr", packYearRange(years.from, years.to)]);
  if (area) pairs.push(["sel", `g:${encodeAreaPolyline(area)}`]);
  return pairs.map(([k, v]) => `${k}=${v}`).join("&");
}
