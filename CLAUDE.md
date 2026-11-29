# CLAUDE.md — unfallkarte

Interaktive Webkarte für Verkehrsunfälle in Deutschland (Unfallatlas). Die frühere
Notebook-Verarbeitung ist zu einer wartbaren Python-Pipeline umgebaut (Refactor
abgeschlossen). **Offene Punkte stehen ausschließlich in `docs/TODO.md`.** Was erledigt ist,
zieht beim Abhaken samt Datum, Begründung und Messwerten nach `docs/DONE.md` um (gleiche
Gliederung) — die TODO bleibt kurz. Fachdokumente (`docs/MLT_EVALUATION.md`,
`docs/PERFORMANCE_PLAN.md`, `docs/ANALYSE_REPORT.md`) halten Begründung, Zahlen und Methode —
offene Punkte auch dort nur als Verweis auf die TODO. Den alten Refactoring-Plan (Notebooks →
Pipeline) gibt es nur noch in der Git-Historie (Tag `v2025`).
Überblick: `README.md`.
Diese Datei = die Regeln, die in JEDER Session gelten.

## Repo-Layout
- **`pipeline/`** — Python-Pipeline (uv-Paket `unfallkarte`): Code in `src/`, Config in
  `pipeline/config/*.yaml`, Tests in `pipeline/tests/`, Daten (gitignored) in `pipeline/data/`.
  CLI immer aus `pipeline/` heraus, z. B. `uv --directory pipeline run unfallkarte <cmd>`.
- **Repo-Root** — Frontend, gebaut mit **Vite** (`index.html`, `main.js`, `js/`, `style.css`,
  `vite.config.js`). `public/` = Dateien, die zur Laufzeit per URL geholt werden und darum
  ungehasht bleiben (`style.json`, Sprite in `icons/`, og:image). Build → `dist/` (gitignored).
  Ungebaut läuft das Root nicht (nackte Imports aus npm). Warum der Build so aussieht:
  Kopfkommentar in `vite.config.js`.

## Harte Regeln (nicht brechen)
- **Frontend-Vertrag:** PMTiles-**Dateinamen** und **interne Layer-Namen** sind ein
  Vertrag mit dem Frontend (`js/mapdata/addSources.js`, `addLayers.js`). Änderst du
  einen Namen, musst du das Frontend im selben Schritt mitziehen.
- **CRS:** metrische Operationen (Buffer, Distanz, sjoin) in **EPSG:25832**, Output
  immer **EPSG:4326**. Nie vermischen. (Ausnahme: reine `intersects`-sjoins sind
  topologisch und dürfen in 4326 laufen.)
- **Keyless:** kein MapTiler, kein API-Key im Code. Basemap = OpenFreeMap,
  Terrain/Hillshade = Mapterhorn (gehosteter Endpoint).
- **Secrets nur in `.env`** (gitignored, in `pipeline/.env`). Niemals Tokens/Keys committen.
  Einzige bewusste Ausnahme: der öffentliche Mapillary-**Client**-Token in `.env.production`
  (steht ohnehin im ausgelieferten JS); der lokale liegt in `.env.development.local` (gitignored).
- **Lizenz:** AGPL-3.0-or-later. Neue Quelldateien dürfen einen kurzen Header tragen.

## Konventionen
- **Packaging: uv.** Nie `pip install`. Deps via `uv --directory pipeline add`, Ausführung
  via `uv --directory pipeline run`.
- **Tools:** `uv run unfallkarte <cmd>`. Lint: `uvx ruff check` (aus `pipeline/`). Tests:
  `uv run pytest`. Frontend: `npm run dev` (Vite + HMR; `data/` per Middleware mit
  Range-Requests), `npm run build` (→ `dist/`), `npm run test:unit` (browserlos,
  node --test, Sekunden), `npm run test:web` (Playwright gegen den BUILD via `vite preview`;
  belegter Port = Fehler, zweiter Lauf daneben mit `PW_PORT=4174`).
- **Vite-Regeln:** `appType: "mpa"` nicht entfernen (sonst beantwortet Vite fehlende Dateien mit
  200 → Local-first hält sie für lokal vorhanden). `import.meta.env` nur in `js/config/env.js`
  (Unit-Tests importieren `js/` direkt, in Node ist `import.meta.env` undefined). Tests greifen
  auf App-Module über den Test-Hook `window.__app` (main.js) zu, nie per `import("/js/…")` — im
  Bündel gibt es die Pfade nicht.
