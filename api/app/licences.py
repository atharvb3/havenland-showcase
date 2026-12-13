"""Checking a builder's, agent's or designer's licence number against the state's own public record.

Each source below is a state open-data dataset (Socrata, no key) of licences, queried for the one
number the person entered. The answer says whether that number is on the state's record, whether
it's active, when it expires, and whether the name on the record matches the profile's (the
record's name itself isn't shown in the directory). States without an open dataset say so:
the licence is shown "as entered, not checked". Sources found and tested 2026-11-04.

  WA  contractors (L&I)                         data.wa.gov m8qx-ubtq        ODC-PDDL
  OR  contractors (CCB; active only)            data.oregon.gov g77e-6bhs    public domain
  OR  electrical and plumbing (BCD)             data.oregon.gov vhbr-cuaq    public domain
  CT  home improvement, new home, trades, and real estate (eLicense)
                                                data.ct.gov ngch-56tr        public domain
  TX  real estate (TREC)                        data.texas.gov s7ft-44qi
  TX  electrical and A/C contractors (TDLR)     data.texas.gov 7358-krk7
  CO  real estate (DRE)                         data.colorado.gov 4zse-6bnw  public domain
  CO  electrical and plumbing (DORA)            data.colorado.gov 7s5z-vewr  public domain
  NY  real estate (DOS; active only)            data.ny.gov yg7h-zjbf
  DE  real estate and trades                    data.delaware.gov pjnv-eaih  public domain
  IL  real estate and roofing (IDFPR)           illinois-edp.data.socrata.com pzzh-kp68  ODbL
  VT  electricians, plumbers, gas and oil installers, elevator mechanics (Division of Fire
      Safety; active only; added 2026-11-07)    data.vermont.gov cy8e-89cz   ODbL

Architects and engineers (designers' licences; checked 2026-11-07), from the same datasets:
  CO  architects, professional engineers (DORA)  data.colorado.gov 7s5z-vewr
  CT  architects, professional engineers         data.ct.gov ngch-56tr
  DE  architects (engineers are licensed by DAPE, which publishes no open record)
                                                data.delaware.gov pjnv-eaih
  IL  architects, professional and structural engineers  illinois-edp.data.socrata.com pzzh-kp68

Local rosters (added 2026-11-07): boards that publish a whole file instead of an open-data API.
pipeline/fetch_licence_rosters.py downloads them into data/licence_rosters.sqlite (number, type,
status, expiry and name only); the check looks the number up there and gives the roster's date.
Until the file is built the answer is "unknown", never "not found". Each Roster's licence below
says on what terms its board publishes it.
  TX  architects (TBAE; active only); professional engineers (TBPELS)
  VA  contractors and tradesmen, real estate, architects, PEs (DPOR regulant lists)
  FL  construction and electrical contractors, real estate, architects (DBPR extracts)
  MN  residential contractors and the trades (DLI licence export)
  CA  contractors (CSLB), real estate (DRE), architects and PEs (DCA licensee lists)
  AZ  real estate (ADRE)        NV  real estate (Real Estate Division; active only)
  AL  general contractors and registered subcontractors (Licensing Board for GCs)
  MI  real estate, architects, PEs (LARA "FOIA" lists)
  NJ  home improvement, electrical, plumbing and HVACR, architects, PEs (DCA standard files).
      These lists look incomplete (every PE on them expires in April 2028, every architect in
      July 2027): a number not on them is "unknown", not "not found".
Not used: Iowa's contractor registrations (a download button only), Arizona ROC and Board of
Technical Registration (bot checks), and every board that sells its list or offers a lookup only
(see docs/research/data-sources-2026-11/licences*.md).

Most of these datasets hold every licence the state issues (nurses, notaries, liquor permits),
so each source names the licence types that count for each kind ("where"): a nurse's number
doesn't verify a builder. Interns and trainees (engineer-in-training) don't count as licensed
architects or engineers; nor do inspectors count as builders.
"""

import os
import re
import sqlite3
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Literal

import httpx
from pydantic import BaseModel

from app.adapters.base import USER_AGENT
from app.config import REPO_ROOT

