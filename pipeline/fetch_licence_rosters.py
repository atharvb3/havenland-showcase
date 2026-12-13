"""Runs in: PowerShell, with the API's venv:

    api\\.venv\\Scripts\\python pipeline\\fetch_licence_rosters.py                  (every roster)
    api\\.venv\\Scripts\\python pipeline\\fetch_licence_rosters.py --only ca_cslb,va_dpor

Builds data/licence_rosters.sqlite (or $HAVENLAND_DATA_DIR/licence_rosters.sqlite, as the API
reads it): the licence rosters that boards publish as whole files rather than as an open-data
API. api/app/licences.py looks a builder's, agent's, architect's or engineer's number up in it.
Of each row only the licence number, licence type, status, expiry date and the name are kept:
addresses, employers, emails and phones are dropped as the file is read.

Each source below is downloaded (streamed to data/licence_<source>_<n>.part, gitignored, and
removed afterwards), read row by row and written in one transaction: if a source fails, its old
rows are kept and the others are still built. Checked live 2026-11-07.

  tx_tbae    Texas Board of Architectural Examiners, architects (active only; xlsx, ~14.6k)
  tx_tbpels  Texas Board of Professional Engineers and Land Surveyors, PEs (zip of a CSV, ~79k)
  va_dpor    Virginia DPOR regulant lists (tab-separated, weekly): contractors and tradesmen
             (current only), real estate (active and inactive lists), architects, PEs (current)
  fl_dbpr    Florida DBPR public-records extracts (CSV, weekly): construction and electrical
             contractors, real estate (a 115 MB file), architects
  mn_dli     Minnesota DLI licence export (zip of a 52 MB CSV, nightly): residential
             contractors, electrical, plumbing, elevator, high-pressure piping, water
             conditioning and mechanical-bond trades (every status)
  ca_cslb    California CSLB master list of contractors (78 MB CSV, daily)
  ca_dre     California DRE current licensee list (zip of a 71 MB CSV, daily)
  ca_dca     California DCA licensee lists (public Box folder, monthly): architects, PEs
  az_adre    Arizona Department of Real Estate individual licences (50 MB CSV, on demand)
  nv_red     Nevada Real Estate Division active licensee lists (xlsx, monthly)
  al_gcb     Alabama Licensing Board for General Contractors roster (CSV, on demand)
  mi_lara    Michigan LARA "FOIA" licence lists (xlsx, real time): real estate, architects, PEs
  nj_dca     New Jersey Division of Consumer Affairs standard files (public Box folder,
             monthly): home improvement, electrical, plumbing, HVACR, architects, PEs

Terms: see ATTRIBUTIONS.md and each Roster's licence in api/app/licences.py. Free; about 450 MB
of downloads in all. Re-run weekly to keep the checks current.
"""

import argparse
import csv
import gc
import io
import json
import os
import re
import sqlite3
import sys
import zipfile
from collections import Counter
from collections.abc import Callable, Iterable, Iterator
from contextlib import closing, contextmanager
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import IO
from xml.etree import ElementTree as ET

import httpx

ROOT = Path(__file__).resolve().parents[1]
FILE = "licence_rosters.sqlite"  # must match api/app/licences.py ROSTER_FILE
USER_AGENT = "Havenland/0.0 (Site Lens v0 prototype; local, non-commercial)"
TBAE_URL = "https://indreg.tbae.texas.gov/Reports/RegistrantRostersDownload?profession_type_id=3"
TBPELS_URL = "https://tbpedownloads.s3-us-west-2.amazonaws.com/roster_pe.zip"
MAX_UNZIPPED = 200_000_000  # a roster is a few MB; refuse anything absurd
MAX_DOWNLOAD = 400_000_000

SCHEMA = """
CREATE TABLE IF NOT EXISTS licences (
  roster TEXT NOT NULL, number TEXT NOT NULL, type TEXT, status TEXT, expires TEXT, name TEXT
);
CREATE INDEX IF NOT EXISTS licences_number ON licences (roster, number);
CREATE TABLE IF NOT EXISTS rosters (
  roster TEXT PRIMARY KEY, source_date TEXT NOT NULL, built_at TEXT NOT NULL,
  url TEXT NOT NULL, rows INTEGER NOT NULL
);
"""
INSERT = "INSERT INTO licences VALUES (?, ?, ?, ?, ?, ?)"

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
PREFIXED = re.compile(r"^([A-Z]{1,4})[\s.\-#]*0*(\d+)$")


def norm_number(v) -> str:
    """Numbers as the API looks them up: upper case and trimmed; all digits without leading
    zeros (012345 is 12345); letters then digits as one word without the zeros between
    ("PM068235" and "PM-68235" are "PM68235"). api/app/licences.py variants() makes the same
    forms of the number entered."""
    s = str(v or "").strip().upper()
    if s.isdigit():
        return str(int(s))
    m = PREFIXED.match(s)
    return f"{m.group(1)}{m.group(2)}" if m else s


def iso(v, *formats: str) -> str | None:
    s = str(v or "").strip()
    for fmt in formats:
        try:
            return datetime.strptime(s, fmt).date().isoformat()
        except ValueError:
            continue
    return None


def excel_date(v, *formats: str) -> str | None:
    """An xlsx date cell: a serial day number (46568 is 2027-06-30), or text in a format."""
    s = str(v or "").strip()
    try:
        n = float(s)
    except ValueError:
        return iso(s, *formats)
    return (date(1899, 12, 30) + timedelta(days=int(n))).isoformat() if 1 < n < 200_000 else None


def full_name(*parts) -> str:
    return " ".join(str(p).strip() for p in parts if p and str(p).strip())


def _row(number, type_, status, expires, name) -> dict:
    return {"number": norm_number(number), "type": (type_ or "").strip() or None,
            "status": (status or "").strip() or None, "expires": expires,
            "name": (name or "").strip() or None}  # fmt: skip


def _need(have: Iterable[str], need: Iterable[str], who: str) -> None:
    missing = [h for h in need if h not in set(have)]
    if missing:
        raise ValueError(f"{who} columns changed: no {missing}")


