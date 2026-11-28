// js/mapdata/resolveSources.js
//
// Local-first + B2-Fallback für PMTiles, gesteuert über data/manifest.json
// (generiert von `unfallkarte manifest`). Das Frontend liest das Manifest einmal,
// probt pro Datei lokal (HEAD) und fällt bei 404 auf B2 zurück.
//
// Nutzung in addSources.js statt fester pmtilesBaseURL:
//   const sources = await resolveSources();
//   map.addSource("accidents_single", { type:"vector", url: sources.url("accidents_single") });

const LOCAL_BASE = "./data/";
const REMOTE_BASE = "https://tiles.vizsim.de/file/unfallkarte-data-v2/";

// Die Unfall-Quellen kommen OHNE Manifest aus: ihre Dateinamen sind ein stabiler Vertrag
// (pipeline/config/sources.yaml, kein Datum im Namen — siehe CLAUDE.md), die URL steht also
// schon zur Bauzeit fest. Das spart auf dem kritischen Pfad zwei Fetches, bevor der erste
// Unfallpunkt fließen kann: die lokale Manifest-Probe (auf Pages garantiert ein 404, samt
// 9-KB-Fehlerseite) und das Manifest von B2. Das Manifest lädt weiter — parallel, für
// Datenstände und Kontextlayer.
// Schlüssel = Frontend-Source-ID, manifestId = Eintrag in sources.yaml (sie weichen bei den
// Clustern ab). tests/unit/accidentSources.test.js hält beides gegen sources.yaml.
// `encoding: "mlt"`: die Kacheln sind MapLibre Tiles statt MVT (docs/MLT_EVALUATION.md).
// pmtiles setzt das NICHT selbst in die TileJSON — es muss an addSource stehen. Und MLT hat
// einen EIGENEN Dateinamen: eine noch gecachte alte Seite läse die Kacheln sonst als MVT.
export const ACCIDENT_SOURCES = {
  accidents_single: { manifestId: "accidents_single", file: "accidents/accidents_single_mlt.pmtiles", encoding: "mlt" },
  "accidents-cluster": { manifestId: "accidents_cluster", file: "accidents/combined_cluster_mlt.pmtiles", encoding: "mlt" },
};

/** Unfall-Quellen, die erst bei Bedarf entstehen (ensureLazyAccidentSource in addSources.js) —
 *  der Kartenstart lädt nicht einmal ihren Kopf. Gleicher Vertrag mit sources.yaml wie oben. */
export const LAZY_ACCIDENT_SOURCES = {
  "accidents-cluster-modes": { manifestId: "accidents_cluster_modes", file: "accidents/cluster_modes_mlt.pmtiles", encoding: "mlt" },
};

// ./data/ ist gitignoriert und existiert nur auf dem Entwicklungsrechner; auf Pages ist die
// Probe ein Roundtrip für eine Antwort, die immer "nein" lautet. (Auch der Export fragt das.)
// Bewusst am Hostnamen, NICHT an `import.meta.env.DEV`: sonst probte der gebaute Stand
// (`vite preview`) nie lokal, und contract.spec.js prüfte still B2 statt der frisch gebauten Tiles.
export const mayHaveLocalTree = () => ["localhost", "127.0.0.1"].includes(globalThis.location?.hostname);

