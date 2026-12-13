"""Reading a listing or a land document for the facts Havenland can use: parcel numbers, acres,
prices, street addresses, county and state, the legal description (metes and bounds) and any
township-range-section. From pasted text (a listing page copied, an email) or a PDF (a deed, a
plat's notes, a listing flyer, a tax bill), read with pypdf (BSD-3); a scanned PDF (images only)
has no text to read and says so (OCR isn't built).

Nothing is fetched from the web: a listing site's page is the person's to copy. Every fact is
returned with the words around it, so the person can see where it came from; the app then
uses it through its own lookups (parcel by number, address search, the deed plotter).
"""

import io
import re

from app.models import Model

MAX_PDF_BYTES = 20 * 1024 * 1024
MAX_TEXT = 400_000
STATES = (
    "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH "
    "NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY"
).split()
STATE_NAMES = {
    "Alabama": "AL", "Alaska": "AK", "Arizona": "AZ", "Arkansas": "AR", "California": "CA",
    "Colorado": "CO", "Connecticut": "CT", "Delaware": "DE", "Florida": "FL", "Georgia": "GA",
    "Hawaii": "HI", "Idaho": "ID", "Illinois": "IL", "Indiana": "IN", "Iowa": "IA",
    "Kansas": "KS", "Kentucky": "KY", "Louisiana": "LA", "Maine": "ME", "Maryland": "MD",
    "Massachusetts": "MA", "Michigan": "MI", "Minnesota": "MN", "Mississippi": "MS",
    "Missouri": "MO", "Montana": "MT", "Nebraska": "NE", "Nevada": "NV",
    "New Hampshire": "NH", "New Jersey": "NJ", "New Mexico": "NM", "New York": "NY",
    "North Carolina": "NC", "North Dakota": "ND", "Ohio": "OH", "Oklahoma": "OK",
    "Oregon": "OR", "Pennsylvania": "PA", "Rhode Island": "RI", "South Carolina": "SC",
    "South Dakota": "SD", "Tennessee": "TN", "Texas": "TX", "Utah": "UT", "Vermont": "VT",
    "Virginia": "VA", "Washington": "WA", "West Virginia": "WV", "Wisconsin": "WI",
    "Wyoming": "WY",
}  # fmt: skip


class Found(Model):
    value: str
    context: str  # the words around it, as written


class Intake(Model):
    parcel_numbers: list[Found] = []
    acres: list[Found] = []
    prices: list[Found] = []
    addresses: list[Found] = []
    county: str | None = None
    state: str | None = None
    legal_description: str | None = None
    calls: int = 0  # bearing-and-distance calls in the legal description
    plss: list[Found] = []  # township, range and section
    chars: int = 0
    pages: int | None = None
    note: str | None = None
    # Pages read from a scan by the local vision model (check them against the document), and
    # what it read (shown, so a misread digit can be caught).
    scanned_pages: list[int] = []
    scan_model: str | None = None
    scan_text: str | None = None