def _col(ref: str) -> int:
    """'C12' -> 2."""
    n = 0
    for ch in re.match(r"[A-Z]+", ref).group(0):
        n = n * 26 + ord(ch) - 64
    return n - 1


def _check_zip(z: zipfile.ZipFile) -> None:
    if sum(i.file_size for i in z.infolist()) > MAX_UNZIPPED:
        raise ValueError("the roster unzips to more than 200 MB; refusing it")


def xlsx_rows(src: bytes | Path) -> Iterator[list[str]]:
    """The first sheet's rows as text, streamed with the standard library (an xlsx is a zip of
    XML): shared strings, inline strings and numbers."""
    with zipfile.ZipFile(io.BytesIO(src) if isinstance(src, bytes) else src) as z:
        _check_zip(z)
        names = z.namelist()
        shared: list[str] = []
        if "xl/sharedStrings.xml" in names:
            with z.open("xl/sharedStrings.xml") as fh:
                for _, el in ET.iterparse(fh):
                    if el.tag == f"{NS}si":
                        shared.append("".join(t.text or "" for t in el.iter(f"{NS}t")))
                        el.clear()
        sheet = "xl/worksheets/sheet1.xml"
        if sheet not in names:
            sheet = sorted(
                n for n in names if n.startswith("xl/worksheets/") and n.endswith(".xml")
            )[0]
        with z.open(sheet) as fh:
            for _, row in ET.iterparse(fh):
                if row.tag != f"{NS}row":
                    continue
                out: list[str] = []
                for c in row.iter(f"{NS}c"):
                    i = _col(c.get("r", "")) if c.get("r") else len(out)
                    out += [""] * (i + 1 - len(out))
                    t = c.get("t")
                    if t == "inlineStr":
                        val = "".join(x.text or "" for x in c.iter(f"{NS}t"))
                    else:
                        v = c.find(f"{NS}v")
                        val = v.text if v is not None and v.text else ""
                        if t == "s" and val:
                            val = shared[int(val)]
                    out[i] = val
                row.clear()
                yield out


def _text(path: Path) -> IO[str]:
    """A downloaded file as text: UTF-8 when it starts with a byte-order mark, else Windows-1252
    (the boards' exports mostly are; a stray byte becomes U+FFFD, only ever in a name)."""
    with open(path, "rb") as fh:
        bom = fh.read(3) == b"\xef\xbb\xbf"
    return open(path, encoding="utf-8-sig" if bom else "cp1252", errors="replace", newline="")


@contextmanager
def _zipped_csv(path: Path) -> Iterator[IO[str]]:
    """The one CSV in a zip, streamed as text (the zip is closed after, so Windows can delete
    it)."""
    with zipfile.ZipFile(path) as z:
        _check_zip(z)
        csvs = [n for n in z.namelist() if n.lower().endswith(".csv")]
        if len(csvs) != 1:
            raise ValueError(f"expected one CSV in {path.name}, found {csvs}")
        with z.open(csvs[0]) as raw:
            yield io.TextIOWrapper(raw, encoding="cp1252", errors="replace", newline="")


# ---- Texas -----------------------------------------------------------------------------------


def parse_tbae(data: bytes | Path) -> list[dict]:
    """TBAE's architects' roster (xlsx): Reg No, Prefix, First Name, Last Name, Middle Name,
    Firm Name, City, State, Lic. Status, init lic date, lic exp date (e.g. "Jan 31 2027")."""
    with closing(xlsx_rows(data)) as rows:
        return _tbae(rows)


def _tbae(rows: Iterator[list[str]]) -> list[dict]:
    head = [h.strip().lower() for h in next(rows)]
    need = ["reg no", "first name", "middle name", "last name", "lic. status", "lic exp date"]
    _need(head, need, "TBAE roster")
    ix = {h: head.index(h) for h in need}
    out = []
    for r in rows:
        r = r + [""] * (len(head) - len(r))
        num = norm_number(r[ix["reg no"]])
        if not num:
            continue
        out.append({
            "number": num, "type": "Architect", "status": r[ix["lic. status"]].strip() or None,
            "expires": iso(r[ix["lic exp date"]], "%b %d %Y", "%m/%d/%Y", "%Y-%m-%d"),
            "name": full_name(r[ix["first name"]], r[ix["middle name"]], r[ix["last name"]]),
        })  # fmt: skip
    return out


def parse_tbpels(data: bytes | Path) -> list[dict]:
    """TBPELS's PE roster (a zip of one CSV): pe_number, last_name, first_name, middle_name,
    prefix, suffix, expire_date (M/D/YYYY), date_granted, employer, branch1-3, Status."""
    with zipfile.ZipFile(io.BytesIO(data) if isinstance(data, bytes) else data) as z:
        _check_zip(z)
        csvs = [n for n in z.namelist() if n.lower().endswith(".csv")]
        if len(csvs) != 1:
            raise ValueError(f"expected one CSV in the PE roster zip, found {csvs}")
        raw = z.read(csvs[0])
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1252", errors="replace")
    reader = csv.DictReader(io.StringIO(text, newline=""))
    fields = {(f or "").strip().lower(): f for f in reader.fieldnames or []}
    need = "pe_number first_name middle_name last_name suffix expire_date status".split()
    _need(fields, need, "TBPELS roster")
    out = []
    for r in reader:
        g = {h: (r.get(fields[h]) or "").strip() for h in need}
        num = norm_number(g["pe_number"])
        if not num:
            continue
        out.append({
            "number": num, "type": "PE", "status": g["status"] or None,
            "expires": iso(g["expire_date"], "%m/%d/%Y", "%Y-%m-%d"),
            "name": full_name(g["first_name"], g["middle_name"], g["last_name"], g["suffix"]),
        })  # fmt: skip
    return out


# ---- Virginia --------------------------------------------------------------------------------

