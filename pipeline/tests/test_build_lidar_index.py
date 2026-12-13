"""The lidar project index against a mocked bucket listing and ept.json answers.

Run: api\.venv\Scripts\python -m pytest pipeline\tests
"""

import asyncio
import sys
from pathlib import Path

import respx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build_lidar_index as b  # noqa: E402

PAGE1 = """<ListBucketResult><CommonPrefixes><Prefix>AZ_Verde_2019/</Prefix></CommonPrefixes>
<CommonPrefixes><Prefix>README_stuff/</Prefix></CommonPrefixes>
<NextContinuationToken>abc</NextContinuationToken></ListBucketResult>"""
PAGE2 = """<ListBucketResult><CommonPrefixes><Prefix>MT_Gallatin_2020/</Prefix></CommonPrefixes>
</ListBucketResult>"""


@respx.mock
def test_lists_every_page_and_keeps_web_mercator_projects():
    respx.get(f"{b.BUCKET}/", params={"continuation-token": "abc"}).respond(text=PAGE2)
    respx.get(f"{b.BUCKET}/").respond(text=PAGE1)
    ept = {"bounds": [0, 0, 0, 10, 10, 10], "boundsConforming": [1, 1, 1, 9, 9, 9], "points": 5,
           "srs": {"authority": "EPSG", "horizontal": "3857"}}  # fmt: skip
    respx.get(f"{b.BUCKET}/AZ_Verde_2019/ept.json").respond(json=ept)
    respx.get(f"{b.BUCKET}/MT_Gallatin_2020/ept.json").respond(
        json={**ept, "srs": {"authority": "EPSG", "horizontal": "26912"}}
    )
    respx.get(f"{b.BUCKET}/README_stuff/ept.json").respond(404)
    rows = asyncio.run(b.build())
    # The one not in Web Mercator and the folder with no ept.json are left out.
    assert [(r["name"], r["bounds"]) for r in rows] == [("AZ_Verde_2019", [1, 1, 1, 9, 9, 9])]
