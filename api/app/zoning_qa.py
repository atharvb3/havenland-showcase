"""Questions about the zoning rules, in plain English, answered from the ordinance's own text.

The ordinances Havenland has entered rules from (app/zoning.py DOCS) are kept as PDFs in
data/ordinances/<key>.pdf. Each is split into passages by page, embedded with a local model
(Ollama, nomic-embed-text, Apache-2.0), and kept in data/ordinances/<key>.index.json. A question
is answered like this:

1. Which ordinance applies, from the zoning lookup at the point (county, city, district).
2. The passages closest to the question (and to the district's code) are found.
3. The local chat model answers ONLY from those passages, quoting them with their page.
4. Every quote is checked against the page's text, word for word (spacing and case aside):
   a quote that isn't there is dropped. Every number in the answer must appear on a cited page,
   or the model is asked once more, then the number is removed. An answer left with no
   verified quote isn't shown as an answer: the pages to read are listed instead.

It's a reading aid, not legal advice: the answer links each quote to its page, and says to
confirm with the planning department.
"""

import asyncio
import hashlib
import json
import math
import re
from datetime import UTC, datetime
from pathlib import Path

import httpx
from pydantic import BaseModel, Field

from app.brief import NUM_CTX, gpu_option, numbers_in, pick_model, redact
from app.config import Settings
from app.zoning import DOCS, Zoning, zoning_at

EMBED_MODEL = "nomic-embed-text"
CHUNK = 1200  # characters per passage
OVERLAP = 200
TOP = 8
TIMEOUT_S = 300.0
_locks: dict[str, asyncio.Lock] = {}

SYSTEM = """You answer questions about a zoning ordinance for someone buying rural land. You
are given numbered excerpts from the ordinance, each with its page.

Rules:
- Answer ONLY from the excerpts. If they don't answer the question, say so (answered: false).
- Quote the sentences you rely on EXACTLY as written (copy them, don't paraphrase) with the
  page of each quote. Short quotes (one or two sentences) are best.
- Every number in your answer must appear in a quote.
- Plain English, 2 to 5 sentences. Mention the district when the rule depends on it.
- Don't give legal advice; the reader will confirm with the county.

Reply as JSON, for example:
{"answered": true,
 "answer": "In this district farm animals need a lot of at least the size the ordinance sets...",
 "quotes": [{"page": 35, "text": "the exact sentence copied from the excerpt"}]}
When the excerpts don't answer it: {"answered": false, "answer": "", "quotes": []}.
An answer with no quotes is not accepted."""


class Quote(BaseModel):
    page: int
    text: str
    url: str | None = None


class Answer(BaseModel):
    # answered: a verified answer; not_in_text: the passages don't answer it; unverified: the
    # model's answer couldn't be checked against the text (not shown); no_ordinance: Havenland
    # has no ordinance text for this place; unknown: the zoning lookup or the model failed.
    status: str
    question: str
    answer: str | None = None
    quotes: list[Quote] = []
    pages: list[int] = []  # the pages searched, nearest first: read these
    doc: str | None = None
    edition: str | None = None
    url: str | None = None
    district: str | None = None
    jurisdiction: str | None = None
    model: str | None = None
    removed_numbers: list[str] = []
    note: str | None = None
    answered_at: str