VA_BASE = (
    "https://www.dpor.virginia.gov/sites/default/files/Records%20and%20Documents/Regulant%20List"
)
VA_PAGE = "https://www.dpor.virginia.gov/RegulantLists"
# (file, roster, status the board's list gives). "__crnt" lists hold current licences only, with
# no status column. Contractors: 2701 and 2705 A/B/C; tradesmen: 2710 (master and journeyman
# electricians, plumbers, HVAC, gas fitters), 2709 residential; 2718 elevator and 2720
# accessibility mechanics; 2719 water well systems providers (trainees left out). Left out:
# 2703 temporary contractors, 2707/2722 energy analysts, 2717 backflow workers, 2723 fire
# sprinkler inspectors.
VA_FILES = (
    ("2701__crnt", "va_dpor_builder", None), ("2705a__crnt", "va_dpor_builder", None),
    ("2705b__crnt", "va_dpor_builder", None), ("2705c__crnt", "va_dpor_builder", None),
    ("2709__crnt", "va_dpor_builder", None), ("2710__crnt", "va_dpor_builder", None),
    ("2718__crnt", "va_dpor_builder", None), ("2719__crnt", "va_dpor_builder", None),
    ("2720__crnt", "va_dpor_builder", None),
    ("0225s_act", "va_dpor_agent", "Active"), ("0225s_inact", "va_dpor_agent", "Inactive"),
    ("0225p_act", "va_dpor_agent", "Active"), ("0225p_inact", "va_dpor_agent", "Inactive"),
    ("0225a_act", "va_dpor_agent", "Active"), ("0225a_inact", "va_dpor_agent", "Inactive"),
    ("0225o_act", "va_dpor_agent", "Active"), ("0225o_inact", "va_dpor_agent", "Inactive"),
    ("0401__crnt", "va_dpor_architect", None), ("0402__crnt", "va_dpor_engineer", None),
)  # fmt: skip
VA_HEAD = ["BOARD", "OCCUPATION", "CERTIFICATE #", "INDIVIDUAL NAME", "BUSINESS NAME"]
VA_TAIL = ["EXPIRATION DATE", "CERTIFICATION DATE", "LICENSE RANK", "LICENSE SPECIALTY",
           "EMAILADDRESS"]  # fmt: skip


def parse_va(fh: Iterable[str], status: str | None = None) -> Iterator[dict]:
    """A DPOR regulant list (tab-separated): BOARD, OCCUPATION, CERTIFICATE #, INDIVIDUAL NAME,
    BUSINESS NAME, address fields, EXPIRATION DATE (MM/DD/YYYY), CERTIFICATION DATE, LICENSE
    RANK, LICENSE SPECIALTY, EMAILADDRESS. The number is board + occupation + certificate
    (2705011199). A few rows carry a stray tab in the address, so the last five columns are read
    from the end."""
    r = csv.reader(fh, delimiter="\t")
    head = [h.strip().upper() for h in next(r)]
    if head[:5] != VA_HEAD or head[-5:] != VA_TAIL:
        raise ValueError(f"DPOR regulant list columns changed: {head}")
    for x in r:
        if len(x) < len(head) or not x[2].strip():
            continue
        exp, _, rank, spec, _ = (v.strip() for v in x[-5:])
        if rank == "TRN":  # a trainee (water well systems)
            continue
        yield _row(x[0].strip() + x[1].strip() + x[2].strip(), f"{rank} {spec}", status,
                   iso(exp, "%m/%d/%Y"), full_name(x[3], x[4]))  # fmt: skip


def fetch_va(get: "Getter") -> Iterator[tuple[str, dict]]:
    for name, key, status in VA_FILES:
        path = get.file(f"{VA_BASE}/{name}.txt")
        with _text(path) as fh:
            for row in parse_va(fh, status):
                yield key, row
        get.done(path)


# ---- Florida ---------------------------------------------------------------------------------

FL_BASE = "https://www2.myfloridalicense.com/sto/file_download/extracts"
FL_PAGE = "https://www2.myfloridalicense.com/construction-industry/public-records/"
# Construction Industry Licensing Board (06) certified (C..) and registered (R.) contractors;
# left out: QB qualified businesses, FRO financially responsible officers, CRS course providers.
FL_CILB = set(
    "CAC CBC CCC CFC CGC CMC CPC CRC CSC CUC CVC PCC SCC RA RB RC RF RG RM RP RQ RR RS RU RX"
    .split()
)  # fmt: skip
# Electrical Contractors' Licensing Board (08): certified and registered electrical and
# specialty contractors; alarm-system contractors (EF EG EY EZ) are left out.
FL_ELECTRICAL = {"EC", "ER", "ES", "ET"}
FL_PRIMARY = {"C": "Current", "P": "Probation", "S": "Suspended"}
FL_SECONDARY = {"A": "Active", "I": "Inactive"}


def parse_fl(fh: Iterable[str], keep: set[str]) -> Iterator[dict]:
    """A DBPR licence extract (quoted CSV, no header): board, occupation code, name, DBA, class,
    address lines, city, state, zip, county, licence number [12], primary status [13] (C current,
    P probation, S suspended), secondary [14] (A active, I inactive), original date, effective
    date, expiry [17] (MM/DD/YYYY), -, renewal period, the number as printed [20] (CBC006261).
    The code and the number (CRC 1118063) and the printed number differ for some old licences
    (CRCA18063): both are kept."""
    for i, x in enumerate(csv.reader(fh)):
        if i == 0 and (len(x) < 21 or not x[0].isdigit()):
            raise ValueError(f"DBPR extract layout changed: {len(x)} columns")
        occ = x[1].strip()
        if len(x) < 21 or occ not in keep:
            continue
        p, s = x[13].strip(), x[14].strip()
        status = ", ".join(v for v in (FL_PRIMARY.get(p, p), FL_SECONDARY.get(s, s)) if v)
        forms = [norm_number(occ + x[12].strip()) if x[12].strip() else "", norm_number(x[20])]
        for num in dict.fromkeys(n for n in forms if n):
            yield _row(num, occ, status, iso(x[17], "%m/%d/%Y"), full_name(x[2], x[3]))


def parse_fl_realestate(fh: Iterable[str]) -> Iterator[dict]:
    """DBPR's real estate extract (quoted CSV, no header): occupation, name [1], ..., rank [3]
    ("SL Sales Associate"), address, licence number [11], primary and secondary status [12, 13]
    ("Current", "Active"), dates, expiry [16] (DD-MON-YY), the number as printed [17]
    (BK468849), employer."""
    for i, x in enumerate(csv.reader(fh)):
        if i == 0 and (len(x) < 18 or not x[0].startswith("2501")):
            raise ValueError(f"DBPR real estate extract layout changed: {x[:1]}")
        if len(x) < 18 or not (x[17].strip() or x[11].strip()):
            continue
        status = ", ".join(v.strip() for v in (x[12], x[13]) if v.strip())
        yield _row(x[17].strip() or x[11], x[3], status, iso(x[16], "%d-%b-%y"), x[1])