# designer: a building designer (no licence; no source). An architect's or engineer's licence is
# checked as its own kind.
Kind = Literal["builder", "agent", "designer", "architect", "engineer"]
TIMEOUT_S = 20.0
NUMBER = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 .\-/#]{1,39}$")
# Words in business names that say nothing about who it is.
FILLER = {
    "llc", "inc", "co", "corp", "company", "ltd", "the", "and", "of", "construction",
    "contracting", "contractors", "contractor", "builders", "building", "homes", "home",
    "services", "group", "real", "estate", "realty", "properties", "brokerage", "dba",
}  # fmt: skip


@dataclass(frozen=True)
class Source:
    state: str
    kinds: tuple[str, ...]
    name: str  # who keeps the record
    domain: str
    dataset: str
    number: tuple[str, ...]  # columns that may hold the number as entered
    status: str | None  # a status column; None: see active_only / expiry
    expiry: str | None
    names: tuple[str, ...]
    active_only: bool = False  # the dataset lists active licences only
    licence: str = "state open data"
    # Extra conditions per kind (e.g. a licence type), ANDed into the query.
    where: dict = field(default_factory=dict)
    numeric: bool = False  # the number column is a number, not text: query its digits
    # The record may add endorsements after the number ("GP-02803 (A,B)"): match those too.
    suffixed: bool = False

    @property
    def url(self) -> str:
        return f"https://{self.domain}/resource/{self.dataset}.json"

    @property
    def page(self) -> str:
        return f"https://{self.domain}/d/{self.dataset}"


ROSTER_FILE = "licence_rosters.sqlite"  # built by pipeline/fetch_licence_rosters.py
ROSTER_SCRIPT = r"api\.venv\Scripts\python pipeline\fetch_licence_rosters.py"


@dataclass(frozen=True)
class Roster:
    """A board's whole roster, downloaded into data/licence_rosters.sqlite (see the docstring);
    its rows have the columns judge() reads below."""

    state: str
    kinds: tuple[str, ...]
    name: str
    key: str  # the roster's rows in the file
    page: str  # where the board publishes it
    active_only: bool = False
    licence: str = "public information (Texas Public Information Act)"
    status: str = "status"
    expiry: str = "expires"
    names: tuple[str, ...] = ("name",)
    # False: the list may not hold every licence, so a number not on it is "unknown".
    complete: bool = True


# Construction trades' licence types in the datasets that hold every licence the state issues.
# Apprentices and trainees are left out: they can't take work on their own.
def _among(col: str, codes: str) -> str:
    return f"{col} in(" + ",".join(f"'{c}'" for c in codes.split()) + ")"


CT_TRADES = _among(
    "credentialtype",
    "HIC NHC MCO ELC PLM HTG SHM FRP DMCR 33 ELV GLZ WWC WNC MEC STC WEC WEJ WGC WDC MGV 53 50",
)
# Texas TDLR: its dataset also holds cosmetologists, tow trucks and others (found 2026-11-07).
TX_TRADES = "license_type in(" + ",".join(
    f"'{t}'"
    for t in (
        "Electrical Contractor", "Master Electrician", "Journeyman Electrician",
        "Residential Wireman", "Journeyman Industrial Electrician", "Maintenance Electrician",
        "Journeyman Lineman Electrician", "A/C Contractor", "A/C Technician",
        "Water Well Driller/Pump Installer", "Appliance Installation Contractor",
        "Appliance Installer", "Elevator Contractor", "Electrical Sign Contractor",
        "Master Sign Electrician", "Journeyman Sign Electrician",
    )
) + ")"  # fmt: skip
CO_TRADES = _among(
    "licensetype",
    "EC JW JEWP ME MEWP MSJW MSME MSRW RW RWWP JP JPWP MP MPWP MSJP MSMP MSRP MSWI MSWP PC RP RPWP "
    "WC WI WP",
)
# Vermont DFS: every licence it lists is active. Its boiler and elevator inspectors and its fire
# alarm and sprinkler people (TQP, sprinkler designers) aren't builders; it lists no apprentices.
VT_TRADES = (
    "type_desc in('Electrician','Plumber','Gas Installer','Oil Installer','Elevator Tradesman')"
    " AND level_desc != 'Inspector'"
)


