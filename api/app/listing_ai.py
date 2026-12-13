"""A first draft of a listing's description, written by the local model from the land report's
sourced facts, for the lister to edit before posting.

The same rules as the site brief (app/brief.py): only the facts given, every number checked
against them (one retry, then removed), unknowns left unknown. On top: the Fair Housing Act's
advertising rule (app/market.py FAIR_HOUSING), so the draft describes the place, never who
should buy it; a sentence that slips is taken out. The lister's own price and acres, when
given, are facts too, marked as theirs.
"""

import re
from datetime import UTC, datetime

import httpx
from pydantic import BaseModel, Field

from app.brief import _chat, allowed_values, numbers_in, pick_model, redact, unverified
from app.config import Settings
from app.market import FAIR_HOUSING

SYSTEM = """You write the description for a land or home listing, from facts about the place.

Rules you must follow:
- Use ONLY the facts provided. Quote numbers exactly as they appear, with units; never add a
  number, a conversion or an estimate.
- Describe the place, never the buyer: no words about who should or shouldn't buy (families,
  age, religion, race, disability and the like are against the Fair Housing Act).
- Be honest: mention what a buyer must check (unknown water, septic, flood, zoning) in one
  plain sentence. Don't call anything "safe", "low risk" or "perfect".
- No headings, no bullet lists: 2 or 3 short paragraphs, 120 to 200 words, plain and warm.
- Don't repeat the site's name as a title."""

KINDS = {
    "land": "bare land",
    "home": "a home on its land",
    "land_with_plans": "land that comes with a Havenland layout and plans",
}


class DraftIn(BaseModel):
    site_id: str = Field(max_length=64, pattern=r"^[\w-]+$")
    kind: str = Field(default="land", pattern="^(land|home|land_with_plans)$")
    price_usd: int | None = Field(default=None, ge=0, le=1_000_000_000)
    acres: float | None = Field(default=None, gt=0, le=1_000_000)


class Draft(BaseModel):
    text: str
    model: str
    attempts: int
    removed_numbers: list[str]
    removed_sentences: list[str]
    facts: list[str]
    generated_at: str


def listing_facts(facts: list[str], body: DraftIn) -> list[str]:
    """The site's facts, without its name (a listing has its own title), plus the lister's."""
    out = [f for f in facts if not f.startswith("Site name: ")]
    out.append(f"What's for sale: {KINDS[body.kind]}")
    if body.price_usd is not None:
        out.append(f"Asking price, the lister's own: ${body.price_usd:,}")
    if body.acres is not None:
        out.append(f"Acres, the lister's own figure: {body.acres:g}")
    return out


def fair_housing(text: str) -> tuple[str, list[str]]:
    """The text without any sentence that states who may or may not buy."""
    sentences = re.split(r"(?<=[.!?])\s+", text)
    gone = [s for s in sentences if FAIR_HOUSING.search(s)]
    kept = " ".join(s for s in sentences if not FAIR_HOUSING.search(s))
    return (kept if gone else text), gone


async def draft_listing(
    client: httpx.AsyncClient, settings: Settings, facts: list[str], body: DraftIn
) -> Draft:
    model = await pick_model(client, settings)
    facts = listing_facts(facts, body)
    allowed = allowed_values(facts)
    block = "\n".join(f"- {f}" for f in facts)
    messages = [
        {"role": "system", "content": SYSTEM},
        {"role": "user", "content": f"Facts about the place:\n{block}\n\nWrite the description."},
    ]
    text = await _chat(client, settings, model, messages)
    attempts = 1
    bad = unverified(text, allowed)
    if bad:
        attempts = 2
        messages += [
            {"role": "assistant", "content": text},
            {"role": "user", "content": "These numbers are not in the facts: "
             + ", ".join(sorted(set(bad))) + ". Rewrite it using only numbers in the facts."},
        ]  # fmt: skip
        text = await _chat(client, settings, model, messages)
        bad = unverified(text, allowed)
    if bad:
        text = redact(text, bad)
    text, gone = fair_housing(text.strip())
    return Draft(
        text=text,
        model=model,
        attempts=attempts,
        removed_numbers=sorted(set(bad)),
        removed_sentences=gone,
        facts=facts,
        generated_at=datetime.now(UTC).isoformat(timespec="seconds"),
    )


__all__ = ["Draft", "DraftIn", "draft_listing", "numbers_in"]
