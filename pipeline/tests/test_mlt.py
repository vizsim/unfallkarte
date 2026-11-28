"""MLT der Unfall-Tiles: manby schreibt sie direkt + Dateinamen-Vertrag (docs/MLT_EVALUATION.md)."""

from __future__ import annotations

from pathlib import Path

import pytest

from unfallkarte import tiles
from unfallkarte.config import load_yaml


def test_accident_profile_writes_mlt_directly(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert tiles._profiles()["accidents_single"]["tile_format"] == "mlt"
    tiles.tippecanoe("accidents_single", tmp_path / "in.geojson.gz", tmp_path / "out.pmtiles",
                     dry_run=True)
    out = capsys.readouterr().out
    assert "] manby -o " in out and "--tile-format=mlt" in out


def test_mlt_needs_manby(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # tippecanoe kann kein MLT — lieber laut abbrechen als stumm MVT unter dem MLT-Namen.
    real = tiles.load_yaml
    monkeypatch.setattr(tiles, "load_yaml", lambda f: {**real(f), "tiler": "tippecanoe"})
    with pytest.raises(ValueError, match="nur manby"):
        tiles.tippecanoe("accidents_single", tmp_path / "in", tmp_path / "out", dry_run=True)


def test_mlt_output_has_its_own_file_name() -> None:
    # Eigener Name: eine noch gecachte alte Seite läse MLT-Kacheln sonst als MVT.
    build = load_yaml("tiles.yaml")["accidents_build"]
    assert build["single_output"].endswith("_mlt.pmtiles")


def test_sources_yaml_points_to_the_mlt_file() -> None:
    # sources.yaml (-> Manifest; ACCIDENT_SOURCES hält tests/unit/accidentSources.test.js dagegen)
    # zeigt auf die MLT-Datei, die die Pipeline baut.
    build = load_yaml("tiles.yaml")["accidents_build"]
    single = load_yaml("sources.yaml")["datasets"]["accidents_single"]
    assert single["file"] == f"accidents/{build['single_output']}"