- **Permalink:** Format v2 in `js/utils/permalinkFormat.js` — REIN halten (kein DOM, kein
  `window`), sonst fällt die browserlose Testbarkeit weg. DOM-Bindung nur in
  `permalinkState.js`. Kürzel (Layer-Zeichen, Regler-Keys, Stil-Codes) sind Vertrag mit
  geteilten Links: nie neu vergeben, nur ergänzen. Neuer Regler = Eintrag in `CONTROLS`.
- **Layer-Registry** (`js/layers/`): ein Eintrag je Legenden-Zeile liefert Quelle(n), Layer-
  Definitionen, Toggle, Zoom-Hinweis, Permalink-Zeichen, Regler (`controls`), Sonderlogik
  (`setup`) und Popups — alle Kontext-Layer + Szenarien laufen darüber. Neue Layer dort
  eintragen (nicht in `addLayers.js`/Einzellisten) und die ID in `DRAW_ORDER` (`addLayers.js`)
  an der gewünschten Stelle der Zeichenreihenfolge einreihen. Quellen + Layer entstehen LAZY
  beim ersten Einschalten (`ensureEntry`) — Code darf nicht voraussetzen, dass ein Registry-
  Layer schon existiert (`map.getLayer(id)` prüfen; Tests: `ensureAllLayers`).
  DOM-IDs (`#toggle-<id>`, `#<id>-legend`) und Permalink-Zeichen sind Vertrag — nie
  umbenennen/neu vergeben. Nach Umbauten: `npx playwright test golden` muss unverändert grün
  sein; gewollte Änderungen mit `--update-snapshots` aufnehmen und den Snapshot-Diff prüfen.
  Außerhalb der Registry: Unfälle/Cluster, Mapillary, Radinfrastruktur.
- **Popups:** ein Hover-Popup für alle Layer (`js/ui/hoverPopup.js`). Neuer Layer mit
  Popup = neuer Eintrag in der Registry `js/ui/popupHandlers.js` — keine eigenen
  `map.on("mousemove", layerId)`-Handler (sonst wieder überlappende Popups).
  `render(props, feature)`: `props` ist bereits HTML-escaped (OSM-Attribute sind
  nutzergeneriert); Rohwerte nur über `feature.properties` und nie ungeescaped ins HTML.
- **Export** (`js/export/`): `accidentExport.js` REIN (kein DOM → `tests/unit/`),
  `exportDialog.js` DOM; beides samt hyparquet/fzstd NUR per dynamischem `import()` (eigener
  Chunk, der Start bezahlt nichts — `export.spec.js` prüft das). Daten = die Veröffentlichung
  (`latest.json` local-first `./data/publish/unfallorte/`, sonst data.vizsim.de), immer die
  versionierte Datei; „wie in der Karte“ = `readSelection()` aus `accidentLayers.js`. Web-Tests
  liefern `tests/fixtures/export/` per Route mit Range aus (neu: `uv --directory pipeline run
  python tests/synthetic.py`).
- **Gebiet** (`js/selection/`): `areaSelection.js` hält das gezeichnete Gebiet und zeigt es als
  schlichten GeoJSON-Layer (Hauptbündel, Permalink `sel=g:<Polyline>`); `drawArea.js` zeichnet
  und bearbeitet mit Terra Draw — nur per dynamischem `import()`, Terra Draw läuft nur während des
  Zeichnens. Solange setzt ein Klick nur Punkte: **jeder `map.on("click"…)`-Handler und jedes
  Cursor-Setzen prüft `isDrawing()`** (`js/map/drawingState.js`; Hover-Popup + Mapillary tun es).
- **MapLibre (seit v6 ESM-only):** kein globales `maplibregl` mehr — immer aus
  `js/lib/maplibre.js` importieren (`import { Popup } from "../lib/maplibre.js"`), nie direkt
  aus dem Paket. MapLibre wird **nicht gebündelt** (versionierte Kopie + Importmap,
  `vite.config.js`): es sucht seinen Worker zur Laufzeit neben der eigenen Datei — gebündelt
  bleibt die Karte ohne jeden Fehler leer. Feature-Objekte aus `queryRenderedFeatures` nie roh
  in `setData` reichen: `properties` hat einen Null-Prototyp und bricht MapLibres Serializer
  STUMM → `{ ...f.properties }`. Ladezeiten nie gegen `npm run dev` oder `vite preview`
  beurteilen (kein gzip, kein Pages-Cache — verfälscht um Sekunden); `dist/` über einen
  Pages-ähnlichen Server messen.
