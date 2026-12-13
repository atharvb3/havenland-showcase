"""Sites and layouts, persisted in SQLite (data/havenland.sqlite)."""

import json
import sqlite3
import threading
import uuid
from datetime import UTC, datetime
from functools import wraps
from pathlib import Path

from app.models import (
    Layout,
    LayoutIn,
    LayoutVersion,
    LayoutVersionIn,
    Sandbox,
    SandboxCreate,
    SandboxUpdate,
    Site,
    SiteCreate,
    SiteUpdate,
)


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def locked(method):
    @wraps(method)
    def wrapper(self, *args, **kwargs):
        with self.lock:
            return method(self, *args, **kwargs)

    return wrapper


class Store:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        # One connection shared by FastAPI's worker threads; the lock keeps calls from interleaving.
        self.lock = threading.RLock()
        self.conn = sqlite3.connect(path, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS sites (
              id TEXT PRIMARY KEY, name TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL,
              splat_url TEXT, created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS layouts (
              site_id TEXT PRIMARY KEY REFERENCES sites(id) ON DELETE CASCADE,
              payload TEXT NOT NULL, updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sandboxes (
              id TEXT PRIMARY KEY, name TEXT NOT NULL, plot TEXT NOT NULL, created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS land_layouts (
              site_id TEXT PRIMARY KEY REFERENCES sites(id) ON DELETE CASCADE,
              payload TEXT NOT NULL, updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sandbox_layouts (
              sandbox_id TEXT PRIMARY KEY REFERENCES sandboxes(id) ON DELETE CASCADE,
              payload TEXT NOT NULL, updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS layout_versions (
              id TEXT PRIMARY KEY, kind TEXT NOT NULL, owner_id TEXT NOT NULL,
              name TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS layout_versions_owner ON layout_versions (kind, owner_id);
            """
        )
        # Added after v0: the parcel boundary, as JSON [[lon, lat], ...].
        columns = {r["name"] for r in self.conn.execute("PRAGMA table_info(sites)")}
        if "boundary" not in columns:
            self.conn.execute("ALTER TABLE sites ADD COLUMN boundary TEXT")
        # And where it came from, when it's a county's parcel (JSON ParcelSource).
        if "parcel_source" not in columns:
            self.conn.execute("ALTER TABLE sites ADD COLUMN parcel_source TEXT")
        # And what its land listing says (JSON Listing).
        if "listing" not in columns:
            self.conn.execute("ALTER TABLE sites ADD COLUMN listing TEXT")
        self.conn.execute("PRAGMA foreign_keys = ON")
        self.conn.commit()

    # Sites

    @locked
    def create_site(self, data: SiteCreate) -> Site:
        site = Site(id=uuid.uuid4().hex[:12], created_at=now_iso(), **data.model_dump())
        self.conn.execute(
            "INSERT INTO sites (id, name, lat, lon, splat_url, created_at)"
            " VALUES (:id, :name, :lat, :lon, :splat_url, :created_at)",
            site.model_dump(include={"id", "name", "lat", "lon", "splat_url", "created_at"}),
        )
        self.conn.commit()
        return site

    @staticmethod
    def _site(row: sqlite3.Row) -> Site:
        data = dict(row)
        data["boundary"] = json.loads(data["boundary"]) if data.get("boundary") else None
        for key in ("parcel_source", "listing"):
            raw = data.get(key)
            data[key] = json.loads(raw) if raw else None
        return Site(**data)

    @locked
    def list_sites(self) -> list[Site]:
        rows = self.conn.execute("SELECT * FROM sites ORDER BY created_at DESC").fetchall()
        return [self._site(r) for r in rows]

    @locked
    def get_site(self, site_id: str) -> Site | None:
        row = self.conn.execute("SELECT * FROM sites WHERE id = ?", (site_id,)).fetchone()
        return self._site(row) if row else None

    @locked
    def update_site(self, site_id: str, patch: SiteUpdate) -> Site | None:
        site = self.get_site(site_id)
        if not site:
            return None
        changes = patch.model_dump(exclude_unset=True)
        # A new boundary without a parcel source (drawn, imported, cleared) isn't the county's.
        if "boundary" in changes and "parcel_source" not in changes:
            changes["parcel_source"] = None
        if changes.get("listing") is not None:
            changes["listing"] = {**changes["listing"], "entered_at": now_iso()}
        base = site.model_dump(exclude={"parcel", "listing_check"})
        updated = Site.model_validate({**base, **changes})
        ps, listing = updated.parcel_source, updated.listing
        self.conn.execute(
            "UPDATE sites SET name = ?, splat_url = ?, boundary = ?, parcel_source = ?,"
            " listing = ? WHERE id = ?",
            (
                updated.name,
                updated.splat_url,
                json.dumps(updated.boundary) if updated.boundary else None,
                ps.model_dump_json() if ps else None,
                listing.model_dump_json() if listing else None,
                site_id,
            ),
        )
        self.conn.commit()
        return updated

    @locked
    def delete_site(self, site_id: str) -> bool:
        self.conn.execute(
            "DELETE FROM layout_versions WHERE kind IN ('site', 'land') AND owner_id = ?",
            (site_id,),
        )
        cur = self.conn.execute("DELETE FROM sites WHERE id = ?", (site_id,))
        self.conn.commit()
        return cur.rowcount > 0

    # Sandboxes: builds on a sample plot, with no location and no data calls

    @locked
    def create_sandbox(self, data: SandboxCreate) -> Sandbox:
        box = Sandbox(id=uuid.uuid4().hex[:12], created_at=now_iso(), **data.model_dump())
        self.conn.execute(
            "INSERT INTO sandboxes (id, name, plot, created_at)"
            " VALUES (:id, :name, :plot, :created_at)",
            box.model_dump(),
        )
        self.conn.commit()
        return box

    @locked
    def list_sandboxes(self) -> list[Sandbox]:
        rows = self.conn.execute("SELECT * FROM sandboxes ORDER BY created_at DESC").fetchall()
        return [Sandbox(**dict(r)) for r in rows]

    @locked
    def get_sandbox(self, sandbox_id: str) -> Sandbox | None:
        row = self.conn.execute("SELECT * FROM sandboxes WHERE id = ?", (sandbox_id,)).fetchone()
        return Sandbox(**dict(row)) if row else None

    @locked
    def update_sandbox(self, sandbox_id: str, patch: SandboxUpdate) -> Sandbox | None:
        box = self.get_sandbox(sandbox_id)
        if not box:
            return None
        updated = box.model_copy(update=patch.model_dump(exclude_unset=True))
        self.conn.execute(
            "UPDATE sandboxes SET name = ?, plot = ? WHERE id = ?",
            (updated.name, updated.plot, sandbox_id),
        )
        self.conn.commit()
        return updated

    @locked
    def delete_sandbox(self, sandbox_id: str) -> bool:
        self.conn.execute(
            "DELETE FROM layout_versions WHERE kind = 'sandbox' AND owner_id = ?", (sandbox_id,)
        )
        cur = self.conn.execute("DELETE FROM sandboxes WHERE id = ?", (sandbox_id,))
        self.conn.commit()
        return cur.rowcount > 0

    # Layouts: one per site or per sandbox, same schema for both

    # "site" = on the site's scan (splat units); "land" = on the real land (metres, east/up/south
    # of the site point); "sandbox" = a sandbox build.
    _LAYOUT_TABLES = {
        "site": ("layouts", "site_id"),
        "land": ("land_layouts", "site_id"),
        "sandbox": ("sandbox_layouts", "sandbox_id"),
    }

    @locked
    def get_layout(self, owner_id: str, kind: str = "site") -> Layout | None:
        table, col = self._LAYOUT_TABLES[kind]
        row = self.conn.execute(
            f"SELECT payload, updated_at FROM {table} WHERE {col} = ?", (owner_id,)
        ).fetchone()
        if not row:
            return None
        payload = json.loads(row["payload"])
        return Layout(**{col: owner_id}, updated_at=row["updated_at"], **payload)

    @locked
    def save_layout(self, owner_id: str, layout: LayoutIn, kind: str = "site") -> Layout:
        table, col = self._LAYOUT_TABLES[kind]
        saved = Layout(**{col: owner_id}, updated_at=now_iso(), **layout.model_dump())
        self.conn.execute(
            f"INSERT OR REPLACE INTO {table} ({col}, payload, updated_at) VALUES (?, ?, ?)",
            (owner_id, layout.model_dump_json(), saved.updated_at),
        )
        self.conn.commit()
        return saved

    # Layout versions: named copies of a layout, newest first, up to MAX_VERSIONS per layout

    MAX_VERSIONS = 20

    @locked
    def list_versions(self, owner_id: str, kind: str) -> list[LayoutVersion]:
        rows = self.conn.execute(
            "SELECT id, name, payload, created_at FROM layout_versions"
            " WHERE kind = ? AND owner_id = ? ORDER BY created_at DESC, rowid DESC",
            (kind, owner_id),
        ).fetchall()
        return [
            LayoutVersion(
                id=r["id"],
                name=r["name"],
                created_at=r["created_at"],
                layout=LayoutIn(**json.loads(r["payload"])),
            )
            for r in rows
        ]

    @locked
    def save_version(self, owner_id: str, kind: str, body: LayoutVersionIn) -> LayoutVersion | None:
        """None when the layout already has MAX_VERSIONS versions."""
        (count,) = self.conn.execute(
            "SELECT COUNT(*) FROM layout_versions WHERE kind = ? AND owner_id = ?",
            (kind, owner_id),
        ).fetchone()
        if count >= self.MAX_VERSIONS:
            return None
        version = LayoutVersion(id=uuid.uuid4().hex[:12], created_at=now_iso(), **body.model_dump())
        self.conn.execute(
            "INSERT INTO layout_versions (id, kind, owner_id, name, payload, created_at)"
            " VALUES (?, ?, ?, ?, ?, ?)",
            (
                version.id,
                kind,
                owner_id,
                version.name,
                body.layout.model_dump_json(),
                version.created_at,
            ),
        )
        self.conn.commit()
        return version

    @locked
    def delete_version(self, owner_id: str, kind: str, version_id: str) -> bool:
        cur = self.conn.execute(
            "DELETE FROM layout_versions WHERE id = ? AND kind = ? AND owner_id = ?",
            (version_id, kind, owner_id),
        )
        self.conn.commit()
        return cur.rowcount > 0

    @locked
    def close(self) -> None:
        self.conn.close()
