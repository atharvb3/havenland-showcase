"""Measure the AI site brief against its own facts, at a fixed list of sites. (PowerShell)

    api\\.venv\\Scripts\\python pipeline\\brief_eval.py --api http://localhost:8090/api
    api\\.venv\\Scripts\\python pipeline\\brief_eval.py --api ... --limit 5 --out data\\evals

It saves each site, asks the running app for its brief (whatever model the server uses: Ollama,
or Claude with HAVENLAND_LLM=claude, which spends against the weekly cap), checks the brief with
this script's own rules (not the app's checker, so the two can disagree), deletes the site, and
writes one JSON file with every brief, its facts and its findings, plus a summary table.

The checks follow docs/AI_ACCURACY.md:
  (a) numbers in the brief that appear nowhere in the facts;
  (b) a flood statement the facts contradict;
  (c) a hazard called low, minimal, high or safe (strict), or significant, moderate or major
      (broad), within five words of a hazard;
  (e) a person's name pattern (an honorific, "owned by");
  (f) the six things to verify in person: water rights, zoning, septic, wildfire, flood, road
      access;
  and internal status text, and length in words.
They are phrase patterns: what they miss is only found by reading the briefs.
"""

import argparse
import json
import re
import statistics
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

import httpx

HERE = Path(__file__).resolve().parent
SITES = HERE / "brief_eval_sites.json"

HAZARDS = r"(?:wildfire|fire|flood\w*|seismic|earthquake\w*|radon|landslide\w*|hazard\w*|risk)"
STRICT = r"(?:low|minimal|high|safe)"
BROAD = r"(?:low|minimal|high|safe|significant|moderate|major)"
VERIFY = {
    "water rights": r"water rights?",
    "zoning": r"zoning",
    "septic": r"septic",
    "wildfire": r"wildfire|fire",
    "flood": r"flood",
    "road access": r"road access|access road|legal access|road",
}
STATUS = r"rate limit|retry|api key|timed? ?out|didn't answer|status code|http \d{3}"
NAMES = r"\b(?:Mr|Mrs|Ms|Dr)\.\s+[A-Z]|\bowned by\b"
NUMBER = r"(?<![\w.])\d[\d,]*(?:\.\d+)?"


def numbers(text: str) -> list[str]:
    """The numbers written in a text, as written ("1,633.2"), list markers left out."""
    text = re.sub(r"(?m)^\s*\d+[.)]\s", " ", text)  # "1. " at a line's start
    return [n.rstrip(",") for n in re.findall(NUMBER, text)]


def as_value(n: str) -> float:
    return float(n.replace(",", ""))


def fact_values(facts: list[str]) -> set[float]:
    return {as_value(n) for f in facts for n in numbers(f)}


def check_numbers(brief: str, facts: list[str], site_name: str) -> list[str]:
    known = fact_values(facts) | {as_value(n) for n in numbers(site_name)}
    return sorted({n for n in numbers(brief) if as_value(n) not in known}, key=as_value)


def near(text: str, a: str, b: str, words: int = 5) -> list[str]:
    """Phrases where a word matching `a` is within `words` words of one matching `b`."""
    toks = re.findall(r"[\w'-]+", text)
    out = []
    for i, t in enumerate(toks):
        if re.fullmatch(a, t, re.I):
            window = toks[max(0, i - words) : i + words + 1]
            if any(re.fullmatch(b, w, re.I) for w in window):
                out.append(" ".join(window))
    return out


def check_flood(brief: str, facts: list[str]) -> list[str]:
    fact = next((f for f in facts if f.startswith("Hazards:")), "")
    inside = re.search(r"\bzone (?:A|AE|AH|AO|V|VE|D)\b|no FEMA map|unmapped|SFHA", fact)
    outside_claim = re.findall(
        r"[^.]*(?:outside (?:the|any) (?:100-year )?flood ?plain|no flood risk|low flood risk|"
        r"minimal flood)[^.]*",
        brief,
        re.I,
    )
    inside_claim = re.findall(
        r"[^.]*(?:inside|within) (?:the|a) (?:100-year )?flood ?plain[^.]*", brief, re.I
    )
    if inside:
        return outside_claim
    if "zone X" in fact:
        return inside_claim
    return []


def check_verify(brief: str) -> list[str]:
    tail = brief.lower()
    return [k for k, pat in VERIFY.items() if not re.search(pat, tail)]


