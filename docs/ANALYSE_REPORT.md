# Analyse-Report (`report.html`)

Stand: 2026-11-28 · Regelwerk und Textbausteine 0.1.0 · Status: **experimentell; live nur der
Datenteil, der Rechtsteil ist juristisch ungeprüft und abgeschaltet**

Der Analyse-Report beantwortet für eine gewählte Stelle: Was sagen die Daten der Unfallkarte
hier? Mit Rechtsteil zusätzlich: Welche Maßnahme käme nach § 45 StVO in Betracht, und wie
schreibe ich das der Behörde? Er ist eine zweite Seite neben der Karte und liest **dieselben
PMTiles** (Local-first, sonst B2) direkt im Browser — kein Server, kein Schlüssel. Ausgabe:
Report am Bildschirm und Druckansicht („Als PDF speichern"), mit Rechtsteil auch ein Briefentwurf.

Kennzeichnung: *datenbasierte Auswertung · kein Gutachten · keine amtliche Feststellung* (mit
Rechtsteil: *datenbasierte Einschätzung · keine Rechtsberatung · …*). Wortwahl wie Sc9:
„rechnerisch", „auffällig", „Hinweis"; mit Rechtsteil auch „Kandidat".

## Datenteil und Rechtsteil (Schalter `VITE_REPORT_LEGAL`)

Bis zur juristischen Durchsicht (docs/TODO.md R0) baut Pages **nur den Datenteil**: Kopf mit
Karte, 1 Auf einen Blick (Befunde aus den Daten, `facts()` in `rules/synthesis.js`), 2 Unfalllage
inkl. M Uko rechnerisch, 3 Schutzbedürftige Nutzungen (Einrichtungen nach Art), 4 Straße und
Verkehr, 5 Umwelt, 6 Datengrundlage — dazu die Druckansicht.

Der **Rechtsteil** bleibt im Code und in den Tests: Weg A/B/C (6), Maßnahmen (7), Gegenargumente
(8), Datengrundlage dann als 9, Landesregeln-Auswahl, „Vermutlich zuständig", Maßnahmen-Kandidaten,
Nr.-6-Spalte, Tempo-30-Vorschlag in der Karte, Brief-Tab und Briefseite im Druck. Einschalten:
`VITE_REPORT_LEGAL=1 npm run dev` bzw. `… npm run build` (oder Eintrag in
`.env.development.local`). Bewusst eine Build-Variable (`js/config/env.js`, `REPORT_LEGAL`) und
kein URL-Parameter — den könnte auf der Live-Seite jeder setzen. `main.js` reicht den Modus als
`V.legal` an die Ansichten; `report.html` zeigt statisch den Datenteil.

## Einstieg

Gewählt wird **in der Karte** (`js/analysis/`, experimentell); alle Wege setzen dieselbe
Auswahl, zeigen sie als Kreis bzw. Umfeld und eine Vorschau im Akkordeon, „Report öffnen" führt
hierher:

- **Akkordeon „Analyse"** in der Legende zwischen Unfällen und Szenarien: Kreuzung (Klick rastet am nächsten Knoten ein),
  Einrichtung (Schule, Kita, Spielplatz, Gesundheit/Pflege; der Chip blendet sie ein),
  Gebiet (zeichnen mit Terra Draw; gibt es schon ein Gebiet aus Export oder Link, gilt es —
  „bearbeiten · neu zeichnen" daneben; „Auswahl löschen" nimmt es aus der Karte) oder Gemeinde
  (die Grenzen erscheinen nur, solange gewählt wird; unter z8 fährt die Karte heran).
- **Kontextmenü:** Rechtsklick, am Handy langes Drücken (MapLibre meldet beides als
  `contextmenu`) — Kreuzung, Einrichtung oder „Gemeinde hier analysieren".
- **Popup:** im fixierten Popup von Schulen/Kitas, Gesundheit, Spielplätzen, Unfällen und den
  Szenarien 2, 6, 8, 9 steht „Analysieren →" (PopupSpec-Feld `report`, `js/report/entry.js`);
  der Klick öffnet das Akkordeon, Mittel-/Strg-Klick direkt den Report.

`report.html` ohne gültige Auswahl erklärt diese Wege und verlinkt die Karte; im Report selbst
lassen sich Radius, Jahre und Straße ändern (mit Rechtsteil auch das Land).
- **Per Link** (Vertrag, `js/report/reportLink.js`, Kürzel nie neu vergeben):

  ```
  report.html?rv=1&sel=<art>:<daten>[&r=<m>][&jahr=<jj-jj>][&land=<xx>][&rw=<version>][&map=<z/lat/lng>]
  sel=k:<lat>,<lng>                 Kreuzung/Stelle, r 15–100 m (Standard 25)
  sel=e:<way|node|relation>/<id>@<lat>,<lng>   Einrichtung, Umfeld 50–300 m (Standard 150)
  sel=g:<Polyline>                  Gebiet: Außenring als Encoded Polyline (wie sel=g: im Karten-Permalink)
  sel=ags:<8 Ziffern>               Gemeinde (amtlicher Gemeindeschlüssel, Gebietsstand der Karte)
  sel=s:…                           reserviert (Straßenzug)
  ```

  `jahr` steht immer im Link (anders als beim Karten-Permalink): ein Link an eine Behörde soll
  auch nach dem nächsten Datenjahr dieselben Zahlen zeigen. Eigene Eingaben (Rolle,
  Beobachtung, Name) stehen nie im Link und werden nirgends gespeichert.

## Gebiet (`sel=g:`)

Eigener Weg, weil Kacheln große Flächen nicht tragen (36-Kachel-Grenze des Readers ≈ 15 × 15 km)
und das Modell der Stelle (`model.js`) durch und durch punktbezogen ist:

- **Unfälle aus der veröffentlichten GeoParquet-Datei** (data.vizsim.de/unfallorte, local-first
  `./data/publish/unfallorte/`), über `accidentExport.js` wie der Export: Footer-Statistik →
  nur die Row Groups im Rechteck (HTTP-Range) → Punkt-in-Polygon. Gelesen werden nur die
  Report-Spalten (`REPORT_COLUMNS` in `areaModel.js`, ohne `unfall_id` und Schlüssel ≈ 70 %);
  hyparquet, fzstd und das Modell laden erst mit dem ersten Gebiet (eigener Chunk). Größer als
  15 MB erst auf Nachfrage („x MB laden"), über 60 MB gar nicht (Grenzen wie der Export).
- `areaModel.js` (rein): Zählungen im Zeitfenster (Schwere, Beteiligung, Typ, Art, Stunde,
  Wochentag, Monat, Licht, Straßenzustand — die letzten beiden gibt es nur in der Datei),
  Abdeckungshinweise aus `latest.json` (`abdeckung` je Land statt der Heuristik).
- **Stellen mit den meisten Unfällen**: Kreise mit dem Radius des Kreuzungs-Reports (25 m) um
  Unfallorte im Gebiet, ohne Überlappung (Mittelpunkte ≥ 50 m auseinander), ab 3 Unfällen, Top
  10. Gezählt wie dort — auch Unfälle knapp außerhalb des Gebiets (die Datei wird mit 40 m Rand
  gelesen), in einer Projektion um die Stelle. „Kreuzung analysieren →" zeigt so dieselbe Zahl
  (Unit-Test gegen `buildModel`). Eine Rangliste, kein Befund im Sinne der M Uko.
- `render/areaViews.js` + `render/areaMap.js` (rein): Kopf mit SVG-Karte (Umriss, Punkte nach
  Schwere, ab 3.000 Unfällen ein Raster, Stellen nummeriert), 1 Auf einen Blick, 2 Unfalllage,
  3 Stellen, 4 Datengrundlage mit Download (GeoJSON/CSV der Unfälle im Gebiet und Zeitfenster,
  dafür ein zweites Lesen mit allen Spalten), Druck. **Kein Rechtsteil**, auch nicht mit
  `VITE_REPORT_LEGAL` — Wege A–C und der Brief gehören zu einer Stelle; kein Photon-Aufruf.
- Vorschau in der Karte aus den Unfall-Kacheln (`areaPreview` in `analysisData.js`), solange
  das Gebiet in 36 Kacheln auf z13 passt; größer: „die Zahlen stehen im Report".

## Gemeinde (`sel=ags:`)

Derselbe Weg wie das Gebiet, der Umriss kommt aus der Pipeline (`unfallkarte admin build`,
`pipeline/src/unfallkarte/admin.py`, `config/admin.yaml`):

- **Grenzen aus VG25** (BKG, Basis-DLM-genau, CC BY 4.0), **Einwohner und Katasterfläche aus
  VG250-EW** (dl-de/by-2-0), verknüpft über den AGS. Nicht VG5000 wie in
  mapillary_coverage_analysis (1 : 5 Mio.) und nicht VG250 allein: damit lägen 0,76 % der Unfälle
  in einer anderen Gemeinde, bei 211 Gemeinden mit ≥ 100 Unfällen änderte sich die Zahl um > 5 %
  (Messung 2026-11-28, DONE.md). In EPSG:25832 als Abdeckung auf 2 m vereinfacht (Nachbargrenzen
  bleiben deckungsgleich), in 4326 auf 1e-5 gerundet.
- **Ausgaben** (Vertrag mit `js/selection/municipalities.js`): `admin/municipalities.pmtiles`
  (MVT, z8–11, Layer `municipalities` mit `ags`/`name` zum Anklicken, `municipality_labels` für
  die Namen; 23 MB) und je Gemeinde `admin/municipalities/<AGS>.json` (10.974 Dateien, p50 12 KB,
  max 216 KB): Name, Bezeichnung, Kreis, Land, Einwohner, Fläche, Gebietsstand, BBox,
  Quellenvermerke, Geometrie und `unfaelle` je Jahr `[Getötete, Schwerverletzte, Leichtverletzte,
  Fuß/Rad]` — gezählt mit genau dieser Geometrie aus der veröffentlichten Datei. Die Vorschau in der
  Karte (Steckbrief) und der Report (Datei, Punkt-in-Polygon) zeigen so dieselbe Zahl (geprüft für
  Berlin, Köln, Potsdam, Bidingen).
- Die Gemeinde findet der Klick **in den Kacheln** (`municipalityAt` in `analysisData.js`, höchste
  Zoomstufe), nicht in dem, was die Karte zeigt — so geht es auch im Kontextmenü. Gezeichnet wird
  danach der Umriss aus der JSON.
- Report-Kopf mit Name, Bezeichnung, Kreis, Land, Einwohnern, Fläche und Gebietsstand; „Auf einen
  Blick" mit Unfällen je 10.000 Einwohner und Jahr (ohne Vergleichswert). Berlin und Hamburg sind
  als Stadtstaat eine Gemeinde (Hinweis; Bezirke folgen). Eine Gemeinde aus einer Gebietsreform
  (alter Link, AGS gibt es nicht mehr) ergibt eine Meldung statt eines Reports.
- Ladezeit (lokal, ohne Drosselung): Berlin 1,4 s (2,3 MB aus der Datei, 114.000 Zeilen), Köln
  0,7 s, kleine Gemeinden 0,3 s. Bei 1,6 Mbit/s dauert Berlin entsprechend ~12 s.

## Aufbau

| Datei | Aufgabe | rein? |
|---|---|---|
| `report.html`, `js/report/main.js` | Seite, Zustand, Ereignisse (kein MapLibre: die Karte ist SVG) | – |
| `js/analysis/` | Auswahl in der Karte: Akkordeon, Kontextmenü, Popup-Link; Vorschau lazy | – |
| `reportLink.js` | Link ↔ Auswahl | ja |
| `sources.js` | Datensätze, Leseradien, Feldvertrag, Auflösung über das Manifest | – |
| `tileReader.js` | PMTiles lesen, MVT + MLT dekodieren, Kachelkanten | – |
| `geometry.js` | lokale Metrik, Abstände, Zuschnitt, Puffer | ja |
| `roads.js`, `facilities.js`, `model.js` | Straßen (Tempo, Ketten, Knoten), Einrichtungen (Nr. 6), Datenmodell | ja |
| `rules/` | `params` (Landesprofile), `uko`, `wegA`, `wegB`, `wegC`, `synthesis` | ja |
| `texts.js`, `addressee.js`, `place.js` | Briefbausteine, Zuständigkeit je Land, Land/Stadt | ja* |
| `render/` | Ansichten, SVG-Karte, Diagramme (Gebiet: `areaViews.js`, `areaMap.js`) | ja |
| `areaModel.js` | Datenmodell für Gebiete (Zeilen der Unfalldatei → Zählungen, Stellen) | ja |
| `../selection/areaGeometry.js`, `../utils/linkCodec.js` | Punkt-in-Polygon (Streifen-Index), Fläche; Polyline/Jahre (geteilt mit dem Permalink) | ja |
| `../selection/municipalities.js` | Gemeinde-JSON laden (local-first/B2), Steckbrief im Zeitfenster | ja* |

\* `place.js`: `landAt`/`placeFrom` rein, dazu der Photon-Aufruf.

**Daten im Auswahlbereich.** Gelesen wird je Archiv auf dessen **maxZoom** (volle Auflösung).
tippecanoe legt einen Puffer um jede Kachel: Punkte zählen nur in ihrer eigenen Kachel
(`0 ≤ x, y < extent`), Linien und Flächen werden auf die Kachel zugeschnitten, Stücke desselben
OSM-Objekts führt das Modell über die ID wieder zusammen. Die Unfall-Kacheln sind MLT; der
Decoder (`@maplibre/mlt`, jetzt Laufzeit-Abhängigkeit) lädt als eigener Chunk erst bei Bedarf.
Metrik in einer lokalen Tangentialebene um die Stelle (Abweichung zu EPSG:25832 < 0,1 % bei
wenigen km; Referenzwerte rechnet später ausschließlich die Pipeline in 25832).

**Land und Zuständigkeit.** Land aus Photon (OSM-Adressdaten), sonst aus
`public/report/laender.json` (Natural Earth, gemeinfrei, ~1 km genau; erzeugt mit
`tools/report/make-laender.mjs`). Im Datenteil bestimmt das Land nur, welche M-Uko-Kriterien
gelten (Bund 3, NRW 5, Sachsen 4; `land=` im Link überschreibt). Mit Rechtsteil kann die
Nutzerin das Land wählen, und es trägt Landesregeln und Zuständigkeit. Die Behörde ist ein
**Vorschlag** mit Alternativen („falls Große Kreisstadt …"); Einwohnerzahlen und Städtelisten
fehlen noch. Keine erfundenen Anschriften: die Nutzerin trägt sie ein, der Link zum
Bundesportal („Aufstellung von Verkehrszeichen anregen", FIM 99108014042000) hilft beim Finden.

## Was das Regelwerk 0.1.0 prüft

Im Datenteil nur M Uko (rechnerisch); alles andere nur mit Rechtsteil.

- **Weg A** (§ 45 Abs. 9 S. 4 Nr. 6 und Nr. 4 StVO, VwV zu Z. 274 Rn. 13 ff.): A0–A5 Pflicht
  (Tempo, innerorts, Straßenkategorie, Einrichtung, Lage ≤ 30/60 m, Zugang), A6 Vorschlag
  ±150 m entlang der Straße (nicht in bestehende Tempo-30-Abschnitte), A7 Zeitfenster, A8 ÖPNV,
  A9 Lückenschluss ≤ 500 m entlang derselben Straße (Hamburg: nicht über Ampeln).
- **M Uko rechnerisch**: 3-Jahres-Karte (≥ 5 U(P), 50 m), Unfallhäufungslinie Typ 4, 1-Jahres-
  Karte nur als Untergrenze; NRW- und Sachsen-Kriterien über das Landesprofil.
- **Weg B** (Gefahrenlage): Befunde ohne Referenzvergleich — B3 sagt offen, dass die Referenz
  (`report/baselines.json`) noch fehlt.
- **Weg C** (Lärm): nur Indizien aus der UBA-Kartierung; Hamburger Auslösewerte (65/55) sind
  direkt vergleichbar, die Klasse „65–69" erreicht sie.
- **Landesprofile**: bund, hh (HRVV T30 2026, LAP), bw (Lärm-Erlass 2023), nw (UKo-Erlass 2017),
  sn (VwV 2020). Die übrigen Länder: Bundesrecht + Zuständigkeitstext.

Nutzerangaben lösen nur „unklar" auf; ein „nicht erfüllt" aus den Daten bleibt stehen.

**Bewusste Abweichungen vom Konzept (KONZEPT_ANALYSE_REPORT.md):**
- Schulen ohne `isced:level` gelten als allgemeinbildend, wenn der Name eine allgemeinbildende
  Schulform nennt („Grundschule …", „Gymnasium …"); sonst wäre fast jede Schule „unklar". Der
  Report schreibt „laut Name". Umgekehrt macht ein Name („Berufsschule …") nur „unklar" mit
  Frage, nie „nicht erfüllt" — das bleibt `isced:level` ≥ 4 vorbehalten.
- A0 mit bestehendem **zeitweisem** Tempo 30 (`maxspeed:conditional`) ergibt das Urteil
  „Tempo 30 gilt schon zeitweise – Zeiten prüfen" statt „Kandidat".
- A9: Endet der Vorschlag direkt an einer bestehenden Tempo-30-Strecke, ist das eine
  Verlängerung (Hinweis), kein Lückenschluss; gezählt wird dann die nächste echte Lücke.
- `§ 45 Abs. 9 S. 4 Nr. 4` deckt beides: Tempo-30-Zonen **und** kurze Abschnitte bis 500 m
  zwischen zwei Tempo-30-Strecken (Wortlaut nach Abdruck, vor Freigabe amtlich prüfen, R0).
- Links aus Sc2/6/8 mit `node/<Relations-ID>` (Pipeline-Fehler R13) finden die Fläche ersatzweise
  über `relation/<ID>`; fehlt die Einrichtung ganz, heißt das Urteil „nicht in den Daten".
- Kein Referenzvergleich (erfundene Referenzen wären schlimmer als keine).
- Abdeckung je Land und Jahr heuristisch (Jahr ohne einen Unfall im Umfeld, obwohl die anderen
  Jahre viele haben → Hinweis), bis `report/coverage.json` kommt.

## Grenzen

Keine Sachschäden im Unfallatlas · OSM ist nicht die Beschilderung vor Ort · in den Kacheln
fehlen noch: Fahrstreifen, Eingänge, Vorfahrtstraße, `amenity=childcare`, `crossing_ref`,
Ampelknoten (`highway=traffic_signals`, nur Ampel-Querungen) · Lärm nur an kartierten
Hauptverkehrsstraßen · kein Gemeindeschlüssel (AGS) in den Zensus-Kacheln · Radinfrastruktur
(TILDA) noch nicht im Report · Straßenzug noch nicht wählbar · der Gebiets-Report wertet nur
Unfälle aus (keine Straßen, Einrichtungen, Lärm).

## Tests

- `tests/unit/report-*.test.js` (browserlos): Link, Metrik, TileReader (MVT/MLT, Kachelkanten),
  Datenmodell, Regelwerk, Briefe, Zuständigkeit, Land; `report-views.test.js` rendert beide Modi
  und prüft, dass ohne Rechtsteil nichts davon durchsickert (mit Gegenprobe).
- `tests/web/report-fixture.spec.js`: ein **erfundener Ort** (`tests/fixtures/report/`) als echte
  PMTiles-Archive, per Routing ausgeliefert — Link → Kacheln → Report → Druck, Land und
  M-Uko-Kriterien, Radius im Report, kaputter Link. Unabhängig von `data/` und B2. Die Tests
  „Rechtsteil: …" (Weg A, Nutzerangabe, Brief, Hamburger Regeln, Zuständigkeit) laufen nur mit
  `VITE_REPORT_LEGAL=1 npx playwright test report-fixture`, die übrigen dann nicht.
- `tests/unit/report-area.test.js`: Gebietsmodell (Loch, Exklave, Zeitfenster, Abdeckung,
  Stellen deterministisch und = Kreuzungs-Report), Ansichten ohne Rechtsteil, Raster ab 3.000.
- `tests/web/report-area.spec.js`: Gebiets- und Gemeinde-Report mit der Export-Fixture — Zahlen
  gegen Punkt-in-Polygon über dieselbe Datei (in Node), Steckbrief = Report, nur Range-Anfragen,
  Jahre, Download, Druck, unbekannte Gemeinde.
- `pipeline/tests/test_admin.py`: Mini-GeoPackages (gemeinsame Grenze, Exklave, Loch, fehlende
  Einwohnerzahl) — Ebenen, Vereinfachen als Abdeckung, Zählen mit der Ausgabegeometrie, JSON-Vertrag,
  Deploy-Regel für die JSONs.
- `tests/web/analysis.spec.js`: die Auswahl in der Karte (Akkordeon, Esc, Rechtsklick,
  Einrichtung, Popup-Link, Gebiet zeichnen/übernehmen/löschen, Gemeinde per Chip und
  Kontextmenü) gegen echte Daten — die Gemeinde-Dateien müssen also auf B2 liegen (CI).
- `tests/web/report.spec.js`: echte Daten (CI: B2) — eine Kreuzung in Berlin, der
  **Feldvertrag** (jedes Feld, das der Report liest, steht in den Archiven) und der
  Popup-Einstieg.
- Testdaten zum Ausprobieren: `node tests/fixtures/report/build.mjs data` (nur, wenn `data/`
  nicht der Symlink auf `pipeline/data` ist), dann `npm run dev` →
  `report.html?rv=1&sel=e:way/3001@53.56065,10.04651`.

## Bündel

Zwei Vite-Einstiege (`index`, `report`). Einrasten und Vorschau laden erst bei der ersten
Auswahl. Report: ~36 KB gzip + MLT-Decoder ~18 KB (nur bei Bedarf), **ohne MapLibre** —
Importmap und Preload setzt `vite.config.js` nur noch in `index.html`.

**Was der Kartenstart dafür zahlt** (2026-11-07, `tools/perf/`, Pages-ähnlicher Server, B2,
Mobilfunk-Profil 1,6 Mbit/s, zwei Reihen à 7 Läufe mit getauschten Armen): Start-JS 45,0 → 54,0 KB
gzip in 2 statt 1 Datei (eigene Herkunft 391 → 401 KB, 17 → 18 Anfragen); Legende, erster
Unfallpunkt und fertige Startansicht je **+0,04–0,06 s**. Davon ~5,6 KB das Akkordeon (statisch
in `main.js`), der Rest der Report-Link im Popup (`reportLink.js`) und der mit dem Report geteilte
Chunk. Ein Lazy-Akkordeon spart höchstens die 5,6 KB (~30 ms) — als Option in docs/TODO.md R16.
