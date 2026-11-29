# Erledigt

Abgeschlossene Punkte aus [`TODO.md`](TODO.md) — mit Datum, Begründung und Messwerten, so wie
sie beim Abhaken dort standen, und gegliedert wie TODO.md. Zahlen und Code-Verweise beschreiben
den Stand zum jeweiligen Datum; Dateien und Funktionen können seither gewandert sein.
Hintergrund zu den großen Umbauten steht in den Fachdokumenten daneben (`docs/`).

## Roadmap Web-Teil (Reihenfolge bewusst: jede Stufe nutzt die vorige)

Auslöser: das MapLibre-Upgrade 5.6→5.24 (f58bd27) hat den Cluster-Hover zwei Monate
lang stumm gebrochen (`setData` klont per Structured-Clone, rohe `MapGeoJSONFeature`
sind nicht klonbar). Kein Typ hätte das gefangen — ein Browser-Smoke-Test schon.

1. [x] **Playwright-Smoke-Tests + CI** (2026-09-18) — `tests/web/smoke.spec.js` (6 Tests:
       Laden ohne JS-Fehler, Cluster-Hover mit Hover-Pie, #30 gestapeltes Popup + Pin/Unpin,
       #31 überlappende Sc9-Flächen, Sweep über alle Layer, openOnClick→OSM), `npm run
       test:web`; datentolerant (Tests suchen ihre Stellen selbst), läuft ohne Build und ohne
       lokale Daten (B2-Fallback, verifiziert). Gegenprobe: mit wieder eingebautem
       setData-Bug schlägt der Cluster-Test an. CI: `.github/workflows/ci.yml`
       (ruff + pytest + Smoke-Tests). Ausbaubar: Permalink-Roundtrip, Filter/Feature-Counter,
       Legenden-Zoom-Hinweise.
2. [~] **Layer-Registry als Single Source of Truth** — ein Layer stand an ~8 Stellen parallel
       (`sources.yaml`, `addSources.js`, `addLayers.js` 1677 Z., `setupLayerToggles.js`, drei
       Listen in `legendHandlers.js`, `permalink.js`, `popupHandlers.js`, `index.html`). Jetzt:
       `js/layers/registry.js` + ein Eintrag je Legenden-Zeile (`{id, kind, source, layers,
       permalink, dataMinZoom, popups}`), Dateien nach Gruppe (`context-osm.js`,
       `context-noise.js`, `context-cycling.js`). Abgesichert durch `tests/web/golden.spec.js`
       (Snapshot: Quellen, alle Layer-Definitionen, Toggle→Layer/Legende/Zoom-Hinweis/Permalink).
       - [x] Schritt 0 (2026-09-18): Golden-Reference aufgenommen.
       - [x] Schritt 1 (2026-09-18): 8 einfache Kontext-Layer (Schulen, Gesundheit, Spielplätze,
             Übergänge, Lärm 1/2, OBS, Stadtradeln) → Quellen, Toggles, Legenden-Sichtbarkeit,
             Zoom-Hinweise, Permalink-Zeichen und Popups kommen aus der Registry. Golden-Diff =
             nur der gewollte Permalink-Fix (Telraam `z` + Radinfra `f` fehlten in `kontextKeys`).
       - [x] Schritt 2 (2026-09-18): Layer-DEFINITIONEN (Paint/Filter) dieser 8 per Skript
             wortgleich aus `addLayers.js` in die Einträge gezogen (1677 → 1266 Z.). Einträge
             lassen weg, was sie schon sagen (`source`, `minzoom` = `dataMinZoom`,
             `visibility: none` → Defaults in `registry.js`). Zeichenreihenfolge = Reihenfolge der
             `addEntryLayers()`-Aufrufe in `addLayers.js`; Golden unverändert grün.
       - [x] Schritt 3 (2026-09-18): Szenarien über die Fabrik `scenario({n, color, fillOpacity,
             polysFilter, pointsFilter, extraLayers, controls, popup})` in `js/layers/scenarios.js`;
             Schwellen-Regler generisch in `js/ui/setupEntryControls.js`. `addLayers.js` 1266 →
             966 Z., `setupScenarioControls.js` 180 → 32 Z. (nur noch Uber-Regler). Golden
             unverändert. Einzige Verhaltensänderung: beim Wiedereinschalten gilt der ANGEZEIGTE
             Reglerwert (Sc1/2/8 sprangen still auf „>= 0" zurück). Aufgefallen: doppelte
             `filter`-Schlüssel in den alten Layer-Objekten (letzter gewann still; durch die
             Fabrik weg), tote Legenden-Keys `scenario1…6` (entfernt). Nachgezogen: tote
             auskommentierte Sc3/Sc6-Slider-Blöcke aus `index.html` entfernt, Sc8-Slider
             `value="50"` lag unter `min="60"` (Browser klemmte still auf 60) → `value="60"`. sc6 `fill-opacity` 0.4 ist KEIN Bug: benannter Parameter `fillOpacity` — halbtransparent, damit Straßen + rote Tempo-50-Abschnitte darüber lesbar bleiben.
       - [x] Schritt 4 (2026-09-18): Layer mit Hook statt reinem Sichtbarkeits-Toggle —
             `js/layers/traffic-speed.js` (Tempolimit: 12 Layer aus EINER Fabrik = 2 Netze ×
             Richtung × bedingt, eine Farb-Expression; Uber mit Stunden-Regler über
             `controls.apply` + `debounceMs`) und `js/layers/traffic-volumes.js` (hvs + svz mit
             `toggle: "custom"` + `setup()` für Master/Unter-Haken/DTV|SV-Modus; Telraam mit
             `setup()` für Auto/Rad). Registry kann jetzt mehrere Quellen je Eintrag (`sources`).
             Chart-Popup → `js/ui/uspeedChart.js` (bekommt `map` aus dem Event statt `window.map`).
             `addLayers.js` 1677 → 401 Z. (nur noch Unfälle, Cluster, Mapillary),
             `setupLayerToggles.js` → 40 Z., `setupScenarioControls.js` gelöscht, der
             `setLayerZoomRange`-Nachbrenner in `main.js` entfällt (Tempolimit-`minzoom` kommt aus
             `dataMinZoom: 11`). Golden-Diff: nur 12× `maxzoom: 24` weg (= MapLibre-Maximum,
             Überbleibsel von `setLayerZoomRange`). Neu: `tests/web/traffic.spec.js`.
       - [x] Schritt 5a (2026-09-19): **Sichtbarkeit bekommt EINEN Eigentümer.** JS setzt nur
             noch Zustand (`.legend.collapsed`, `.legend[data-zoom]`, `.is-on`/`.is-due`), über
             `display` entscheidet CSS. Vorher taten das drei Mechanismen gleichzeitig (inline
             aus dem JS, CSS-Klasse, 39 inline `display:none` im HTML) — inline gewann, also
             reparierte `updateLegendVisibilityByZoom` hinterher, was `setLegendCollapsed`
             überschrieben hatte. Darin liefen zwei Bedingungen unbemerkt tot: `clusterLegendEl`
             (Schlüssel existierte nie) und `#mapillary-legend` (ID existiert nicht im Repo).
             `style.display` in legendHandlers.js 11 → 0 (334 → 254 Z.), inline im Markup 39 → 5
             (die 5 gehören eigenen Modulen). `updateScenarioLegendVisibility` ersatzlos weg —
             hing an `map.on("zoom")`, lief also bei JEDEM Zoom-Frame.
       - [~] Schritt 5b (2026-09-19): **Legenden-Einträge aus der Registry erzeugen.**
             `js/ui/legendMarkup.js` + Feld `legend` ({label, tip, vintage/vintageAttr,
             swatches} bzw. {heading, note, stops}); im HTML nur noch
             `<div data-legend-entry="<id>">` — die Reihenfolge bleibt so im Markup ablesbar.
             Erledigt: schools, health, playgrounds, crossings, laerm1, laerm2.
             `index.html` 1325 → 1161 Z. (−164). Der Generator wirft laut bei Platzhalter ohne
             Eintrag bzw. Eintrag ohne `legend`. Nebenbei: das hartkodierte Datum `25-07-31` in
             den Quellen-Tooltips ist weg (der Stand kam ohnehin aus dem Manifest).
             Seither (2026-09-25): platforms und population kamen gleich mit `legend`, Lärm
             wurde EIN Eintrag (`laerm1`, Chip Tag-Abend-Nacht | Nacht), die SVZ-Größenskala
             entsteht aus den Karten-Konstanten (`df9437b`). Rest offen in [`TODO.md`](TODO.md).
2b. [x] **Permalink neu aufgesetzt** (2026-09-19) — Format **v2**:
       `?v=2&map=<zoom>/<lat>/<lng>&uk=…&bet=…&jahr=…&typ=…&art=…&s=…&d=1&l=…&n=…&o=…`,
       benannte Parameter statt positionsbasiertem `?p=a,b,c,…`, Ansicht in OSM-Konvention
       (`map=z/lat/lng`), und **geschrieben wird nur, was vom Default abweicht** — die
       Startansicht ist damit `?v=2&map=12.00/52.31500/13.63400` (112 → 32 Zeichen).
       - Drei Module: `permalinkFormat.js` (REIN — kein DOM, kein `window`; ohne Browser
         testbar), `permalinkState.js` (`readState`/`applyState`, die einzige DOM-Bindung),
         `permalink.js` (nur noch Verdrahtung, 269 → 69 Z.).
       - **Regler/Modi sind jetzt im Link** (Sc-Schwellen, Sc9-Kriterium, Uber-Stunde,
         SVZ-DTV/SV, SVZ-Unterhaken, Telraam Auto/Rad) — fehlten in v1 komplett.
       - `applyState` SETZT `checked`/`value` statt `.click()` zu simulieren (ein Klick
         toggelt → hing am Vorzustand) und feuert nur bei echter Änderung → idempotent,
         reihenfolge-unabhängig. Die URL wird nur noch geschrieben, nie zurückgelesen: der
         rAF-Umweg samt hartkodierter Default-Ansicht in `permalink.js` entfällt (Ursache
         des CI-Rennens).
       - Jahre ohne Tabelle (`2017`↔`17`, Bereiche `jahr=20-25`) — v1 hatte eine Liste, die
         bei jedem neuen Datenjahr nachgezogen werden musste; 2026 hätte still gefehlt.
       - Alte `?p=`-Links werden weiter gelesen und beim Laden auf v2 hochgeschrieben.
       - Tests: `tests/unit/permalinkFormat.test.js` (17 Stück, `npm run test:unit`, node
         --test, läuft in ~0,2 s ohne Browser) + `tests/web/permalink.spec.js` (Roundtrip
         inkl. Regler, Kurz-Link, v1→v2-Aufstieg). Golden-Diff = nur die Szenario-Kodierung
         (`sc9` → `9`). Dabei gefunden und gefixt: ohne Link lief `updateLayerFilter` nicht
         mehr → Unfall-Layer ohne Filter/unsichtbar (vom Golden-Snapshot gefangen).
       - *Bewusst NICHT „verhasht":* Kontext/Szenarien stehen schon bei einem Zeichen je
         Layer; eine Bitmaske über die Unfall-Filter spart gegenüber „Defaults weglassen" im
         schlechtesten Fall ein Zeichen, kostet aber Lesbarkeit und macht die Bit-Reihenfolge
         zum harten Vertrag (ein neues Unfalljahr verschöbe alle alten Links).
3. [x] **Vite** (2026-09-23, live seit `50d7fd5`) — Plan, Spike, Messungen und Begründungen standen
       in `docs/VITE_MIGRATION.md` (gelöscht 2026-10-04, abrufbar mit
       `git show fe14c41:docs/VITE_MIGRATION.md`). Build nach `dist/`; MapLibre bleibt
       ungebündelt (Importmap + versionierter Ordner — gebündelt fände es seinen Worker nicht,
       die Karte bliebe ohne jeden Fehler leer); Libs aus npm exakt gepinnt, `vendor/`
       gelöscht; Mapillary-Token zur Bauzeit (`.env.production` / `.env.development.local`);
       Playwright testet den Build, die CI deployt genau dieses `dist/` nach Pages.
       Pages-Quelle jetzt „GitHub Actions" (Push → CI → Deploy nur bei Grün, Stand davor =
       Tag `pre-vite`). 54/54 Playwright, Golden unverändert. Gemessen: lokal A/B −0,78 s bis
       zum ersten Unfallpunkt (Mobilfunk), live 5,76 → 5,1 s. Nebenbei zwei alte Handy-Fehler
       behoben (Sheet blitzte 3–4 s ausgeklappt auf; Ziehen machte die Seite scrollbar).