# The labels counties and listings put before a parcel number: APN, PIN, parcel ID, tax ID or
# tax lot, Montana's geocode, Oregon's map/taxlot, Colorado's schedule number, Vermont's SPAN,
# an account number, or the word "parcel" itself ("(parcel 27773)").
APN = re.compile(
    r"(?:\bA\.?P\.?N\.?|Assessor'?s?\s+Parcel(?:\s+(?:No\.?|Number|#))?"
    r"|Parcel\s*(?:ID|No\.?|Number|#)|\bParcel\b|\bPID\b|\bPIN\b"
    r"|Tax\s*(?:ID|Parcel|Lot|Map|Acct\.?|Account)(?:\s*(?:No\.?|Number|#))?"
    r"|Property\s+ID|Account\s*(?:No\.?|Number|#)|Geo\s?code|Map\s*(?:/|&|and)\s*Tax\s*lot"
    r"|Schedule\s*(?:No\.?|Number|#)|\bSPAN\b)"
    r"\s*(?:is|:|#|-|No\.?)?\s*:?\s*#?\s*([A-Z0-9][A-Z0-9][A-Z0-9\-./]{1,30}[A-Z0-9])",
    re.IGNORECASE,
)
ACRES = re.compile(
    r"(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\.\d+)\s*(?:\+/-|±|\+-)?\s*(?:acres?|ac\.?)(?![a-z])",
    re.IGNORECASE,
)
PRICE = re.compile(r"\$\s?(\d{1,3}(?:,\d{3})+|\d{4,9})(?:\.\d{2})?")
# After the amount: a rate or a part of the price, not the price ("$7,000/acre", "$2,500 down",
# "$120/month").
NOT_PRICE_AFTER = re.compile(
    r"^\s*(?:/|per|an?|each)\s*(?:mo\b|month|yr\b|year|ac\b|ac\.|acre|sq|ft|lot\b)"
    r"|^\s*(?:down|dn\b|deposit|earnest|doc|closing|monthly|a\s+month|annual|tax|hoa|dues|fee)",
    re.I,
)
NOT_PRICE_BEFORE = re.compile(
    r"(?:down(?:\s+payment)?|deposit|earnest\s+money|monthly(?:\s+payments?)?|payments?|"
    r"dues|taxes|tax|fee|fees|hoa|per\s+acre|/\s*acre|only)\s*(?:of|is|:|=|-)?\s*$",
    re.I,
)
STREET = (
    r"Road|Rd|Lane|Ln|Street|St|Drive|Dr|Avenue|Ave|Way|Trail|Trl|Court|Ct|Highway|Hwy|"
    r"Cutoff|Boulevard|Blvd|Circle|Cir|Place|Pl|Parkway|Pkwy|Loop|Run|Pass|Ridge|Path"
)
# One line: the house number (not right after a digit, comma, dot or "$": a price), an optional
# direction, up to four words and a street type; then optionally town, state and ZIP.
ADDRESS = re.compile(
    r"(?<![\d,$.])\b(?:\d{1,6}|TBD|Tbd)[ \t]+(?:[NSEW]\.?[ \t]+)?"
    r"(?:(?:\d+(?:st|nd|rd|th)|[A-Za-z][A-Za-z0-9']*\.?)[ \t]+){0,4}(?:"
    + STREET
    + r")\b\.?(?:[ \t]*,[ \t]*[A-Za-z .'-]{2,30})?"
    r"(?:[ \t]*,[ \t]*(?:[A-Z]{2}|[A-Z][a-z]+(?: [A-Z][a-z]+)?))?(?:[ \t]+\d{5})?"
)
# A rural address on a numbered road, with its town and state or ZIP: "CR 675 (end of road),
# Mountain Home, AR 72653"; "County Road 12, Bailey, CO".
RURAL_ADDRESS = re.compile(
    r"\b(?:\d{1,6}[ \t]+)?(?:CR|County[ \t]+Road|Co\.?[ \t]*Rd\.?|FM|"
    r"Farm[ \t]+to[ \t]+Market[ \t]+Road|RR|Rural[ \t]+Route|Hwy|Highway|"
    r"State[ \t]+(?:Route|Road|Highway)|SR|US)[ \t]*\d{1,5}\b"
    r"(?:[ \t]*\([^)\n]{0,30}\))?"
    r"[ \t]*,[ \t]*[A-Za-z .'-]{2,30}"
    r"(?:[ \t]*,[ \t]*[A-Z]{2}(?:[ \t]+\d{5})?|[ \t]+\d{5})"
)
COUNTY = re.compile(
    r"\b([A-Z][a-z]+(?:\s[A-Z][a-z]+)?|[A-Z]{3,}(?:\s[A-Z]{3,})?)\s+(?:County|COUNTY|Parish|PARISH)\b"
)
# "Baxter Co., AR": "Co." only right before a state, where it can't be a company.
COUNTY_CO = re.compile(
    r"\b([A-Z][a-z]+(?:\s[A-Z][a-z]+)?|[A-Z]{3,})\s+Co\.?,?\s+(?=(?:"
    + "|".join(STATES)
    + r")\b|(?:"
    + "|".join(STATE_NAMES)
    + r")\b)"
)
NOT_COUNTY = {"The", "Said", "THE", "SAID", "This", "THIS", "Of", "OF", "In", "IN"}
# A state written after a town or a county: "Corinth, VT", "Baxter Co., AR", "ASHE COUNTY NC".
STATE_AFTER = re.compile(
    r"(?:[A-Za-z.],\s*|\b(?:COUNTY|County|Co\.?|Parish|PARISH),?\s+)("
    + "|".join(STATES)
    + r")\b(?![a-z])"
)
# A state's name, not a county's ("Washington County, Arkansas" is in Arkansas).
STATE_NAME = re.compile(
    r"\b("
    + "|".join(sorted([*STATE_NAMES, *(n.upper() for n in STATE_NAMES)], key=len, reverse=True))
    + r")\b(?!\s+(?:County|COUNTY|Co\b|Parish|PARISH))"
)
_TWP = r"T(?:wp|wn|ownship)?\.?\s*(\d{1,3})\s*-?\s*([NS])(?:orth|outh)?\.?"
_RNG = r"R(?:ge|ng|ange)?\.?\s*(\d{1,3})\s*-?\s*([EW])(?:ast|est)?\.?"
_SEC = r"Sec(?:tion|s)?\.?\s*(\d{1,2})"
# Township and range, with the section after them ("T15N R2W Sec 12") or before them
# ("Section 12, Township 25 North, Range 8 West"; "Sec. 11, Twp. 25 N, Rge. 8 W.").
PLSS = re.compile(rf"\b{_TWP}[\s,]+{_RNG}(?:[\s,]+(?:S\.?\s*(\d{{1,2}})\b|{_SEC}))?", re.I)
PLSS_SEC_FIRST = re.compile(rf"\b{_SEC}[\s,]+(?:of\s+)?{_TWP}[\s,]+{_RNG}", re.I)
# An aliquot or lot description with no metes and bounds: "N2SW4", "NE1/4 NW1/4", "Lots 3 & 4".
ALIQUOT = re.compile(
    r"\b(?:(?:[NS][EW]?|[EW])\s?(?:1/[24]|[24])\b(?:\s*(?:of\s+(?:the\s+)?)?(?:[NS][EW]?|[EW])\s?(?:1/[24]|[24])\b)*"
    r"|Lots?\s+\d+(?:\s*(?:,|&|and)\s*\d+)*\b)",
    re.I,
)
CALL = re.compile(r"\b[NS]\s*\d{1,2}\s*(?:°|deg|-|\s)\s*\d{0,2}.{0,25}?[EW]\b.{0,30}?\d", re.I)


