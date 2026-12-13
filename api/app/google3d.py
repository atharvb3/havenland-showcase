"""Spend guard for Google Photorealistic 3D Tiles (Phase 6, optional).

Google bills Map Tiles API 3D sessions past a monthly free allowance. The browser needs the key
to stream tiles, so instead of handing it out in the app config, the API gives it out per
session: each time the Google land view opens, one session is written to a local ledger
(data/google_3d_sessions.jsonl). Past GOOGLE_3D_MONTHLY_SESSIONS this calendar month (UTC) it
refuses, and the app falls back to the free USGS land. The ledger counts this install only;
Google Cloud Console is the source of truth for billing.
"""

import json
from datetime import UTC, datetime
from pathlib import Path

from pydantic import BaseModel


class Google3dStatus(BaseModel):
    enabled: bool
    used_this_month: int
    monthly_cap: int


class Google3dSession(BaseModel):
    key: str
    used_this_month: int
    monthly_cap: int


class SessionCapReached(Exception):
    pass


class SessionLedger:
    def __init__(self, data_dir: Path, cap: int):
        self.path = data_dir / "google_3d_sessions.jsonl"
        self.cap = cap

    def used_this_month(self, now: datetime | None = None) -> int:
        if not self.path.exists():
            return 0
        month = (now or datetime.now(UTC)).strftime("%Y-%m")
        count = 0
        for line in self.path.read_text(encoding="utf-8").splitlines():
            try:
                if json.loads(line)["at"].startswith(month):
                    count += 1
            except (ValueError, KeyError):
                continue
        return count

    def start(self, now: datetime | None = None) -> int:
        """Record one session; returns how many this month, including it."""
        now = now or datetime.now(UTC)
        used = self.used_this_month(now)
        if used >= self.cap:
            raise SessionCapReached(
                f"Google 3D Tiles: {used} of {self.cap} sessions used this month "
                "(GOOGLE_3D_MONTHLY_SESSIONS); showing the free USGS land instead"
            )
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.path.open("a", encoding="utf-8") as f:
            f.write(json.dumps({"at": now.isoformat(timespec="seconds")}) + "\n")
        return used + 1