4. [ ] **TypeScript** — offen, siehe [`TODO.md`](TODO.md).

## Stabilität

- [x] **CI einrichten** (2026-09-18) — `.github/workflows/ci.yml`: Job `pipeline`
      (uv sync --locked → ruff → pytest) + Job `web` (Playwright-Smoke-Tests gegen den
      public B2-Bucket, Report als Artefakt bei Fehlschlag). Erster Lauf: pipeline grün,
      web 5/6 — der Tempolimit-Test lief auf dem Runner los, BEVOR die App den
      Default-Permalink angewandt hatte (setzt Center/Zoom + alle Haken zurück). Fix:
      Bereit-Signal `<html data-app-ready>` (permalink.js), Tests pollen auf ihre Bedingung
      statt auf `map.loaded()`; `PW_CPU_THROTTLE=4 npm run test:web` simuliert langsame Runner.
      Artefakte öffentlicher Repos ohne Login: `nightly.link/vizsim/unfallkarte/actions/runs/<id>/playwright-report.zip`.
- [x] **CI: `ubuntu-latest` wird ab 2026-10-19 Ubuntu 26** (2026-09-19) — beide Jobs auf
      `ubuntu-24.04` gepinnt, damit der Umstieg ein eigener, datierbarer Schritt bleibt und der
      `web`-Job nicht unvermittelt an `npx playwright install --with-deps` scheitert. Zum Lösen
      des Pins: `@playwright/test` anheben, Pin entfernen, CI gegenprüfen.
- [x] **Frontend-Vertrag testen** (2026-09-18) — `tests/web/contract.spec.js` liest die
      Metadaten der echten PMTiles (lokal = frisch gebaut VOR dem Deploy, CI = Stand auf B2)
      und prüft jeden `source-layer` + jedes im Style benutzte Attribut (automatisch aus
      Filter/Paint/Layout abgeleitet; Slider werden vorher ausgelöst → dynamische Filter
      zählen mit). Nötig, weil MapLibre bei PMTiles NICHT validiert (`vectorLayerIds = null`).
      Fand auf Anhieb zwei alte Bugs: `healthcare:speciality` vs. Tile-Feld
      `healthcare_speciality` (Psychiatrie-Farbe/-Icon + Popup-Zeilen tot) und `biped_counts`
      vs. `biped_count` (Sc2-Slider blendete alles aus) — beide im Frontend gefixt.
      Popup-Attribute deckt ein zweiter Test ab: `render()` läuft mit einem aufzeichnenden
      Proxy → gelesene Properties werden automatisch gegen die Tile-Felder geprüft; bekannte
      Lücken stehen begründet in `KNOWN_POPUP_GAPS` (mit Verfallskontrolle).
- [x] **Popup-Härtung** (2026-09-18) — (a) `hoverPopup.js` reicht `render()` eine
      ESCAPED-Sicht der Properties (Proxy: jeder String HTML-escaped) → Escaping per Default,
      kein Eintrag kann es vergessen; Link-hrefs nur http(s) + Attribut escaped. (b) Jeder
      Eintrags-Callback (render/link/anchor/onEnter/onLeave/onClick) läuft abgesichert: wirft
      ein `render()`, fehlt nur diese Karte („Details nicht darstellbar" + einmaliges
      console.error). Tests: `tests/web/popup-hardening.spec.js` (präparierte Features ersetzen
      einen registrierten Layer; Gegenprobe ohne Escaping schlägt an).
- [x] JS-Libs vendoren statt unpkg (erledigt 2026-07, siehe `vendor/README.md`).
- [x] **MapLibre 5.24 → 6.10** (2026-09-19) — Analyse, Messung und Abweichungen vom Plan stehen in
      `docs/MAPLIBRE_6_UPGRADE.md` (gelöscht 2026-10-04, abrufbar mit
      `git show fe14c41:docs/MAPLIBRE_6_UPGRADE.md`). Kurz: ESM-only (Import über
      `js/lib/maplibre.js`), Pies über `setMissingStyleImageResolver`, WebGL2-Fehlerbanner, zwei
      `modulepreload`. Zweiter, im Plan nicht vorhergesehener Bruch: `properties` mit
      Null-Prototyp → `setData` scheiterte stumm (Hover-Pie leer), gefangen vom Smoke-Test.
      Ladezeit Pages-ähnlich gemessen: 7,66 → 7,30 s. Golden unverändert.
- [x] **pmtiles 4.4.1 → 4.5.0** (2026-09-19) — einzige Änderung: Verzeichnis-Anfragen werden
      abgebrochen, wenn MapLibre die zugehörigen Tile-Anfragen verwirft (spart Bandbreite gegen
      B2). API identisch, Suite + Vertragstests gegen B2 grün, schrittweise B2-Probe in 10 s durch.
      Bleibt ein klassisches `<script>`: der ESM-Build importiert `"fflate"` als nackten
      Bezeichner und ist ohne Bundler nicht ladbar (erledigt sich mit Vite).
- [x] **`vendor/maplibre-gl.js` (5.24) löschen** (2026-09-23) — mit dem ganzen `vendor/` beim
      Vite-Umbau entfernt (Libs kommen jetzt aus npm).