- **Analyse-Report** (`report.html`, `js/report/`, Doku `docs/ANALYSE_REPORT.md`): Datenmodell,
  Regelwerk (`rules/`), Texte und Link-Format sind REIN (kein DOM) und browserlos getestet
  (`tests/unit/report-*`); DOM/Karte/fetch nur in `main.js`. Report-Link-Kürzel (`rv`, `sel=k:`/`e:`,
  `r`, `jahr`, `land` …) sind Vertrag wie der Permalink. Liest der Report ein neues Kachelfeld:
  in `DATASETS` (`js/report/sources.js`) eintragen — `tests/web/report.spec.js` prüft es gegen die
  Archive. Rechtliche Aussagen nur mit Primärquelle, Regeländerung = neue Regelwerk-Version.
  **Rechtsteil** (Wege A–C, Maßnahmen, Zuständigkeit, Landesregeln, Brief) nur mit
  `VITE_REPORT_LEGAL=1` (`REPORT_LEGAL` in `js/config/env.js`, als `V.legal` an die Ansichten) —
  Pages baut ihn bis zur juristischen Durchsicht (TODO R0) NICHT; nie per URL-Parameter
  einschaltbar machen. Neue Report-Inhalte mit Rechtsbezug gehören hinter den Schalter
  (`tests/unit/report-views.test.js` prüft, dass im Datenteil nichts durchsickert).
  `reportLink.js` darf `permalinkFormat.js` NICHT importieren (Kreis über die Layer-Registry).
  Gebiet (`sel=g:`) und Gemeinde (`sel=ags:`) lesen die Unfälle aus der veröffentlichten Datei
  (`areaModel.js`), nie einen Rechtsteil. Gemeinden: `admin/municipalities.pmtiles` + je Gemeinde
  `admin/municipalities/<AGS>.json` (`unfallkarte admin build`, nach `publish build`) — Dateinamen,
  Layer und JSON-Felder sind Vertrag mit `js/selection/municipalities.js`.
  Einstieg in der Karte (experimentell): `js/analysis/` — Akkordeon „Analyse" in der Legende,
  Kontextmenü (`contextmenu` = Rechtsklick UND langes Drücken, das meldet MapLibre selbst) und
  der Popup-Link „Analysieren →"; alle drei setzen dieselbe Auswahl. Einrasten und Vorschau
  (`analysisData.js`) nur per dynamischem `import()`. Beim Wählen gilt `setDrawing(true)`.
