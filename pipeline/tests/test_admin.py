"""Tests für admin (Gemeinden, BKG): Ebenen lesen, Einwohner verknüpfen, Vereinfachen als
Abdeckung, Unfälle je Gemeinde mit der ausgegebenen Geometrie, JSON-Vertrag, Deploy-Regel."""

from __future__ import annotations

import json
import re
from pathlib import Path

import geopandas as gpd
import pandas as pd
import pytest
from shapely.geometry import MultiPolygon, Point, Polygon, box

from unfallkarte import admin, deploy, tiles
from unfallkarte.config import load_yaml

X0, Y0 = 500_000, 5_800_000  # EPSG:25832, irgendwo in Sachsen-Anhalt


def _sq(x: float, y: float, d: float) -> Polygon:
    return box(X0 + x, Y0 + y, X0 + x + d, Y0 + y + d)


@pytest.fixture
def mini(tmp_path: Path) -> tuple[Path, Path, Path]:
    # A und B teilen eine Grenze; C hat eine Exklave und ein Loch (See, gemeindefrei).
    c_main = Polygon(_sq(2000, 0, 1000).exterior.coords, [_sq(2400, 400, 200).exterior.coords])
    gem = gpd.GeoDataFrame(
        {
            "AGS": ["15001000", "15001001", "15002000", "15001000"],
            "GEN": ["Altstadt", "Neudorf", "Seeheim", "Altstadt"],
            "BEZ": ["Stadt", "Gemeinde", "Gemeinde", "Stadt"],
            "GF": [9, 9, 9, 2],  # Zeile 4: andere Geofaktor-Variante, muss wegfallen
            "BSG": [1, 1, 1, 1],
        },
        geometry=[
            _sq(0, 0, 1000),
            _sq(1000, 0, 1000),
            MultiPolygon([c_main, _sq(5000, 0, 300)]),
            _sq(0, 0, 1000),
        ],
        crs=25832,
    )
    krs = gpd.GeoDataFrame(
        {
            "AGS": ["15001", "15002"],
            "GEN": ["Landkreis A", "Landkreis B"],
            "BEZ": ["Landkreis"] * 2,
            "GF": [9, 9],
            "BSG": [1, 1],
        },
        geometry=[_sq(0, 0, 2000), _sq(2000, 0, 3500)],
        crs=25832,
    )
    # Länder gibt es doppelt: mit Küstengewässer (BSG 9) — nur BSG 1 zählt.
    lan = gpd.GeoDataFrame(
        {
            "AGS": ["15", "15"],
            "GEN": ["Sachsen-Anhalt", "Sachsen-Anhalt"],
            "GF": [9, 9],
            "BSG": [1, 9],
        },
        geometry=[_sq(0, 0, 6000), _sq(0, 0, 7000)],
        crs=25832,
    )
    vg25 = tmp_path / "vg25.gpkg"
    gem.to_file(vg25, layer="vg25_gem", driver="GPKG")
    krs.to_file(vg25, layer="vg25_krs", driver="GPKG")
    lan.to_file(vg25, layer="vg25_lan", driver="GPKG")
    # VG250-EW: Seeheim fehlt (wie das Kondominium in den Echtdaten).
    ew = gpd.GeoDataFrame(
        {
            "AGS": ["15001000", "15001001"],
            "EWZ": [12_345, 678],
            "KFL": [1.01, 0.99],
            "GF": [4, 4],
            "BSG": [1, 1],
        },
        geometry=[_sq(0, 0, 1000), _sq(1000, 0, 1000)],
        crs=25832,
    )
    vg250 = tmp_path / "vg250.gpkg"
    ew.to_file(vg250, layer="vg250_gem", driver="GPKG")

    pts = gpd.GeoSeries(
        [
            Point(X0 + x, Y0 + y)
            for x, y in [
                (100, 100),
                (200, 200),
                (1500, 500),
                (2100, 100),
                (2500, 500),
                (5100, 100),
                (9000, 9000),
            ]
        ],
        crs=25832,
    ).to_crs(4326)
    acc = pd.DataFrame(
        {
            "XGCSWGS84": pts.x,
            "YGCSWGS84": pts.y,
            "UJAHR": [2023, 2024, 2024, 2025, 2025, 2025, 2025],
            "UKATEGORIE": [1, 3, 2, 3, 3, 2, 3],
            "IstFuss": [1, 0, 0, 0, 0, 0, 0],
            "IstRad": [0, 1, 0, 0, 0, 1, 0],
        }
    )
    parquet = tmp_path / "acc.parquet"
    acc.to_parquet(parquet)
    return vg25, vg250, parquet


