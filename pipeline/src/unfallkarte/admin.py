# SPDX-License-Identifier: AGPL-3.0-or-later
"""Gemeinden (BKG) für die Analyse: Grenzen zum Wählen in der Karte, je Gemeinde eine JSON.

VG25 (Basis-DLM-genau, CC BY 4.0) liefert die Grenzen, VG250-EW die Einwohnerzahl und die
Katasterfläche (über den AGS verknüpft). Die Grenzen werden in EPSG:25832 als Abdeckung
vereinfacht (Nachbargrenzen bleiben deckungsgleich), in EPSG:4326 gerundet ausgegeben — und mit
GENAU dieser Geometrie zählt die Pipeline die Unfälle der veröffentlichten Datei je Gemeinde und
Jahr. Die Vorschau in der Karte (aus der JSON) und der Report (Punkt-in-Polygon über die Datei)
zeigen so dieselbe Zahl.

Frontend-Vertrag (config/admin.yaml, sources.yaml `municipalities`):
  admin/municipalities.pmtiles     Layer `municipalities` (ags, name), `municipality_labels`
  admin/municipalities/<AGS>.json  ags, name, bez, kreis, land, ewz, flaeche_km2, stand, bbox,
                                   unfaelle {Jahr: [Getötete, Schwerverletzte, Leichtverletzte,
                                   Fuß/Rad]}, quelle, geometry (GeoJSON, 4326)
"""

from __future__ import annotations

import hashlib
import json
import os
import zipfile
from pathlib import Path
from typing import Any

import geopandas as gpd
import pandas as pd
import pyarrow.parquet as pq
import pyogrio
import requests
import shapely

from unfallkarte import tiles
from unfallkarte.config import get_paths, load_yaml

_CFG = "admin.yaml"
LAYER = "municipalities"  # Frontend-Vertrag (js/selection/municipalities.js)
LABEL_LAYER = "municipality_labels"
_ACC_COLUMNS = ["XGCSWGS84", "YGCSWGS84", "UJAHR", "UKATEGORIE", "IstFuss", "IstRad"]


def _config() -> dict[str, Any]:
    return load_yaml(_CFG)


def _dataset() -> dict[str, Any]:
    return load_yaml("sources.yaml")["datasets"]["municipalities"]


def _raw() -> Path:
    return get_paths().raw / "admin"


# ---------------------------------------------------------------------------------------
# Laden


def _md5(path: Path) -> str:
    h = hashlib.md5()  # noqa: S324 — Prüfsumme des BKG, keine Sicherheitsfunktion
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _download(url: str, dest: Path) -> None:
    """Erst nach `.part`, am Ende umbenennen (wie osm.fetch); BKG-Prüfsumme (`<url>.md5`) prüfen."""
    part = dest.with_name(dest.name + ".part")
    print(f"  lade {url}")
    try:
        with requests.get(url, stream=True, timeout=600) as resp:
            resp.raise_for_status()
            with open(part, "wb") as fh:
                for chunk in resp.iter_content(chunk_size=1 << 20):
                    fh.write(chunk)
        md5 = requests.get(url + ".md5", timeout=60)
        if md5.ok:
            want = md5.text.split()[0].strip().lower()
            if _md5(part) != want:
                raise RuntimeError(f"{dest.name}: Prüfsumme passt nicht zur .md5 des BKG")
        os.replace(part, dest)
    finally:
        part.unlink(missing_ok=True)


def gpkg(key: str) -> Path:
    """Das entpackte GeoPackage einer Quelle (vg25 | vg250_ew) unter data/raw/admin/<key>/."""
    found = sorted((_raw() / key).rglob("*.gpkg"))
    if not found:
        raise FileNotFoundError(
            f"Kein GeoPackage in {_raw() / key} — erst `unfallkarte admin fetch`"
        )
    return found[0]


def fetch(*, force: bool = False) -> dict[str, Path]:
    """ZIPs nach data/raw/admin/ laden und das GeoPackage daneben entpacken."""
    _raw().mkdir(parents=True, exist_ok=True)
    out = {}
    for key, src in _config()["sources"].items():
        zpath = _raw() / src["url"].rsplit("/", 1)[-1]
        if force or not zpath.exists():
            _download(src["url"], zpath)
        else:
            print(f"  vorhanden: {zpath}")
        target = _raw() / key
        if force or not list(target.rglob("*.gpkg")):
            with zipfile.ZipFile(zpath) as z:
                members = [m for m in z.namelist() if m.endswith((".gpkg", ".txt", ".pdf"))]
                z.extractall(target, members=members)
        out[key] = gpkg(key)
        print(f"  {key}: {out[key]}")
    return out


# ---------------------------------------------------------------------------------------
# Gemeinden