SOURCES: list[Source] = [
    Source("WA", ("builder",), "Washington L&I contractor licences", "data.wa.gov", "m8qx-ubtq",
           ("contractorlicensenumber",), "contractorlicensestatus", "licenseexpirationdate",
           ("businessname", "primaryprincipalname"), licence="ODC-PDDL"),
    Source("OR", ("builder",), "Oregon Construction Contractors Board", "data.oregon.gov",
           "g77e-6bhs", ("license_number",), None, "lic_exp_date", ("full_name", "rmi_name"),
           active_only=True, licence="public domain"),
    Source("OR", ("builder",), "Oregon Building Codes Division trade licences",
           "data.oregon.gov", "vhbr-cuaq", ("licnbr",), "lic_status", "expiration_date",
           ("full_name", "dba"), licence="public domain"),
    Source("CT", ("builder", "agent", "architect", "engineer"), "Connecticut eLicense",
           "data.ct.gov", "ngch-56tr", ("fullcredentialcode", "credentialnumber"), "status",
           "expirationdate", ("name", "businessname"), licence="public domain",
           where={"agent": "credentialtype in('RES','REB')",
                  "builder": CT_TRADES + " AND upper(credential) not like '%AUTOMOTIVE%'"
                  " AND upper(credential) not like '%TRAINEE%'",
                  "architect": "credentialtype in('ARI','ARC')",
                  "engineer": "credentialtype in('PEN','PEC','PEL')"}),
    Source("TX", ("agent",), "Texas Real Estate Commission", "data.texas.gov", "s7ft-44qi",
           ("license_number",), "status", "license_expiration_date", ("full_name",)),
    Source("TX", ("builder",), "Texas Department of Licensing and Regulation",
           "data.texas.gov", "7358-krk7", ("license_number",), None,
           "license_expiration_date_mmddccyy", ("business_name", "owner_name"),
           where={"builder": TX_TRADES}),
    Source("CO", ("agent",), "Colorado Division of Real Estate", "data.colorado.gov",
           "4zse-6bnw", ("licensenumber",), "licensestatus", "licenseexpirationdate",
           ("firstname", "lastname", "entityname"), licence="public domain", numeric=True),
    Source("CO", ("builder",), "Colorado DORA electrical and plumbing licences",
           "data.colorado.gov", "7s5z-vewr", ("licensenumber",), "licensestatusdescription",
           "licenseexpirationdate", ("firstname", "lastname", "entityname"),
           licence="public domain",
           where={"builder": CO_TRADES}),
    Source("CO", ("architect", "engineer"), "Colorado DORA architects and engineers",
           "data.colorado.gov", "7s5z-vewr", ("licensenumber",), "licensestatusdescription",
           "licenseexpirationdate", ("firstname", "lastname", "entityname"),
           licence="public domain",
           where={"architect": "licensetype = 'ARC'", "engineer": "licensetype = 'PE'"}),
    Source("NY", ("agent",), "New York Department of State", "data.ny.gov", "yg7h-zjbf",
           ("license_number",), None, "license_expiration_date",
           ("license_holder_name", "business_name"), active_only=True),
    Source("DE", ("builder", "agent", "architect"),
           "Delaware Division of Professional Regulation", "data.delaware.gov", "pjnv-eaih",
           ("license_no",), "license_status", "expiration_date", ("combined_name",),
           licence="public domain",
           where={"agent": "profession_id = 'Real Estate'",
                  "builder": "profession_id in('Electrical Examiners','Plumbing/HVACR',"
                             "'Manufactured Home Installation','Elevator Mechanics')"
                             " AND license_type != 'Homeowner''s Permit'",
                  "architect": "profession_id = 'Architecture'"}),
    Source("IL", ("builder", "agent", "architect", "engineer"), "Illinois IDFPR",
           "illinois-edp.data.socrata.com", "pzzh-kp68", ("license_number",), "license_status",
           "expiration_date", ("business_name", "first_name", "last_name"), licence="ODbL",
           where={"agent": "license_type = 'REAL ESTATE'",
                  "builder": "license_type = 'ROOFING CONTRACTOR'",
                  "architect": "(license_type = 'ARCHITECT' OR (license_type = 'DESIGN FIRM' "
                               "AND upper(description) like '%ARCHITECT%'))",
                  "engineer": "license_type in('PROF. ENGINEER','STRUCTURAL ENGINEER',"
                              "'DESIGN FIRM') AND upper(description) like '%ENGINEER%' "
                              "AND upper(description) not like 'ENROLLED%'"}),
    Source("VT", ("builder",), "Vermont Division of Fire Safety trade licences",
           "data.vermont.gov", "cy8e-89cz", ("license_number",), None, "license_exp_date",
           ("first_name", "last_name"), active_only=True, licence="ODbL", suffixed=True,
           where={"builder": VT_TRADES}),
]  # fmt: skip