def fetch_fl(get: "Getter") -> Iterator[tuple[str, dict]]:
    for name, key, keep in (("CONSTRUCTIONLICENSE_1.csv", "fl_dbpr_builder", FL_CILB),
                            ("lic08el.csv", "fl_dbpr_builder", FL_ELECTRICAL),
                            ("lic02ai.csv", "fl_dbpr_architect", {"AR"})):  # fmt: skip
        path = get.file(f"{FL_BASE}/{name}")
        with _text(path) as fh:
            for row in parse_fl(fh, keep):
                yield key, row
        get.done(path)
    path = get.file(f"{FL_BASE}/REALESTATE2501LICENSE_1.csv")
    with _text(path) as fh:
        for row in parse_fl_realestate(fh):
            yield "fl_dbpr_agent", row
    get.done(path)


# ---- Minnesota -------------------------------------------------------------------------------

MN_URL = "https://secure.doli.state.mn.us/ccld/data/MNDLILicRegCertExport.zip"
MN_PAGE = "https://www.dli.mn.gov/license-and-registration-lookup"
# Licence subtypes that are construction trades. Left out: registered unlicensed workers
# (apprentice-like), registered employers, certificates of exemption, bonds other than the
# mechanical contractor's, backflow and medical gas certificates, boiler engineers, building
# officials, manufactured home dealers, CE sponsors.
MN_TRADES = {
    "Residential Building Contractor", "Residential Remodeler Contractor",
    "Residential Roofer Contractor", "Manufactured Home Installer", "Qualifying Builder",
    "Qualifying Remodeler", "Qualifying Roofer", "Qualifying Installer",
    "Class A Electrical Contractor", "Class A Master Electrician", "Journeyworker A Electrician",
    "Class B Electrical Contractor", "Class B Master Electrician", "Journeyworker B Electrician",
    "Class B Installer", "Maintenance Electrician", "Lineman", "Power Limited Technician",
    "Technology Systems Contractor", "Satellite System Contractor", "Satellite System Installer",
    "Plumbing Contractor", "Master Plumber", "Journeyworker Plumber",
    "Restricted Plumbing Contractor", "Restricted Master Plumber",
    "Restricted Journeyworker Plumber", "Water Conditioning Contractor",
    "Master Water Conditioning", "Journeyworker Water Conditioning", "HPP Contractor",
    "Master HPP Pipefitter", "HPP Journeyworker Pipefitter", "Elevator Contractor",
    "Master Elevator Constructor", "Journeyworker Elevator Constructor",
    "Limited Elevator Contractor", "Limited Master Elevator Constructor",
    "Limited Journeyworker Elevator Constructor", "Mechanical Contractor Bond",
}  # fmt: skip


def parse_mn(fh: Iterable[str]) -> Iterator[dict]:
    """DLI's licence export (CSV): Bus_Pers, License_Type, License_Subtype, Name, DBA_Name,
    address, Phone_No, Email_Address, Lic_Number, Status (Issued, Expired, Revoked...),
    Orig_Date, Exp_Date (MM/DD/YYYY), Enforcement_Action, Renewal_in_Progress."""
    r = csv.DictReader(fh)
    _need(r.fieldnames or [], ["License_Type", "License_Subtype", "Name", "DBA_Name",
                               "Lic_Number", "Status", "Exp_Date"], "DLI export")  # fmt: skip
    for x in r:
        sub = (x["License_Subtype"] or "").strip()
        if sub not in MN_TRADES or not (x["Lic_Number"] or "").strip():
            continue
        yield _row(x["Lic_Number"], f"{x['License_Type']}: {sub}", x["Status"],
                   iso(x["Exp_Date"], "%m/%d/%Y"), full_name(x["Name"], x["DBA_Name"]))  # fmt: skip


def fetch_mn(get: "Getter") -> Iterator[tuple[str, dict]]:
    path = get.file(MN_URL)
    with _zipped_csv(path) as fh:
        for row in parse_mn(fh):
            yield "mn_dli_builder", row
    get.done(path)


# ---- California ------------------------------------------------------------------------------

CSLB_URL = (
    "https://www.cslb.ca.gov/OnlineServices/DataPortal/DownLoadFile.ashx"
    "?fName=MasterLicenseData&type=C"
)
CSLB_PAGE = "https://www.cslb.ca.gov/onlineservices/dataportal/ContractorList.aspx"


def parse_cslb(fh: Iterable[str]) -> Iterator[dict]:
    """CSLB's master list (CSV): LicenseNo, BusinessName, FullBusinessName, address, phone,
    BusinessType, IssueDate, ExpirationDate, InactivationDate, ReactivationDate, PrimaryStatus
    (CLEAR, or a suspension), SecondaryStatus, Classifications(s), bonds, insurance. It lists
    licences that are renewed or expired but renewable. A licence inactivated and not reactivated
    since is "Inactive"."""
    r = csv.DictReader(fh)
    _need(r.fieldnames or [], ["LicenseNo", "BusinessName", "FullBusinessName", "ExpirationDate",
                               "InactivationDate", "ReactivationDate", "PrimaryStatus",
                               "Classifications(s)"], "CSLB master list")  # fmt: skip
    for x in r:
        if not (x["LicenseNo"] or "").strip():
            continue
        off = iso(x["InactivationDate"], "%m/%d/%Y")
        on = iso(x["ReactivationDate"], "%m/%d/%Y")
        status = "Inactive" if off and (not on or on < off) else x["PrimaryStatus"]
        yield _row(x["LicenseNo"], x["Classifications(s)"], status,
                   iso(x["ExpirationDate"], "%m/%d/%Y"),
                   x["FullBusinessName"].strip() or x["BusinessName"])  # fmt: skip


def fetch_cslb(get: "Getter") -> Iterator[tuple[str, dict]]:
    path = get.file(CSLB_URL)
    with _text(path) as fh:
        for row in parse_cslb(fh):
            yield "ca_cslb_builder", row
    get.done(path)


