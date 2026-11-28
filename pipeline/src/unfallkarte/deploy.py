"""Deploy: PMTiles + manifest.json via `b2 sync` ins Backblaze-B2-Bucket.

`b2 sync` spiegelt den lokalen data/-Baum 1:1 (Subfolder == Bucket-Pfade) und lädt
nur Geändertes (Name + mtime). Secrets kommen aus .env. Bei dry_run/fehlendem b2
werden die Kommandos nur gezeigt; Keys werden in der Ausgabe nie im Klartext geloggt.
"""

from __future__ import annotations

import subprocess
from shutil import which

from unfallkarte.config import get_paths, get_settings

# Nur diese Dateien hochladen; Zwischenstände (PBF/CSV/fgb/gpkg) bleiben lokal. Dazu die
# Gemeinde-JSONs der Analyse (admin.py: admin/municipalities/<AGS>.json).
_INCLUDE = [r".*\.pmtiles$", r".*manifest\.json$", r"admin/municipalities/\d{8}\.json$"]
# raw/ bleibt ganz lokal, auch seine PMTiles (z. B. die MVT-Eingabe der MLT-Umwandlung).
# Ein ausgeschlossener Ordner schlägt in b2 jedes --include-regex.
_EXCLUDE_DIR = r"raw$"


def _sync_cmd(bucket: str, *, dry_run: bool) -> list[str]:
    data = get_paths().data
    cmd = ["b2", "sync", "--no-progress", "--exclude-dir-regex", _EXCLUDE_DIR,
           "--exclude-regex", ".*"]
    for inc in _INCLUDE:
        cmd += ["--include-regex", inc]
    if dry_run:
        cmd.append("--dry-run")
    cmd += [str(data), f"b2://{bucket}"]
    return cmd


def sync(*, dry_run: bool = False, bucket: str | None = None) -> None:
    settings = get_settings()
    bucket = bucket or settings.b2_bucket_name
    sync_cmd = _sync_cmd(bucket, dry_run=dry_run)

    if dry_run or which("b2") is None:
        reason = "dry-run" if dry_run else "'b2' nicht installiert"
        print(f"  [{reason}] b2 account authorize <KEY_ID> ***")
        print(f"  [{reason}] {' '.join(sync_cmd)}")
        return

    missing = [
        k
        for k, v in {
            "B2_APPLICATION_KEY_ID": settings.b2_application_key_id,
            "B2_APPLICATION_KEY": settings.b2_application_key,
        }.items()
        if not v
    ]
    if missing:
        raise RuntimeError(f"Fehlende .env-Werte: {missing}")

    # Authorize (Credentials werden danach von b2 gecached). Keys NICHT loggen:
    # `b2 account authorize` gibt das Account-JSON inkl. applicationKey auf stdout aus —
    # daher stdout/stderr abfangen und bei Fehler eine generische (argv-freie) Meldung
    # werfen, sonst leakt der Key über die Logs/den Traceback.
    print("  $ b2 account authorize <KEY_ID> ***")
    auth = subprocess.run(
        ["b2", "account", "authorize", settings.b2_application_key_id, settings.b2_application_key],
        capture_output=True,
        text=True,
    )
    if auth.returncode != 0:
        raise RuntimeError("b2 account authorize fehlgeschlagen — B2-Credentials in .env prüfen.")
    print(f"  $ {' '.join(sync_cmd)}")
    subprocess.run(sync_cmd, check=True)