VA_PAGE = "https://www.dpor.virginia.gov/RegulantLists"
VA_TERMS = '"provided free of charge in electronic format" (DPOR); no licence stated'
FL_TERMS = "public records (Chapter 119, Florida Statutes), free download; no licence stated"
CA_TERMS = "public domain (ca.gov conditions of use)"
DCA_PAGE = "https://www.dca.ca.gov/consumers/public_info/index.html"
MI_PAGE = "https://www.michigan.gov/lara/bureau-list/bpl/license-lists-and-reports"
MI_TERMS = 'free "FOIA" lists generated from MiPLUS; no licence or terms stated'
NJ_PAGE = "https://app.box.com/v/DCAStandardFiles"
NJ_TERMS = (
    "UNVERIFIED: free download from DCA's public Box folder; DCA's list page, which may state "
    "terms, is behind a bot check and wasn't read"
)

ROSTERS: list[Roster] = [
    Roster("TX", ("architect",), "Texas Board of Architectural Examiners", "tx_tbae_architect",
           "https://indreg.tbae.texas.gov/Reports/RegistrantRosters", active_only=True),
    Roster("TX", ("engineer",), "Texas Board of Professional Engineers and Land Surveyors",
           "tx_tbpels_pe", "https://pels.texas.gov/roster/eng_rosters.html"),
    # Virginia: the "current" lists have no status column; real estate has active and inactive.
    Roster("VA", ("builder",), "Virginia Board for Contractors (DPOR)", "va_dpor_builder",
           VA_PAGE, active_only=True, licence=VA_TERMS),
    Roster("VA", ("agent",), "Virginia Real Estate Board (DPOR)", "va_dpor_agent", VA_PAGE,
           licence=VA_TERMS),
    Roster("VA", ("architect",), "Virginia APELSCIDLA Board (DPOR), architects",
           "va_dpor_architect", VA_PAGE, active_only=True, licence=VA_TERMS),
    Roster("VA", ("engineer",), "Virginia APELSCIDLA Board (DPOR), engineers",
           "va_dpor_engineer", VA_PAGE, active_only=True, licence=VA_TERMS),
    # Florida: current and inactive licences; null and void or delinquent ones aren't listed.
    Roster("FL", ("builder",), "Florida DBPR construction and electrical contractors",
           "fl_dbpr_builder", "https://www2.myfloridalicense.com/construction-industry/"
           "public-records/", licence=FL_TERMS),
    Roster("FL", ("agent",), "Florida Real Estate Commission (DBPR)", "fl_dbpr_agent",
           "https://www2.myfloridalicense.com/real-estate-commission/public-records/",
           licence=FL_TERMS),
    Roster("FL", ("architect",), "Florida Board of Architecture and Interior Design (DBPR)",
           "fl_dbpr_architect", "https://www2.myfloridalicense.com/"
           "architecture-and-interior-design/public-records/", licence=FL_TERMS),
    Roster("MN", ("builder",), "Minnesota Department of Labor and Industry", "mn_dli_builder",
           "https://www.dli.mn.gov/license-and-registration-lookup",
           licence="free nightly download; no licence stated (DLI website disclaimer only)"),
    Roster("CA", ("builder",), "California Contractors State License Board", "ca_cslb_builder",
           "https://www.cslb.ca.gov/onlineservices/dataportal/ContractorList.aspx",
           licence=CA_TERMS + '; "no charge"'),
    Roster("CA", ("agent",), "California Department of Real Estate", "ca_dre_agent",
           "https://www.dre.ca.gov/Licensees/ExamineeLicenseeListDataFiles.html",
           active_only=True, licence="public domain (DRE conditions of use)"),
    Roster("CA", ("architect",), "California Architects Board (DCA licensee list)",
           "ca_dca_architect", DCA_PAGE, licence=CA_TERMS),
    Roster("CA", ("engineer",), "California Board for Professional Engineers (DCA licensee "
           "list)", "ca_dca_engineer", DCA_PAGE, licence=CA_TERMS),
    Roster("AZ", ("agent",), "Arizona Department of Real Estate", "az_adre_agent",
           "https://services.azre.gov/PdbWeb/List/ViewLists",
           licence='no licence stated; disclaimer: "all information obtained shall be used at '
                   'the sole risk of the user"'),
    Roster("NV", ("agent",), "Nevada Real Estate Division", "nv_red_agent",
           "https://red.nv.gov/Content/Administration/Active_Licensee_Lists/", active_only=True,
           licence="UNVERIFIED: free monthly lists; no terms found on the page"),
    Roster("AL", ("builder",), "Alabama Licensing Board for General Contractors",
           "al_gcb_builder", "https://licensesearch.alabama.gov/genconbd",
           licence="UNVERIFIED: free license verification list; no terms found"),
    Roster("MI", ("agent",), "Michigan LARA, real estate", "mi_lara_agent", MI_PAGE,
           licence=MI_TERMS),
    Roster("MI", ("architect",), "Michigan LARA, architects", "mi_lara_architect", MI_PAGE,
           licence=MI_TERMS),
    Roster("MI", ("engineer",), "Michigan LARA, professional engineers", "mi_lara_engineer",
           MI_PAGE, licence=MI_TERMS),
    Roster("NJ", ("builder",), "New Jersey Division of Consumer Affairs, contractors",
           "nj_dca_builder", NJ_PAGE, active_only=True, licence=NJ_TERMS, complete=False),
    Roster("NJ", ("architect",), "New Jersey Division of Consumer Affairs, architects",
           "nj_dca_architect", NJ_PAGE, active_only=True, licence=NJ_TERMS, complete=False),
    Roster("NJ", ("engineer",), "New Jersey Division of Consumer Affairs, engineers",
           "nj_dca_engineer", NJ_PAGE, active_only=True, licence=NJ_TERMS, complete=False),
]  # fmt: skip


