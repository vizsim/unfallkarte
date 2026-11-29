# MLT (MapLibre Tiles) statt MVT — Evaluation und Stand

Stand: **2026-11-29**. MLT ist live für die Einzel-Unfälle (seit 2026-09-24), beide Cluster-
Dateien, sieben Kontext-Ebenen und alle sechs Szenarien (seit 2026-11-28). Gebaut wird direkt
mit **manby** (Rust-Nachbau von tippecanoe, MLT über mlt-core); den Weg dahin beschreibt
„Verlauf" unten. Offene Punkte stehen wie immer in [`TODO.md`](TODO.md) („Daten / Pipeline"),
die Messwerte je Stufe in [`DONE.md`](DONE.md); hier stehen Begründung, Zahlen und Methode. Was
als Zahl dasteht, ist gemessen — Vermutungen und Schätzungen sind als solche gekennzeichnet.

## Ergebnis auf einen Blick

- **Das Format lohnt sich, wo die Kacheln schwer sind.** Einzel-Unfälle: Archiv 91,6 → 58,6 MB,
  Stadt-Viewport (3×3 Kacheln, gzip) **−41 … −44 %**, ländlich −37 %. Auf langsamer Leitung über
  einer Innenstadt (Berlin z11, Mobilfunk) war das schon mit dem schwächeren JS-Encoder −1,6 s
  bis zur fertigen Ansicht; manby legte −0,9 s drauf.
- **Cluster und Szenarien:** Cluster 7,0 → 5,5 MB (Übersicht z7 −47 %), Merkmals-Cluster
  20,5 → 14,1 MB; Szenarien bei z10/12 −3 … −42 %, bei z14/15 etwa gleich.
- **Kontext-Ebenen:** −13 … −41 % je Ebene, Archive zusammen 882 → 589 MB.
- **Bewusst MVT:** Lärm (MLT in Berlin +13 … +21 % gzip und 3× langsamer dekodiert) und Uber
  (−18 %, aber 2,6× langsamer), dazu die Ebenen, die fremde Projekte mit älterem MapLibre lesen
  (Schulen, Haltestellen, Querungen, Tempolimit, HVS; TODO Stufe 3c).