def test_municipalities_levels_and_einwohner(mini) -> None:
    vg25, vg250, _ = mini
    gem = admin.municipalities(vg25, vg250)
    assert list(gem["AGS"]) == ["15001000", "15001001", "15002000"]  # GF 2 fällt weg
    assert gem.crs.to_epsg() == 25832
    alt = gem.set_index("AGS").loc["15001000"]
    assert (alt["kreis"], alt["land"], alt["EWZ"]) == ("Landkreis A", "Sachsen-Anhalt", 12_345)
    assert pd.isna(gem.set_index("AGS").loc["15002000", "EWZ"])


def test_simplify_keeps_shared_border_and_outputs_4326(mini) -> None:
    vg25, vg250, _ = mini
    g4 = admin.simplify(admin.municipalities(vg25, vg250), 2, 1e-5)
    assert g4.crs.to_epsg() == 4326  # Ausgabe immer 4326
    a, b = g4.geometry.iloc[0], g4.geometry.iloc[1]
    assert a.intersection(b).area == pytest.approx(0, abs=1e-12)  # keine Überlappung
    assert a.touches(b)  # keine Lücke
    assert g4.geometry.iloc[2].geom_type == "MultiPolygon"  # Exklave bleibt
    assert g4["flaeche_geo"].iloc[0] == pytest.approx(1.0, rel=1e-3)


def test_documents_counts_with_output_geometry(mini, tmp_path: Path) -> None:
    vg25, vg250, parquet = mini
    g4 = admin.simplify(admin.municipalities(vg25, vg250), 2, 1e-5)
    docs = admin.documents(g4, admin.count_accidents(g4, parquet))
    alt, neu, see = docs["15001000"], docs["15001001"], docs["15002000"]
    assert alt["unfaelle"] == {"2023": [1, 0, 0, 1], "2024": [0, 0, 1, 1]}
    assert neu["unfaelle"] == {"2024": [0, 1, 0, 0]}
    # Seeheim: Hauptteil 1 (2100/100), Loch (2500/500) zählt NICHT, Exklave 1 (5100/100)
    assert see["unfaelle"] == {"2025": [0, 1, 1, 1]}
    assert alt["ewz"] == 12_345 and alt["flaeche_km2"] == 1.01  # Katasterfläche
    assert see["ewz"] is None and see["flaeche_km2"] == pytest.approx(1.05, abs=0.01)  # Geometrie
    assert alt["kreis"] == {"ags": "15001", "name": "Landkreis A", "bez": "Landkreis"}
    assert alt["land"] == {"ags": "15", "name": "Sachsen-Anhalt"}
    assert alt["stand"] == load_yaml("admin.yaml")["stand"]
    assert alt["quelle"]["geometrie"].startswith("© BKG")
    assert see["geometry"]["type"] == "MultiPolygon"
    w, s, e, n = alt["bbox"]
    assert w < e and s < n

    out = tmp_path / "json"
    out.mkdir()
    (out / "15009999.json").write_text("{}")  # Gemeinde aus der Gebietsreform
    stats = admin.write_documents(docs, out)
    assert stats["n"] == 3 and stats["stale"] == 1
    assert sorted(p.name for p in out.glob("*.json")) == [
        "15001000.json",
        "15001001.json",
        "15002000.json",
    ]
    assert json.loads((out / "15001000.json").read_text())["name"] == "Altstadt"


def test_wiring_sources_tiles_deploy(capsys: pytest.CaptureFixture[str]) -> None:
    ds = load_yaml("sources.yaml")["datasets"]["municipalities"]
    assert ds["file"] == "admin/municipalities.pmtiles"
    assert "encoding" not in ds  # MVT
    profiles = tiles._profiles()
    args = tiles._profile_args(profiles[admin.LAYER], layer_override=admin.LAYER)
    assert "--detect-shared-borders" in args and "--no-tiny-polygon-reduction" in args
    assert admin.LABEL_LAYER in profiles
    # Deploy lädt die JSONs mit — und nur die (b2 prüft relativ zu data/, ab Anfang).
    inc = [re.compile(r) for r in deploy._INCLUDE]
    assert any(r.match("admin/municipalities/15001000.json") for r in inc)
    assert not any(r.match("admin/municipalities/README.json") for r in inc)
    assert not any(r.match("raw/admin/x.gpkg") for r in inc)

    out = admin.build(dry_run=True)
    printed = capsys.readouterr().out
    assert out["tiles"].name == "municipalities.pmtiles"
    assert f"-l {admin.LAYER}" in printed and f"-l {admin.LABEL_LAYER}" in printed
