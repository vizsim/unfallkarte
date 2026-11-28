// areaGeometry.js — Geometrie für Gebiete (GeoJSON Polygon/MultiPolygon in Länge/Breite).
// REIN und ohne Importe: Export (accidentExport.js), Report (areaModel.js) und die Vorschau in
// der Karte (analysisData.js) nutzen dasselbe Punkt-in-Polygon — ohne dass einer von ihnen
// hyparquet mitlädt.

export const polygonsOf = (geometry) =>
  geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;

/** Umrandung [west, süd, ost, nord] der Außenringe. */
export function bboxOf(geometry) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of polygonsOf(geometry)) {
    for (const [x, y] of poly[0]) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return [x0, y0, x1, y1];
}

/** Rechteck [x0, y0, x1, y1] als GeoJSON-Polygon (Kartenausschnitt). */
export function bboxPolygon([x0, y0, x1, y1]) {
  return { type: "Polygon", coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] };
}

/** Umrandung um `m` Meter vergrößern (grob, für das Nachladen eines Rands). */
export function growBbox([x0, y0, x1, y1], m) {
  const dLat = m / 111_132;
  const dLng = m / (111_320 * Math.cos((((y0 + y1) / 2) * Math.PI) / 180));
  return [x0 - dLng, y0 - dLat, x1 + dLng, y1 + dLat];
}

function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Punkt in Polygon/MultiPolygon (Löcher werden abgezogen). */
export function pointInGeometry(x, y, geometry) {
  return polygonsOf(geometry).some(
    ([outer, ...holes]) => inRing(x, y, outer) && !holes.some((h) => inRing(x, y, h)),
  );
}

/**
 * Schneller Test für viele Punkte: dieselbe Regel wie pointInGeometry (gerade/ungerade Zahl von
 * Kantenschnitten), aber die Kanten je Teilfläche in waagerechte Streifen einsortiert — ein Punkt
 * prüft nur die Kanten auf seiner Höhe. Berlin (4.251 Ecken) gegen 114.000 Unfälle: 14 s → < 0,1 s.
 * Löcher brauchen keinen eigenen Test: über Außenring und Löcher zusammen ist die Zahl der
 * Schnitte genau dann ungerade, wenn der Punkt in der Fläche und in keinem Loch liegt.
 */
export function containsFn(geometry) {
  const parts = polygonsOf(geometry).map((poly) => {
    const [x0, y0, x1, y1] = bboxOf({ type: "Polygon", coordinates: poly });
    const edges = [];
    for (const ring of poly) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        if (ring[i][1] !== ring[j][1]) edges.push(ring[i][0], ring[i][1], ring[j][0], ring[j][1]);
      }
    }
    const nb = Math.max(1, Math.min(1024, Math.ceil(edges.length / 16)));
    const h = (y1 - y0) / nb || 1;
    const bands = Array.from({ length: nb }, () => []);
    const band = (y) => Math.min(nb - 1, Math.max(0, Math.floor((y - y0) / h)));
    for (let e = 0; e < edges.length; e += 4) {
      const lo = Math.min(edges[e + 1], edges[e + 3]);
      const hi = Math.max(edges[e + 1], edges[e + 3]);
      for (let b = band(lo); b <= band(hi); b++) bands[b].push(e);
    }
    return { x0, y0, x1, y1, edges: Float64Array.from(edges), bands: bands.map((b) => Int32Array.from(b)), band };
  });
  return (x, y) => parts.some((p) => {
    if (x < p.x0 || x > p.x1 || y < p.y0 || y > p.y1) return false;
    const E = p.edges;
    let inside = false;
    for (const e of p.bands[p.band(y)]) {
      const xi = E[e], yi = E[e + 1], xj = E[e + 2], yj = E[e + 3];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  });
}

const RAD = Math.PI / 180;

/** Fläche in km² (Ringe in Länge/Breite; Kugel, wie turf/area — für Gebiete in Deutschland genau genug). */
export function areaKm2(geometry) {
  const R = 6_378_137;
  const ringArea = (ring) => {
    let s = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x1, y1] = ring[i];
      const [x2, y2] = ring[(i + 1) % ring.length];
      s += (x2 - x1) * RAD * (2 + Math.sin(y1 * RAD) + Math.sin(y2 * RAD));
    }
    return Math.abs((s * R * R) / 2);
  };
  let total = 0;
  for (const [outer, ...holes] of polygonsOf(geometry)) {
    total += ringArea(outer) - holes.reduce((a, h) => a + ringArea(h), 0);
  }
  return total / 1e6;
}

/** Zoomstufe, auf der die Umrandung in `px` Pixel passt (Web-Mercator, 512er-Kacheln). */
export function zoomForBbox([x0, y0, x1, y1], px = 700) {
  const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2));
  const zx = Math.log2((px * 360) / (512 * Math.max(1e-9, x1 - x0)));
  const zy = Math.log2((px * 2 * Math.PI) / (512 * Math.max(1e-9, merc(y1) - merc(y0))));
  return Math.max(4, Math.min(17, Math.min(zx, zy) - 0.2));
}
