// areaMap.js — Karte eines Gebiets als SVG (Umriss, Unfälle, Stellen). Wie svgMap.js ohne
// Grundkarte vom Server: druckt scharf, braucht keine Kacheln. Straßen fehlen bewusst — für
// große Gebiete gibt es sie nicht aus dem Report (36-Kachel-Grenze), die Karte zeigt die Lage.
// Ab DOTS_MAX Unfällen ein Raster statt Punkten (Zehntausende Kreise machen das SVG träge).
import { esc, fmt } from "./common.js";
import { localProjection } from "../geometry.js";
import { KAT, TYP, WT, BET } from "../model.js";
import { RADIUS } from "../reportLink.js";
import { polygonsOf } from "../../selection/areaGeometry.js";

export const DOTS_MAX = 3000;
const SCALES = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];

/**
 * @param {object} AM  Gebietsmodell (areaModel.js)
 * @param {{ width?: number, years: {from: number, to: number}, print?: boolean, aspect?: number, used?: object, attribution?: string }} o
 */
export function areaMapSVG(AM, { width = 760, years, print = false, aspect = 1.6, used = {}, attribution = "" } = {}) {
  Object.assign(used, { kats: new Set(), raster: null, spots: AM.spots.length > 0 });
  const proj = localProjection(AM.center.lat, AM.center.lng);
  const polys = polygonsOf(AM.geometry).map((poly) => poly.map((ring) => ring.map(proj.xy)));
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (const [x, y] of polys.flatMap((p) => p[0])) {
    bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y);
  }
  const pad = Math.max(40, 0.05 * Math.max(bx1 - bx0, by1 - by0));
  let W = bx1 - bx0 + 2 * pad;
  let H = by1 - by0 + 2 * pad;
  if (W / H < aspect) W = H * aspect;
  else H = W / aspect;
  const cx = (bx0 + bx1) / 2;
  const cy = (by0 + by1) / 2;
  const x0 = cx - W / 2;
  const y0 = cy - H / 2;
  const y1 = cy + H / 2;
  const x1 = cx + W / 2;
  const k = width / W;
  const px = (v) => v / k;
  const Y = (y) => -y;
  const fs = px(print ? 10 : 11.5);
  const parts = [`<rect x="${x0}" y="${Y(y1)}" width="${W}" height="${H}" fill="var(--map-bg)"/>`];
  const d = polys.map((poly) => poly.map((ring) => `M${ring.map(([x, y]) => `${x.toFixed(1)},${Y(y).toFixed(1)}`).join(" L")} Z`).join(" ")).join(" ");
  parts.push(`<path d="${d}" fill="var(--accent)" fill-opacity=".07" fill-rule="evenodd" stroke="none"/>`);

  const win = AM.accidents.win;
  if (win.length <= DOTS_MAX) {
    const r = px(win.length > 800 ? 2.6 : 3.6);
    for (const a of [...win].sort((p, q) => q.kat - p.kat)) {
      const [x, y] = proj.xy([a.lng, a.lat]);
      used.kats.add(a.kat);
      const tip = `${KAT[a.kat]} · ${a.j}-${String(a.m).padStart(2, "0")}\n${WT[a.wt] ?? ""}, ${a.h} Uhr · ${TYP[a.typ] ?? ""}\nBeteiligt: ${a.bet.map((b) => BET[b]).join(", ") || "–"}`;
      parts.push(`<circle cx="${x.toFixed(1)}" cy="${Y(y).toFixed(1)}" r="${r.toFixed(2)}" fill="var(--sev${a.kat})" stroke="var(--surface)" stroke-width="${(r * 0.35).toFixed(2)}" data-tip="${esc(tip)}"/>`);
    }
  } else {
    // Raster: ~90 Zellen über die Breite, Deckkraft nach Anzahl (Wurzel, damit wenig sichtbar bleibt).
    const cell = W / 90;
    const grid = new Map();
    for (const a of win) {
      const [x, y] = proj.xy([a.lng, a.lat]);
      const key = `${Math.floor((x - x0) / cell)},${Math.floor((y - y0) / cell)}`;
      grid.set(key, (grid.get(key) ?? 0) + 1);
    }
    const max = Math.max(...grid.values());
    used.raster = { cell, max };
    for (const [key, v] of grid) {
      const [i, j] = key.split(",").map(Number);
      const op = 0.18 + 0.82 * Math.sqrt(v / max);
      parts.push(`<rect x="${(x0 + i * cell).toFixed(1)}" y="${Y(y0 + (j + 1) * cell).toFixed(1)}" width="${cell.toFixed(1)}" height="${cell.toFixed(1)}" fill="var(--sev2)" fill-opacity="${op.toFixed(2)}" data-tip="${esc(`${v} ${v === 1 ? "Unfall" : "Unfälle"}\nZelle ≈ ${fmt(cell)} m`)}"/>`);
    }
  }
  parts.push(`<path d="${d}" fill="none" stroke="var(--accent)" stroke-width="${px(1.8)}" stroke-linejoin="round"/>`);

  // Stellen: nummeriert, über allem
  for (const s of AM.spots) {
    const [x, y] = proj.xy([s.lng, s.lat]);
    const rr = px(9);
    parts.push(`<g transform="translate(${x.toFixed(1)},${Y(y).toFixed(1)})" data-tip="${esc(`Stelle ${s.rank}: ${s.n} Unfälle im ${RADIUS.k.def}-m-Umkreis\n${s.nSP} mit Getöteten oder Schwerverletzten`)}"><circle r="${rr}" fill="var(--surface)" stroke="var(--ink)" stroke-width="${px(1.6)}"/><text y="${rr * 0.38}" text-anchor="middle" font-size="${rr * 1.1}" font-weight="700" font-family="var(--font-sans)" fill="var(--ink)">${s.rank}</text></g>`);
  }

  // Maßstab, Norden, Quelle
  const sb = [...SCALES].reverse().find((v) => v <= W / 5) ?? SCALES[0];
  const sx = x1 - px(22) - sb;
  const sy = Y(y0) - px(20);
  const sbLabel = sb >= 1000 ? `${fmt(sb / 1000)} km` : `${fmt(sb)} m`;
  parts.push(`<g font-family="var(--font-sans)" font-size="${fs * 0.9}" fill="var(--map-label)"><rect x="${sx - px(6)}" y="${sy - px(17)}" width="${sb + px(12)}" height="${px(27)}" rx="${px(4)}" fill="var(--surface)" fill-opacity=".88"/><path d="M${sx},${sy} h${sb}" stroke="var(--map-label)" stroke-width="${px(2)}"/><path d="M${sx},${sy - px(4)} v${px(8)} M${sx + sb},${sy - px(4)} v${px(8)}" stroke="var(--map-label)" stroke-width="${px(1.5)}"/><text x="${sx + sb / 2}" y="${sy - px(5)}" text-anchor="middle">${sbLabel}</text></g>`);
  parts.push(`<g transform="translate(${x1 - px(22)},${Y(y1) + px(26)})" font-family="var(--font-sans)"><path d="M0,${-px(12)} L${px(6)},${px(6)} L0,${px(2)} L${-px(6)},${px(6)} Z" fill="var(--map-label)"/><text y="${px(18)}" text-anchor="middle" font-size="${fs * 0.85}" fill="var(--map-label)">N</text></g>`);
  parts.push(`<text x="${x0 + px(8)}" y="${Y(y0) - px(8)}" font-size="${fs * 0.78}" font-family="var(--font-sans)" fill="var(--map-label)" fill-opacity=".85" paint-order="stroke" stroke="var(--map-bg)" stroke-width="${fs * 0.25}">${esc(["Unfallatlas (dl-de/by-2-0)", attribution].filter(Boolean).join(" · "))}</text>`);

  const hPx = Math.round(H * k);
  return `<svg viewBox="${x0.toFixed(1)} ${Y(y1).toFixed(1)} ${W.toFixed(1)} ${H.toFixed(1)}" width="${width}" height="${hPx}" role="img" aria-label="Karte des Gebiets mit den Unfällen ${years.from}–${years.to}" preserveAspectRatio="xMidYMid meet">${parts.join("")}</svg>`;
}

