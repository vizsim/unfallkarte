# unfallkarte — Pipeline

Python-Pipeline (uv) für die Unfallkarte: Unfalldaten laden/harmonisieren, OSM- und
Kontextlayer bauen, Szenarien rechnen, PMTiles erzeugen und nach B2 deployen.
Ersetzt die früheren Jupyter-Notebooks (Refactor abgeschlossen).

Historie & Begründung: `../docs/REFACTORING_PLAN.md`. Regeln: `../CLAUDE.md`.
Offene Punkte: `../docs/TODO.md`.

## Setup

```bash
uv sync                       # Environment + Paket (editable) installieren
uv run unfallkarte info       # Wiring-Smoke-Check (Pfade/Config)
uv run pytest                 # Tests
uvx ruff check                # Lint
```

`.env` aus `.env.example` ableiten (B2-Keys, Mapillary-Token); niemals committen.

## CLI

```text
unfallkarte accidents fetch|build|tiles   # Unfalldaten → GeoParquet → PMTiles
unfallkarte osm fetch|build               # Geofabrik + osmium → PMTiles
unfallkarte scenario list|run|run-all     # Szenarien
unfallkarte hvs fetch|build               # UBA-Verkehrsmengen (Hauptverkehrsstraßen)
unfallkarte laerm fetch|build             # UBA-Umgebungslärm (Tag/Nacht)
unfallkarte obs fetch|build               # OpenBikeSensor-Überholabstände
unfallkarte telraam fetch|build           # Telraam-Zählstellen
unfallkarte movebis build                 # movebis Rad-Geschwindigkeiten (GPKG lokal)
unfallkarte census check|build            # Zensus 2022, 100 m + 1 km (Rohdaten lokal, Archiv)
unfallkarte manifest                      # data/manifest.json (Local-first + Datenstand)
unfallkarte deploy                        # b2 sync (PMTiles + manifest)
unfallkarte publish build|readme|deploy   # alle Unfälle als GeoParquet → data.vizsim.de
```

`publish` ist ein eigener Strang neben den Kacheln: alle Jahre der Registry (auch die mit
`karte: false`) in einem öffentlichen Schema, eigener Bucket (`config/publish.yaml`), Upload
per `b2 file upload` je Datei statt `b2 sync`.

## System-Binaries (nicht via pip)

`osmium-tool`. b2-CLI via `uv tool install b2`. Die Kacheln baut **manby** (Rust-Nachbau von
tippecanoe, `tiler` in `config/tiles.yaml`), eine exakt gepinnte Abhängigkeit — `uv sync` reicht.
tippecanoe + tile-join braucht nur, wer mit `tiler: tippecanoe` gegenrechnen will.
(`ogr2ogr`/gdal-bin nicht nötig — OSM-PBF wird direkt via pyogrio gelesen.)

## Szenarien

`scenario run-all` rechnet: **1** (Unfall-Cluster auf Tempo-100-Straßen, DBSCAN) ·
**2** (Unfälle nahe Schulen) · **3** (Tempo-30 durchgängig, 50er-Lückenschlüsse) ·
**6** (Tempo-50-Straßen vor Schulen) · **8** (Lärm vor Schulen, UBA) ·
**9** (Unfallhäufungen, M-Uko-Kriterien vereinfacht: 3-Jahres-Fenster + DBSCAN).
sc8 braucht die UBA-Lärm-fgb unter `data/raw/laerm/` (statisch, verlinkt).

## Laufzeiten (grobe Richtwerte)

Gemessen beim Jahres-Update 2026-07 (WSL2, lokale SSD). Reihenfolge = typischer
Update-Ablauf; accidents- und osm-Strang sind unabhängig und können parallel laufen.
Die Kachel-Anteile sind seit manby (2026-11) 2–16× kürzer — nur das Kacheln, gleiche Eingaben:
alle 24 Ebenen 25,5 → 9,6 min; Unfälle einzeln 76 → 26 s, Cluster 94 → 42 s, Merkmals-Cluster
84 → 9 s, OSM zusammen 5,5 → 0,8 min, Lärm 8,9 → 6,1 min, movebis 3,4 → 1,2 min.

| Schritt | Dauer | Anmerkung |
| --- | --- | --- |
| `accidents fetch` | Sekunden/Jahr | ~13 MB ZIP pro Jahr |
| `accidents build` | ~2 min | 9 Jahre, 2,2 Mio. Zeilen → GeoParquet |
| `accidents tiles` | ~4 min | seit manby (2026-11-28): GeoJSON-Export ~2 min, Einzel-Unfälle direkt als MLT ~40 s, Cluster ~40 s, Merkmals-Cluster ~1 min (vorher ~12 min mit tippecanoe + Umwandlung); alles MLT, die Cluster-Teile fügt `mlt_join.py` in < 1 s zusammen |
| `accidents cluster-modes` | ~2 min | nur `cluster_modes_mlt.pmtiles` (Summe je Unfalltyp/-art/Jahr/Beteiligung); 2,2 GB RAM |
| `osm fetch` | ~10 min | 4,5 GB Geofabrik-PBF (netzabhängig) |
| `osm build all` | ~20 min | 6 Layer; je Layer osmium-Filter über die volle PBF + Tippecanoe |
| `scenario run-all` | ~18–26 min | Szenarien 1/2/3/6/8/9, als MLT (gemessen 2026-11-28 mit manby: allein 18,5 min, neben anderen Läufen 25,7; vorher ~30 min); teuerstes: 3 (Tempo-30-Netz-Analyse) |
| `census build` | ~5 min | Join ~1,5 min + Tippecanoe; `--reuse-parquet` ~2 min (nur Kacheln neu) |
| `manifest` + `deploy` | ~3 min | b2 sync; ~2,5 min für ~1,1 GB Upload bei Voll-Update |
| `publish build` | ~45 s | 10 Jahre, 2,4 Mio. Zeilen → 86 MB GeoParquet + Begleitdateien |

## Layout

`data/` (gitignored) liegt unter `pipeline/data/` — `config.py` löst die Paket-Wurzel
relativ zu `src/unfallkarte/config.py` auf. Fürs Frontend-Local-first zeigt ein
gitignored Symlink `../data` → `pipeline/data` auf den Baum (Repo-Root-Serving); das
Manifest wird local-first gelesen, sonst aus dem B2-Bucket.