class LicenceCheck(BaseModel):
    # verified: on the record and active; inactive: on the record, not active (or expired);
    # not_found: not on the state's record; no_source: no open record for this state and kind;
    # unknown: the state's service didn't answer.
    status: Literal["verified", "inactive", "not_found", "no_source", "unknown"]
    state: str | None
    kind: Kind
    number: str
    source: str | None = None
    source_url: str | None = None
    record_status: str | None = None
    expires: str | None = None  # YYYY-MM-DD
    name_matches: bool | None = None  # the record's name shares a word with the profile's
    checked_at: str
    # A downloaded roster's date (YYYY-MM-DD); None when the state's record was asked live.
    source_date: str | None = None
    note: str | None = None


def sources_for(state: str | None, kind: Kind) -> list[Source | Roster]:
    return [s for s in [*SOURCES, *ROSTERS] if s.state == (state or "").upper() and kind in s.kinds]


def covered() -> dict[str, list[str]]:
    """States with an open licence record, by kind (for the settings page)."""
    out: dict[str, list[str]] = {k: [] for k in Kind.__args__}
    for s in [*SOURCES, *ROSTERS]:
        for k in s.kinds:
            if s.state not in out[k]:
                out[k].append(s.state)
    return out


def parse_date(v) -> date | None:
    """The many ways the states write a date: ISO, MM/DD/YYYY, MMDDYYYY, DD-MON-YY."""
    if v is None:
        return None
    s = str(v).strip()
    for fmt in ("%Y-%m-%dT%H:%M:%S.%f", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d", "%m/%d/%Y",
                "%m%d%Y", "%d-%b-%y", "%m/%d/%y"):  # fmt: skip
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            continue
    return None


def _quote(v: str) -> str:
    return "'" + v.replace("'", "''") + "'"


def variants(number: str) -> list[str]:
    """The number as entered and the forms the states store it in ("HIC.0631057" is also
    "0631057" and "631057"; "EA.100012345" is also "100012345")."""
    n = number.strip().upper()
    out = [n, n.replace(" ", ""), n.replace(" ", "").replace("-", "")]
    # Nevada adds the entity after the number ("B.0046285.LLC").
    m = re.match(r"^([A-Z]{1,4})[\s.\-#]*0*(\d+)(?:\.[A-Z/]{2,9})?$", n)
    if m:
        d = m.group(2)
        out += [
            d,
            d.zfill(7),
            f"{m.group(1)}.{d.zfill(7)}",
            f"{m.group(1)}-{d.zfill(5)}",
            f"{m.group(1)}{d}",
        ]  # the last as the local rosters keep it ("PM068235": PM68235)
    out += [str(int(v)) for v in out if v.isdigit()]  # "026228" is also "26228"
    return list(dict.fromkeys(v for v in out if v))