- [x] **Golden-Reference der Pipeline läuft in keinem Test** (2026-09-19) — `golden.py` gab es
      seit dem Refactor, aber keine pytest-Datei rief es auf: das Sicherheitsnetz der Pipeline
      existierte nur, wenn man daran dachte. Jetzt `pipeline/tests/test_golden.py`, zwei Stufen:
      der Abgleich gegen das echte Parquet (Zeilen, Spalten, Unfälle je Jahr, CRS) läuft lokal
      und überspringt sich ohne Daten — und eine Plausibilitätsprüfung der Referenz selbst, die
      IMMER läuft (auch in der CI) und anschlägt, wenn ein Jahr in `accidents.yaml` landet, ohne
      dass die Referenz nachgezogen wurde; die Fehlermeldung nennt den `capture`-Befehl.
      `golden.py` um `diff()` ergänzt (lesbare Abweichungen statt nur Exit-Code) und um die
      Erkennung von Jahren, die NUR im Parquet stehen.
      Beide Zusicherungen per Gegenprobe verifiziert (2026 eingefügt / Referenzzahl verfälscht →
      schlagen an). Korrektur zum alten Eintrag: die Referenz war **nicht** veraltet, sie stand
      längst auf 2017–2025 / 2.219.353 Zeilen. Pipeline-Tests 39 → 41.
      *(vorher REFACTORING_PLAN §13 Punkt 5)*

## Ladezeit / Laufzeit

Hintergrund, Messungen und Bewertung: [`PERFORMANCE_PLAN.md`](PERFORMANCE_PLAN.md) und
[`PERFORMANCE_REPORT_2026-09-24.md`](PERFORMANCE_REPORT_2026-09-24.md) (IDs = Report).

- [x] **D3 — Torten-Bilder quantisiert** (2026-11-07, Branch `temp/cluster-pies`) — Bildname aus
      Größenstufe + Anteilen in ganzen Prozent (`pie-64-1-12`) statt der exakten Zahlen; ein
      vorhandener Anteil bleibt ≥ 1 % (ein Unfall mit Getöteten unter Hunderten verschwindet nicht).
      Ursache im MapLibre-Code nachgelesen: `addImage`-Bilder werden nie freigegeben, und jede Kachel,
      die ein neu hinzugekommenes Bild nutzt, wird neu aufgebaut (`_updateTilesForChangedImages`) —
      die Kosten wachsen mit der Zahl VERSCHIEDENER Bilder, und exakt war fast jede Torte ein Unikat.
      Echte Cluster, Tour z6 → z7 → Ruhrgebiet z8 (headless ohne GPU, nur relativ aussagekräftig):
      vorher 413 / 1.618 / 2.718 Bilder (26 / 100 / 164 MB), beim nächsten Sprung brach die Messung
      ab; jetzt 86 / 270 / 384 Bilder, bis Berlin z10 weiter 670 (~28 MB). Zusatzzeit gegenüber der
      Tour ohne Cluster nach drei Ansichten 24,9 → 8,2 s. 1 % gewählt (3,6°, optisch exakt), 2 % und
      5 % mitgemessen → TODO D3b. Gesichert: `tests/unit/pieIcon.test.js` (der Ausdruck wird mit
      MapLibres Style-Spec ausgewertet), `tests/web/cluster-pies.spec.js` (Tour, < 1.000 Bilder);
      Golden nur in den drei `icon-image`-Ausdrücken neu.
- [x] **A1 + A2: Startpfad** (2026-09-24, `cd492aa`, `f8b055d`) — UI/Permalink bei `style.load`
      statt `load`; PMTiles-Ranges mit `cache: "no-store"` gegen die Chromium-Cache-Sperre.
      Mobilfunk: Legende 5,26 → 2,73 s, erster Punkt 6,08 → 4,18 s, fertig 7,72 → 5,67 s.

## Analyse-Report

- [x] **Datenteil live** (2026-11-07, Branch `temp/analyse-online`: `temp/analyse-report` vom
      05.10. auf den heutigen main gemergt) — Report für Kreuzung und Einrichtung: 1 Auf einen Blick
      (nur Befunde aus den Daten), 2 Unfalllage mit M Uko rechnerisch (Häufung neutral „auffällig"),
      3 Einrichtungen (nach Art, ohne Nr.-6-Bezug) und Bevölkerung, 4 Straße und Verkehr, 5 Umwelt,
      6 Datengrundlage; Druckansicht ohne Brief. **Warum nur der Datenteil:** Rechtsteil und Brief
      sind eine Einschätzung im Einzelfall und juristisch ungeprüft (R0, RDG) — sie bleiben im Code
      und in den Tests, aber hinter der Build-Variable `VITE_REPORT_LEGAL` (kein URL-Parameter:
      live ließe er sich sonst von jedem einschalten). `tests/unit/report-views.test.js` rendert
      beide Modi und prüft, dass im Datenteil nichts vom Rechtsteil durchsickert; die Browser-Tests
      des Rechtsteils laufen mit `VITE_REPORT_LEGAL=1 npx playwright test report-fixture`.
      Akkordeon „Analyse" in der Legende zwischen Unfällen und Szenarien (User-Wunsch, statt ganz
      oben). Ortslage im Report jetzt auch aus `source:maxspeed` (R9-Teil). **Gemessen** (Kartenstart,
      Pages-ähnlich, B2, Mobilfunk 1,6 Mbit/s, zwei Reihen à 7 Läufe, Arme getauscht): Start-JS
      45,0 → 54,0 KB gzip, 17 → 18 Anfragen; Legende 2,74 → 2,79 s bzw. 2,75 → 2,79 s, erster
      Unfallpunkt 4,13 → 4,19 s bzw. 4,15 → 4,19 s, fertig 5,66 → 5,70 s bzw. 5,67 → 5,72 s. Davon
      ~5,6 KB das Akkordeon — als vertretbar angenommen (User), Lazy-Laden als Option in R16.
- [x] **Gebiet und Gemeinde im Report** (gebaut 2026-11-28 auf `temp/analyse-gebiet`, live seit
      2026-11-29 per Fast-Forward, main `afed828`, CI + Pages-Deploy grün). Vor dem Merge lagen die
      Gemeinde-Dateien auf B2 (`admin/municipalities.pmtiles`, 10.974 JSONs im Unterordner
      `admin/municipalities/` — bewusst nicht im Bucket-Root; Manifest-Eintrag `municipalities`);
      analysis, report-area, report und golden liefen vorher nur gegen B2 grün. Ausbau: TODO R17. Chips „Gebiet" und „Gemeinde" im Akkordeon, Kontextmenü
      „Gemeinde hier analysieren", Report-Links `sel=g:<Polyline>` (dieselbe Zeichenkette wie im
      Karten-Permalink, Kodierung jetzt geteilt in `js/utils/linkCodec.js`) und `sel=ags:<AGS>`.
      **Warum aus der Unfalldatei statt aus den Kacheln:** die 36-Kachel-Grenze schafft auf z14 nur
      69 % der Gemeinden (Berlin 832 Kacheln); die Datei liest je Gemeinde ≤ 3,8 MB (Hamburg; Berlin
      3,2, p99 1,1 MB, nur Report-Spalten 70 % davon). **Warum räumlich statt über `ags`:** Berlin
      trägt Bezirks-, Hamburg Stadtteilschlüssel (Filter auf 11000000 findet 0 Unfälle), Thüringen
      2019 hat 6,9 % Schlüssel von vor der Gebietsreform. **Warum VG25 + VG250-EW** (gemessen über
      alle 2.371.026 Unfälle): VG250 statt VG25 verschiebt 18.023 Unfälle (0,76 %) in eine andere
      Gemeinde; bei den 3.658 Gemeinden mit ≥ 100 Unfällen p50 0,64 %, p90 3,5 %, p99 12,4 %,
      max 47,5 % Abweichung, 211 über 5 %; Übereinstimmung mit dem Unfallatlas-`ags` (ohne
      Berlin/Hamburg) 97,70 % (VG25) gegen 97,43 % (VG250). Vereinfachung (coverage_simplify):
      1 m → 432, 2 m → 568, 5 m → 868 Unfälle wechseln; 2 m gewählt (8,3 statt 10,7 Mio.
      Stützpunkte). Build 1:40 min: 2.370.999 Unfälle einer Gemeinde zugeordnet (Rest auf See/im
      Ausland), 10.974 JSONs (170 MB, p50 12,2 KB, max 216 KB), PMTiles 23 MB (z8–11; z8–12 wären
      38,8 MB). 25 Gemeinden nur in VG25 (deutsch-luxemburgisches Kondominium) und 198 gemeindefreie
      Gebiete ohne Einwohner bleiben drin. Steckbrief = Report für Berlin (38.040 Unfälle 2023–25),
      Köln (14.383), Potsdam (1.914), Bidingen (14). Punkt-in-Polygon mit Streifen-Index
      (`containsFn`): Berlin 114.000 Zeilen gegen 4.251 Ecken 13,4 s → 25 ms, gleiche Ergebnisse;
      Berlin-Report lokal 6,0 → 1,4 s.

## Frontend / UX