/** Legende: nur, was gezeichnet ist. */
export function areaMapLegend(used, { years, kindLabel = "Gebiet" } = {}) {
  const item = (swatch, label) => `<span>${swatch}${esc(label)}</span>`;
  const rows = [];
  const title = `Unfälle ${years.from}–${years.to}`;
  if (used.raster) {
    rows.push([title, [
      item('<i class="sw sq" style="background:var(--sev2);opacity:.3"></i>', "wenige"),
      item('<i class="sw sq" style="background:var(--sev2);opacity:1"></i>', `viele (bis ${used.raster.max} je Zelle ≈ ${fmt(used.raster.cell)} m)`),
    ]]);
  } else if (used.kats.size) {
    rows.push([title, [1, 2, 3].filter((kk) => used.kats.has(kk)).map((kk) => item(`<i class="sw" style="background:var(--sev${kk})"></i>`, KAT[kk]))]);
  }
  const more = [item('<i class="sw area" style="border-style:solid"></i>', kindLabel)];
  if (used.spots) more.push(item('<i class="sw" style="background:var(--surface);border:1.5px solid var(--ink)"></i>', "Stelle mit den meisten Unfällen (Nr.)"));
  rows.push(["Außerdem", more]);
  return `<div class="maplegend">${rows.map(([t, items]) => `<div class="lg-title">${esc(t)}</div><div class="lg-items">${items.join("")}</div>`).join("")}</div>`;
}

export function areaMapWithLegend(AM, opts) {
  const used = {};
  const svg = areaMapSVG(AM, { ...opts, used });
  return svg + areaMapLegend(used, opts);
}
