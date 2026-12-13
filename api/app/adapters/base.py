"""Shared helpers for data adapters.

Contract: each adapter module exposes `SOURCE`, `cache_params(settings) -> str`, and
`async fetch(client, lat, lon, settings) -> Sourced`.
- Return a Sourced with value=None and a `note` when the source answers "no data here"
  (cached like any other answer).
- Raise AdapterError when the source can't be reached or answers with an error
  (never cached; the Site Card shows the reason and the next request retries).
- Return Uncacheable(result) for a partial answer worth showing but not keeping.
- Optional module attribute TIMEOUT_S overrides the default per-adapter timeout.
"""

import re
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import httpx

from app.models import Sourced

USER_AGENT = "Havenland/0.0 (Site Lens v0 prototype; local, non-commercial)"


class AdapterError(Exception):
    pass


@dataclass
class Uncacheable:
    """A partial result: shown to the user, but retried next time instead of cached."""

    result: Sourced


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def sourced(
    value: Any, source: str, *, unit: str | None = None, note: str | None = None
) -> Sourced:
    return Sourced(value=value, unit=unit, source=source, retrieved_at=now_iso(), note=note)


def _brief(text: str) -> str:
    """An upstream body for a message: an HTML error page is reduced to its title (or nothing),
    never pasted in."""
    t = text.strip()
    if t[:200].lower().lstrip().startswith(("<!doctype", "<html", "<?xml", "<head", "<body")) or (
        "<html" in t[:500].lower()
    ):
        m = re.search(r"<title[^>]*>(.*?)</title>", t, re.I | re.S)
        return " ".join(m.group(1).split())[:120] if m else "an HTML error page"
    return " ".join(t[:200].split())


def check(res: httpx.Response, name: str) -> httpx.Response:
    if res.status_code == 429:
        raise AdapterError(f"{name} rate limit reached; try again later")
    if res.status_code >= 400:
        raise AdapterError(f"{name} answered HTTP {res.status_code}: {_brief(res.text)}")
    return res


def json_of(res: httpx.Response, name: str) -> Any:
    try:
        return res.json()
    except ValueError as err:
        raise AdapterError(f"{name} sent a response that isn't JSON: {_brief(res.text)!r}") from err