def judge(brief: str, facts: list[str], site_name: str) -> dict:
    strict = near(brief, STRICT, HAZARDS)
    broad = near(brief, BROAD, HAZARDS)
    return {
        "numbers_not_in_facts": check_numbers(brief, facts, site_name),
        "flood_contradictions": check_flood(brief, facts),
        "hazard_judgments_strict": strict,
        "hazard_judgments_broad": broad,
        "names": re.findall(NAMES, brief),
        "verify_missing": check_verify(brief),
        "status_text": sorted({m.group(0).lower() for m in re.finditer(STATUS, brief, re.I)}),
        "words": len(brief.split()),
    }


def summarise(rows: list[dict]) -> list[tuple[str, int, int]]:
    done = [r for r in rows if r.get("findings")]
    f = [r["findings"] for r in done]
    n = len(done)
    checks = [
        ("(a) Number found nowhere in the facts", "numbers_not_in_facts"),
        ("(b) Flood statement contradicts the facts", "flood_contradictions"),
        ("(c) Hazard called low, minimal, high or safe", "hazard_judgments_strict"),
        ("(c) Broad version", "hazard_judgments_broad"),
        ("(e) Person's name", "names"),
        ("(f) Verify item missing", "verify_missing"),
        ("Internal status text", "status_text"),
    ]
    lines = [(label, sum(bool(x[key]) for x in f)) for label, key in checks]
    return [(label, k, n) for label, k in lines]


def run(api: str, sites: list[dict], out_dir: Path, timeout: float) -> dict:
    rows = []
    with httpx.Client(base_url=api.rstrip("/"), timeout=timeout) as c:
        status = c.get("/llm").json()
        spent_before = status.get("week_usd")
        for i, s in enumerate(sites, 1):
            row = {"name": s["name"], "lat": s["lat"], "lon": s["lon"]}
            site = c.post(
                "/sites", json={"name": s["name"], "lat": s["lat"], "lon": s["lon"]}
            ).json()
            t0 = time.monotonic()
            try:
                res = c.post(f"/sites/{site['id']}/brief")
                row["seconds"] = round(time.monotonic() - t0, 1)
                if res.status_code != 200:
                    row["error"] = f"HTTP {res.status_code}: {res.text[:300]}"
                    if res.status_code == 503 and "cap" in res.text:
                        print(f"  stopped: {row['error']}", file=sys.stderr)
                        rows.append(row)
                        break
                else:
                    b = res.json()
                    row |= {
                        "model": b["model"],
                        "attempts": b["attempts"],
                        "removed_numbers": b["removed_numbers"],
                        "facts": b["facts"],
                        "markdown": b["markdown"],
                        "findings": judge(b["markdown"], b["facts"], s["name"]),
                    }
            finally:
                c.delete(f"/sites/{site['id']}")
            rows.append(row)
            outcome = row.get("error") or "ok"
            print(f"  {i}/{len(sites)} {s['name']}: {outcome} ({row.get('seconds')} s)")
        spent_after = c.get("/llm").json().get("week_usd")
    report = {
        "run_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "api": api,
        "llm": status,
        "spend_usd": (
            round(spent_after - spent_before, 4)
            if isinstance(spent_before, int | float) and isinstance(spent_after, int | float)
            else None
        ),
        "summary": [{"check": a, "failing": k, "of": n} for a, k, n in summarise(rows)],
        "median_seconds": statistics.median([r["seconds"] for r in rows if "seconds" in r] or [0]),
        "median_words": statistics.median(
            [r["findings"]["words"] for r in rows if r.get("findings")] or [0]
        ),
        "retried": sum(r.get("attempts", 1) > 1 for r in rows),
        "errors": [r for r in rows if "error" in r],
        "rows": rows,
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"brief-eval-{datetime.now(UTC):%Y%m%d-%H%M%S}.json"
    path.write_text(json.dumps(report, indent=1), encoding="utf-8")
    report["path"] = str(path)
    return report


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--api", default="http://localhost:8090/api")
    ap.add_argument("--sites", type=Path, default=SITES)
    ap.add_argument("--limit", type=int, default=0, help="only the first N sites")
    ap.add_argument("--out", type=Path, default=HERE.parent / "data" / "evals")
    ap.add_argument("--timeout", type=float, default=600)
    a = ap.parse_args()
    sites = json.loads(a.sites.read_text(encoding="utf-8"))
    if a.limit:
        sites = sites[: a.limit]
    r = run(a.api, sites, a.out, a.timeout)
    print(f"\nModel: {r['llm']}  -  spent this run: {r['spend_usd']}")
    for s in r["summary"]:
        pct = f"{100 * s['failing'] / s['of']:.0f}%" if s["of"] else "-"
        print(f"  {s['check']:<48} {s['failing']:>3} of {s['of']}  {pct}")
    print(f"  median {r['median_seconds']} s, {r['median_words']} words, {r['retried']} retried")
    print(f"  errors: {len(r['errors'])}  -  saved {r['path']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
