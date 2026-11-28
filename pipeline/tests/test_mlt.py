"""MLT: manby schreibt die Kacheln direkt, mlt_join fügt Teile zusammen, Dateinamen-Vertrag
(docs/MLT_EVALUATION.md)."""

from __future__ import annotations

import gzip
import json
import shutil
import subprocess
from importlib import import_module
from pathlib import Path

import pytest
from pmtiles.reader import MemorySource, Reader, all_tiles

from unfallkarte import mlt_join, tiles
from unfallkarte.config import load_yaml
from unfallkarte.scenarios import registry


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


def test_mlt_files_carry_encoding_and_name_together() -> None:
    # Regel für jede Ebene: MLT = `encoding: mlt` in sources.yaml UND Dateiname `*_mlt.pmtiles`
    # (eigener Name gegen gecachte alte Seiten). Das Frontend liest das Format aus dem Manifest.
    for ds, meta in load_yaml("sources.yaml")["datasets"].items():
        if "file" not in meta:
            continue
        is_mlt_name = meta["file"].endswith("_mlt.pmtiles")
        assert is_mlt_name == (meta.get("encoding") == "mlt"), f"{ds}: {meta['file']}"


def test_osm_layers_build_the_format_their_file_announces() -> None:
    # OSM-Layer teilen Profile; das Format steht je Layer in osm.yaml (`tile_format`) und muss zum
    # Eintrag in sources.yaml passen, sonst läge MVT unter einem MLT-Namen (oder umgekehrt).
    files = {m["file"]: m for m in load_yaml("sources.yaml")["datasets"].values() if "file" in m}
    for name, spec in load_yaml("osm.yaml")["layers"].items():
        fmt = spec.get("tile_format", tiles._profiles()[spec["tile_profile"]].get("tile_format"))
        assert (fmt == "mlt") == (files[spec["output"]].get("encoding") == "mlt"), name


def test_joined_layers_share_one_format() -> None:
    # Ein Join nimmt nur Teile EINES Formats (mlt_join kann kein MVT, manby join kein MLT).
    build = load_yaml("tiles.yaml")["accidents_build"]
    assert tiles.tile_format(build["cluster_profiles"]) == "mlt"
    assert tiles.tile_format(["scenario_points", "scenario_polys"]) == "mlt"
    with pytest.raises(ValueError, match="verschiedenen Formaten"):
        tiles.tile_format(["scenario_points", "hvs_lines"])


def test_cluster_and_scenario_files_announce_their_format() -> None:
    # Name `_mlt` ⇔ Profilformat mlt; sources.yaml (-> Manifest, ACCIDENT_SOURCES) nennt dieselbe
    # Datei.
    build = load_yaml("tiles.yaml")["accidents_build"]
    datasets = load_yaml("sources.yaml")["datasets"]
    cluster_mlt = tiles.tile_format(build["cluster_profiles"]) == "mlt"
    for key, ds in (("cluster_output", "accidents_cluster"),
                    ("cluster_modes_output", "accidents_cluster_modes")):
        assert build[key].endswith("_mlt.pmtiles") == cluster_mlt, key
        assert datasets[ds]["file"] == f"accidents/{build[key]}", ds
    scenario_mlt = tiles.tile_format(["scenario_points", "scenario_polys"]) == "mlt"
    for name, run in registry.REGISTRY.items():
        output = import_module(run.__module__).OUTPUT
        assert output.endswith("_mlt.pmtiles") == scenario_mlt, name
        assert datasets[name]["file"] == output, name


# ---- mlt_join: echte Teile aus manby (winzig, < 1 s)

MANBY = shutil.which("manby")
needs_manby = pytest.mark.skipif(MANBY is None, reason="manby nicht installiert")


def _part(tmp_path: Path, layer: str, geometry: dict, zooms: tuple[int, int],
          fmt: str = "mlt") -> Path:
    src = tmp_path / f"{layer}.geojson"
    src.write_text(json.dumps({"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": geometry, "properties": {"n": 3, "name": layer}}]}))
    out = tmp_path / f"{layer}.pmtiles"
    subprocess.run([MANBY, "-o", str(out), "--force", "-q", "-l", layer,
                    f"--minimum-zoom={zooms[0]}", f"--maximum-zoom={zooms[1]}",
                    f"--tile-format={fmt}", str(src)], check=True, capture_output=True)
    return out


def _tiles(path: Path) -> dict[tuple[int, int, int], bytes]:
    return dict(all_tiles(MemorySource(path.read_bytes())))


POINT = {"type": "Point", "coordinates": [13.4, 52.52]}
SQUARE = {"type": "Polygon", "coordinates": [[[13.399, 52.519], [13.401, 52.519], [13.401, 52.521],
                                              [13.399, 52.521], [13.399, 52.519]]]}


@needs_manby
def test_mlt_join_unites_tiles_and_appends_layers_where_zooms_overlap(tmp_path: Path) -> None:
    points = _part(tmp_path, "pts", POINT, (13, 14))
    polys = _part(tmp_path, "polys", SQUARE, (14, 15))
    out = mlt_join.join(tmp_path / "joined_mlt.pmtiles", [points, polys])

    a, b, j = _tiles(points), _tiles(polys), _tiles(out)
    assert set(j) == set(a) | set(b)
    for zxy, data in j.items():
        if zxy in a and zxy in b:  # z14: beide Layer, in Teil-Reihenfolge aneinandergehängt
            assert gzip.decompress(data) == gzip.decompress(a[zxy]) + gzip.decompress(b[zxy])
        else:  # sonst unverändert durchgereicht
            assert data == a.get(zxy, b.get(zxy))
    assert {zxy[0] for zxy in set(a) & set(b)} == {14}

    reader = Reader(MemorySource(out.read_bytes()))
    header, meta = reader.header(), reader.metadata()
    assert header["tile_type"].name == "MLT"
    assert (header["min_zoom"], header["max_zoom"]) == (13, 15)
    assert meta["format"] == "mlt"
    assert [v["id"] for v in meta["vector_layers"]] == ["pts", "polys"]
    assert [(v["minzoom"], v["maxzoom"]) for v in meta["vector_layers"]] == [(13, 14), (14, 15)]


@needs_manby
def test_mlt_join_refuses_a_layer_in_two_parts(tmp_path: Path) -> None:
    # Gleicher Layer in zwei Teilen gäbe doppelte Layer im Tile — MapLibre sähe nur einen.
    (tmp_path / "a").mkdir()
    (tmp_path / "b").mkdir()
    first = _part(tmp_path / "a", "same", POINT, (13, 14))
    second = _part(tmp_path / "b", "same", SQUARE, (14, 15))
    with pytest.raises(ValueError, match="mehreren Teilen"):
        mlt_join.join(tmp_path / "x.pmtiles", [first, second])


@needs_manby
def test_formats_never_mix_in_a_join(tmp_path: Path) -> None:
    mvt = _part(tmp_path, "mvt", POINT, (13, 14), fmt="mvt")
    mlt = _part(tmp_path, "mlt", SQUARE, (14, 15))
    with pytest.raises(ValueError, match="kein gzip-MLT"):
        mlt_join.join(tmp_path / "x.pmtiles", [mlt, mvt])
    with pytest.raises(ValueError, match="MLT-Teile"):  # manby join läse MLT als kaputtes MVT
        tiles.tile_join(tmp_path / "y.pmtiles", [mvt, mlt])
