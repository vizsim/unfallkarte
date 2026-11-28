// municipalities.js — Gemeinden (BKG, Pipeline `unfallkarte admin build`) für die Analyse:
// je Gemeinde eine JSON unter admin/municipalities/<AGS>.json (Geometrie + Steckbrief), daneben
// die Kacheln admin/municipalities.pmtiles (Layer `municipalities`, `municipality_labels`) zum
// Wählen in der Karte. Dateinamen, Layer und JSON-Felder sind Vertrag mit pipeline/src/
// unfallkarte/admin.py.
//
// Ohne DOM und ohne Karte: Karte (js/analysis/) und Report (js/report/main.js) laden hierüber.

import { resolveDataFile } from "../mapdata/resolveSources.js";

export const MUNICIPALITY_SOURCE = "municipalities";   // Manifest-Eintrag (sources.yaml)
export const MUNICIPALITY_LAYERS = { polygons: "municipalities", labels: "municipality_labels" };
export const MUNICIPALITY_MINZOOM = 8;                // Kacheln ab z8 (tiles.yaml)

const AGS = /^\d{8}$/;
const cache = new Map();

/** Gemeinde-JSON laden (einmal je Sitzung). Wirft mit verständlicher Meldung. */
export function loadMunicipality(ags, { fetchImpl = fetch } = {}) {
  if (!AGS.test(String(ags))) return Promise.reject(new Error(`Ungültiger Gemeindeschlüssel „${ags}“`));
  if (!cache.has(ags)) {
    const p = resolveDataFile(`admin/municipalities/${ags}.json`)
      .then((url) => fetchImpl(url))
      .then((res) => {
        if (res.status === 404) throw new Error(`Die Gemeinde ${ags} gibt es im Gebietsstand der Karte nicht (Gebietsreform?).`);
        if (!res.ok) throw new Error(`Gemeinde ${ags}: HTTP ${res.status}`);
        return res.json();
      });
    p.catch(() => cache.delete(ags));   // nach einem Fehler neu versuchen dürfen
    cache.set(ags, p);
  }
  return cache.get(ags);
}

/**
 * Unfälle einer Gemeinde im Zeitfenster aus dem Steckbrief (`unfaelle`: Jahr → [Getötete,
 * Schwerverletzte, Leichtverletzte, Fuß/Rad]). Dieselbe Zahl, die der Report aus der Datei zählt.
 */
export function windowSums(doc, years) {
  let n = 0;
  let nSP = 0;
  let fr = 0;
  for (const [y, [k1, k2, k3, f]] of Object.entries(doc?.unfaelle ?? {})) {
    if (years && (Number(y) < years.from || Number(y) > years.to)) continue;
    n += k1 + k2 + k3;
    nSP += k1 + k2;
    fr += f;
  }
  return { n, nSP, fr };
}