def _context(text: str, start: int, end: int, pad: int = 45) -> str:
    a, b = max(0, start - pad), min(len(text), end + pad)
    return ("…" if a else "") + " ".join(text[a:b].split()) + ("…" if b < len(text) else "")


def _unique(items: list[Found], limit: int = 8) -> list[Found]:
    seen: set[str] = set()
    out = []
    for f in items:
        key = f.value.upper()
        if key not in seen:
            seen.add(key)
            out.append(f)
    return out[:limit]


# Words a legal description goes on with after a full stop ("… T2N, R7E. Section 12 …").
LEGAL_GOES_ON = re.compile(
    r"(?:Sec|Section|Township|Twp|T\d|Range|Rge|Rng|R\d|Lots?|Block|Blk|Tract|Parcel|Less|"
    r"Except|Excepting|And|Of|The|Together|Subject|Being|Containing|Principal|Meridian|"
    r"According|Plat|Book|Page|Records|Recorded|(?:[NS][EW]?|[EW])\s?(?:1/[24]|[24])\b|"
    r"[NSEW]{1,2}\b|\d+/\d)",
    re.I,
)
# A period that doesn't end a sentence: "No.", "Sec.", "Twp.", "St.", an initial, "P.M.M.".
ABBREV = re.compile(
    r"(?:\b(?:No|Nos|Sec|Secs|Twp|Rge|Rng|St|Hwy|Co|Rd|Ave|Inc|Mt|Ft|Approx|Pt|P\.M|M\.P)|"
    r"\b[A-Z]|\.[A-Z])$",
    re.I,
)


def _legal_end(line: str) -> str:
    """A legal description pasted on one line with the rest of a listing: cut at a price, a
    street address, or a sentence that isn't the legal's."""
    cut = len(line)
    for m in (re.search(r"\$\s?\d", line), ADDRESS.search(line), RURAL_ADDRESS.search(line)):
        if m:
            cut = min(cut, m.start())
    for m in re.finditer(r"\.\s+(?=\S)", line[:cut]):
        before = line[: m.start()]
        if ABBREV.search(before):
            continue
        if not LEGAL_GOES_ON.match(line[m.end() :]):
            cut = min(cut, m.start() + 1)
            break
    return line[:cut].strip(" ,;")