class Question(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    question: str = Field(min_length=3, max_length=500)


class RawQuote(BaseModel):
    page: int
    text: str


class Reply(BaseModel):
    answered: bool
    answer: str
    quotes: list[RawQuote]


def docs_for(z: Zoning) -> list[str]:
    """The ordinances that govern a point, by the zoning lookup's jurisdiction and county."""
    j = (z.jurisdiction or "").lower()
    c = (z.county or "").lower()
    if "mountain home" in j:
        return ["mountain_home"]
    if "bridger canyon" in j:
        return ["bridger"]
    if c.startswith("yavapai"):
        return ["yavapai"]
    if c.startswith("baxter"):
        return ["baxter"]
    return []


def _norm(text: str) -> str:
    """For comparing a quote with the page: one space, lower case, hyphenated line breaks
    joined, curly quotes straight."""
    text = text.replace("’", "'").replace("‘", "'").replace("“", '"')
    text = text.replace("”", '"').replace("–", "-").replace("—", "-")
    text = re.sub(r"-\s*\n\s*", "", text)
    return re.sub(r"\s+", " ", text).strip().lower()


def pages_of(pdf: Path) -> list[str]:
    from pypdf import PdfReader

    cache = pdf.with_suffix(".pages.json")
    if cache.exists() and cache.stat().st_mtime >= pdf.stat().st_mtime:
        return json.loads(cache.read_text(encoding="utf-8"))
    pages = [(p.extract_text() or "") for p in PdfReader(pdf).pages]
    cache.write_text(json.dumps(pages), encoding="utf-8")
    return pages


def chunks_of(pages: list[str]) -> list[tuple[int, str]]:
    """(page number from 1, passage) pieces of about CHUNK characters, overlapping."""
    out = []
    for i, text in enumerate(pages, start=1):
        text = re.sub(r"\s+", " ", text).strip()
        if len(text) < 40:
            continue
        start = 0
        while start < len(text):
            out.append((i, text[start : start + CHUNK]))
            if start + CHUNK >= len(text):
                break
            start += CHUNK - OVERLAP
    return out


async def _embed(client: httpx.AsyncClient, settings: Settings, texts: list[str]) -> list:
    res = await client.post(
        f"{settings.ollama_url}/api/embed",
        json={"model": EMBED_MODEL, "input": texts, "options": gpu_option(settings)},
        timeout=TIMEOUT_S,
    )
    res.raise_for_status()
    return res.json()["embeddings"]


async def index_of(client: httpx.AsyncClient, settings: Settings, key: str) -> dict:
    """The ordinance's passages and their embeddings, built once and kept."""
    folder = settings.data_dir / "ordinances"
    pdf = folder / f"{key}.pdf"
    if not pdf.exists():
        raise FileNotFoundError(key)
    path = folder / f"{key}.index.json"
    digest = hashlib.sha1(pdf.read_bytes()).hexdigest()[:16]
    lock = _locks.setdefault(key, asyncio.Lock())
    async with lock:
        if path.exists():
            idx = json.loads(path.read_text(encoding="utf-8"))
            if idx.get("pdf") == digest and idx.get("model") == EMBED_MODEL:
                return idx
        pages = await asyncio.to_thread(pages_of, pdf)
        chunks = chunks_of(pages)
        vecs: list = []
        for i in range(0, len(chunks), 64):
            batch = [f"search_document: {t}" for _, t in chunks[i : i + 64]]
            vecs += await _embed(client, settings, batch)
        idx = {
            "pdf": digest,
            "model": EMBED_MODEL,
            "chunks": [{"page": p, "text": t} for p, t in chunks],
            "vectors": vecs,
        }
        path.write_text(json.dumps(idx), encoding="utf-8")
        return idx


def _cos(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=False))
    na = math.sqrt(sum(x * x for x in a)) or 1
    nb = math.sqrt(sum(y * y for y in b)) or 1
    return dot / (na * nb)


# A buyer's words and the ordinance's: a question naming one finds passages using the other.
SYNONYMS = {
    "guest house": ["accessory dwelling", "guest house", "guest quarters", "adu"],
    "second home": ["accessory dwelling", "second dwelling", "dwelling unit"],
    "second dwelling": ["accessory dwelling", "dwelling unit"],
    "adu": ["accessory dwelling"],
    "rv": ["recreational vehicle", "travel trailer", "temporary dwelling"],
    "camper": ["recreational vehicle", "travel trailer", "temporary"],
    "trailer": ["manufactured home", "mobile home", "travel trailer"],
    "mobile home": ["manufactured home", "mobile home"],
    "horse": ["horse", "equine", "livestock", "large animal"],
    "chicken": ["chicken", "poultry", "fowl"],
    "goat": ["goat", "livestock"],
    "shed": ["accessory building", "accessory structure"],
    "barn": ["accessory building", "agricultural building"],
    "fence": ["fence", "wall"],
    "business": ["home occupation"],
    "airbnb": ["short-term rental", "vacation rental", "overnight accommodation"],
    "short term rental": ["short-term rental", "vacation rental", "overnight accommodation"],
    "setback": ["setback", "yard"],
    "height": ["height"],
    "solar": ["solar"],
}
STOP = set(
    "a an the can i my me we our of on in to for and or is are be do does how many much "
    "what which with build put have keep there this that it at by from".split()
)


def keywords(question: str) -> list[str]:
    """The question's own words (not the small ones) and the ordinance's words for them."""
    q = question.lower()
    words = [w for w in re.findall(r"[a-z][a-z-]{2,}", q) if w not in STOP]
    extra = [t for k, v in SYNONYMS.items() if re.search(rf"\b{re.escape(k)}s?\b", q) for t in v]
    return list(dict.fromkeys(words + extra))


def nearest(
    idx: dict, qvec: list[float], terms: list[str], top: int = TOP, words: list[str] = ()
) -> list[dict]:
    """The passages closest to the question by meaning, lifted by the question's words (and
    the ordinance's names for them) and by the district's code."""
    scored = []
    for c, v in zip(idx["chunks"], idx["vectors"], strict=True):
        s = _cos(qvec, v)
        low = c["text"].lower()
        s += 0.05 * sum(1 for t in terms if t and t.lower() in low)
        s += 0.03 * sum(1 for w in words if w in low)
        scored.append((s, c))
    scored.sort(key=lambda x: -x[0])
    return [c for _, c in scored[:top]]


