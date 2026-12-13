"""Fetch the zoning ordinances Havenland answers questions from (PowerShell or WSL2).

    api\\.venv\\Scripts\\python pipeline\\fetch_ordinances.py

Saves each ordinance in app/zoning.py's DOCS to data/ordinances/<key>.pdf (gitignored). The API
builds each one's search index the first time someone asks about it (app/zoning_qa.py, Ollama's
nomic-embed-text: `ollama pull nomic-embed-text`).

Yavapai County's site refuses scripted downloads, and Havenland doesn't get around that: save
the PDF from DOCS["yavapai"]["url"] in a browser as data/ordinances/yavapai.pdf.
"""

import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "api"))

from app.adapters.base import USER_AGENT
from app.zoning import DOCS

BY_HAND = {"yavapai"}


def main() -> int:
    folder = ROOT / "data" / "ordinances"
    folder.mkdir(parents=True, exist_ok=True)
    missing = 0
    for key, doc in DOCS.items():
        out = folder / f"{key}.pdf"
        if out.exists():
            print(f"{key}: already there ({out.stat().st_size // 1024} KB)")
            continue
        if key in BY_HAND:
            print(f"{key}: save {doc['url']} in a browser as {out}")
            missing += 1
            continue
        req = urllib.request.Request(doc["url"], headers={"User-Agent": USER_AGENT})
        try:
            data = urllib.request.urlopen(req, timeout=120).read()
        except OSError as err:
            print(f"{key}: couldn't download ({err})")
            missing += 1
            continue
        if not data.startswith(b"%PDF"):
            print(f"{key}: the answer isn't a PDF; save {doc['url']} by hand as {out}")
            missing += 1
            continue
        out.write_bytes(data)
        print(f"{key}: saved {len(data) // 1024} KB")
    return 1 if missing else 0


if __name__ == "__main__":
    raise SystemExit(main())
