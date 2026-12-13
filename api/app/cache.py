"""SQLite response cache for public data APIs, keyed by source + lat + lon + params, with a TTL."""

import json
import sqlite3
import threading
import time
from functools import wraps
from pathlib import Path


def cache_key(source: str, lat: float, lon: float, params: str = "") -> str:
    # 5 decimal places ≈ 1 m, so the same map click always hits the same entry.
    return f"{source}|{lat:.5f}|{lon:.5f}|{params}"


def locked(method):
    @wraps(method)
    def wrapper(self, *args, **kwargs):
        with self.lock:
            return method(self, *args, **kwargs)

    return wrapper


class ResponseCache:
    def __init__(self, path: Path, ttl_days: int = 30):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.ttl_s = ttl_days * 86400
        # One connection shared by FastAPI's worker threads; the lock keeps calls from interleaving.
        self.lock = threading.RLock()
        self.conn = sqlite3.connect(path, check_same_thread=False)
        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS api_cache ("
            " key TEXT PRIMARY KEY, payload TEXT NOT NULL, stored_at REAL NOT NULL)"
        )
        self.conn.commit()

    @locked
    def get(self, key: str) -> dict | None:
        row = self.conn.execute(
            "SELECT payload, stored_at FROM api_cache WHERE key = ?", (key,)
        ).fetchone()
        if not row:
            return None
        payload, stored_at = row
        if time.time() - stored_at > self.ttl_s:
            self.conn.execute("DELETE FROM api_cache WHERE key = ?", (key,))
            self.conn.commit()
            return None
        return json.loads(payload)

    @locked
    def set(self, key: str, payload: dict) -> None:
        self.conn.execute(
            "INSERT OR REPLACE INTO api_cache (key, payload, stored_at) VALUES (?, ?, ?)",
            (key, json.dumps(payload), time.time()),
        )
        self.conn.commit()

    @locked
    def close(self) -> None:
        self.conn.close()