def _level(
    path: Path, layer: str, gf: int, cols: list[str], *, geometry: bool = True
) -> pd.DataFrame:
    """Eine Ebene (Gemeinden, Kreise, Länder) mit genau einer Zeile je AGS.

    GF wählt die Geofaktor-Variante (VG25: 9, VG250-EW: 4). Kreise und Länder gibt es zusätzlich
    mit Grenzen über See (BSG 9) — dann nur BSG 1 (Deutschland).
    """
    g = pyogrio.read_dataframe(
        path, layer=layer, columns=[*cols, "GF", "BSG"], read_geometry=geometry
    )
    g = g[g["GF"] == gf]
    if not g["AGS"].is_unique:
        g = g[g["BSG"] == 1]
    if not g["AGS"].is_unique:
        raise ValueError(f"{layer}: AGS nicht eindeutig")
    return g.drop(columns=["GF", "BSG"])


def municipalities(vg25: Path, vg250ew: Path) -> gpd.GeoDataFrame:
    """Gemeinden aus VG25 (25832) mit Kreis, Land, Einwohnern und Katasterfläche."""
    cfg = _config()["sources"]
    l25, l250 = cfg["vg25"]["layers"], cfg["vg250_ew"]["layers"]
    gf25, gf250 = cfg["vg25"]["gf"], cfg["vg250_ew"]["gf"]
    gem = _level(vg25, l25["gem"], gf25, ["AGS", "GEN", "BEZ"])
    krs = _level(vg25, l25["krs"], gf25, ["AGS", "GEN", "BEZ"], geometry=False).set_index("AGS")
    lan = _level(vg25, l25["lan"], gf25, ["AGS", "GEN"], geometry=False).set_index("AGS")
    ew = _level(vg250ew, l250["gem"], gf250, ["AGS", "EWZ", "KFL"], geometry=False)
    gem = gem.merge(ew, on="AGS", how="left")
    gem["kreis"] = gem["AGS"].str[:5].map(krs["GEN"])
    gem["kreis_bez"] = gem["AGS"].str[:5].map(krs["BEZ"])
    gem["land"] = gem["AGS"].str[:2].map(lan["GEN"])
    gem = gem.to_crs(25832)
    print(
        f"  Gemeinden {len(gem):,}, ohne Einwohnerzahl {gem['EWZ'].isna().sum()} "
        "(gemeindefreie Gebiete, Kondominium)"
    )
    return gem.reset_index(drop=True)


def simplify(gem: gpd.GeoDataFrame, tol_m: float, precision: float) -> gpd.GeoDataFrame:
    """Als Abdeckung vereinfachen (25832), dann 4326 und runden. Fläche aus der 25832-Geometrie."""
    out = gem.copy()
    out["geometry"] = shapely.coverage_simplify(gem.geometry.values, tol_m, simplify_boundary=True)
    out["flaeche_geo"] = out.geometry.area / 1e6
    out["label_pt"] = (
        gpd.GeoSeries(shapely.point_on_surface(out.geometry.values), crs=25832).to_crs(4326).values
    )
    out = out.to_crs(4326)
    out["geometry"] = shapely.set_precision(out.geometry.values, precision)
    return out


def count_accidents(g4: gpd.GeoDataFrame, parquet: Path) -> pd.DataFrame:
    """Unfälle je AGS und Jahr: Spalten 1, 2, 3 (Schwere) und fr (Fuß/Rad).

    Reiner intersects-sjoin in 4326 (topologisch, CLAUDE.md). Liegt ein Punkt genau auf einer
    gemeinsamen Grenze, zählt er einmal (die erste Gemeinde).
    """
    acc = pq.read_table(parquet, columns=_ACC_COLUMNS).to_pandas()
    pts = gpd.GeoDataFrame(acc, geometry=gpd.points_from_xy(acc.XGCSWGS84, acc.YGCSWGS84), crs=4326)
    j = gpd.sjoin(pts, g4[["AGS", "geometry"]], how="inner", predicate="intersects")
    j = j[~j.index.duplicated(keep="first")]
    print(f"  Zuordnung: {len(j):,} von {len(pts):,} Unfällen in einer Gemeinde")
    j["fr"] = ((j["IstFuss"] == 1) | (j["IstRad"] == 1)).astype(int)
    kat = j.groupby(["AGS", "UJAHR", "UKATEGORIE"]).size().unstack(fill_value=0)
    kat = kat.reindex(columns=[1, 2, 3], fill_value=0)
    kat["fr"] = j.groupby(["AGS", "UJAHR"])["fr"].sum()
    return kat.astype(int)


