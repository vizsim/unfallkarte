# TODO — Offene Punkte

Stand: 2026-11-29. **Diese Datei ist die einzige Liste offener Punkte** — für Web und Pipeline.
Was erledigt ist, zieht mit Datum, Begründung und Messwerten nach [`DONE.md`](DONE.md) um
(gleiche Gliederung), damit diese Liste kurz bleibt. Hintergrund und Messungen stehen in den
Fachdokumenten, auf die die Punkte verweisen.

## Web-Architektur

Die Roadmap Web-Teil (Smoke-Tests → Layer-Registry → Permalink v2 → Vite) ist bis auf Stufe 4
erledigt; Verlauf und Begründungen in [`DONE.md`](DONE.md).

- [ ] **TypeScript** (Roadmap-Stufe 4) — lohnt an den Stellen mit impliziten Objektformen:
      Popup-Entry, Layer-Registry, Manifest, Permalink-Format. Günstiger Zwischenschritt ohne
      Build: `tsconfig.json` mit `checkJs` + JSDoc-Typen (IDE meldet heute schon z. B.
      `window.map`-Zugriffe und ungenutzte Variablen). Vite transpiliert TS, prüft aber keine
      Typen → `tsc --noEmit` als eigener CI-Schritt.
- [~] **Legende aus der Registry erzeugen** (Registry-Schritt 5b) — 7 Einträge kommen über das
      Feld `legend` (`js/ui/legendMarkup.js`): schools, health, playgrounds, crossings,
      platforms, population und Lärm (EIN Eintrag `laerm1` mit Chip); die SVZ-Größenskala
      entsteht aus den Karten-Konstanten. **Offen:** obs + movebis (mehrere
      Überschriften/Swatch-Gruppen, inline gestylte Linienstärken). Bewusst NICHT vorgesehen:
      svz/telraam (Modus-Chips), maxspeed/uspeed (Farbverlauf bzw. Regler im Block), bikelanes
      (eigenes Markup) — dafür müsste der Generator Layout in Daten kodieren, teurer als der
      Gewinn.
- [ ] **Rest außerhalb der Registry** (bewusst): Unfälle/Cluster (Kern-App, eigene Filter-UI),
      Mapillary (eigenes Modul mit Token + dynamischen Layern), Radinfrastruktur
      (`js/map/bikeLanesLayers.js`, externe TILDA-Tiles). Radinfra wäre der einfachste
      Nachzügler.

## Stabilität

- [ ] **Deploy ohne Retry/Backoff** (`pipeline/src/unfallkarte/deploy.py`) — ein transienter
      B2-500 bricht `b2 sync` mittendrin ab und hinterlässt ein Teil-Deploy. Retry-Loop
      (3× exponentieller Backoff) für B2, dazu `requests`-Retry für die Geofabrik- und
      Accidents-Downloads. *(aus dem Review nach dem Refactor, 2026-06)*
- [ ] **Beobachten: pmtiles 4.5.0 unter hektischem Zoomen gegen B2** — genau der Pfad, den
      4.5.0 ändert, ist NICHT verifiziert: drei Proben (schnelle `jumpTo`-Folge ohne lokale
      Daten) scheiterten an einem Playwright-/Node-Fehler (`Cannot create a string longer than
      0x1fffffe8 characters`, Läufe von 4–5 min trotz kürzerem Limit), dessen Ursache offen
      blieb — Artefakt des Probe-Skripts oder echtes Hängen nach abgebrochenen Anfragen.
      Bewusste Entscheidung (User), 4.5.0 trotzdem mitzunehmen, weil der Normalbetrieb belegt
      ist. **Wenn auf der Live-Seite nach schnellem Zoomen Tiles ausbleiben:** pmtiles auf
      4.4.1 zurück (`npm i -E pmtiles@4.4.1`), sonst nichts nötig.
      Sauber klären ließe es sich mit derselben Probe gegen 4.4.1 UND 4.5.0, Logs nach jedem
      Schritt, nie zwei Playwright-Läufe parallel.