DRE_URL = "https://secure.dre.ca.gov/datafile/CurrList.zip"
DRE_PAGE = "https://www.dre.ca.gov/Licensees/ExamineeLicenseeListDataFiles.html"


def parse_dre(fh: Iterable[str]) -> Iterator[dict]:
    """DRE's current licensee list (CSV): lastname_primary, firstname_secondary, name_suffix,
    lic_number, lic_type (Salesperson, Broker, Officer, Corporation), lic_status (Licensed,
    Licensed NBA: no broker affiliation), dates (YYYYMMDD), related licences, address. A licence
    repeats once per related licence: kept once."""
    r = csv.DictReader(fh)
    _need(r.fieldnames or [], ["lastname_primary", "firstname_secondary", "name_suffix",
                               "lic_number", "lic_type", "lic_status", "lic_expiration_date"],
          "DRE licensee list")  # fmt: skip
    seen: set[str] = set()
    for x in r:
        num = norm_number(x["lic_number"])
        if not num or num in seen:
            continue
        seen.add(num)
        yield _row(
            num,
            x["lic_type"],
            x["lic_status"],
            iso(x["lic_expiration_date"], "%Y%m%d"),
            full_name(x["firstname_secondary"], x["lastname_primary"], x["name_suffix"]),
        )


def fetch_dre(get: "Getter") -> Iterator[tuple[str, dict]]:
    path = get.file(DRE_URL)
    with _zipped_csv(path) as fh:
        for row in parse_dre(fh):
            yield "ca_dre_agent", row
    get.done(path)


DCA_SHARE = "oss6hf8jys2bmgxqd2gdz7w4oepm2il9"
DCA_PAGE = "https://www.dca.ca.gov/consumers/public_info/index.html"
DCA_FOLDERS = (("Architects_", "ca_dca_architect"), ("ProfEngrs", "ca_dca_engineer"))


def parse_dca(fh: Iterable[str], keep: Callable[[str], bool]) -> Iterator[dict]:
    """A DCA licensee list (named .xls, but tab-separated text): Agency Name, License Type,
    Speciality Code, License Number, Indiv/Org, Org/Last Name, First Name, Middle Name, Suffix,
    address, Original Issue Date, Expiration Date (MM-DD-YYYY), School, Year Graduated, Degree,
    License Status (Active, Delinquent). Numbers are kept without the board's prefix (C, M, GE):
    a civil and a mechanical engineer may share one, told apart by the name."""
    r = csv.reader(fh, delimiter="\t")
    head = [h.strip() for h in next(r)]
    _need(head, ["License Type", "License Number", "Org/Last Name", "First Name", "Middle Name",
                 "Suffix", "Expiration Date", "License Status"], "DCA licensee list")  # fmt: skip
    ix = {h: head.index(h) for h in head}
    for x in r:
        if len(x) < len(head):
            continue
        extra = len(x) - len(head)  # a stray tab in the address: read the rest from the end

        def g(h: str, x=x, extra=extra) -> str:
            i = ix[h]
            return x[i + extra if i > ix["Suffix"] else i].strip()

        if not keep(g("License Type")) or not g("License Number"):
            continue
        yield _row(
            g("License Number"),
            g("License Type"),
            g("License Status"),
            iso(g("Expiration Date"), "%m-%d-%Y"),
            full_name(g("First Name"), g("Middle Name"), g("Org/Last Name"), g("Suffix")),
        )


def dca_architect(t: str) -> bool:
    return t == "Architect"


def dca_engineer(t: str) -> bool:
    """Engineers of every branch; not land surveyors, geologists or geophysicists."""
    return t.endswith(("Engineer", "Engineers"))


def fetch_dca(get: "Getter") -> Iterator[tuple[str, dict]]:
    base = f"https://dca.box.com/s/{DCA_SHARE}"
    folders = box_items(get, base)
    for prefix, key in DCA_FOLDERS:
        folder = next((f for f in folders if f["name"].startswith(prefix)), None)
        if folder is None:
            raise ValueError(f"no {prefix}* folder in DCA's Box folder")
        files = [f for f in box_items(get, f"{base}/folder/{folder['id']}")
                 if re.search(r"_Data\d+\.(xls|txt)$", f["name"])]  # fmt: skip
        if not files:
            raise ValueError(f"no data file in DCA's {folder['name']} folder")
        for f in files:
            url = (f"https://dca.box.com/index.php?rm=box_download_shared_file"
                   f"&shared_name={DCA_SHARE}&file_id={f['typedID']}")  # fmt: skip
            path = get.file(url, when=box_date(f))
            with _text(path) as fh:
                keep = dca_architect if key == "ca_dca_architect" else dca_engineer
                for row in parse_dca(fh, keep):
                    yield key, row
            get.done(path)


# ---- Arizona, Nevada, Alabama ----------------------------------------------------------------

ADRE_URL = "https://services.azre.gov/PdbWeb/List/DownloadList/1"
ADRE_PAGE = "https://services.azre.gov/PdbWeb/List/ViewLists"


def parse_adre(fh: Iterable[str]) -> Iterator[dict]:
    """ADRE's individual licences (CSV): LastName, FirstName, MiddleName, OriginalDate,
    ExpireDate ("10/31/2028 12:00:00 AM"), LicNumber (SA040043000), LicCategory (Real Estate,
    Cemetery, Campground), LicType (Salesperson, Broker), LicStatus (Active, Inactive, Expired,
    Terminated...), employer, mailing address. Every status, past ones too."""
    r = csv.DictReader(fh)
    _need(r.fieldnames or [], ["LastName", "FirstName", "MiddleName", "ExpireDate", "LicNumber",
                               "LicCategory", "LicType", "LicStatus"], "ADRE list")  # fmt: skip
    for x in r:
        if x["LicCategory"].strip() != "Real Estate" or x["LicType"].strip() not in (
            "Salesperson",
            "Broker",
        ):
            continue
        yield _row(x["LicNumber"], x["LicType"], x["LicStatus"],
                   iso(x["ExpireDate"], "%m/%d/%Y %I:%M:%S %p", "%m/%d/%Y"),
                   full_name(x["FirstName"], x["MiddleName"], x["LastName"]))  # fmt: skip


