# SPDX-License-Identifier: AGPL-3.0-or-later
"""tile-join für MapLibre Tiles: `manby join` (0.2.11) liest nur MVT-Teile („PBF decoding error").

Ein MLT-Tile ist eine Folge eigenständiger Layer (jeder mit seiner Länge vorweg); zwei Tiles mit
verschiedenen Layern ergeben aneinandergehängt wieder ein gültiges Tile. Mehr brauchen unsere Joins
nicht, denn die Teile tragen getrennte Layer: Cluster liegen in getrennten Zoomstufen (Kachelmengen
vereinigen), Szenario-Punkte und -Polygone überlappen nur in z14 (dort die Bytes aneinanderhängen).
Derselbe Layer in zwei Teilen ergäbe einen doppelten Layer im Tile → Abbruch.

Metadaten: `vector_layers` (der Vertrag, den Frontend und Tests lesen) und `tilestats` der Teile
hintereinander, Bounds vereinigt, Mitte vom letzten Teil wie bei tile-join. Anders als tile-join
ohne `--no-tile-size-limit` lässt es keine großen Kacheln STUMM weg. Geprüft Kachel für Kachel gegen
`manby join` der MVT-Teile mit tools/tiles/diff-archives.mjs (docs/DONE.md).
"""

from __future__ import annotations

import gzip
from pathlib import Path
from typing import Any

from pmtiles.reader import MemorySource, Reader, all_tiles
from pmtiles.tile import Compression, TileType, deserialize_header, zxy_to_tileid
from pmtiles.writer import Writer


def tile_type(path: Path) -> TileType:
    """Kachelformat aus dem PMTiles-Header (MVT, MLT, …)."""
    with open(path, "rb") as f:
        return deserialize_header(f.read(127))["tile_type"]


def _read(path: Path) -> tuple[dict[str, Any], dict[str, Any], dict[int, bytes]]:
    get = MemorySource(path.read_bytes())
    header = deserialize_header(get(0, 127))
    if header["tile_type"] != TileType.MLT or header["tile_compression"] != Compression.GZIP:
        raise ValueError(f"mlt_join: {path.name} ist kein gzip-MLT "
                         f"({header['tile_type'].name}, {header['tile_compression'].name})")
    tiles = {zxy_to_tileid(*zxy): data for zxy, data in all_tiles(get)}
    return header, Reader(get).metadata(), tiles


def _bounds(metas: list[dict[str, Any]]) -> str | None:
    boxes = [[float(v) for v in m["antimeridian_adjusted_bounds"].split(",")]
             for m in metas if m.get("antimeridian_adjusted_bounds")]
    if not boxes:
        return None
    lo = [min(b[i] for b in boxes) for i in (0, 1)]
    hi = [max(b[i] for b in boxes) for i in (2, 3)]
    return ",".join(f"{v:.6f}" for v in (*lo, *hi))


def _metadata(output: Path, inputs: list[Path], metas: list[dict[str, Any]]) -> dict[str, Any]:
    layers = [vl for m in metas for vl in m.get("vector_layers", [])]
    ids = [vl["id"] for vl in layers]
    if dup := sorted({i for i in ids if ids.count(i) > 1}):
        raise ValueError(f"mlt_join: Layer {dup} stehen in mehreren Teilen")
    # tippecanoes Protokoll, welche Mittel je Zoom griffen (z. B. tiny_polygons): je Zoom summiert
    strategies: list[dict[str, int]] = []
    for m in metas:
        for z, used in enumerate(m.get("strategies", [])):
            strategies += [{} for _ in range(z + 1 - len(strategies))]
            for key, n in used.items():
                strategies[z][key] = strategies[z].get(key, 0) + n
    stats = [layer for m in metas for layer in m.get("tilestats", {}).get("layers", [])]
    meta: dict[str, Any] = {
        "name": output.name,
        "description": " + ".join(p.name for p in inputs),
        "format": "mlt",
        "type": "overlay",
        "version": "2",
        "generator": "unfallkarte mlt_join + " + ", ".join(
            sorted({m.get("generator", "?") for m in metas})),
        "generator_options": " ; ".join(m.get("generator_options", "") for m in metas),
        "vector_layers": layers,
        "tilestats": {"layerCount": len(stats), "layers": stats},
    }
    if any(strategies):
        meta["strategies"] = strategies
    if bounds := _bounds(metas):
        meta["antimeridian_adjusted_bounds"] = bounds
    return meta


def join(output: Path, inputs: list[Path]) -> Path:
    """Fügt MLT-PMTiles mit getrennten Layern zu einem Archiv zusammen (überschreibt `output`)."""
    headers, metas, merged = [], [], {}
    for path in inputs:
        header, meta, tiles = _read(path)
        headers.append(header)
        metas.append(meta)
        for tile_id, data in tiles.items():
            merged.setdefault(tile_id, []).append(data)
    metadata = _metadata(output, inputs, metas)

    expected: dict[int, bytes] = {}
    for tile_id in sorted(merged):
        parts = merged[tile_id]
        expected[tile_id] = parts[0] if len(parts) == 1 else gzip.compress(
            b"".join(gzip.decompress(p) for p in parts), mtime=0)

    last = headers[-1]
    header = {
        "tile_type": TileType.MLT,
        "tile_compression": Compression.GZIP,
        "min_lon_e7": min(h["min_lon_e7"] for h in headers),
        "min_lat_e7": min(h["min_lat_e7"] for h in headers),
        "max_lon_e7": max(h["max_lon_e7"] for h in headers),
        "max_lat_e7": max(h["max_lat_e7"] for h in headers),
        "center_zoom": last["center_zoom"],
        "center_lon_e7": last["center_lon_e7"],
        "center_lat_e7": last["center_lat_e7"],
    }
    output.parent.mkdir(parents=True, exist_ok=True)
    with open(output, "wb") as f:
        writer = Writer(f)
        for tile_id, data in expected.items():
            writer.write_tile(tile_id, data)
        writer.finalize(header, metadata)

    # Gegenprobe: jede Kachel zurücklesen. Fängt Fehler im Schreiben ab, auch eine (theoretische)
    # Kollision von hash(), über das der pmtiles-Writer gleiche Kacheln zusammenlegt.
    back = {zxy_to_tileid(*zxy): data for zxy, data in all_tiles(MemorySource(output.read_bytes()))}
    if back != expected:
        output.unlink()
        raise RuntimeError(f"mlt_join: {output.name} liest sich nicht so zurück, wie geschrieben")
    return output