def _sentence_start(text: str, at: int) -> int:
    """Where the sentence holding `at` starts: after a line break, or a full stop that isn't an
    abbreviation's ("State Highway No. 5 in the …" is one sentence)."""
    start = text.rfind("\n", 0, at) + 1
    for m in re.finditer(r"\.\s+", text[start:at]):
        dot = start + m.start()
        if not ABBREV.search(text[:dot]):
            start = start + m.end()
    return start


def _aliquot_legal(text: str) -> str | None:
    """A short legal description by aliquot parts or lots and the township, range and section
    ("N2SW4 of Section 12, T25N R8W"; "Lots 3 & 4 of Section 4…"): the sentence holding one."""
    for m in ALIQUOT.finditer(text):
        a = _sentence_start(text, m.start())
        # A price or an address earlier in the same sentence isn't part of the legal: start
        # after the last one.
        for rx in (re.compile(r"\$\s?[\d,]+(?:\.\d{2})?"), ADDRESS, RURAL_ADDRESS):
            for hit in rx.finditer(text, a, m.start()):
                a = max(a, hit.end())
        b = text.find("\n", m.end())
        line = _legal_end(" ".join(text[a : b if b >= 0 else len(text)].split())).strip(" .")
        if (
            PLSS.search(line)
            or PLSS_SEC_FIRST.search(line)
            or re.search(r"\bsec(?:tion)?\b", line, re.I)
        ):
            return line
    return None


def legal_description(text: str) -> str | None:
    """The metes-and-bounds part: from "Legal description" (or the first "Beginning",
    "Commencing" or "thence") to "containing …" or the end of the paragraph run. A short
    "Legal:" line, or an aliquot or lot description with its section, is taken as written."""
    short = re.search(r"\blegal(?:\s+desc\.?)?\s*:\s*(.+)", text, re.IGNORECASE)
    if short and not re.search(r"\b(?:thence|beginning|commencing)\b", short.group(1), re.I):
        line = _legal_end(" ".join(short.group(1).split()).strip())
        if len(line) >= 6:
            return line
    m = re.search(r"legal\s+description\s*[:\-]?", text, re.IGNORECASE)
    start = m.end() if m else None
    if start is None:
        m = re.search(r"\b(?:commencing|beginning)\b|\bthence\b", text, re.IGNORECASE)
        if not m:
            return _aliquot_legal(text)
        start = m.start()
    tail = text[start : start + 8000]
    # "containing 9.35 acres, more or less." (the area's own decimal point isn't the end)
    end = re.search(
        r"\bcontaining\b.{0,80}?\b(?:acres?|square\s+feet)\b[^;]*?(?:\.(?=\s|$)|;|$)", tail, re.I
    )
    body = tail[: end.end()] if end else tail[:4000]
    body = " ".join(body.split())
    return body or None