def documents(g4: gpd.GeoDataFrame, counts: pd.DataFrame) -> dict[str, dict[str, Any]]:
    """Je Gemeinde das Dokument für admin/municipalities/<AGS>.json."""
    cfg = _config()
    by_ags = {ags: sub.droplevel(0) for ags, sub in counts.groupby(level=0)} if len(counts) else {}
    docs = {}
    for r in g4.itertuples():
        sub = by_ags.get(r.AGS)
        unfaelle = (
            {}
            if sub is None
            else {
                str(int(y)): [int(row[1]), int(row[2]), int(row[3]), int(row["fr"])]
                for y, row in sub.iterrows()
            }
        )
        kfl = None if pd.isna(r.KFL) else float(r.KFL)
        docs[r.AGS] = {
            "ags": r.AGS,
            "name": r.GEN,
            "bez": r.BEZ,
            "kreis": {"ags": r.AGS[:5], "name": r.kreis, "bez": r.kreis_bez},
            "land": {"ags": r.AGS[:2], "name": r.land},
            "ewz": None if pd.isna(r.EWZ) else int(r.EWZ),
            # Katasterfläche (amtlich), sonst die der Geometrie (Kondominium, gemeindefreie Gebiete)
            "flaeche_km2": round(kfl if kfl is not None else float(r.flaeche_geo), 2),
            "stand": cfg["stand"],
            "bbox": [round(v, 6) for v in r.geometry.bounds],
            "unfaelle": unfaelle,
            "quelle": cfg["quelle"],
            "geometry": shapely.geometry.mapping(r.geometry),
        }
    return docs


def write_documents(docs: dict[str, dict[str, Any]], out_dir: Path) -> dict[str, float]:
    """JSONs schreiben, nicht mehr vorhandene Gemeinden (Gebietsreform) löschen."""
    out_dir.mkdir(parents=True, exist_ok=True)
    sizes = []
    for ags, doc in docs.items():
        text = json.dumps(doc, ensure_ascii=False, separators=(",", ":"))
        (out_dir / f"{ags}.json").write_text(text, encoding="utf-8")
        sizes.append(len(text.encode()))
    stale = [p for p in out_dir.glob("*.json") if p.stem not in docs]
    for p in stale:
        p.unlink()
    s = pd.Series(sizes, dtype=float)
    stats = {
        "n": len(sizes),
        "mb": s.sum() / 1e6,
        "p50_kb": s.median() / 1e3,
        "max_kb": s.max() / 1e3,
        "stale": len(stale),
    }
    print(
        f"  JSON: {stats['n']:,} Dateien, {stats['mb']:.0f} MB, p50 {stats['p50_kb']:.1f} KB, "
        f"max {stats['max_kb']:.0f} KB, {stats['stale']} alte gelöscht"
    )
    return stats


def write_tiles(g4: gpd.GeoDataFrame, out: Path, *, dry_run: bool = False) -> Path:
    """Grenzen (zum Anklicken) + Namen (Punkt im Inneren) → ein PMTiles mit zwei Layern."""
    tmp = _raw() / "tiles"
    tmp.mkdir(parents=True, exist_ok=True)
    polys = gpd.GeoDataFrame(
        {"ags": g4["AGS"], "name": g4["GEN"]}, geometry=g4.geometry.values, crs=4326
    )
    labels = gpd.GeoDataFrame(
        {"ags": g4["AGS"], "name": g4["GEN"]}, geometry=g4["label_pt"].values, crs=4326
    )
    parts = []
    for gdf, layer in ((polys, LAYER), (labels, LABEL_LAYER)):
        fgb = tmp / f"{layer}.fgb"
        if not dry_run:
            gdf.to_file(fgb, driver="FlatGeobuf")
        parts.append((fgb, layer, layer))
    return tiles.build_multi_layer(parts, out, dry_run=dry_run)


def accidents_parquet() -> Path:
    """Die veröffentlichte Unfalldatei (Alias = neuester Stand) — dieselbe, die der Report liest."""
    from unfallkarte import publish

    cfg = publish.load_config()
    return get_paths().out("publish") / cfg["dataset"] / cfg["alias"]


def build(*, dry_run: bool = False, parquet: Path | None = None) -> dict[str, Path]:
    cfg = _config()
    paths = get_paths()
    out_tiles = paths.data / _dataset()["file"]
    out_json = paths.data / cfg["json_dir"]
    if dry_run:
        print(f"  [dry-run] Gemeinden aus {_raw()} → {out_json}/<AGS>.json")
        g4 = gpd.GeoDataFrame({"AGS": [], "GEN": [], "label_pt": []}, geometry=[], crs=4326)
        return {"tiles": write_tiles(g4, out_tiles, dry_run=True), "json": out_json}
    gem = municipalities(gpkg("vg25"), gpkg("vg250_ew"))
    g4 = simplify(gem, cfg["simplify_m"], cfg["precision"])
    counts = count_accidents(g4, parquet or accidents_parquet())
    write_documents(documents(g4, counts), out_json)
    return {"tiles": write_tiles(g4, out_tiles), "json": out_json}