def name_words(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z]{3,}", text.lower()) if w not in FILLER}


# What the states write for a licence in force: TBPELS "ACT", CSLB "CLEAR", Minnesota "Issued",
# California DRE "Licensed"; Florida "Current, Active". Any of the second set overrides it
# ("Current, Inactive", "Invol Inactive", "Contr Bond Susp", "Delinquent"). Washington's
# "RE-LICENSED" (the business has a new number) isn't one.
ACTIVE = re.compile(r"(?<![\w-])(active|current|clear|issued|licensed|act)\b")
NOT_ACTIVE = re.compile(
    r"inactive|susp|revok|expire|terminat|cancel|delinquent|lapse|denied|withdrawn|void|retired"
    r"|deceased"
)


def in_force(status: str) -> bool:
    low = status.lower()
    return bool(ACTIVE.search(low)) and not NOT_ACTIVE.search(low)


def judge(src: Source | Roster, rows: list[dict], profile_names: list[str], today: date) -> dict:
    """Status, expiry and name match from the rows the state returned. When a number is on the
    record more than once (a California civil and a mechanical engineer may share one), an
    active row is preferred, then one whose name matches the profile's."""
    if not rows:
        return {"status": "not_found"}
    mine = set().union(*(name_words(n) for n in profile_names if n)) if profile_names else set()
    best, rank = None, None
    for r in rows:
        exp = parse_date(r.get(src.expiry)) if src.expiry else None
        raw = str(r.get(src.status) or "").strip() if src.status else ""
        if raw:
            active = in_force(raw)
        elif src.status and isinstance(src, Source):
            active = False
        else:  # no status on the record: listed (on an active-only list) or not yet expired
            active = src.active_only or (exp is not None and exp >= today)
        if exp is not None and exp < today:
            active = False
        record = " ".join(str(r.get(c) or "") for c in src.names)
        match = bool(mine & name_words(record)) if mine and record.strip() else None
        cand = {"active": active, "raw": raw or ("active" if active else None), "exp": exp,
                "match": match}  # fmt: skip
        if best is None or (active, match is True) > rank:
            best, rank = cand, (active, match is True)
    return {
        "status": "verified" if best["active"] else "inactive",
        "record_status": best["raw"],
        "expires": best["exp"].isoformat() if best["exp"] else None,
        "name_matches": best["match"],
    }


def data_dir() -> Path:
    """Where the API keeps its local files (as app.config reads it)."""
    return Path(os.getenv("HAVENLAND_DATA_DIR", REPO_ROOT / "data")).resolve()


def roster_rows(path: Path, roster: Roster, number: str) -> tuple[list[dict], str] | None:
    """The roster's rows for the number and the roster's date; None when the file (or this
    roster in it) hasn't been built."""
    if not path.exists():
        return None
    nums = list(dict.fromkeys(variants(number)))
    con = sqlite3.connect(f"{path.resolve().as_uri()}?mode=ro", uri=True)
    try:
        con.row_factory = sqlite3.Row
        built = con.execute(
            "SELECT source_date FROM rosters WHERE roster = ?", (roster.key,)
        ).fetchone()
        if built is None:
            return None
        rows = con.execute(
            f"SELECT status, expires, name FROM licences WHERE roster = ? "
            f"AND number IN ({','.join('?' * len(nums))}) LIMIT 10",
            (roster.key, *nums),
        ).fetchall()
        return [dict(r) for r in rows], built["source_date"]
    finally:
        con.close()


def _lookup(roster: Roster, number: str, folder: Path) -> tuple[list[dict], str] | str:
    """The rows and the roster's date, or why the roster can't answer."""
    try:
        got = roster_rows(folder / ROSTER_FILE, roster, number)
    except sqlite3.Error as err:
        return f"The local copy of {roster.name}'s roster couldn't be read ({err})."
    if got is None:
        return (
            f"{roster.name}'s roster hasn't been downloaded on this computer yet: "
            f"run {ROSTER_SCRIPT}, then check again."
        )
    return got