- Code: kurz, getippt, ruff-konform. Keine Notebooks in der Pipeline.
- Config-getrieben: Jahres-Quirks/Filter/Tile-Profile in `pipeline/config/*.yaml`, nicht im Code.
- **Kacheln baut manby** (`tiler: manby` in `pipeline/config/tiles.yaml`; Rust-Nachbau von
  tippecanoe 2.82, gleiche Optionen und Kacheln, exakt gepinnte Python-Abhängigkeit). Werkzeug-
  oder Versionswechsel = jedes Archiv vorher/nachher mit `tools/tiles/diff-archives.mjs`
  vergleichen (DONE.md, „manby"). FGB-Ganzzahlen kommen seit manby/tippecanoe 2.81 als **Zahl**
  ins Tile (bis 2.80 als String) → im Frontend weiter `["to-number", …]` bzw. `Number(...)`, nie
  mit `"1"` vergleichen; Feature-Filter (`-j`) in `tiles.yaml` vergleichen mit Zahlen.

## System-Binaries (nicht via pip)
`osmium-tool`. b2-CLI via `uv tool install b2`. manby kommt über uv (Pipeline-Abhängigkeit),
tippecanoe + tile-join braucht nur noch, wer mit `tiler: tippecanoe` vergleichen will.
Versionen siehe README. (`ogr2ogr`/gdal-bin wird **nicht** gebraucht — OSM-PBF
wird direkt mit pyogrio gelesen, das GDAL mitbringt.)

## Referenz-Repos (Muster übernommen)
- `vizsim/gradients2osm` → Karten-Panel unten links, OpenFreeMap+Mapterhorn-Setup, B2-Upload.
- `vizsim/hilo_profiler` → Karten-Panel-/Geocoder-Stil, Layout der Bottom-Left-Controls.
- `vizsim/mapillary_coverage_analysis` → Radinfrastruktur-Layer (TILDA).

  Hinweis: Die Mapillary-Mapping-Szenarien (sc4/5/7) wurden **bewusst nicht** übernommen
  und sind aus Pipeline und Frontend entfernt.

## Daten & Deploy
- `pipeline/data/` ist gitignored: rohe + abgeleitete Artefakte (PMTiles/Parquet/PBF) liegen
  lokal und auf B2, nicht im Git. Lokales `./data/` (Repo-Root) ist ein gitignored Symlink darauf.
- **Local-first + B2-Fallback:** Frontend probt `./data/<file>`, fällt bei 404 auf B2 zurück.
  Steuerung über ein generiertes `manifest.json` (local-first gelesen, sonst aus dem Bucket),
  gespeist aus `pipeline/config/sources.yaml`.
- **Bucket `unfallkarte-data-v2`** (public + CORS), ein Subfolder je Quelle (`accidents/`,
  `osm/`, `scenarios/`, `census/`, `noise/`, …; `raw/` geht nicht mit). `b2 sync` spiegelt den
  lokalen `data/`-Baum 1:1 → Pfade lokal == remote. Stabile Dateinamen (kein Datum im Namen),
  Datum lebt im Manifest. Alle Layer kommen aus der Pipeline; das alte Bucket
  `unfallkarte-data` liest die Karte nicht mehr (fremde Projekte schon, TODO „Aufräumen").
- **MLT-Ebenen:** `encoding: mlt` + Dateiname `*_mlt.pmtiles` in `sources.yaml` (pytest prüft
  beides zusammen), gebaut per `tile_format: mlt` (Profil bzw. `osm.yaml`). Das Frontend nimmt
  das Format aus dem Manifest — außer bei den Unfall-Quellen samt Clustern (`ACCIDENT_SOURCES`,
  Datei + `encoding` im Code; Unit-Test hält sie gegen sources.yaml). Ebenen aus mehreren Teilen
  (Cluster, Szenarien): alle Teile EIN Format; MLT fügt `mlt_join.py` zusammen, `manby join`
  kann kein MLT. Formatwechsel ausrollen IMMER so: (0) neue Dateien mit dem ALTEN
  Manifest hochladen, (1) Frontend pushen, (2) frühestens 10 min später (Pages-Cache) Manifest
  neu + `deploy`, (3) Golden-Snapshot fürs neue Manifest pushen (er hält Datei + Format jeder
  Quelle fest, die CI liest das Manifest von B2). Sonst liest eine alte Seite MLT als MVT oder
  die CI wird rot. Dateien, die fremde Projekte lesen (DONE.md, „Stufe 3"), nicht umbenennen.
- **Veröffentlichung** (`unfallkarte publish build|deploy`, `pipeline/config/publish.yaml`): alle
  Unfälle als EINE GeoParquet-Datei nach `data.vizsim.de/<dataset>/` — anderer Bucket
  (`vizsim-public-archive`, Schlüssel `B2_ARCHIVE_KEY_*`), nie über `deploy`/`b2 sync`. Ab dem
  ersten Upload sind Dateinamen und `latest.json` ein Vertrag mit fremden Skripten; versionierte
  Dateien nie überschreiben. Jahre mit `karte: false` (2016) gibt es nur dort, nicht in der Karte.

## Verifizieren (Sicherheitsnetz)
- **Golden-Reference** (`pipeline/tests/golden/`): Feature-Counts/Spalten/Jahre des Accident-
  Parquets müssen stabil bleiben (`golden.py compare`). `uv run pytest` + `uvx ruff check` grün.
- Frontend-Änderungen: `npm run test:web` (Playwright-Smoke-Tests in `tests/web/`, headless
  Chromium) — keine JS-Fehler, Layer laden local-first/B2, Hover/Popup/Klick funktionieren.
  Neues Verhalten = neuer Test dort. Pflicht vor jedem Lib-Upgrade (`package.json`, exakt
  gepinnt).
- CI (`.github/workflows/ci.yml`): ruff + pytest + Build + Smoke-Tests bei Push/PR; auf `main`
  danach Deploy des getesteten `dist/` nach GitHub Pages (nur hinter grünen Frontend-Tests).

## Vorgehen
- Refactor abgeschlossen: accidents (Karte 2017–2025, Veröffentlichung ab 2016), OSM-Layer und
  alle Szenarien (1/2/3/6/8/9) sind portiert, gebaut und deployt; Frontend keyless mit
  Local-first/B2.
- Kleine, fokussierte Commits auf `main` — ein Push dorthin wird nach grünen Frontend-Tests
  automatisch nach GitHub Pages deployt (vizsim.de/unfallkarte/), ist also ein
  Produktiv-Deploy. Größere
  Umbauten auf einem `temp/*`-Branch bauen und erst nach grünen Tests mergen. Der Stand vor
  dem Pipeline-Refactor hängt als Tag `v2025` (kein Branch — er liegt auf derselben Linie),
  der letzte Stand vor Vite als Tag `pre-vite` (Rückweg: Kopf von `.github/workflows/ci.yml`).
  Offene Punkte siehe Auto-Memory
  bzw. `docs/TODO.md`.
