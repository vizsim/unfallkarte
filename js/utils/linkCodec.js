// linkCodec.js — Kodierungen, die Karten-Permalink (permalinkFormat.js) und Report-Link
// (js/report/reportLink.js) teilen: Jahre (17-19_25) und Gebiete (Encoded Polyline).
// REIN und OHNE Importe: reportLink.js darf permalinkFormat.js nicht importieren (Kreis über die
// Layer-Registry, CLAUDE.md), beide dürfen aber dieses Modul importieren. Vorher lag der Code
// doppelt in beiden Dateien.
//
// Vertrag mit geteilten Links: an der Ausgabe ändert sich nie etwas (tests/unit/report-link.test.js
// und permalinkFormat.test.js halten feste Beispiele).

// --- Jahre: 17_18_19_20 -> 17-20 ----------------------------------------------------------
// Nur für Jahre: dort ist „ein zusammenhängender Zeitraum" der normale Fall. Bei UART wäre es
// eine Falle — dessen Werte laufen 1…9 und dann 0, eine Sortierung würde die Null verschieben.

const pad2 = (n) => String(n).padStart(2, "0");

/** Zweistellige Jahrescodes packen: ab 3 aufeinanderfolgenden als Bereich. */
export function packYears(codes) {
  const nums = codes.map(Number).sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < nums.length;) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    out.push(j - i >= 2 ? `${pad2(nums[i])}-${pad2(nums[j])}` : nums.slice(i, j + 1).map(pad2).join("_"));
    i = j + 1;
  }
  return out.join("_");
}

/** Gegenstück zu packYears. Kaputte oder böswillige Teile (00-99999999) fallen weg. */
export function unpackYears(raw) {
  return String(raw ?? "").split("_").filter(Boolean).flatMap((part) => {
    const [from, to, ...rest] = part.split("-");
    if (rest.length || !/^\d{2}$/.test(from) || (to != null && !/^\d{2}$/.test(to))) return [];
    if (to == null) return [from];
    const out = [];
    for (let v = Number(from); v <= Number(to); v++) out.push(pad2(v));
    return out;
  });
}

// --- Encoded Polyline (Google, Präzision 5 ≈ 1 m), Punkte als [Breite, Länge] --------------
// Jeder Polyline-Dekodierer liest das.

function encodeSigned(value) {
  let v = value < 0 ? ~(value << 1) : value << 1;
  let out = "";
  while (v >= 0x20) {
    out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
    v >>= 5;
  }
  return out + String.fromCharCode(v + 63);
}

/** [[lat, lng], …] -> Polyline-String. */
export function encodePolyline(points, precision = 5) {
  const f = 10 ** precision;
  let prevLat = 0;
  let prevLng = 0;
  let out = "";
  for (const [lat, lng] of points) {
    const a = Math.round(lat * f);
    const b = Math.round(lng * f);
    out += encodeSigned(a - prevLat) + encodeSigned(b - prevLng);
    prevLat = a;
    prevLng = b;
  }
  return out;
}

/** Polyline-String -> [[lat, lng], …]; wirft bei kaputtem Text. */
export function decodePolyline(str, precision = 5) {
  const f = 10 ** precision;
  const points = [];
  let i = 0;
  const next = () => {
    let result = 0;
    let shift = 0;
    let b;
    do {
      if (i >= str.length) throw new Error("Polyline bricht ab");
      b = str.charCodeAt(i++) - 63;
      if (b < 0 || b > 63) throw new Error("Polyline: ungültiges Zeichen");
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  let lat = 0;
  let lng = 0;
  while (i < str.length) {
    lat += next();
    lng += next();
    points.push([lat / f, lng / f]);
  }
  return points;
}

// --- Gebiet (sel=g:<Polyline>) ------------------------------------------------------------
// Der Außenring eines GeoJSON-Polygons, OHNE den schließenden Punkt und ohne Löcher. Gleiche
// Zeichenkette in Karte und Report: ein Gebiet aus der Karte öffnet denselben Report.

/** Länger als das wird kein Gebiet gelesen (≈ 2.000 Ecken) — ein Link ist kein Datentransport. */
export const MAX_AREA_CHARS = 20_000;

/** GeoJSON-Polygon -> Polyline des Außenrings, prozentkodiert (das Alphabet `? @ [ \ ] ^ { | }`
 *  übersteht Messenger nur so). */
export function encodeAreaPolyline(polygon) {
  const ring = polygon.coordinates[0];
  const closed = ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1];
  const open = closed ? ring.slice(0, -1) : ring;
  return encodeURIComponent(encodePolyline(open.map(([lng, lat]) => [lat, lng])));
}

/** Polyline (schon dekodiert aus der URL) -> GeoJSON-Polygon, oder null bei kaputtem Text. */
export function decodeAreaPolyline(text) {
  if (!text || text.length > MAX_AREA_CHARS) return null;
  try {
    const ring = decodePolyline(text).map(([lat, lng]) => [lng, lat]);
    return ring.length >= 3 ? { type: "Polygon", coordinates: [[...ring, ring[0]]] } : null;
  } catch {
    return null;
  }
}