## Ladezeit / Laufzeit

Hintergrund, Messungen und Bewertung: [`PERFORMANCE_PLAN.md`](PERFORMANCE_PLAN.md); die IDs
und ihre Reihenfolge stehen dort im Maßnahmenkatalog.

- [ ] **D1 — Zähler nur einmal je Bewegung** (auf `idle`, per `requestIdleCallback`, Abbruch
      bei `movestart`); heute läuft `recount()` auf `moveend` UND `idle`.
- [ ] **D3b — Torten ggf. auf 2-%-Schritte** (Option nach D3, das mit 1 % läuft — siehe DONE.md).
      Gleiche Tour gemessen (z6 → z7 → Ruhrgebiet z8 → Berlin z8–z10): Zusatzzeit durch Torten
      1 % 38,8 s · 2 % 26,8 s · 5 % 19,8 s; Bilder 670 · 359 · 163; Stufe 3,6° · 7,2° · 18°.
      Umstellung = eine Zeile in `percent()` (`js/utils/generatePieIcon.js`), Erwartungen in
      `tests/unit/pieIcon.test.js` anpassen, Golden neu aufnehmen.
- [ ] **A7 — Mapillary-TS-Layer unsichtbar anlegen** (`addLayers.js`), sonst Anfragen bei
      Links direkt auf z ≥ 14.