- [x] **Cluster-Trend** (2026-11-07, Chip „Trend", `?cl=t`) — Kreise: Farbe = Richtung 2024/25
      gegenüber 2022/23 (blau rückläufig, grau stabil ±5 %, rot steigend), Deckkraft = wie belastbar
      (kräftig bei |z| ≥ 2 nach Poisson = 2·√Summe, sonst blass; < 10 Unfälle grau). Popup: Veränderung
      in %, Urteil mit Schwelle („deutlich erst ab ±22 Unfällen"), Balken je Jahr 2017–2025 (verglichene
      wie der Kreis, übrige grau). **Zeitraum:** erst ab 2020 sind alle Länder im Unfallatlas (NRW/
      Thüringen ab 2019, Berlin 2018, MV 2020 — ein früherer Start zeigte dort den Datenbeginn), 2020/21
      waren Corona-Jahre (bundesweit 238 Tsd. statt 256–273 Tsd.); bundesweit 2022/23 → 2024/25 +3 %.
      **Gemessen:** bei 95 % Sicherheit blieben 87–97 % der Cluster ohne deutlichen Trend — darum
      Tendenz + Sicherheit statt nur „deutlich oder grau". **Verworfen:** fünf Stufen (±20 % dunkler)
      mit blass = unsicher — ein blasses Dunkelrot sah aus wie ein kräftiges Hellrot (User-Feedback).
      Keine neuen Daten: die `UJAHR__`-Summen stecken schon in `cluster_modes.pmtiles`. Tests: Rechnung in
      JS = Ausdrücke (400 Zufallsfälle), Bundestrend gegen die Kacheln (±1 Punkt).
- [x] **Cluster nach Beteiligung** (2026-11-07; `cluster_modes.pmtiles` auf B2) — im Cluster-Block
      Chips: Schwere (Torten, Standard) oder Fahrrad / Fußgänger / Kraftrad / Güter-Kfz. Dann Kreise:
      Größe = Unfälle mit dieser Beteiligung, Farbe = ihr Anteil im Farbton der Einzelpunkte, 5 Stufen
      um den Bundesschnitt (× 0,5 / 0,8 / 1,25 / 1,6; Ø Rad 31 %, Fuß 9 %, Krad 14 %, Güter-Kfz 5 %).
      Feste Prozentstufen gingen nicht: je Cluster liegt Fuß bei 1–18 %, Rad bei 7–55 %, Pkw bei
      60–94 % — die eine Karte wäre fast weiß, die andere fast einfarbig. Pkw/Sonstige bewusst ohne
      Chip (Pkw ist fast überall beteiligt). Farbskalen mit dem dataviz-Validator geprüft (hellste
      Stufe ≥ 2:1 auf der Grundkarte); Rad-Mitte `#2079b5` ≈ Punktfarbe `#1f78b4`. Wahl einer
      Beteiligung färbt auch die Einzelpunkte nach Beteiligung (Blau bleibt „Fahrrad“), außer beim
      Wiederherstellen eines Links. Permalink `?cl=` (Ziffern wie `?bet=`). Popup: Unfälle mit der
      Beteiligung, Anteil, Bundesschnitt, alle Beteiligten als Kontext (Mehrfachnennung).
      **Verworfen:** Torten je Merkmal (Unfalltyp/-art/Jahr/Beteiligung) — Raster-Näherung über ganz
      Deutschland: Schwere 18.853 → 2.427 Bilder bei 1-%-Rundung, Unfalltyp aber 80.362 → 79.152, selbst
      bei 10 % noch 13.577 (fast jeder Cluster ein Unikat → das Bildproblem aus D3 kehrte zurück).
      Ebenso verworfen nach dem ersten Bau: Mehrfach-Auswahl über „Färben nach …“ + Häkchen — die
      Legende bei Zoom < 11 wurde zu schwer. Daten: `cluster_modes.pmtiles` (Pipeline
      `accidents cluster-modes`, ~2 min): je Unfall nur die eigenen Merkmale (dünn besetzt), Beteiligung
      als Bitmaske; 84 mögliche Summen, Datei 20,6 MB (Kacheln Median 8–19 KB, max. 53 KB); lädt erst
      beim ersten Chip, der Kartenstart bleibt gleich. Tests: Ausdrücke browserlos mit der Style-Spec,
      im Browser Wechsel/Popup/Link/Vertrag und die Bundesschnitte gegen die Kacheln (±2 Punkte).
- [x] **Unfall-Popup neu** (2026-11-07) — statt 8 Tabellenzeilen mit Kennziffern: Unfalltyp als
      Titel, Unfallart darunter, Schwere als Pill in der Punktfarbe der Karte, Beteiligte als
      Chips mit Icon (nach Lucide), Zeit als Fußzeile („Fr · Juni 2025 · 18–19 Uhr“). Aus drei
      Entwürfen gewählt (B), dessen Farbmarke für den Unfalltyp wieder raus: doppelt zum Titel,
      nirgends erklärt, und Rot hieße dort etwas anderes als am Punkt. Renderer rein in
      `js/ui/accidentPopup.js` → browserlos getestet (`tests/unit/accidentPopup.test.js`).
      Nicht geändert: je Punkt zeigt das Popup nur den OBERSTEN Unfall (Eintrag ohne `multi`).
      **Cluster-Popup** gleich mit: Gesamtzahl groß, Anteile als Balken in den Tortenfarben (kleine
      Anteile behalten 3 px, ein einzelner Unfall mit Getöteten unter Hunderten bleibt sichtbar),
      Zeilen mit Anzahl + Prozent („<1 %"). Beschriftung jetzt „mit Getöteten" usw. — gezählt
      werden Unfälle je Kategorie, nicht Personen; „Getötete 0" las sich wie eine Personenzahl.
      Ein Steckkarten-Farbschema für die Punkte (Farbe = Unfalltyp, Größe = Schwere, nach
      Runderlass NRW SMBl. 9221 Anl. 3, Stand 2000) wurde als Vorschau gerendert, aber bewusst
      zurückgestellt: das heute maßgebliche FGSV-Merkblatt M Uko ist nicht einsehbar.
- [x] **Mobile-Breakpoint** (2026-09-19) — erste `@media`-Query im Projekt (< 640px): Legende
      wird zum Bottom-Sheet, zugeklappt als Startzustand (gemessen 17 % statt ~50 % verdeckte
      Karte), aufgeklappt max. 72 dvh. Karten-Bedienelemente sitzen über dem Streifen
      (`--legend-peek` wird gemessen) und blenden aus, wenn aufgeklappt. Suche schrumpft zum
      44-px-Lupen-Knopf, fährt beim Antippen aus, klappt nur bei leerem Feld wieder ein.
      Am Desktop mitgenommen: klebende Titelzeile beim Scrollen (Trennung per weichem Schatten
      statt Linie — 12px darunter steht ohnehin schon ein Trenner). `tests/web/mobile.spec.js`.
- [x] **Sheet straffen + Zieh-Geste** (2026-09-20) — der zugeklappte Streifen trug vier
      Textzeilen und maß 144px; bei gleichem Inhalt jetzt zwei Zeilen und 105px (Untertitel
      einzeilig, Zähler + Zoom nebeneinander, kleinerer Titel). Status-Abzeichen von einem
      shields.io-Bild („Status | Experimental", 128px + Fremd-Request bei jedem Laden) auf
      eine inline gezeichnete Pille „Beta" umgestellt (47px, keyless). Neu: das Sheet lässt
      sich am Titel mit dem Finger hoch-/zuziehen — während der Geste rendert es in voller
      Höhe und wird per `transform` zurückgeschoben, beim Loslassen schnappt es (Wurf schlägt
      Weg). Tippen klappt weiter um. Zwei Tests in `tests/web/mobile.spec.js`.
- [x] **Attribution mobil erreichbar** (2026-09-20) — sie wurde gerendert, lag aber hinter
      dem Sheet: in KEINEM Zustand sichtbar (Lizenzpflicht OSM/ODbL, OpenFreeMap,
      Mapterhorn). Jetzt über dem Streifen, auf dem Handy als ⓘ-Knopf (ausgeklappt wäre
      es ein Band über die volle Breite, das unter den Karten-Knopf links läuft — Breite
      gedeckelt, Test prüft die Überlappung). Zweites Loch gestopft: der Quellenvermerk
      der Unfalldaten hing nur am ⓘ-Tooltip, und `tooltip.js` kannte nur `mouseover` —
      auf Touch ein totes Zeichen. Tipp öffnet jetzt jeden Hinweis (Capture-Phase, damit
      ein Tipp aufs ⓘ nicht das Sheet umklappt oder einen Layer schaltet), und die
      Unfall-Quelle trägt zusätzlich ein `attribution` in der Karten-Attribution.
- [x] **Fehler-Banner** (2026-07-11) — ist das Manifest weder lokal noch auf B2
      ladbar, zeigt `js/ui/errorBanner.js` ein schließbares Banner oben mittig
      (+ "Neu laden"); Wiring über `resolveSources().manifestOk` in addSources.js.
- [x] **Tastatur/A11y (Klapp-Pfeile)** — erledigt 2026-07: alle 10 Pfeile sind
      `<button>` mit `aria-expanded` + `aria-label` und `:focus-visible`-Ring;
      per Enter/Space bedienbar (headless verifiziert). Offen bleibt A11y darüber
      hinaus (z. B. Kontrast-Audit, Screenreader-Test der Filterlisten).
- [x] **Inline-Styles abbauen** — erledigt 2026-07: 175 wiederkehrende `style="…"`
      durch Utility-Klassen ersetzt (`.row`, `.mt-*`, `.swatch-*` … am Ende von
      `style.css`), verifiziert per Computed-Style-Diff (811 Elemente, 0 Abweichungen).
      Bewusst inline geblieben: `display:none` (JS-gemanagter Zustand — Code setzt
      `el.style.display = ""` als Reset), Swatch-**Farben** (Dateninhalt je Layer)
      und Einzelfälle (~149 Reste).
- [x] **Touch/Mobile-Durchgang** (2026-09-19) — auf Touch fixiert ein Tap jetzt IMMER das
      Fenster; der Link steht darin in der Fußzeile und wird bewusst angetippt. Vorher rissen
      `openOnClick`-Layer (Tempolimit, Übergänge, Telraam) den Nutzer ungefragt nach
      OSM/Telraam — ohne die Vorschau, die das auf dem Desktop ankündigt.
      Die Eingabeart wird am EVENT abgelesen (`pointerdown`/`pointermove` → `pointerType`),
      nicht am Gerät: auf Hybridgeräten (Laptop mit Touchscreen) öffnet die Maus weiter
      direkt, und `pointermove` muss mit, sonst bliebe das Gerät nach einer Berührung auf
      „Touch" stehen. Zusätzlich unterdrückt: die Hover-Vorschau aus dem synthetischen
      mousemove, das Browser vor dem Klick nachschieben — sie blitzte nur auf und trug einen
      Hinweis („Klick fixiert …"), der ohne Zeigegerät sinnlos ist.
      `tests/web/touch.spec.js` (3 Tests, echte Touch-Events); beide Zusicherungen per
      Gegenprobe verifiziert. Der Desktop-Test in `smoke.spec.js` bleibt unverändert grün.
- [x] **Logo, Favicon und Share-Vorschau** (2026-11-21) — das Heimtrainer-Icon
      (`stationary-bike-gym-svgrepo-com.svg`) hatte mit Unfällen nichts zu tun. Neu: ein
      Kartenstapel — oben eine Karte mit Straßen und Unfallpunkten in den Schwere-Farben, darunter
      Ebenen in Radinfrastruktur-Blau, Tempo-Grün und Lila (aus dem alten Favicon, für Weiß
      abgedunkelt auf `#825be1`, 4,6:1). Straßen und Unfälle sind erfunden (kein Ort, kein
      Quellenvermerk nötig); Wortmarke aus Inter Display (OFL) als Pfade.
      `tools/logo/logo.py` erzeugt die SVGs, `tools/logo/icons.mjs` die PNGs im Chromium von
      Playwright (statt `rsvg-convert`, das hier fehlt) — beides `npm run logo`. Im Legendenkopf
      `logo-light.svg` (Legende ist immer hell; +1 Request, 1,0 KB gzip), im Report-Kopf
      `logo.svg` statt des Tempo-30-Zeichens (schaltet mit dem Report auf dunkel), im README ein
      `<picture>` mit eigener Dunkel-Datei (das GitHub-Theme muss nicht dem System folgen).
      **Share-Vorschau** `public/og.png` (1200 × 630) erzeugt `npm run og` (`tools/og/og-image.mjs`)
      aus der Veröffentlichung (`LATEST_URLS`, local-first, sonst per HTTP-Range von data.vizsim.de):
      alle Kartenjahre (ohne `karte: false`), je Jahr normiert, einfarbig grau statt in den
      Schwere-Farben der Übergabe (`#374151`, Dichte nur in der Deckkraft — die Farbe trägt allein
      das Logo; fünf Stufen verglichen, Werte im Skript), Umriss aus `public/report/laender.json`,
      Quellenvermerk im Bild (wird ohne die Seite weitergereicht).
      Gemessen: 2.219.353 Unfälle 2017–2025, ~5,5 s, zwei Läufe byte-gleich. Nach jedem
      neuen Unfalljahr neu erzeugen und mitcommitten (README, „Daten aufbauen"). Entwurf und
      Skripte stammen aus einer Übergabe (ZIP) und wurden angepasst; die dortige Vorschau mit
      Ersatzdaten ist nicht im Repo. `tests/web/branding.spec.js` (4 Tests): Icon-/Logo-Pfade
      beider Seiten liegen im Build, `og.png` hat die Größe aus den og-Tags, Logo links vom Titel.

## Daten / Pipeline

- [x] **manby-Issues gestellt und gefixt** (2026-11-29) — zwei Issues bei
      [birkskyum/manby](https://github.com/birkskyum/manby), beide mit Minimal-Beispiel (gegen
      0.2.11 und 0.2.12 geprüft), beide am selben Tag gefixt und gemergt; Release stand noch aus
      (0.2.13 hat sie nicht). **#121** `manby join` liest kein MLT → PR #125: erkennt MLT-Eingaben,
      reicht getrennte Layer unverändert durch (wie `mlt_join.py`), kodiert sonst neu, und lässt bei
      Fehlern keine leere Ausgabedatei mehr liegen. **#122** Feature-Reihenfolge beim Lärm → PR #123.
      Die Ursache war nicht die vermutete Wahl der Nachbarfläche (Stufe-1-Eintrag unten): mit
      `--drop-/--coalesce-densest-as-needed` sortiert tippecanoe Polygone nach ihrem Schwerpunkt; bei
      einem Splitter mit Fläche < 1 wird der unendlich, x86-C++ macht daraus Index 0 (sortiert
      zuerst), Rust sättigt (sortiert zuletzt). Mini-Polygon-Ersatz und `--coalesce` folgen der
      Reihenfolge, daher die Unterschiede. Übernahme: TODO („manby-Update").
- [x] **`temp/manby` ausgerollt** (2026-11-28, `main` = `fbe0f87`) — Stufen 1, 2, 3a, 3b samt
      Datenauffrischung, in der Pflicht-Reihenfolge (CLAUDE.md, „MLT-Ebenen"): (0) `deploy` mit dem
      alten Manifest, 23 Dateien in 4 min, öffentlich geprüft (200, Größe, CORS); (1) `2b724ac` nach
      `main`, CI grün gegen das alte B2-Manifest, Pages 20:09 (Cluster schalten damit um); (2) um 20:31
      `manifest` + `deploy` — gleich dem vorher getesteten Overlay-Manifest, Cloudflare cacht es nicht
      (`DYNAMIC`); (3) Rest nach `main`, CI samt Golden gegen das neue B2-Manifest grün, Pages 20:43.
      Offen: alte MVT-Dateien auf B2 löschen (TODO).
- [x] **Daten aufgefrischt** (2026-11-28, auf `temp/manby`, geht mit dessen Ausrollen live) —
      **OSM** Geofabrik-Snapshot 27.11. statt 04.11. (die Adresse ist nach `/europe/germany/`
      umgezogen, osm.yaml angepasst): alle 7 OSM-Ebenen und die 6 Szenarien neu, Objekte OSM
      +0,04 … +0,62 %, Szenarien +0 … +0,16 % (Sc9 hängt nur an den Unfällen, gleich).
      **Telraam** neu abgerufen: 440 aktive DE-Segmente (vorher 452), 434 mit Zählung (440).
      **OBS** 12 Portale, 527.403 Punkte (502.184, +5 %); Portal-Suche (Forum, Web) ohne neue
      Portale, das tote obs.adfc-ac.de aus der Liste (sein letzter Abzug bleibt nur als Beleg).
      Laufzeiten: `osm fetch` 6 min, `osm build all` 9,5 min, `scenario run-all` 25,7 min (parallel
      zu Telraam/OBS; allein 18,5), `telraam build --refresh` 13,6 min (1 Anfrage/s), `obs build
      --refresh` 4,5 min. Web-Suite gegen die neuen Daten mit dem neuen Manifest grün (92 passed,
      Golden passt zum Snapshot `2ba0270`); `manifest.json` lokal bis zum Ausrollen weiter alt.
- [x] **Cluster und Szenarien als MLT** (2026-11-28, Stufe 3b) — `manby join` 0.2.11 liest keine
      MLT-Teile („PBF decoding error"; 0.2.12 vom selben Tag kann es auch nicht und hebt mlt-core
      an → manby bleibt auf 0.2.11). Darum **`pipeline/src/unfallkarte/mlt_join.py`**: vereinigt die
      Kachelmengen der Teile und hängt dort, wo sich ihre Zooms überlappen (Szenarien z14), die
      entpackten MLT-Bytes aneinander — ein MLT-Tile ist eine Folge eigenständiger Layer. Gleicher
      Layer in zwei Teilen = Abbruch; nach dem Schreiben liest es jede Kachel zur Gegenprobe zurück.
      PMTiles lesen/schreiben über das Paket `pmtiles` (Protomaps, BSD-3, exakt 3.8.1). `tile_join`
      wählt den Weg nach dem Format der Profile (`tile_format()`: alle Teile EIN Format, sonst
      Fehler; MLT-Teile in den MVT-Join = Fehler). `tile_format: mlt` in `clusters_6_8/9_11` und
      `scenario_points/polys`; neue Namen `combined_cluster_mlt`, `cluster_modes_mlt`,
      `scenario<N>_…_mlt.pmtiles`. **Frontend:** die beiden Cluster-Quellen stehen im Code
      (`ACCIDENT_SOURCES`/`LAZY_…`, Datei + `encoding`) — sie schalten mit dem Frontend-Push um, die
      Szenarien mit dem Manifest. Der Unit-Test hält jetzt auch `encoding` gegen sources.yaml (vorher
      nur den Dateinamen); `cluster-modes.spec.js` prüfte „Start lädt die Merkmals-Cluster nicht"
      über den Dateinamen und wäre mit dem neuen Namen still immer grün gewesen.
      **Geprüft:** alle 8 Archive (176.901 Kacheln) MLT-Join gegen `manby join` der MVT-Teile
      (`diff-archives.mjs`): dekodiert gleich, `vector_layers` gleich. Abweichend nur die Bounds im
      Kopf um Meter (tile-join zählt sie aus den quantisierten Kacheln neu, mlt_join vereinigt die
      der Teile = Datenränder wie bei einer direkt gebauten Datei) und die Layer-Reihenfolge in den
      z14-Kacheln (zählt nicht). Die Szenarien danach echt über `scenario run-all` gebaut (18,5 min)
      — Kachel für Kachel gleich den geprüften Harness-Ausgaben.
      **Gewinn** (Archiv; Viewport 3×3 gzip -6, `compare.mjs --zooms=`): Cluster 7,0 → 5,5 MB,
      z7 −47 %, z9 −24 … −30 %, z11 −21 … −26 %; Merkmals-Cluster 20,5 → 14,1 MB, z7 −51 %,
      z9 −36 … −47 %, z11 −21 … −42 %. Szenarien bei z10/12 (Punkte): Sc9 −17 … −42 %, Sc1 −8 … −41 %,
      Sc2 −13 … −29 %, Sc8 −11 … −28 %, Sc6 −11 … −24 %, Sc3 −3 … −17 %; bei z14/15 (Polygone) Sc9
      −8 … −22 %, die übrigen −14 … +6 % auf Ansichten von 0–9 KB. Archive zusammen 87,4 → 73,3 MB.
      Dekodieren (Berlin, Node): Cluster 0,3 → 0,5 ms, Merkmals-Cluster z11 1,5 → 4,9 ms (dreimal so
      lange, aber ~75 KB weniger je Stadtansicht), Szenarien überall < 1 ms. Anders als beim Lärm
      kein Fall, in dem MLT spürbar schadet → alle sechs Szenarien über die gemeinsamen Profile.
      Nebenbei: der Datenstand von Telraam und OBS im Manifest kam aus der mtime der Kachel-Datei
      unter dem ALTEN Namen (seit 3a `_mlt`) — nach dem nächsten Abruf wäre er auf Juni 2026 stehen
      geblieben. Jetzt Abrufzeit der Rohdaten (`raw/telraam/*.json`, `raw/obs/portal_*.geojson`),
      heute dieselben Daten (09.06. / 11.06.), Test dazu.
- [x] **Sieben Kontext-Ebenen als MLT** (2026-11-28, Stufe 3a) — movebis, OBS, Spielplätze, Zensus
      100 m + 1 km, Telraam, Gesundheit: `tile_format: mlt` (Profil bzw. `osm.yaml` je Layer, weil
      sich OSM-Layer ein Profil teilen), `file: *_mlt.pmtiles` + `encoding: mlt` in `sources.yaml`.
      **Frontend:** das Format kommt jetzt aus dem Manifest (`resolveSources().encoding()` →
      Registry-`addSource`; nur `"mlt"` kommt durch, Unit-Test), auch die lazy Merkmals-Cluster
      reichen `encoding` durch. Pipeline-Tests: MLT ⇔ `_mlt`-Name ⇔ `encoding` in sources.yaml.
      **Geprüft** je Ebene MVT gegen MLT (beide manby, `diff-archives.mjs`): alle gleich, kein
      BigInt (auch Uber-OSM-IDs bis 5,1 Mrd. und Telraam-`oidn` 9 Mrd. kommen als Zahl). Web-Suite
      grün mit dem alten Manifest (= Zustand nach dem Frontend-Push) und mit dem neuen (nur der
      Golden-Snapshot weicht ab — genau die 7 Quellen, Datei + `encoding`; eigener Commit).
      **Gewinn** (Stadt-Viewport 3×3 gzip / Dekodieren Berlin z11, Node): movebis −41 % (10 → 11 ms),
      OBS −35 %, Spielplätze −29 … −34 %, Zensus 100 m −28 … −33 % (7 → 11 ms), Zensus 1 km −27 %
      (Archiv), Telraam −26 % (winzig), Gesundheit −13 … −15 %; Archive zusammen 882 → 589 MB.
      **Bewusst MVT:** Lärm (Berlin +13 … +21 % gzip, 23 → 66 ms), Uber (−18 %, aber 25 → 65 ms).
      **Nicht angefasst:** Ebenen aus mehreren Teilen (Cluster, Szenarien: `manby join` kann kein
      MLT) und die von routing_bulk / wer-ist-zustaendig / svz gelesenen (Schulen, Haltestellen,
      Querungen, Tempolimit, HVS) — siehe TODO. Ausrollen in fester Reihenfolge (CLAUDE.md).
- [x] **Unfälle direkt als MLT aus manby** (2026-11-28, Stufe 2) — Profil `accidents_single` mit
      `tile_format: mlt` (neuer Profil-Schlüssel → `--tile-format=mlt`, nur mit manby, sonst
      Abbruch); `accidents_single_mlt.pmtiles` unter demselben Namen, Frontend unverändert. Weg:
      die MVT-Zwischendatei, `tools/mlt/mvt-to-mlt.mjs` (zuletzt in `a5d4f7a`) und
      `unfallkarte accidents mlt`; `tools/mlt/lib.mjs` bleibt (Report-Fixtures, Vergleiche).
      **Geprüft** mit `diff-archives.mjs`: gleich gegenüber der MVT und der bisherigen MLT (48.667
      Kacheln, kein BigInt), auch mit dem älteren Decoder von routing_bulk (`--mlt-decoder`,
      `@maplibre/mlt` 1.1.12 in MapLibre 6.3), das dieselbe Datei lädt. Web-Suite grün (92 passed).
      **Größe:** Archiv 71,6 → 58,6 MB (MVT 91,6); Viewport 3×3 gzip gegenüber MVT jetzt −41 … −44 %
      in den Städten statt −25 … −28 % (Berlin z11 1020 KB: 735 → 576 KB), Görlitz −37 %.
      **Ladezeit** (Pages-ähnlich, lokal, Mobilfunk 1,6 Mbit/s / 150 ms, Berlin z11, 7 Läufe, nur
      die Unfall-MLT verschieden): erster Unfallpunkt 7,26 → 6,77 s (Spannen überlappen nicht),
      fertige Ansicht 12,52 → 11,64 s, eigene Herkunft 1256 → 1069 KB; Legende unverändert 4,10 s.
      `accidents tiles` dauert ~4 statt ~12 min.
- [x] **Kacheln mit manby statt tippecanoe** (2026-11-28, Stufe 1 von „MLT-Nacharbeiten / manby")
      — `tiler: manby` in `tiles.yaml`; manby 0.2.11 (Rust-Nachbau von tippecanoe 2.82) ist exakt
      gepinnte uv-Abhängigkeit, aus tile-join wird `manby join`, weiter MVT. **Geprüft:** alle 24
      Ebenen (42 Aufrufe, Kommandos per Dry-Run aus den Bau-Funktionen aufgezeichnet) aus denselben
      Eingaben mit tippecanoe 2.78, manby und tippecanoe 2.82 (aus den Quellen, `4f26211`) gebaut und
      Kachel für Kachel dekodiert verglichen (`tools/tiles/diff-archives.mjs`, neu). tippecanoe-2.78-
      Neulauf = ausgelieferte Datei bei allen 24 (Eingaben unverändert). Ergebnis:
      **14 identisch** (Unfälle, beide Cluster, 7 OSM, OBS, Zensus, Sc3, Sc6). **8 nur im Typ**
      (HVS, Uber, Telraam, Sc1/2/8/9, movebis): FGB-Ganzzahlen jetzt Zahl statt String — eine
      Änderung von tippecanoe 2.81 selbst, manby = tippecanoe 2.82 dort Kachel für Kachel; dazu die
      Layer-Reihenfolge in zusammengefügten Kacheln (tile-join ordnet nach Bytes; zählt für MapLibre
      nicht). Mit `--ignore-number-type` gleich. **movebis:** der `-j`-Filter verglich `is_major`
      mit `"1"` → z9–z12 fielen stumm leer aus; jetzt `1`, dann gleich (bis auf den Typ). **Lärm:**
      der einzige echte manby-Unterschied (2.78 = 2.82 identisch) — kleine eingeschmolzene Flächen
      bekommen eine andere Nachbar-Klasse: 0,03 % der Features bei z14 … 1,7 % bei z6, nichts fehlt,
      nichts verschoben — hingenommen. (Damals als Gleichstand bei `--coalesce-densest-as-needed`
      gedeutet; die wirkliche Ursache, eine andere Sortierung von Splitter-Polygonen, steht oben
      bei „manby-Issues", gefixt in manby #123.)
      **Frontend:** der Sc2-Grundfilter verglich `biped_count` mit `"0"/"1"/"2"` → `to-number > 2`
      (Golden neu aufgenommen, Diff = nur dieser Filter); volle Web-Suite gegen die manby-Archive
      grün (92 passed, `./data` dafür auf einen Symlink-Spiegel umgebogen). **Zeit** (nur Kacheln):
      25,5 → 9,6 min; Archive −0 … −2 % (libdeflate) — im Browser kein Effekt, der kommt mit MLT.
      Ausgelieferte Daten unverändert; der nächste Bau nutzt manby.
- [x] **MVT-Zwischenstand aus dem Deploy** (2026-11-27) — tippecanoe schrieb
      `accidents_single.pmtiles` (MVT, 92 MB) nach `data/accidents/`, `deploy` lud es also bei jedem
      Lauf mit, obwohl seit der MLT-Umstellung keine Seite es mehr liest (Karte und Report lesen die
      MLT-Datei, `routing_bulk` auch). Jetzt in `data/raw/accidents/` als Eingabe von
      `accidents mlt`. `deploy` schließt `raw/` per `--exclude-dir-regex raw$` aus — in b2 schlägt
      ein ausgeschlossener Ordner jedes `--include-regex`; ohne das hätte `b2 sync` die MVT unter
      `raw/accidents/` wieder hochgeladen (per `--dry-run` gegengeprüft, mit Ausschluss: nichts).

- [x] **OSM-Auffrischung + `source:maxspeed`** (2026-11-06) — Geofabrik-Snapshot 2026-07-10 →
      2026-11-04, alle 7 OSM-Layer und die Szenarien neu (`osm fetch --force`, `osm build all`,
      `scenario run-all`; zusammen 44 min: Fetch 3, OSM 16, Szenarien 25). Nur Tempo zu erneuern
      hätte nicht gereicht: Sc1/3/6 rechnen auf `maxspeed_*.fgb`, und das Manifest stempelt das
      PBF-Datum auf ALLE OSM-Einträge. Objekte +0,4 … +3,6 % (Querungen am stärksten), Tempo-
      Abdeckung Hauptstraßen 80,1 → 80,4 %, Nebenstraßen 52,4 → 52,8 %; Sc3 1.225 → 1.270,
      Sc6 10.843 → 10.917, Sc9 unverändert (nur Unfälle). **Neu `source_maxspeed`** in beiden
      Tempo-Kacheln: ~337k (Haupt) + ~359k (Neben) Abschnitte, davon ~633k ohne `maxspeed:type`
      — vor allem `DE:urban`/`DE:zone30`/`sign`; Kacheln dadurch nur ~+1 % (347 / 241 MB).
      Der Report liest das Feld noch nicht (R9 auf dem Report-Branch). Dazu `osm fetch` gehärtet:
      lädt in `.part` und benennt am Ende um — die PBF war per Hardlink mit dem datierten
      Snapshot in `osm_history_analysis` verbunden und wäre sonst mit überschrieben worden.
- [x] **Unfall-Tiles als MLT** (2026-09-23, übernommen) — Details + Zahlen in
      [`MLT_EVALUATION.md`](MLT_EVALUATION.md): tippecanoe-MVT per `tools/mlt/mvt-to-mlt.mjs`
      (`@maplibre/mlt`, int32) umgewandelt, alle 48.667 Kacheln identisch; Pipeline-Schritt
      `unfallkarte accidents mlt`; Frontend auf `accidents_single_mlt.pmtiles` (`encoding:
      "mlt"`), 54/54 Playwright. Gemessen: Archiv −22 %, Stadt-Viewport −25…−28 % (Schwelle
      30 % knapp verfehlt), Berlin z11 auf Mobilfunk fertige Ansicht 14,7 → 13,1 s; erster
      Punkt, ländlich und schnelle Leitung ≈ 0. MLT-Datei vor dem Merge nach B2 (nur diese
      Datei, öffentlich geprüft), Suite unter CI-Bedingungen grün.
- [x] **Zensus 2022 in der Pipeline** (2026-09-25, `unfallkarte census check|build`, census.py)
      — die Kacheln waren eine Kopie aus routing_bulk ohne Rezept. Herkunft rekonstruiert:
      npgeo-Hub der vfdb (Gitter 100 m + 1 km mit ~45 Merkmalen) -> erreichbarad
      `1aa_add_plz_to_pop_ger_v03_regiosta.ipynb` (PLZ `within`, RegioStaR 2023 per `ags`,
      INNER) -> routing_bulk `prepare_population.ipynb` (tippecanoe). Rohdaten als Archivkopien in
      `pipeline/data/raw/census/` (Quellen in sources.yaml). **Reproduktion bewiesen:** Parquet
      in allen Attributen identisch (Geometrie bis auf die letzte Binärstelle), alle 881
      Kacheln byte-gleich. Danach verbessert: 100 m nur ab z11 (z11–12, full-detail 13 ->
      Zellen bis z18 rechteckig statt auf ein 6-m-Raster gesprungen), 9 statt ~50 Felder als
      echte Zahlen (PLZ + RegioStaR bewusst drin), dazu 1 km für die Übersicht z8–10.
      393 MB -> 149 + 19 MB; größte Kachel 1.959 -> 205 KB (z11), Median 234 -> 21 KB.
- [x] **Tote Popup-Zeilen: OSM-Tags fehlen in den Tiles** (Rebuild 2026-09-19) — Popup-Zeilen
      „Träger"/„Ausstattung" erschienen nie, weil `operator` (Gesundheit, Spielplätze) und
      `playground` nicht in den Tiles standen. Config-Fix war 187c78a (`attributes=` in
      `osmconf_health.ini` / `osmconf_playgrounds.ini`), jetzt nachgebaut mit
      `uv --directory pipeline run unfallkarte osm build health` bzw. `… playgrounds`.
      **Bewusst auf der ALTEN PBF gebaut** (`germany-latest.osm.pbf`, Datenstand 2026-07-10):
      so ist jeder Unterschied dem Config-Fix zuzurechnen und nicht OSM-Änderungen seither;
      `osm build` lädt von sich aus nichts nach (nur `osm fetch --force` täte das), und das
      Manifest führt korrekt `vintage: 2026-07-10` / `built: 2026-09-19`.
      Verifiziert: Tile-Felder 9→10 (health) bzw. 5→7 (playgrounds); in Berlin z14 tragen 23/47
      Gesundheits-Objekte `operator`, Spielplätze 12× `operator` + 25× `playground`.
      `KNOWN_POPUP_GAPS` um health/playgrounds erleichtert, Vertragstests grün.
      **B2-Deploy erledigt** (2026-09-19): `b2 sync` fasste genau 3 Dateien an (manifest.json +
      die 2 Tiles); gegengeprüft über die öffentliche URL (Größen identisch, Felder 10 bzw. 7)
      und mit den Vertragstests OHNE lokales `data/` (= der CI-Pfad, 3/3 grün).
      (Doppelpunkt-Tags heißen im Tile mit `_`.)
- [x] **Lazy-Sources** (2026-09-18, REFACTORING_PLAN §13 Punkt 7) — beim Start werden nur die
      Unfall-Quellen registriert; Quellen + Layer eines Registry-Eintrags entstehen beim ersten
      Einschalten (`ensureEntry` in `js/layers/registry.js`). `addLayers.js` legt nur noch die
      Zeichenreihenfolge fest (`DRAW_ORDER`); nachträglich angelegte Layer hängen per `beforeId`
      vor dem nächsten existierenden Layer eines späteren Slots → Reihenfolge identisch zum
      früheren Sofort-Anlegen (Golden unverändert; `tests/web/lazy.spec.js` prüft zusätzlich
      verschränkte/umgekehrte Einschalt-Reihenfolgen). Gemessen gegen B2: Start-Requests
      28 → 7, 415 → 79 KB; erster Unfallpunkt auf schneller Leitung ~0,1–0,4 s früher (große
      Streuung, Ausreißer 3,0 → 2,2 s), auf Mobilfunk-Profil (1,6 Mbit/s, 150 ms RTT) stabil
      14,4 → 12,6 s. Die 12 s dort zeigen: der nächste große Hebel ist die Nutzlast selbst
      (maplibre-gl ~1 MB + ~20 Einzel-Module → Vite/Bundling, Roadmap 3; Unfall-Tiles).

## Daten-Export (alle Unfälle als Datei auf data.vizsim.de)

Konzept: `KONZEPT_DATENEXPORT.md` (intern, nicht im Repo; Entwürfe und Messskripte in
`docs/intern/entwuerfe_datenexport.zip`). Stufe 1 auf `temp/datenexport`.

- [x] **D0 — Echtmessung** (2026-10-03): `UIDENTSTLAE` fehlt 2016/2018/2019 ganz und ist 2021
      für NRW verstümmelt (als Zahl gerundet, 823 doppelte IDs) → `unfall_id` nimmt je Land und
      Jahr ersatzweise `o<OBJECTID>` und gilt nur „innerhalb eines Stands“. `PLST` erst ab 2023;
      `IstGkfz` nur 2017 leer (2016 gefüllt); Rheinland-Pfalz schon 2016 dabei (DSB sagt 2017);
      Berlin/Hamburg haben Bezirks-`ags`, nie den Stadtschlüssel. Datei 2016–2025: 86,5 MB,
      238 Row Groups; Stadtteil 1,7 MB, eine ID ≈ 1 MB, Gemeinde Köln 3,7 MB (hyparquet).
- [x] **D1–D4 — `accidents.harmonize()` + `unfallkarte publish build|deploy`** (2026-10-03):
      `harmonize()` aus `build()` gelöst (Karten-Parquet inhaltlich identisch, Golden grün), 2016
      mit `karte: false` (nur Veröffentlichung), `publish.py` + `config/publish.yaml` +
      README-Vorlage `config/publish_README.md`; Abdeckung wird gegen `erstes_jahr` geprüft.
      Tests in `pipeline/tests/test_publish.py` (synthetisch, inkl. aller README-Beispiele über
      DuckDB) + lokaler Abgleich der Veröffentlichung mit der Golden-Reference.
- [x] **Name** (2026-10-03): `unfallorte` (`dataset` in `publish.yaml`) — wie die amtlichen
      Jahresdateien `Unfallorte<Jahr>`; benennt die Daten, nicht das Portal „Unfallatlas“.
      Seit dem Upload sind Ordner, Dateinamen und `latest.json` ein Vertrag mit fremden Skripten.
- [x] **D5 — Deploy nach data.vizsim.de** (2026-10-03): `publish deploy` hat die 7 Dateien
      nach `vizsim-public-archive/unfallorte/` geladen (Stand 2026-10-03, 2016–2025). Link-Check
      über die öffentliche URL: Range + CORS (206, Origin vizsim.de), Content-Types, alle 10
      Python-Beispiele + das SQL-Beispiel des README gegen die echte URL (DuckDB per HTTPS,
      Download mit SHA-256-Prüfung). Ordnerliste und README-Ansicht macht der Worker auf
      data.vizsim.de von selbst. **Browser Integrity Check bleibt an** — er sperrt nur die
      Standardkennung von `urllib` (DuckDB, GDAL, R, curl, wget, `requests` → 200).
- [x] **D6/D7 — Export in der Karte** (LIVE seit 2026-10-03, main d061e50; online getestet:
      Kreuzberg z14,5 → 3.039 Unfälle aus 860 KB über data.vizsim.de in 1,1 s; README dort
      nennt den Export). Download-Symbol in der
      Zählerzeile → `<dialog>` „Unfälle herunterladen“ (Kartenausschnitt; Filter wie in der
      Karte oder alle Unfälle der Datei inkl. 2016; GeoJSON/CSV; Quellenvermerk zum Kopieren).
      `js/export/accidentExport.js` (rein, Unit-Tests) + `exportDialog.js`, beides mit hyparquet
      und fzstd als eigener Chunk (25 KB gzip) erst beim ersten Klick. Liest die versionierte
      Datei per Range, ohne Geometriespalte (−¼ Bytes): Kreuzberg z14,5 = 3.039 Unfälle aus
      860 KB. Grenzen: bis 15 MB direkt, bis 60 MB auf Nachfrage, max. 50.000 Unfälle.
      Playwright gegen eine Fixture (`tests/fixtures/export/`, aus `pipeline/tests/synthetic.py`).
      Pipeline: `publish readme` (README ohne neuen Stand), `publish deploy` lädt nur Geändertes
      (SHA-1) — das README-Update lud genau eine Datei hoch.
- [x] **D8 — Gebiet zeichnen** (LIVE seit 2026-10-03, main 2438d7d; online getestet) mit Terra Draw 1.35 (Entscheidung:
      Bibliothek statt eigener ~140 Zeilen wie in routing_bulk — Bearbeiten, Touch, später
      Rechteck/Kreis). Im Export-Dialog: Gebiet „Kartenausschnitt | Gebiet zeichnen“, danach
      bearbeiten · neu zeichnen · löschen. Leiste oben (Punkt zurück, Abbrechen, Fertig — Fertig
      ist auf dem Handy der einzige Abschluss), Esc bricht ab, Popups und Mapillary-Klick pausieren
      (`drawingState.js`). Gebiet im Permalink `sel=g:<Polyline>` (prozentkodiert); ein Link
      zeigt es als schlichte Fläche, Terra Draw (33,8 KB gzip) lädt erst beim Zeichnen.
      Tests: 3 Unit (Polyline, sel), 4 Playwright (Maus, Link + Ecke ziehen, Esc/drei Punkte, Touch).

## Sichtbarkeit / Auffindbarkeit

- [x] **Meta-Tags** — `<meta name="description">` + OpenGraph/Twitter-Cards ergänzt
      (erledigt 2026-07); `og:image` = `public/screenshot.png` (bis Vite `docs/`), absolute URLs auf
      `vizsim.de/unfallkarte/` (kanonisch; Crawler führen kein JS aus).
      Seit 2026-11-21 ist `og:image` = `public/og.png` (erzeugt, siehe „Logo, Favicon und
      Share-Vorschau" unter Frontend / UX); `screenshot.png` zeigt nur noch das README.

## Deploy-Status klären

- [x] Geklärt (2026-07-11): `unfallkarte deploy` (b2 sync) zeigte den Bucket als
      aktuell — Telraam, Crossings, movebis & Co. lagen schon auf B2; hochgeladen
      wurden nur die neu gebauten z6-hvs-Tiles + Manifest.

## Aufräumen

- [x] `schrott/` (war 7,0 GB, gitignored): gelöscht (2026-09-18). Alle Notebooks dort
      waren durch die Pipeline reproduziert (Uber/OBS/Lärm/sc3/sc8) oder bewusst
      entfernt (Mapillary sc4/5/7). Vorher geprüft: Uber-Roh-CSV + berlin-200101.pbf
      byte-identisch in `pipeline/data/raw/uber/`; sc8 liest `data/raw/laerm/` (echte
      Dateien, keine Symlinks); `laerm_blr/` (5,5 GB, UBA-BLR 4210/4220) nutzte kein
      Szenario. Einzig aufbewahrt: der letzte Snapshot des inzwischen toten Portals
      obs.adfc-ac.de als `pipeline/data/raw/obs/_archive_2025-06-11_adfc-ac.geojson`
      (Name absichtlich außerhalb des `portal_*`-Globs von obs.py).
- [x] `preprocessing/` (~6,2 GB): gelöscht (2026-07-11). Die unersetzliche
      Uber-Roh-CSV liegt in `pipeline/data/raw/uber/` UND als Backup auf B2
      (`unfallkarte-data-v2/raw/uber/…csv.zip`, manuell hochgeladen — der normale
      Deploy synct nur PMTiles+Manifest).
- [x] `preprocessing/uber_movement/prepare_uber_movement_allhours.ipynb` entfernt
      (Logik lebt in `pipeline/src/unfallkarte/uber.py`, Output war byte-identisch
      verifiziert).

## Uber-Speed-Layer

- [x] **Wide-Format** (2026-07-11): 1 Feature je Segment mit `speed_0`…`speed_23`
      statt 24 Long-Features — 33.480 statt 536.759 Features, PMTiles 12,9 statt
      31,3 MB. Stunden ohne Messwert fehlen als Attribut → Slider setzt Filter
      (`["has", "speed_<h>"]`) + line-color neu (`applyUspeedHour` in addLayers.js);
      Klick-Chart liest die 24 Werte direkt aus dem Feature (vorher
      querySourceFeatures über geladene Tiles — konnte Stunden unterschlagen).
- [x] **Tagesverlauf im Standard-Popup, ohne Chart.js** (2026-11-08) — der Klick öffnete ein
      eigenes Chart.js-Fenster außerhalb des Popup-Systems (andere Schrift, 240 statt 340 px,
      Titel doppelt, Regler-Stunde nicht markiert, Hover-Vorschau blieb darunter stehen). Jetzt
      zeichnet `js/ui/speedProfile.js` (REIN, `tests/unit/speedProfile.test.js`) ein SVG direkt in
      `render()`: Linie ohne Glättung vor den Legendenzonen ≤ 30 / 30–50 / > 50 km/h, Regler-Stunde
      als Lot mit Punkt, Wert je Stunde per `data-tip`. Steht schon in der Hover-Vorschau, Klick
      fixiert wie überall. **Warum ohne Glättung + Lücken:** nur 38 % der 33.480 Segmente haben alle
      24 Stunden, ein Drittel weniger als 12 — die geglättete Linie malte Werte zwischen Stunden.
      **Gemessen:** Chart.js-Chunk 202 KB (68 KB gzip) entfällt samt Paket; Golden unverändert.
      **Bug nebenbei:** Gegenrichtung heißt in den Daten `reverse`, übersetzt wurde nur `backward` —
      9.474 Segmente (28 %) zeigten „· reverse". **Verworfen:** graue Säulen mit Akzent-Stunde (A) und
      eine Farbleiste in Kartenfarben (C; bei 8 km/h typischer Tagesspanne fast immer einfarbig grün).