def fetch_adre(get: "Getter") -> Iterator[tuple[str, dict]]:
    path = get.file(ADRE_URL)
    with _text(path) as fh:
        for row in parse_adre(fh):
            yield "az_adre_agent", row
    get.done(path)


NV_BASE = "https://www.red.nv.gov/siteassets/administration/public-records"
NV_PAGE = "https://red.nv.gov/Content/Administration/Active_Licensee_Lists/"
NV_FILES = (("salesperson", "Salesperson"), ("broker-salesperson", "Broker-Salesperson"),
            ("broker", "Broker"))  # fmt: skip


def parse_nv(src: bytes | Path, kind: str) -> Iterator[dict]:
    """A Nevada active licensee list (xlsx): License No (S.0036002, B.0046285.LLC), Expiration
    Date and First Issuance Date (day serials), Name, Company, address, BLN, VET. Active
    licensees only, no status column. The number is kept without the entity suffix (.LLC)."""
    with closing(xlsx_rows(src)) as rows:
        yield from _nv(rows, kind)


def _nv(rows: Iterator[list[str]], kind: str) -> Iterator[dict]:
    head = [h.strip() for h in next(rows)]
    _need(head, ["License No", "Expiration Date", "Name"], "Nevada licensee list")
    i, e, n = head.index("License No"), head.index("Expiration Date"), head.index("Name")
    for r in rows:
        r = r + [""] * (len(head) - len(r))
        num = ".".join(r[i].strip().split(".")[:2])
        if num:
            yield _row(num, kind, None, excel_date(r[e], "%m/%d/%Y"), r[n])


def fetch_nv(get: "Getter") -> Iterator[tuple[str, dict]]:
    for name, kind in NV_FILES:
        path = get.file(f"{NV_BASE}/{name}.xlsx")
        for row in parse_nv(path, kind):
            yield "nv_red_agent", row
        get.done(path)


AL_URL = "https://licensesearch.alabama.gov/genconbd/FullRosterReport"
AL_PAGE = "https://licensesearch.alabama.gov/genconbd"


def parse_al(fh: Iterable[str]) -> Iterator[dict]:
    """The Alabama general contractors' roster (CSV): Name, License_Number (56255; S-53030 for a
    registered subcontractor; IA-... inactive), address, phone, fax, Bid_Limit, Specialty (with
    an INACTIVE token on inactive licences), Expiration_Date and Extension_Date (M/D/YYYY). No
    status column: an extension carries the licence to its date."""
    r = csv.DictReader(fh)
    _need(r.fieldnames or [], ["Name", "License_Number", "Specialty", "Expiration_Date",
                               "Extension_Date"], "Alabama roster")  # fmt: skip
    for x in r:
        if not (x["License_Number"] or "").strip():
            continue
        dates = [d for d in (iso(x[c], "%m/%d/%Y") for c in ("Expiration_Date", "Extension_Date"))
                 if d]  # fmt: skip
        tokens = [t.strip().upper() for t in (x["Specialty"] or "").split(",")]
        yield _row(x["License_Number"], (x["Specialty"] or "")[:200],
                   "INACTIVE" if "INACTIVE" in tokens else None, max(dates, default=None),
                   x["Name"])  # fmt: skip


def fetch_al(get: "Getter") -> Iterator[tuple[str, dict]]:
    path = get.file(AL_URL)
    with _text(path) as fh:
        for row in parse_al(fh):
            yield "al_gcb_builder", row
    get.done(path)


# ---- Michigan, New Jersey --------------------------------------------------------------------

MI_PAGE = "https://www.michigan.gov/lara/bureau-list/bpl/license-lists-and-reports"
MI_REPORT = "https://aca-prod.accela.com/MILARA/Report/{page}.aspx?module=Licenses&reportID={id}"
# (report, its link type, roster, profession, licence types; None: every type)
MI_LISTS = (
    ("32411", "LINK_REPORT_LIST", "mi_lara_agent", "Real Estate",
     {"Salesperson", "Prin Associate Broker", "Non Prin Associate Broker", "Broker Individual",
      "Broker Company"}),
    ("32408", "LINK_REPORT_LISTD", "mi_lara_architect", "Architect", {"Architect"}),
    ("32410", "LINK_REPORT_LIST", "mi_lara_engineer", "Professional Engineer", None),
)  # fmt: skip


def parse_mi(src: bytes | Path, profession: str, types: set[str] | None) -> Iterator[dict]:
    """A LARA "FOIA" licence list (xlsx): Last Name, First Name, Middle Name, Suffix, Facility
    Name, Profession, Type, Specialities, License No, Status, Issue Date, Expiration (day
    serials), address, county, email. Active licences, and a few suspended or late."""
    with closing(xlsx_rows(src)) as rows:
        yield from _mi(rows, profession, types)


def _mi(rows: Iterator[list[str]], profession: str, types: set[str] | None) -> Iterator[dict]:
    head = [h.strip() for h in next(rows)]
    need = ["Last Name", "First Name", "Middle Name", "Suffix", "Facility Name", "Profession",
            "Type", "License No", "Status", "Expiration"]  # fmt: skip
    _need(head, need, "LARA list")
    ix = {h: head.index(h) for h in need}
    for r in rows:
        r = r + [""] * (len(head) - len(r))
        g = {h: r[i].strip() for h, i in ix.items()}
        if g["Profession"] != profession or (types is not None and g["Type"] not in types):
            continue
        if not g["License No"]:
            continue
        name = full_name(g["First Name"], g["Middle Name"], g["Last Name"], g["Suffix"])
        yield _row(g["License No"], g["Type"], g["Status"], excel_date(g["Expiration"], "%m/%d/%Y"),
                   name or g["Facility Name"])  # fmt: skip


def fetch_mi(get: "Getter") -> Iterator[tuple[str, dict]]:
    for report, link, key, profession, types in MI_LISTS:
        q = f"&reportType={link}"
        get.text(MI_REPORT.format(page="ReportParameter", id=report) + q)  # the session cookie
        path = get.file(MI_REPORT.format(page="ShowReport", id=report) + q)
        if not zipfile.is_zipfile(path):
            raise ValueError(f"LARA report {report} didn't come back as an xlsx")
        for row in parse_mi(path, profession, types):
            yield key, row
        get.done(path)