- [ ] **B1 — CDN-Cache für die Kacheln** (`tiles.vizsim.de`, = Stufe 1 in `PERFORMANCE_PLAN.md`)
      — heute cacht Cloudflare die PMTiles gar nicht (`cf-cache-status: DYNAMIC`, `.pmtiles` steht
      nicht auf Cloudflares Standardliste): jede Range-Anfrage geht bis B2, gemessen 0,1–0,12 s bis
      zum ersten Byte aus Berlin (erste mit Verbindungsaufbau 0,4 s; 2026-11-28). Eine Cache Rule
      („Eligible for cache" für `/file/unfallkarte-data-v2/*.pmtiles`) gibt es im Free-Plan,
      kostet nichts und spart B2-Download-Anfragen. Gewinn beim Start klein (nach A2 ~0,1 s je
      Welle von Kachel-Anfragen), mehr beim Pannen/Zoomen; dazu robuster gegen B2-Aussetzer
      (vereinzelte CI-Rotläufe mit CORS-Fehlern). Vorher/nachher mit `tools/perf/` gegen die echte
      Seite messen. **Haken:** (1) `manifest.json` NIE cachen (eigene Bypass-Regel) — die
      Reihenfolge beim Formatwechsel und die CI hängen daran, dass ein neues Manifest sofort gilt;
      (2) stabile Namen, neue Inhalte beim Update → erst den Purge nach jedem `deploy` bauen
      (API-Token in `.env`), dann die Regel scharf schalten, sonst mischen sich alte und neue
      Byte-Bereiche = kaputte Kacheln; (3) Dateien bis 343 MB: Free cacht bis 512 MB je Datei; wie
      lange der erste Abruf je Rechenzentrum bei Range-Anfragen dauert, vorher prüfen („Origin
      Range Requests", PERFORMANCE_PLAN). Danach neu bewerten, was dort in Stufe 3 zurückgestellt
      ist (Cluster-Quelle lazy, `cache` beim Manifest). Zusammen mit „Cloudflare-Cache für die
      beweglichen Dateien" (Daten-Export) angehen.
- [ ] **C1 — z11-Einzelpunkt-Kacheln** messen (größte z11-Kacheln), dann inhaltlich entscheiden.
      Hängt mit der offenen Größenbremse zusammen (`no_tile_size_limit`/`no_feature_limit`,
      PERFORMANCE_PLAN Stufe 2).
- [ ] **B3 — ZXY-Kacheln über einen Worker** (Muster OSM-US-Tileservice), wenn Kosten/Limits
      passen. Später: D2 (Zähler im Worker), B4 (Brotli), C3 (zopfli), E1, E2, E4.

## Analyse-Report (`report.html`, Stand: [`ANALYSE_REPORT.md`](ANALYSE_REPORT.md))

Live seit 2026-11-07 **nur der Datenteil** (Stand: DONE.md): Kreuzung und Einrichtung, Abschnitte
1–5 + Datengrundlage, Druck; seit 2026-11-29 auch Gebiet und Gemeinde (ohne Rechtsteil); Einstieg über das Akkordeon „Analyse", Rechtsklick und Popup-Link. Der
Rechtsteil (Weg A/B/C, Maßnahmen, Zuständigkeit, Landesregeln, Brief) ist gebaut und getestet, aber
hinter `VITE_REPORT_LEGAL` bis R0. Vision, Konzept mit Quellen und Prototyp:
`docs/intern/analyse_report/`.

- [ ] **R0 — Juristische Durchsicht** von Regelwerk 0.1.0 und Textbausteinen (RDG § 6 Abs. 2);
      danach `rules/params.js` + Changelog versionieren. Amtliche Wortlaute (§ 45 Nr. 4/6/10,
      VwV zu Z. 274) gegen gesetze-im-internet.de/BAnz prüfen. Erst dann den Rechtsteil live
      schalten (`VITE_REPORT_LEGAL=1` im CI-Build bzw. Schalter entfernen).
- [ ] **R7 — Pipeline:** `ags` in `census_population` (include) → Gemeinde/Kreis sicher statt
      über Photon; `LICHT`/`USTRZUSTAND` in `accidents_single` (vorher Kachelgröße messen).
- [ ] **R8 — Pipeline:** `report/coverage.json` (Land × Jahr, Logik `_valid_laender`) statt
      der Heuristik im Report; `report/uko_rules.json` gemeinsam mit Sc9; später
      `report/baselines.json` → Weg B mit Referenzvergleich (B3).
- [ ] **R9 — OSM K3:** `priority_road`, `lanes`, `oneway`, `entrance`, `opening_hours`,
      `amenity=childcare`, `crossing_ref`, `school:*`, `access`, Knoten `highway=traffic_signals`
      in osmconf/`osm.yaml` + Report-Feldvertrag (`js/report/sources.js`). (`source:maxspeed`
      erledigt: seit 2026-11-06 in den Kacheln, der Report liest daraus die Ortslage.)
- [ ] **R10 — Sc3 auf 500 m** (§ 45 Abs. 9 S. 4 Nr. 4 seit 11.10.2024) + Legendentext.
- [ ] **R11 — Sc8-Popup:** „Orientierungswert ~57 dB(A)" ersetzen (L_DEN ≠ Beurteilungspegel).
- [ ] **R12 — Zuständigkeit:** `report/zustaendigkeit.json` (GV-ISys + Landeslisten: Große
      Kreisstädte, selbständige Gemeinden …) statt der Textregeln in `addressee.js`; ST, SH, TH,
      RP, SL primär belegen.
- [ ] **R13 — `geo.make_osm_oid`:** Relations-Multipolygone ergeben `node/<Relations-ID>` →
      `relation/…` (Sc6-OSM-Link, Report-Einstieg aus Sc2/6/8 findet die Einrichtung sonst nicht).
- [ ] **R14 — Sc9 an `report/uko_rules.json`** anbinden (Kriterien je Land wie im Report).
- [ ] **R15 — Straßenzug** (`sel=s:`), Radinfrastruktur (TILDA) im Report.
- [ ] **R17 — Gebiet und Gemeinde ausbauen** (live seit 2026-11-29, DONE.md): Kontext aus Kacheln
      für kleine Gebiete (Straßen-km nach Tempo, Einrichtungen, Sc9-Häufungen), Vergleich
      Land/Bund/RegioStaR (R8), Kreise (`sel=ags:` 5-stellig) und Stadtbezirke (Berlin/Hamburg aus
      `ags` der Unfalldatei), „Gemeinde" im Export-Dialog. Daueraufgabe: Gemeinde-Steckbriefe nach
      jedem `publish build` neu bauen (`admin build`, dann `deploy`).
- [ ] **R16 — Ladezeit des Reports messen** (Pages-ähnlicher Server, `tools/perf/`): Range-Anfragen
      je Report (~16 Archive), ggf. Leseradien/Zoom je Archiv nachschärfen. Kartenstart ist
      gemessen (DONE.md: +0,04–0,06 s Mobilfunk). Option: Akkordeon erst beim ersten Gebrauch laden
      (Stub in `main.js`, Rest per `import()`) — spart höchstens 5,6 KB gzip (~30 ms).

## Frontend / UX

- [ ] **Cluster ausbauen** (Stand: DONE.md) — Unfalltyp/-art als weitere Chips (Daten stecken schon in
      `cluster_modes_mlt.pmtiles`). Trend: relativ zum Bundestrend färben („stärker gestiegen als Deutschland")
      und je Land einen längeren Zeitraum nutzen, wo es länger erfasst ist (z. B. 2017–19 gegen 2023–25).
      Nach jedem Daten-Update meldet `cluster-modes.spec.js`, wenn ein Bundesschnitt oder der Bundestrend
      in `clusterModes.js` abweicht — dann dort nachziehen (Trend-Zeitraum ggf. um ein Jahr schieben).
- [ ] **Punktfarbe „Beteiligung" zeigt den schwächsten Beteiligten nicht** — `styleConfig.js` prüft
      Rad, Pkw, Fuß, … der Reihe nach; ein Unfall Fußgänger + Pkw erscheint darum als Pkw. Reihenfolge
      nach Verletzlichkeit (Fuß, Rad, Krad, Pkw, Güter-Kfz, Sonstige) wäre ehrlicher.
- [ ] **A11y über die Klapp-Pfeile hinaus** — z. B. Kontrast-Audit, Screenreader-Test der
      Filterlisten (Tastatur-Bedienung der Klapp-Pfeile ist erledigt, siehe DONE.md).
- [ ] Optional: `line-layer-opacity` / `fill-layer-opacity` (MapLibre 6) für die halbtransparenten
      Linien (Verkehrsmengen, Tempolimit) — Deckkraft je Layer statt je Feature, also keine
      dunkleren Stellen, wo sich Linien überlappen. *(aus der Analyse zum MapLibre-6-Upgrade)*

## Daten / Pipeline

- [ ] **Alte MVT-Dateien auf B2 löschen** (nach dem Ausrollen von `temp/manby`, DONE.md) — 16 Stück,
      liest niemand mehr: `accidents/accidents_single.pmtiles`, `accidents/combined_cluster.pmtiles`,
      `accidents/cluster_modes.pmtiles`, die alten Namen der 7 Kontext-Ebenen (`osm/health`,
      `osm/playgrounds`, `census/population_100m`, `census/population_1km`, `movebis/movebis`,
      `obs/obs_data`, `telraam/telraam_segments`) und der 6 Szenarien (ohne `_mlt`). `b2 sync` löscht
      nicht; von Hand (`b2 rm`) UND lokal in `pipeline/data/` — sonst lädt der nächste `deploy` sie wieder hoch.
- [ ] **MLT für die übrigen Ebenen** (Stufe 3c, siehe [`MLT_EVALUATION.md`](MLT_EVALUATION.md);
      Cluster + Szenarien sind seit Stufe 3b MLT, `mlt_join.py`):
      (3c) **Fremd gelesene Ebenen:** Schulen, Haltestellen, Querungen, Tempolimit (2) lesen
      routing_bulk (MapLibre 6.3, liest MLT) und wer-ist-zustaendig (5.6, KEIN MLT); HVS liest svz
      (5.6). Umbenennen hieße: die fremde MVT veraltet still. Entweder doppelt bauen (MVT + MLT)
      oder die Projekte umstellen (≥ 5.12). **Zurückgestellt** (Entscheidung 2026-11-28): bleiben
      vorerst MVT, später zusammen mit den fremden Projekten umstellen.
      **Bleiben MVT:** Lärm (MLT in Berlin +13 … +21 % und 3× langsamer dekodiert), Uber (−18 %,
      aber 2,6× langsamer) — beim manby-Update erneut messen (nächster Punkt).
      **Warum langsamer** (gemessen 2026-11-29, Lärm Berlin z11, Node, `@maplibre/mlt` 1.3.0): das
      Dekodieren selbst schlägt MVT (`decodeTile` 4 ms gegen 18 ms), aber MapLibre baut daraus per
      `getFeatures()` wieder ein JS-Objekt je Feature und je Koordinate (+50 ms) —
      `src/source/vector_tile_mlt.ts`, in 6.20 noch unverändert. Weder Browser noch pmtiles.
      Upstream in Arbeit: maplibre-gl-js #8985 (spaltenweiser Weg im Worker), dazu
      maplibre-tile-spec #2010 und #2133 — nur abwarten (unser Messpunkt liegt als Entwurf in
      `docs/intern/maplibre_issues/`, bewusst nicht gepostet). Landet das in einer MapLibre-Version: Lärm + Uber neu messen
      (dann evtl. auch vortessellierte Polygone, die manbys `web`-Profil heute weglässt).
      Optional: Upstream-Issue bei freestiler.
- [ ] **manby-Update** (sobald das Release nach 0.2.13 auf PyPI ist — es bringt die Fixes aus
      #125 und #123, DONE.md „manby-Issues") — Pin in `pipeline/pyproject.toml` anheben, dann:
      (1) `mlt_join.py` durch `manby join` ersetzen (`tile_join` mit `fmt="mlt"`; Tests in
      `test_mlt.py` mitziehen, die Prüfung „Formate nie gemischt" behalten), CLAUDE.md
      („MLT-Ebenen") anpassen. (2) Seit 0.2.12 ist mlt-core neu (0.22.2 → 0.23.0) → die Bytes
      jeder MLT ändern sich: alle MLT-Archive neu bauen und mit `tools/tiles/diff-archives.mjs`
      dekodiert gegen die heutigen vergleichen, die Unfälle auch mit `--mlt-decoder` von
      routing_bulk. Dateinamen und Format bleiben → kein 4-Schritt-Ausrollen, nur `deploy`.
      (3) Lärm (Tag + Nacht) gegen tippecanoe 2.82 vergleichen — sollte jetzt Kachel für Kachel
      gleich sein; dann den Vorbehalt in DONE.md (Stufe 1) schließen. (4) Lärm + Uber als MLT neu
      messen (`tools/mlt/compare.mjs`), dabei `--mlt-profile` probieren (`native`/`min-size`, liest
      GL JS ab 6.0). Wenig Hoffnung: laut manby werden FSST/FastPFOR mit gzip eher größer,
      `min-size` kann die Zeichenreihenfolge ändern, und das langsame Dekodieren liegt an
      MapLibres Umweg über `getFeatures()`, nicht an manby (siehe oben).
- [ ] **Lärm nur mit `Lärmpegelklasse` kacheln** (`include` im Profil `laerm`, `tiles.yaml`) — die
      Kacheln tragen 7 Attribute, die die Karte nie liest (`OBJECTID`, `id`, `source`,
      `measureTim`, `measureT_1`, `Shape_Length`, `Shape_Area`); Füllfarbe und Popup lesen nur
      `Lärmpegelklasse` (`js/layers/context-noise.js`). Probe 2026-11-29 (manby, Berlin per
      `--clip-bounding-box`, z11–12): rohe Kachel z11 MVT 1455 → 1119 KB (MLT 1085 → 654 KB),
      Dekodieren MVT 18 → 13 ms (MLT 59 → 41 ms, Node); Archiv nur −3 % (MLT −6 %), weil gzip die
      wiederholten Texte ohnehin packt. Feature-Zahl gleich. Vorher prüfen: liest ein fremdes
      Projekt die Lärm-Dateien (3c-Liste: nein), `contract.spec.js`. Dann `laerm build` für Tag
      und Nacht, `diff-archives.mjs` (nur die Attribute weg), `deploy`.
- [ ] **Pipeline mit manby-Bordmitteln vereinfachen** (optional, nach dem manby-Update) — alles
      schon in manby, kein Feature-Request nötig (Stand 2026-11-29):
      (a) **`--cluster-categories=UKATEGORIE`** zählt die Werte einer Spalte je Cluster (jeder
      Punkt bekommt `UKATEGORIE:<wert>` = 1, Clustern und Coalesce summieren) — ersetzt die
      One-Hot-Spalten in `write_grouped_geojson` und das handgebaute dünne GeoJSON samt
      Laufzeit-accumulate-Liste der Merkmals-Cluster (`write_cluster_modes_geojson`). **Haken:**
      die Felder heißen `UKATEGORIE:1` statt `UKATEGORIE__1` → Frontend-Vertrag
      (`generatePieIcon.js`, `clusterModes.js`, `accidentPopup.js` samt Unit-/Web-Tests, Golden)
      und neuer Dateiname, Ausrollen wie Stufe 3b (Cluster-Quellen stehen im Code). Die Szenarien
      tragen `UKATEGORIE__k` aus der eigenen Pipeline (`js/layers/scenarios.js`) → entweder zwei
      Schreibweisen oder bei manby um eine Option fürs Trennzeichen bitten. Prüfen: mehrere
      Spalten in einem Lauf (Merkmals-Cluster), Unfälle ohne Beteiligung (heute ohne `BET__`-Feld;
      mit Werteliste zählt manby den Rest als `BET:_other`), BET-Maske als Spalte der Eingabe.
      (b) **GeoParquet direkt als Eingabe** (manby typisiert wie das FGB, das GDAL daraus machte)
      → die GeoJSON-.gz- und FGB-Zwischendateien fallen weg. **Haken:** tippecanoe liest kein
      Parquet, der Vergleichsweg `tiler: tippecanoe` bräuchte für diese Ebenen weiter FGB.
      Vorher/nachher mit `diff-archives.mjs` (Typen können sich gegenüber GeoJSON ändern).
      (c) **`manby stats`** (Größe + Features je Zoom, `--layers`, `--largest=N`) und
      **`manby decode`** für schnelle Blicke in ein Archiv. `tools/mlt/compare.mjs` (Viewport,
      Dekodierzeit im Browser) und `diff-archives.mjs` (prüft mit dem Browser-Decoder) bleiben —
      darum auch kein Request für ein `manby diff`.
- [ ] **Sc6-Tiles ohne Namen** — `scenario6-polys` tragen nur `oid` +
      `total_tempo50_highway_length_m`, kein `name`/`amenity`. Deshalb sahen überlappende
      Buffer (Schulgelände + Kita-Node) im Popup identisch aus; Popup zeigt jetzt Länge +
      OSM-Objekt als Notlösung. Kleine Pipeline-Änderung, große Popup-Verbesserung — dabei
      auch prüfen, welche Attribute Sc1/Sc3/Sc9 mitgeben.
- [ ] **Zensus-Rohdaten auf B2 sichern** — die Archivkopien in `pipeline/data/raw/census/`
      (npgeo-Gitter 100 m 1,05 GB + 1 km 119 MB, PLZ-Gebiete 100 MB, RegioStaR-Excel 11 MB)
      liegen nur lokal und in Nextcloud; der Hub-Download kann verschwinden. Wie bei Uber nach
      B2 `raw/census/` (von Hand, `deploy` synct nur PMTiles + Manifest).
- [ ] **`manifest` stempelt `built` für alle Einträge auf heute** (`manifest.generate`) — ein
      Regenerieren verpasst unbeteiligten Layern ein falsches Baudatum. Das Frontend liest das
      Feld nirgends; sauberer wäre die mtime der jeweiligen Datei. *(vorher PERFORMANCE_PLAN,
      „Neue Funde" 3)*

## Daten-Export (alle Unfälle als Datei auf data.vizsim.de)

Datei, Export in der Karte und „Gebiet zeichnen" sind seit 2026-10-03 live (Verlauf in
`DONE.md`). Konzept: `KONZEPT_DATENEXPORT.md` (intern, nicht im Repo; Entwürfe und
Messskripte in `docs/intern/entwuerfe_datenexport/`).

- [ ] **Cloudflare-Cache für die beweglichen Dateien** — B2 liefert `latest.json`, Alias und
      CSVs mit `no-cache`, Cloudflare macht daraus `max-age=14400` und cacht am Edge (HIT). Nach
      dem nächsten Update zeigen sie also bis zu ~4 h den alten Stand (unschädlich: `latest.json`
      zeigt dann auf die alte, weiter vorhandene Datei). Abhilfe: Cache Rule für
      `/unfallorte/*` „Edge TTL + Browser TTL: Header der Origin respektieren“, oder nach dem
      Deploy diese Dateien purgen.
- [ ] **Vor dem nächsten Deploy**: Lifecycle-Regel für `unfallorte/` (überschriebene Fassungen
      nach 30 Tagen löschen; der Bucket hat bisher keine Regeln — `b2 bucket update
      --lifecycle-rule` setzt trotzdem immer ALLE neu). Optional B2 „Caps & Alerts“
      (Tageslimits gegen Massen-Downloads).
- [ ] Später: Kreis um eine Kreuzung (`sel=k:…`, Terra Draw hat den Modus schon). (Auswertung im
      Gebiet auf derselben Auswahl: Analyse-Report `sel=g:`, live seit 2026-11-29.)
- [ ] Quellenvermerk: vorgegebenen Wortlaut des Bereitstellers prüfen (Konzept § 7.3).

## Aufräumen

- [ ] Altes B2-Bucket `unfallkarte-data` hat nach der Uber-Migration keinen
      Verbraucher mehr → stilllegbar (vorher kurz verifizieren, dass nichts
      Externes darauf zeigt). **Doch, drei** (Suche über ~/ am 2026-09-25):
      - `routing_bulk`: Zensus-Kacheln (`POPULATION_PMTILES_URL` in `src/core/config.js`)
      - `matsim-py-helper`: dieselben Zensus-Kacheln (`pop_writer_v02/_v03*.ipynb`)
      - `maplibre_routing`: `planetiler-de.pmtiles` (`style.json`) — liegt NICHT im v2-Bucket
      Achtung beim Umstellen der ersten beiden: `unfallkarte-data-v2/census/population_100m.pmtiles`
      ist seit 2026-09-25 NICHT mehr die alte Datei — z11–12 statt z9–10 und nur 9 Felder
      (Einwohner, Unter18, AnteilUnter18, a65undaelter, AnteilUeber65, Durchschnittsalter,
      name_23, plz, RegioStaR7). Vorher prüfen, welchen Zoom/welche Felder sie lesen; ggf. ein
      eigenes Profil in tiles.yaml. Für die Planetiler-Basiskarte erst ein neues Zuhause klären.
- [ ] **Git-History entschlacken — oder bewusst lassen** (offen seit dem Refactor,
      2026-06) — die Historie trägt noch die Großdateien der Notebook-Zeit
      (`accidents_12-13.pmtiles` 83 MB, `accidents_11-12.pmtiles` 68 MB, Unfall-Parquet 43 MB,
      Notebooks je 33–37 MB). `git filter-repo` + Force-Push schreibt ALLE Hashes neu: die Tags
      `v2025`/`pre-vite` und die vielen Commit-Verweise in Doku und Code-Kommentaren zeigten
      danach ins Leere. Erst entscheiden, ob ein schlankerer Klon das wert ist.