- **Werte bleiben Zahlen:** Ganzzahl-Spalten kommen als int32 bzw. — über 32 Bit — als exakte
  Doubles an, nie als BigInt. Daran hing der ganze Umstieg (siehe „Verlauf", Schritt 1).

---

## Warum MLT hier passt

Ein Unfall-Punkt kostet im MVT 37 Byte roh, davon **26 Byte Attribute** (13 Schlüssel/Wert-Paare
je Feature) und nur 5 Byte Geometrie. MVT speichert zeilenweise, MLT spaltenweise — 13 kleine
Ganzzahlen, sechs davon nur 0/1, sind der Idealfall für spaltenweise Kodierung. Die schwersten
Kacheln (MVT, vor der Umstellung): Berlin-Mitte z11 348 KB gzip / 1,5 MB roh (39.847 Punkte),
München z11 304 KB, Görlitz z12 13 KB. Ein Stadt-Viewport auf z11 kostete rund 1 MB Transfer und
4 MB Dekodieren.

Das Frontend braucht dafür kein zusätzliches JS: MapLibre (seit 5.12) kennt `encoding: "mlt"` an
Vektor-Quellen, der Decoder (`@maplibre/mlt`) steckt im Bündel. pmtiles 4.5 kennt den Kacheltyp 6
(MLT), setzt `encoding` aber **nicht** selbst — das muss an `addSource` stehen.

## Wie es heute gebaut wird

- **Profil-Schlüssel `tile_format: mlt`** in `tiles.yaml` (bzw. je Layer in `osm.yaml`) →
  `manby --tile-format=mlt`, mit dem Standardprofil `web` (liest jedes MapLibre ab 5.12; ohne
  FSST/FastPFOR, ohne Polygon-Dreiecke). Nur mit manby, sonst bricht der Bau ab.
- **Dateiname `*_mlt.pmtiles` + `encoding: mlt`** in `sources.yaml` (pytest prüft beides
  zusammen). Das Frontend nimmt das Format aus dem Manifest — außer bei den Unfall-Quellen samt
  Clustern (`ACCIDENT_SOURCES`, Datei + `encoding` im Code, Unit-Test gegen `sources.yaml`).
- **Ebenen aus mehreren Teilen** (Cluster in zwei Zoombereichen, Szenarien aus Punkten +
  Flächen): alle Teile in EINEM Format; MLT fügt `pipeline/src/unfallkarte/mlt_join.py` zusammen,
  weil `manby join` 0.2.11 kein MLT liest. Ab dem nächsten manby-Release kann es das (manby #125);
  der Wechsel steht im TODO („manby-Update").
- **Ausrollen eines Formatwechsels** nur in der festen Reihenfolge aus CLAUDE.md („MLT-Ebenen"):
  Daten mit altem Manifest → Frontend → frühestens 10 min später Manifest → Golden-Snapshot.

## Beim Umstellen zu beachten

- **Neuer Dateiname statt Ersetzen** (Frontend-Vertrag, im selben Commit). Eine noch gecachte
  alte Seite würde MLT-Kacheln sonst als MVT parsen → Layer kaputt. Gehashte Bündel lösen das für
  JS, nicht für Daten-Dateien mit festem Namen. Dateien, die fremde Projekte lesen, nicht
  umbenennen (TODO Stufe 3c).
- **Kein BigInt:** MapLibre reicht MLT-Properties unverändert an den Style durch. Ein int64-Wert
  `1n` fällt durch jeden Vergleich mit `1` (Tabelle unter „Verlauf"). `diff-archives.mjs` meldet
  BigInts.
- **Experiment-Dateien nie unter `pipeline/data/`:** `deploy` lädt jede `*.pmtiles` darunter
  (außer `raw/`) nach B2.
- **Metadaten:** `vector_layers` samt Feldnamen müssen stimmen, sonst schlägt `contract.spec.js`
  an. manby schreibt sie; `mlt_join.py` vereinigt die der Teile.
- **Kopplung:** MapLibre-Upgrades hängen auch am MLT-Decoder — die Playwright-Suite läuft vor
  jedem Upgrade ohnehin.
- **Messen** wie in [`PERFORMANCE_PLAN.md`](PERFORMANCE_PLAN.md) („Messmethode"): Pages-ähnlich,
  nie gegen den Dev-Server, auch mit CPU-Drosselung.

## Dekodierzeit

MLT selbst dekodiert schneller als MVT. Langsam wird es erst in MapLibre: der Adapter
`src/source/vector_tile_mlt.ts` baut per `getFeatures()` aus den Spalten wieder ein JS-Objekt je
Feature und je Koordinate, damit der Rest des Workers wie bei MVT arbeiten kann. Gemessen
2026-11-29 an der Lärm-Kachel Berlin z11 (24.553 Flächen, 359.469 Punkte; Node, `@maplibre/mlt`
1.3.0, Median aus 40):

| Schritt | Zeit |
|---|---|
| MVT komplett (`VectorTile`, `feature(i)`, `loadGeometry()`) | 18 ms |
| MLT `decodeTile()` | 4 ms |
| + `getFeatures()` (davon `getGeometries()` ~28 ms, Attribute ~7 ms) | 54 ms |
| + Kopie in `Point`-Objekte wie im Adapter | 59 ms |

Bei Punkt-Ebenen mit wenigen Attributen fällt das kaum auf (Unfälle z11: 28 → 19 ms, also
schneller); bei vielen Koordinaten (Lärm) oder vielen Spalten (Uber, Merkmals-Cluster 1,5 → 4,9
ms) kehrt es sich um. Upstream in Arbeit: maplibre-gl-js #8985 (spaltenweiser Weg im Worker),
maplibre-tile-spec #2010 und #2133. Bis das in einer MapLibre-Version landet, bleiben Lärm und
Uber MVT (TODO).

---

## Verlauf

**Schritt 1 — freestiler 0.2.0 (2026-09-23, verworfen).** Vergleich tippecanoe-MVT (A),
freestiler-MVT (B) und freestiler-MLT (C) aus demselben Parquet, Viewport-Bytes einheitlich mit
gzip -6 nachkomprimiert. Ergebnis: das Format spart viel (B → C rund −40 %, A → C −30 … −37 % in
den Städten), aber freestiler schreibt **jede Ganzzahl-Spalte als INT_64**. Der Decoder liefert
daraus BigInts, und mit MapLibres eigener Style-Spec getestet scheitert daran jeder unserer
Filter — die Karte zeigte keine Unfälle:

| Ausdruck (aus unserem Frontend) | Wert `1` | Wert `1n` |
|---|---|---|
| `["==", "IstRad", 1]` (Legacy-Filter) | ✓ | ✗ |
| `["in", "UKATEGORIE", 1, 2]` (Legacy-Filter) | ✓ | ✗ |
| `["==", ["get", "IstRad"], 1]` | ✓ | ✗ |
| `["match", ["get", "UKATEGORIE"], 1, …]` (Farbe) | rot | grau (Fallback) |
| `["==", ["to-number", ["get", "IstRad"]], 1]` | ✓ | ✓ |

Dazu schwache gzip-Stufe (~10 Prozentpunkte), ein mehr als doppelt so breiter Rand-Puffer
(17,3 % statt 7,4 % der Features) und 10× RAM. Floats statt Ganzzahlen hätten den Großteil des
Vorteils verschenkt.

**Schritt 1b/2 — tippecanoe-MVT nach MLT umwandeln (2026-09-23/24, live).** `@maplibre/mlt`
`encodeTile` mit int32-Spalten, jede Kachel zurückgelesen und verglichen (alle 48.667 gleich).
Archiv −22 %, Stadt-Viewport −25 … −28 % — die Entscheidungsregel (≥ 30 %) knapp verfehlt, weil
der JS-Encoder die schlichteste Kodierung schreibt. Übernommen trotzdem, weil der Gewinn dort
messbar war, wo die Karte am langsamsten ist: Berlin z11, Mobilfunk, fertige Ansicht
14,74 → 13,12 s (−1,62 s), mit CPU ×4 −1,65 s; ländliche Startansicht ≈ 0. Live seit
2026-09-24 (`c4a22d8`). Der Gewinn ist **Bandbreite**, nicht CPU.

**Stufen 1–3b — manby (2026-11-27/28, live).** Stufe 1: manby baut alle Ebenen, weiter als MVT;
alle 24 Archive Kachel für Kachel gegen tippecanoe 2.78 und 2.82 geprüft (Ergebnis und die eine
Abweichung beim Lärm in DONE.md, die Ursache inzwischen in manby gefixt). Stufe 2: Unfälle direkt
als MLT — der stärkere Encoder bringt −41 … −44 % statt −25 … −28 %, und der Bau dauert ~4 statt
~12 min, weil der Umweg über MVT und JS-Konverter wegfällt. Stufe 3a: sieben Kontext-Ebenen.
Stufe 3b: Cluster und Szenarien über `mlt_join.py`. Ausgerollt 2026-11-28 (`main` = `fbe0f87`).

---

## Reproduzieren

`uv --directory pipeline run unfallkarte accidents tiles <parquet>` schreibt die MLT direkt (die
anderen Ebenen über ihre eigenen Befehle). Prüfen:

- `node tools/tiles/diff-archives.mjs <alt> <neu>` — dekodiert Kachel für Kachel, auch MVT gegen
  MLT; `--mlt-decoder=…` für einen fremden Decoder wie den von routing_bulk, `--ignore-number-type`.
- `node tools/mlt/compare.mjs <mvt> <mlt>` — Archivgröße je Zoom, Viewport-Bytes (gzip -6),
  Dekodierzeit; andere Zoomstufen mit `--zooms=7,9,11 --decode-zoom=8`, etwa für Cluster oder
  Szenario-Flächen.
- Browser-Messung mit `tools/perf/` (PERFORMANCE_PLAN.md, „Messmethode").

`@maplibre/mlt` 1.3.0 importiert in Node intern ohne Dateiendungen; `tools/mlt/lib.mjs` löst das
mit einem Resolve-Hook, kein Bundler nötig. Der frühere JS-Konverter (`tools/mlt/mvt-to-mlt.mjs`)
liegt in der Git-Historie (zuletzt in `a5d4f7a`).