NJ_BOX = "https://app.box.com/v/DCAStandardFiles"
NJ_FILES = ("Standard Individuals with active statuses", "Standard Facilities with active statuses")
# Licence types per roster. Left out: apprentices, engineers- and surveyors-in-training, land
# surveyors, alarm and locksmith licences, medical gas, CE sponsors, home inspectors.
NJ_TYPES = {
    "Home Improvement Business Contr": "nj_dca_builder",
    "Home Elevation Business Contr": "nj_dca_builder",
    "Electrical Business Permit": "nj_dca_builder", "Electrical Contractor": "nj_dca_builder",
    "Class A Journeyman Electrician": "nj_dca_builder", "Class B Wireman": "nj_dca_builder",
    "Master Plumber": "nj_dca_builder", "Journeyman Plumber": "nj_dca_builder",
    "Master HVACR Contractor": "nj_dca_builder",
    "Registered Architect": "nj_dca_architect",
    "Professional Engineer": "nj_dca_engineer",
    "Prof. Engineer & Land Surveyor": "nj_dca_engineer",
}  # fmt: skip


def parse_nj(fh: Iterable[str]) -> Iterator[tuple[str, dict]]:
    """A New Jersey DCA standard file ('%'-separated; its header is a cut-off SQL expression):
    profession, licence type, LICENSE_NO, status, issue date, EXPIRATION_DATE (DD-MON-YY), last
    renewal, obtained by, IS_ORGANIZATION (Y/N), first, middle, last name, suffix, the name as
    printed, address, city, state, zip, county, email, phone."""
    it = iter(fh)
    head = next(it).upper()
    if not head.startswith("PN.PROFESSION_NAME") or "L.LICENSE_NO" not in head:
        raise ValueError("NJ DCA standard file header changed")
    for line in it:
        x = line.rstrip("\r\n").split("%")
        if len(x) < 14:
            continue
        key = NJ_TYPES.get(x[1].strip())
        if key is None or not x[2].strip():
            continue
        name = x[13] if x[8].strip() == "Y" else full_name(x[9], x[10], x[11], x[12]) or x[13]
        yield key, _row(x[2], x[1], x[3], iso(x[5], "%d-%b-%y"), name)


def fetch_nj(get: "Getter") -> Iterator[tuple[str, dict]]:
    items = box_items(get, NJ_BOX)
    for prefix in NJ_FILES:
        files = sorted((f for f in items if f["name"].startswith(prefix)),
                       key=lambda f: f.get("contentUpdated") or 0)  # fmt: skip
        if not files:
            raise ValueError(f"no '{prefix}' file in NJ DCA's Box folder")
        f = files[-1]  # the newest
        url = (f"https://app.box.com/index.php?rm=box_download_shared_file"
               f"&vanity_name=DCAStandardFiles&file_id={f['typedID']}")  # fmt: skip
        path = get.file(url, when=box_date(f))
        with _text(path) as fh:
            yield from parse_nj(fh)
        get.done(path)


# ---- Box shared folders (California and New Jersey DCA) --------------------------------------

BOX_DATA = "Box.postStreamData = "


def box_page(html: str) -> dict:
    """The listing a public Box folder page embeds (the page's own JSON, no API key)."""
    i = html.find(BOX_DATA)
    if i < 0:
        raise ValueError("the Box folder page changed: no listing in it")
    data, _ = json.JSONDecoder().raw_decode(html, i + len(BOX_DATA))
    folder = data.get("/app-api/enduserapp/shared-folder")
    if not isinstance(folder, dict) or not isinstance(folder.get("items"), list):
        raise ValueError("the Box folder page changed: no items")
    return folder


def box_items(get: "Getter", url: str) -> list[dict]:
    first = box_page(get.text(url))
    items = list(first["items"])
    for p in range(2, min(int(first.get("pageCount") or 1), 20) + 1):
        items += box_page(get.text(f"{url}?page={p}"))["items"]
    return items


def box_date(item: dict) -> str | None:
    t = item.get("contentUpdated") or item.get("date")
    return datetime.fromtimestamp(int(t), UTC).date().isoformat() if t else None


# ---- downloading and writing -----------------------------------------------------------------


def source_date(headers: httpx.Headers, today: date) -> str:
    """The file's Last-Modified date when the server gives one (TBPELS on S3), else today's
    (files built when asked, e.g. TBAE's "realtime data")."""
    try:
        return parsedate_to_datetime(headers["last-modified"]).date().isoformat()
    except (KeyError, TypeError, ValueError):
        return today.isoformat()


class Getter:
    """One source's downloads: streamed to data/licence_<source>_<n>.part (gitignored) and
    removed when read; remembers each file's date. The roster's date is its oldest file's."""

    def __init__(self, client: httpx.Client, folder: Path, source: str, today: date):
        self.client, self.folder, self.source, self.today = client, folder, source, today
        self.paths: list[Path] = []
        self.dates: list[str] = []

    def text(self, url: str) -> str:
        res = self.client.get(url)
        res.raise_for_status()
        return res.text

    def file(self, url: str, when: str | None = None) -> Path:
        self.folder.mkdir(parents=True, exist_ok=True)
        path = self.folder / f"licence_{self.source}_{len(self.paths)}.part"
        self.paths.append(path)
        with self.client.stream("GET", url) as res:
            res.raise_for_status()
            if "text/html" in res.headers.get("content-type", ""):
                raise ValueError(f"{url} answered with a web page, not a file")
            size = 0
            with open(path, "wb") as out:
                for chunk in res.iter_bytes(1 << 20):
                    size += len(chunk)
                    if size > MAX_DOWNLOAD:
                        raise ValueError(f"{url} is over {MAX_DOWNLOAD // 1_000_000} MB")
                    out.write(chunk)
            self.dates.append(when or source_date(res.headers, self.today))
        return path

    def done(self, path: Path) -> None:
        try:
            path.unlink(missing_ok=True)
        except OSError:  # still open somewhere (Windows): cleanup() tries again
            pass

    def cleanup(self) -> None:
        """Remove the downloads; never raises (a file Windows still holds is reported)."""
        gc.collect()  # a parser stopped early may still hold its zip open
        for p in self.paths:
            try:
                p.unlink(missing_ok=True)
            except OSError as err:
                print(f"  couldn't remove {p.name} ({err}); delete it by hand")

    def date(self) -> str:
        return min(self.dates) if self.dates else self.today.isoformat()