def read_text(text: str) -> Intake:
    text = text[:MAX_TEXT]
    out = Intake(chars=len(text))
    out.parcel_numbers = _unique(
        [
            Found(value=m.group(1).rstrip(".-/"), context=_context(text, m.start(), m.end()))
            for m in APN.finditer(text)
            # A parcel number has digits; "Parcel Number Unknown" doesn't count.
            if re.search(r"\d", m.group(1))
        ]
    )
    out.acres = _unique(
        [Found(value=m.group(1).replace(",", ""), context=_context(text, m.start(), m.end()))
         for m in ACRES.finditer(text)]
    )  # fmt: skip
    out.prices = _unique(
        [Found(value=m.group(1).replace(",", ""), context=_context(text, m.start(), m.end()))
         for m in PRICE.finditer(text)
         if int(m.group(1).replace(",", "")) >= 1000
         and not NOT_PRICE_AFTER.search(text[m.end() : m.end() + 24])
         and not NOT_PRICE_BEFORE.search(text[max(0, m.start() - 28) : m.start()])]
    )  # fmt: skip
    found = sorted(
        [*ADDRESS.finditer(text), *RURAL_ADDRESS.finditer(text)], key=lambda m: m.start()
    )
    out.addresses = _unique(
        [Found(value=" ".join(m.group(0).split()), context=_context(text, m.start(), m.end()))
         for m in found],
        limit=5,
    )  # fmt: skip
    counties = [
        m.group(1).title()
        for rx in (COUNTY, COUNTY_CO)
        for m in rx.finditer(text)
        if m.group(1) not in NOT_COUNTY
    ]
    out.county = max(set(counties), key=counties.count) if counties else None
    states = re.findall(r"(?:,\s*|\b)(" + "|".join(STATES) + r")\s+\d{5}\b", text)
    states += [STATE_NAMES[n.title()] for n in STATE_NAME.findall(text)]
    states += STATE_AFTER.findall(text)
    out.state = max(set(states), key=states.count) if states else None
    legal = legal_description(text)
    out.legal_description = legal
    out.calls = len(CALL.findall(legal)) if legal else 0
    plss = [
        (
            m.start(),
            m.end(),
            m.group(1),
            m.group(2),
            m.group(3),
            m.group(4),
            m.group(5) or m.group(6),
        )
        for m in PLSS.finditer(text)
    ]
    plss += [
        (m.start(), m.end(), m.group(2), m.group(3), m.group(4), m.group(5), m.group(1))
        for m in PLSS_SEC_FIRST.finditer(text)
    ]
    plss.sort()
    # "Section 12, T25N R8W" is also read as "T25N R8W": keep the one with the section.
    plss = [x for x in plss if not any(y != x and y[0] <= x[0] and x[1] <= y[1] for y in plss)]
    out.plss = _unique(
        [
            Found(
                value=f"T{t}{ns.upper()} R{r}{ew.upper()}" + (f" S{sec}" if sec else ""),
                context=_context(text, a, b),
            )
            for a, b, t, ns, r, ew, sec in plss
        ],
        limit=4,
    )
    return out


async def read_document(client, settings, data: bytes, kind: str) -> Intake:
    """A PDF or a photo of a document: text where it has a text layer, the local vision model
    where a page is a picture (app/ocr.py)."""
    import asyncio

    from app import ocr

    if kind == "pdf":
        texts, scans = await asyncio.to_thread(ocr.scanned_pages, data)
        pages = len(texts)
    else:
        texts, scans, pages = [], [(1, await asyncio.to_thread(ocr.to_png, data))], 1
    read: dict[int, str] = {}
    note = None
    try:
        for page, png in scans:
            read[page] = await ocr.transcribe(client, settings, png)
    except ocr.VisionUnavailable as err:
        note = f"{err}; type or paste the parcel number or legal description instead."
    except Exception as err:  # noqa: BLE001 - the model failing mid-way: say so, keep the rest
        note = f"The vision model stopped ({type(err).__name__}); pages read so far are used."
    if texts:
        merged = [read.get(i, t) for i, t in enumerate(texts, start=1)]
    else:
        merged = list(read.values())
    out = read_text("\n".join(merged))
    out.pages = pages
    if read:
        out.scanned_pages = sorted(read)
        out.scan_model = ocr.VISION_MODEL
        out.scan_text = "\n\n".join(f"[page {p}]\n{t}" for p, t in sorted(read.items()))[:20_000]
        out.note = (
            f"Page{'s' if len(read) > 1 else ''} {', '.join(map(str, sorted(read)))} "
            f"{'were' if len(read) > 1 else 'was'} read from a scan by the local vision model: "
            "check each number and call against the document before you use it."
        )
    elif note:
        out.note = note
    elif kind == "pdf" and sum(len(t.strip()) for t in texts) < 40 * max(1, min(pages, 5)):
        out.note = "This PDF has little text and no pictures to read."
    return out


def read_pdf(data: bytes) -> Intake:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    pages = len(reader.pages)
    text = "\n".join((p.extract_text() or "") for p in reader.pages[:200])
    out = read_text(text)
    out.pages = pages
    if len(text.strip()) < 40 * max(1, min(pages, 5)):
        out.note = (
            "This PDF has little or no text: it's probably a scan (pictures of pages). Reading "
            "scans (OCR) isn't built yet; type or paste the parcel number or legal description."
        )
    return out
