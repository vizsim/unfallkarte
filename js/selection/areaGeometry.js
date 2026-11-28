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
 * Schneller Test für viele Punkte: Umrandung je Teilfläche vorab, dann erst der Ring.
 * Bei Gemeinden mit Tausenden Ecken und Zehntausenden Unfällen spart das den Großteil.
 */
export function containsFn(geometry) {
  const parts = polygonsOf(geometry).map((poly) => ({ poly, bbox: bboxOf({ type: "Polygon", coordinates: poly }) }));
  return (x, y) => parts.some(({ poly: [outer, ...holes], bbox: [x0, y0, x1, y1] }) =>
    x >= x0 && x <= x1 && y >= y0 && y <= y1 && inRing(x, y, outer) && !holes.some((h) => inRing(x, y, h)));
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