@dataclass(frozen=True)
class Fetch:
    keys: tuple[str, ...]  # the rosters (api/app/licences.py Roster.key) it writes
    page: str  # where the board publishes it
    run: Callable[[Getter], Iterator[tuple[str, dict]]]


def _tx(key: str, url: str, parse) -> Callable[[Getter], Iterator[tuple[str, dict]]]:
    def run(get: Getter) -> Iterator[tuple[str, dict]]:
        path = get.file(url)
        rows = parse(path)
        get.done(path)
        return ((key, r) for r in rows)

    return run


FETCHES: dict[str, Fetch] = {
    "tx_tbae": Fetch(
        ("tx_tbae_architect",), TBAE_URL, _tx("tx_tbae_architect", TBAE_URL, parse_tbae)
    ),
    "tx_tbpels": Fetch(
        ("tx_tbpels_pe",), TBPELS_URL, _tx("tx_tbpels_pe", TBPELS_URL, parse_tbpels)
    ),
    "va_dpor": Fetch(
        ("va_dpor_builder", "va_dpor_agent", "va_dpor_architect", "va_dpor_engineer"),
        VA_PAGE,
        fetch_va,
    ),
    "fl_dbpr": Fetch(("fl_dbpr_builder", "fl_dbpr_agent", "fl_dbpr_architect"), FL_PAGE, fetch_fl),
    "mn_dli": Fetch(("mn_dli_builder",), MN_PAGE, fetch_mn),
    "ca_cslb": Fetch(("ca_cslb_builder",), CSLB_PAGE, fetch_cslb),
    "ca_dre": Fetch(("ca_dre_agent",), DRE_PAGE, fetch_dre),
    "ca_dca": Fetch(("ca_dca_architect", "ca_dca_engineer"), DCA_PAGE, fetch_dca),
    "az_adre": Fetch(("az_adre_agent",), ADRE_PAGE, fetch_adre),
    "nv_red": Fetch(("nv_red_agent",), NV_PAGE, fetch_nv),
    "al_gcb": Fetch(("al_gcb_builder",), AL_PAGE, fetch_al),
    "mi_lara": Fetch(("mi_lara_agent", "mi_lara_architect", "mi_lara_engineer"), MI_PAGE, fetch_mi),
    "nj_dca": Fetch(("nj_dca_builder", "nj_dca_architect", "nj_dca_engineer"), NJ_BOX, fetch_nj),
}
# Each roster and the source that writes it.
ROSTERS: dict[str, str] = {k: name for name, f in FETCHES.items() for k in f.keys}


def write(path: Path, roster: str, rows: list[dict], source_date: str, url: str) -> None:
    """Replace one roster's rows in the file (the others are kept), in one transaction."""
    fetch = Fetch((roster,), url, lambda get: ((roster, r) for r in rows))
    build(path, fetch, source_date=source_date)


def build(path: Path, fetch: Fetch, get: Getter | None = None,
          source_date: str | None = None) -> Counter:  # fmt: skip
    """Replace the source's rosters in the file in one transaction, streaming its rows in.
    Any error, or a roster that comes back empty, rolls back: the old rows are kept."""
    path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(path)
    counts: Counter = Counter()
    try:
        con.executescript(SCHEMA)
        with con:
            con.executemany("DELETE FROM licences WHERE roster = ?", [(k,) for k in fetch.keys])
            batch: list[tuple] = []
            for key, r in fetch.run(get):
                if key not in fetch.keys:
                    raise ValueError(f"a row for {key}, which this source doesn't write")
                batch.append((key, r["number"], r["type"], r["status"], r["expires"], r["name"]))
                counts[key] += 1
                if len(batch) >= 20_000:
                    con.executemany(INSERT, batch)
                    batch.clear()
            con.executemany(INSERT, batch)
            empty = [k for k in fetch.keys if not counts[k]]
            if empty:
                raise ValueError(f"no licences for {', '.join(empty)}")
            when = source_date or (get.date() if get else datetime.now(UTC).date().isoformat())
            now = datetime.now(UTC).isoformat(timespec="seconds")
            con.executemany(
                "INSERT OR REPLACE INTO rosters VALUES (?, ?, ?, ?, ?)",
                [(k, when, now, fetch.page, counts[k]) for k in fetch.keys],
            )
    finally:
        con.close()
    return counts


def main(argv: list[str] | None = None) -> int:
    default = Path(os.getenv("HAVENLAND_DATA_DIR", ROOT / "data")) / FILE
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--out", default=str(default), help=f"default: {default}")
    ap.add_argument("--only", default="", help="comma-separated sources or rosters, e.g. ca_cslb")
    ap.add_argument("sources", nargs="*", help=f"any of {', '.join(FETCHES)} (default: all)")
    args = ap.parse_args(argv)
    asked = [s.strip() for s in [*args.sources, *args.only.split(",")] if s.strip()]
    unknown = [s for s in asked if s not in FETCHES and s not in ROSTERS]
    if unknown:
        ap.error(f"no source or roster called {unknown}; sources: {', '.join(FETCHES)}")
    chosen = list(dict.fromkeys(ROSTERS.get(s, s) for s in asked)) or list(FETCHES)
    out = Path(args.out)
    today = datetime.now(UTC).date()
    failed = 0
    with httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=120, follow_redirects=True) as c:
        for name in chosen:
            get = Getter(c, out.parent, name, today)
            try:
                counts = build(out, FETCHES[name], get)
            except Exception as err:  # one source failing mustn't stop the others
                print(f"{name}: failed ({type(err).__name__}: {err}); its old rows are kept")
                failed += 1
                continue
            finally:
                get.cleanup()
            for key in FETCHES[name].keys:
                print(f"{key}: {counts[key]:,} licences, roster of {get.date()} -> {out}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