def verify(reply: Reply, pages: list[str], url: str | None) -> tuple[list[Quote], list[str]]:
    """(quotes found on their page, numbers in the answer not on any cited page)."""
    good: list[Quote] = []
    for q in reply.quotes[:8]:
        page = q.page
        text = q.text.strip().strip('"').strip()
        if not text or not 1 <= page <= len(pages):
            continue
        # The quote, or the same words within a page either side (passages cross pages).
        near = " ".join(pages[max(0, page - 2) : page + 1])
        if len(_norm(text)) >= 12 and _norm(text) in _norm(near):
            good.append(Quote(page=page, text=text, url=f"{url}#page={page}" if url else None))
    cited = " ".join(_norm(pages[q.page - 1]) + " " + _norm(q.text) for q in good)
    bare = cited.replace(",", "")
    bad = [n for n in numbers_in(reply.answer) if n.replace(",", "") not in bare]
    return good, bad


async def _chat(client: httpx.AsyncClient, settings: Settings, model: str, messages: list):
    res = await client.post(
        f"{settings.ollama_url}/api/chat",
        json={
            "model": model,
            "messages": messages,
            "stream": False,
            "think": False,
            "format": Reply.model_json_schema(),
            "options": {"temperature": 0, "num_ctx": NUM_CTX, **gpu_option(settings)},
        },
        timeout=settings.ollama_timeout_s,
    )
    res.raise_for_status()
    return res.json()["message"]["content"]


async def ask(
    client: httpx.AsyncClient, settings: Settings, lat: float, lon: float, question: str
) -> Answer:
    now = datetime.now(UTC).isoformat(timespec="seconds")
    base = {"question": question, "answered_at": now}
    try:
        z = await zoning_at(client, lat, lon)
    except Exception as err:  # noqa: BLE001 - any lookup failure is "unknown", said why
        return Answer(status="unknown", note=f"The zoning lookup failed ({err}).", **base)
    keys = [k for k in docs_for(z) if (settings.data_dir / "ordinances" / f"{k}.pdf").exists()]
    where = {"district": z.district, "jurisdiction": z.jurisdiction or z.county}
    if not keys:
        return Answer(
            status="no_ordinance",
            note="Havenland doesn't have this place's zoning ordinance text yet; ask the "
            "county or city planning department.",
            **where,
            **base,
        )
    key = keys[0]
    d = DOCS[key]
    meta = {"doc": d["title"], "edition": d["edition"], "url": d["url"], **where}
    try:
        idx = await index_of(client, settings, key)
        pages = await asyncio.to_thread(pages_of, settings.data_dir / "ordinances" / f"{key}.pdf")
        qvec = (await _embed(client, settings, [f"search_query: {question}"]))[0]
        model = await pick_model(client, settings)
    except (httpx.HTTPError, KeyError, FileNotFoundError) as err:
        return Answer(
            status="unknown",
            note=f"The local AI isn't available ({type(err).__name__}): start Ollama.",
            **meta,
            **base,
        )
    terms = [z.district or "", *(z.district or "").replace("-", " ").split()]
    hits = nearest(idx, qvec, terms, words=keywords(question))
    pages_hit = list(dict.fromkeys(c["page"] for c in hits))
    excerpts = "\n\n".join(f"[Excerpt {i}, page {c['page']}]\n{c['text']}" for i, c in
                           enumerate(hits, 1))  # fmt: skip
    task = (
        f"Ordinance: {d['title']} ({d['edition']}).\n"
        f"The land is in {z.jurisdiction or z.county}"
        + (f", zoning district {z.district}" + (f" ({z.district_name})" if z.district_name else ""))
        + f".\n\nExcerpts:\n{excerpts}\n\nQuestion: {question}"
    )
    messages = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": task}]
    good: list[Quote] = []
    bad: list[str] = []
    reply = None
    for attempt in (1, 2):
        try:
            text = await _chat(client, settings, model, messages)
            reply = Reply.model_validate_json(text)
        except (httpx.HTTPError, ValueError) as err:
            return Answer(status="unknown", note=f"The model didn't answer ({err}).", **meta,
                          model=model, pages=pages_hit, **base)  # fmt: skip
        good, bad = verify(reply, pages, d["url"])
        if not bad or attempt == 2:
            break
        messages += [
            {"role": "assistant", "content": text},
            {"role": "user", "content": "These numbers aren't in the quotes you gave: "
             + ", ".join(bad) + ". Quote where each comes from, or leave it out."},
        ]  # fmt: skip
    assert reply is not None
    if not reply.answered:
        return Answer(status="not_in_text", answer=None, pages=pages_hit, model=model,
                      note="The closest passages don't answer this: read the pages listed, or "
                      "ask the planning department.", **meta, **base)  # fmt: skip
    if not good:
        return Answer(status="unverified", pages=pages_hit, model=model,
                      note="The model's answer couldn't be matched to the ordinance's words, so "
                      "it isn't shown: read the pages listed.", **meta, **base)  # fmt: skip
    return Answer(
        status="answered",
        answer=redact(reply.answer, bad) if bad else reply.answer,
        quotes=good,
        pages=pages_hit,
        model=model,
        removed_numbers=bad,
        note="A reading aid from the ordinance's own words, not legal advice: confirm with the "
        "planning department before you rely on it.",
        **meta,
        **base,
    )
