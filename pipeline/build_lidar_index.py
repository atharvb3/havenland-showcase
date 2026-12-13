"""Runs in: PowerShell or WSL2, with the API's venv:

    api\\.venv\\Scripts\\python pipeline\\build_lidar_index.py

Builds data/lidar_projects.json: every USGS 3DEP lidar project in the public Entwine Point Tiles
bucket (s3://usgs-lidar-public, AWS Open Data) with its tight bounds, point count and
coordinate system, read from each project's own ept.json. The API's roof measurement
(app/lidar.py) picks the newest project over a building from it. About 2,300 small requests
(a few minutes); re-run every few months as USGS adds projects.

Data: USGS 3D Elevation Program, a US government work in the public domain.
"""

import asyncio
import json
import re
import sys
from datetime import UTC, datetime
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
BUCKET = "https://usgs-lidar-public.s3.amazonaws.com"
USER_AGENT = "Havenland/0.0 (Site Lens v0 prototype; local, non-commercial)"
SOURCE = "USGS 3DEP lidar, Entwine Point Tiles (s3://usgs-lidar-public)"


async def list_projects(client: httpx.AsyncClient) -> list[str]:
    """Every top-level prefix (one per project), following the listing's pages."""
    names: list[str] = []
    token = None
    while True:
        params = {"list-type": "2", "delimiter": "/", "max-keys": "1000"}
        if token:
            params["continuation-token"] = token
        res = await client.get(f"{BUCKET}/", params=params)
        res.raise_for_status()
        names += [p.rstrip("/") for p in re.findall(r"<Prefix>([^<]+/)</Prefix>", res.text)]
        m = re.search(r"<NextContinuationToken>([^<]+)</NextContinuationToken>", res.text)
        if not m:
            return names
        token = m.group(1)


async def project(client: httpx.AsyncClient, sem: asyncio.Semaphore, name: str) -> dict | None:
    url = f"{BUCKET}/{name}/ept.json"
    async with sem:
        for attempt in range(3):
            try:
                res = await client.get(url)
                if res.status_code == 404:
                    return None  # not an EPT project
                res.raise_for_status()
                ept = res.json()
                break
            except (httpx.HTTPError, ValueError):
                if attempt == 2:
                    print(f"  skipped {name}", flush=True)
                    return None
                await asyncio.sleep(2 + 3 * attempt)
    srs = ept.get("srs") or {}
    return {
        "name": name,
        "url": url,
        "bounds": ept.get("boundsConforming") or ept.get("bounds"),
        "points": ept.get("points"),
        "srs": f"{srs.get('authority', '')}:{srs.get('horizontal', '')}",
    }


async def build() -> list[dict]:
    async with httpx.AsyncClient(headers={"User-Agent": USER_AGENT}, timeout=60) as client:
        names = await list_projects(client)
        print(f"{len(names)} prefixes; reading each ept.json…", flush=True)
        sem = asyncio.Semaphore(16)
        rows = await asyncio.gather(*(project(client, sem, n) for n in names))
    return [r for r in rows if r and r["bounds"] and r["srs"] == "EPSG:3857"]


def main() -> None:
    rows = asyncio.run(build())
    out = ROOT / "data" / "lidar_projects.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    doc = {
        "source": SOURCE,
        "built_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "projects": rows,
    }
    tmp = out.with_suffix(".part")
    tmp.write_text(json.dumps(doc), encoding="utf-8")
    tmp.replace(out)
    print(f"Done: {len(rows):,} projects -> {out}")


if __name__ == "__main__":
    sys.exit(main())