async function fetchJson(url) {
  try {
    const res = await fetch(url, { cache: "no-cache" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

// Manifest local-first laden — und festhalten, OB es lokal kam. Kam es lokal, existiert
// ein data/-Baum und per-Datei-Probing lohnt; sonst (deployt/ohne data/) gehen wir direkt
// auf B2 und sparen pro Datei einen sinnlosen 404-HEAD-Probe.
//
// Deployt wird gar nicht erst lokal gesucht: data/ ist gitignoriert, auf Pages gibt es den
// Baum also garantiert nicht. Die Probe kostete dort einen Roundtrip und 9,4 KB
// Pages-Fehlerseite für eine Antwort, die immer "nein" lautet.
async function loadManifestWithSource(localPath, remoteBase) {
  const local = mayHaveLocalTree() ? await fetchJson(localPath) : null;
  if (local) return { manifest: local, fromLocal: true, ok: true };
  const remote = await fetchJson(`${remoteBase}manifest.json`);
  if (remote) return { manifest: remote, fromLocal: false, ok: true };
  console.warn("[resolveSources] manifest weder lokal noch auf B2 ladbar");
  return { manifest: {}, fromLocal: false, ok: false };
}

// Öffentliche API (unverändert): nur das Manifest-Objekt. So braucht die deployte Seite
// (Pages) kein eigenes data/manifest.json — sie nimmt es aus dem Bucket.
export async function loadManifest(localPath = "./data/manifest.json", remoteBase = REMOTE_BASE) {
  return (await loadManifestWithSource(localPath, remoteBase)).manifest;
}

// Je Datei nur EINE Probe pro Seitenaufruf: die Unfall-Dateien werden von zwei Stellen
// aufgelöst (resolveAccidentSources ohne Manifest, resolveSources mit) und würden sonst
// doppelt geprobt. Gemerkt wird die Promise, nicht das Ergebnis — sonst liefen zwei
// gleichzeitige Aufrufe trotzdem beide los.
const probeCache = new Map();

function existsLocally(url) {
  if (!probeCache.has(url)) {
    probeCache.set(url, fetch(url, { method: "HEAD" }).then((r) => r.ok).catch(() => false));
  }
  return probeCache.get(url);
}

/**
 * URLs der Unfall-Quellen, ohne auf das Manifest zu warten.
 * Lokal (mit data/-Baum) wird pro Datei einmal geprobt — dort kostet das nichts und
 * local-first bleibt erhalten; deployt fällt die Probe ersatzlos weg.
 */
export async function resolveAccidentSources({ localBase = LOCAL_BASE, remoteBase = REMOTE_BASE } = {}) {
  const entries = Object.entries(ACCIDENT_SOURCES);
  if (!mayHaveLocalTree()) {
    return Object.fromEntries(entries.map(([id, { file }]) => [id, `pmtiles://${remoteBase}${file}`]));
  }
  const resolved = await Promise.all(
    entries.map(async ([id, { file }]) => {
      const base = (await existsLocally(`${localBase}${file}`)) ? localBase : remoteBase;
      return [id, `pmtiles://${base}${file}`];
    })
  );
  return Object.fromEntries(resolved);
}

/** URL EINER Unfall-Quelle (auch der lazy) — gleiche Regel wie resolveAccidentSources. */
export async function resolveAccidentSource(id, { localBase = LOCAL_BASE, remoteBase = REMOTE_BASE } = {}) {
  const { file } = { ...ACCIDENT_SOURCES, ...LAZY_ACCIDENT_SOURCES }[id];
  const local = mayHaveLocalTree() && (await existsLocally(`${localBase}${file}`));
  return `pmtiles://${local ? localBase : remoteBase}${file}`;
}

/**
 * URL einer anderen Datei im Datenbaum (keine PMTiles, z. B. eine Gemeinde-JSON unter
 * admin/municipalities/): Local-first wie die Archive, deployt direkt B2.
 */
export async function resolveDataFile(path, { localBase = LOCAL_BASE, remoteBase = REMOTE_BASE } = {}) {
  const local = mayHaveLocalTree() && (await existsLocally(`${localBase}${path}`));
  return `${local ? localBase : remoteBase}${path}`;
}

/** `encoding` eines Manifest-Eintrags für addSource: "mlt" oder undefined (= MVT). REIN. */
export const sourceEncoding = (entry) => (entry?.encoding === "mlt" ? "mlt" : undefined);

// Liefert ein Lookup-Objekt: url(id) -> "pmtiles://<lokal|remote>", encoding(id) -> "mlt"|undefined.
// Local-first wird pro Datei via HEAD-Probe entschieden — aber NUR, wenn das Manifest
// lokal kam (sonst existiert kein data/ und die Probes wären sinnlose 404s, die den
// ersten Render blockieren). live/external-Einträge werden übersprungen (binden ihre
// URL direkt ein).
export async function resolveSources({ localBase = LOCAL_BASE, remoteBase = REMOTE_BASE } = {}) {
  const { manifest, fromLocal, ok } = await loadManifestWithSource(`${localBase}manifest.json`, remoteBase);
  const resolved = {};

  const entries = Object.entries(manifest).filter(([, m]) => m.file && !m.live && !m.external);
  const local = [];
  await Promise.all(
    entries.map(async ([id, meta]) => {
      const useLocal = fromLocal && (await existsLocally(`${localBase}${meta.file}`));
      resolved[id] = `pmtiles://${useLocal ? localBase : remoteBase}${meta.file}`;
      if (useLocal) local.push(id);
    })
  );
  // EINE Zeile statt 25: aufgezählt wird nur, was vom Normalfall abweicht (= lokal liegt).
  // Vorher füllte die Auflösung bei jedem Laden die halbe Konsole und verdeckte echte Meldungen.
  console.info(
    `[resolveSources] ${entries.length} Quellen: ${entries.length - local.length}× B2`
    + (local.length ? `, ${local.length}× lokal (${local.join(", ")})` : "")
  );

  return {
    manifest,
    map: resolved,
    // false, wenn das Manifest weder lokal noch auf B2 ladbar war -> Datenlayer
    // bleiben leer; addSources.js zeigt dann das Fehler-Banner (js/ui/errorBanner.js).
    manifestOk: ok,
    url(id) {
      return resolved[id] ?? `pmtiles://${remoteBase}${id}.pmtiles`;
    },
    // Kachelformat aus dem Manifest (`encoding` in sources.yaml): nur "mlt" wird durchgereicht,
    // alles andere ist MVT (MapLibres Vorgabe). pmtiles setzt das nicht selbst in die TileJSON.
    encoding(id) {
      return sourceEncoding(manifest[id]);
    },
    // Für external-Layer (z.B. mapillary_trafficsigns): direkte URL aus dem Manifest.
    externalUrl(id) {
      const m = manifest[id];
      return m && m.external ? `pmtiles://${m.external}` : null;
    },
  };
}