async def check(
    client: httpx.AsyncClient,
    state: str | None,
    kind: Kind,
    number: str,
    profile_names: list[str],
    today: date | None = None,
    folder: Path | None = None,  # the data dir with the rosters; default as the API's
) -> LicenceCheck:
    now = datetime.now(UTC).isoformat(timespec="seconds")
    base = {"state": state, "kind": kind, "number": number, "checked_at": now}
    # An endorsement after the number ("GP-02803 (A,B)", as Vermont prints it) isn't part of it.
    number = re.sub(r"\s*\([A-Za-z0-9 ,]*\)\s*$", "", number or "")
    if not NUMBER.match(number or ""):
        return LicenceCheck(status="not_found", note="That doesn't look like a licence number.",
                            **base)  # fmt: skip
    srcs = sources_for(state, kind)
    if not srcs:
        return LicenceCheck(
            status="no_source",
            note=f"{state or 'This state'} doesn't publish an open record of these licences "
            "that Havenland can check: shown as entered, not checked.",
            **base,
        )
    today = today or datetime.now(UTC).date()
    found: LicenceCheck | None = None
    for src in srcs:
        if isinstance(src, Roster):
            got = _lookup(src, number, folder or data_dir())
            if isinstance(got, str):
                return LicenceCheck(status="unknown", source=src.name, source_url=src.page,
                                    note=got, **base)  # fmt: skip
            rows, when = got
            verdict = judge(src, rows, profile_names, today)
            if verdict["status"] == "not_found" and not src.complete:
                verdict = {
                    "status": "unknown",
                    "note": f"Not on {src.name}'s list, which may "
                    "not hold every licence: check the number on the state's own lookup.",
                }
            out = LicenceCheck(source=src.name, source_url=src.page, source_date=when,
                               **verdict, **base)  # fmt: skip
        else:
            out = await _ask(client, src, kind, number, profile_names, today, base)
            if out is None:
                continue
            if out.status == "unknown":
                return out
        if out.status == "verified":
            return out
        if out.status == "inactive" or found is None:
            found = found if found and found.status == "inactive" else out
    if found is None:
        return LicenceCheck(status="not_found", note="That doesn't look like a licence number "
                            "this state uses.", **base)  # fmt: skip
    if found.status == "not_found":
        found.note = (
            f"Not on {', '.join(s.name for s in srcs)}"
            + (" (which lists active licences only)" if any(s.active_only for s in srcs) else "")
            + ": check the number and the state."
        )
    return found


async def _ask(
    client: httpx.AsyncClient,
    src: Source,
    kind: Kind,
    number: str,
    profile_names: list[str],
    today: date,
    base: dict,
) -> LicenceCheck | None:
    """The state's open-data record, asked live for the number (None: the number can't be in
    this source, e.g. letters for a numeric column)."""
    vals = variants(number)
    if src.numeric:
        digits = sorted({str(int(v)) for v in vals if v.isdigit()})
        if not digits:
            return None
        where = " OR ".join(f"{c} in({', '.join(digits)})" for c in src.number)
    else:
        quoted = ", ".join(_quote(v) for v in vals)
        where = " OR ".join(f"upper({c}) in({quoted})" for c in src.number)
        if src.suffixed:
            where += "".join(
                f" OR upper({c}) like {_quote(v + ' (%')}" for c in src.number for v in vals
            )
    extra = src.where.get(kind)
    params = {"$where": f"({where})" + (f" AND {extra}" if extra else ""), "$limit": "10"}
    try:
        res = await client.get(src.url, params=params, timeout=TIMEOUT_S,
                               headers={"User-Agent": USER_AGENT})  # fmt: skip
        res.raise_for_status()
        rows = res.json()
    except (httpx.HTTPError, ValueError) as err:
        return LicenceCheck(
            status="unknown", source=src.name, source_url=src.page,
            note=f"{src.name} didn't answer ({type(err).__name__}); try again later.", **base,
        )  # fmt: skip
    verdict = judge(src, rows if isinstance(rows, list) else [], profile_names, today)
    return LicenceCheck(source=src.name, source_url=src.page, **verdict, **base)
