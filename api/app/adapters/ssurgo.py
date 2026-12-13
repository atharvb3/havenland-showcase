"""Soils from USDA NRCS Soil Data Access (SSURGO), via its SQL endpoint (no key).

Besides each major component's drainage, farmland class, hydrologic group and septic rating,
the survey gives what grazing needs (2026-11-07):

- **Range production** (`component.rsprod_l/r/h`): total air-dry plant production in lb/acre in
  an unfavourable, a normal and a favourable year. Mostly surveyed in the West.
- **Pasture yield** (`cocropyld` rows in animal-unit months, `yldunits = 'AUM'`): the survey's
  nonirrigated yield per acre for its highest-yielding pasture crop (tall fescue, "Pasture"),
  at a high level of management. Mostly surveyed in the East.
- **Ecological site** (`coecoclass`): when a component has neither, its reference plant
  community's total annual production from NRCS's Ecological Site Descriptions (EDIT,
  edit.sc.egov.usda.gov, no key; US government work).
- **Wheat** (`cocropyld`, else the map unit's `mucropyld`, bushels): the survey's nonirrigated
  yield per acre for its highest-yielding wheat, at a high level of management, for the food
  check.
- **Frost action** (`component.frostact`): NRCS's rating of the soil's potential for frost
  heave (None, Low, Moderate, High). A potential, not a depth.

Each map unit's survey date (`sacatalog.saverest`) comes with it. Turning production into
animal-unit months is done where it's shown (web/src/soils/grazing.ts), by the NRCS National
Range and Pasture Handbook's method.
"""

import re

import httpx

from app.adapters.base import USER_AGENT, AdapterError, check, json_of, sourced
from app.config import Settings
from app.models import SoilComponent, Sourced

SOURCE = "USDA NRCS Soil Data Access (SSURGO)"
EDIT_SOURCE = "NRCS Ecological Site Descriptions (EDIT)"
URL = "https://SDMDataAccess.sc.egov.usda.gov/Tabular/post.rest"
EDIT_URL = "https://edit.sc.egov.usda.gov/services/plant-community-tables/esd"
ECOSITE = re.compile(r"^[A-Z]{1,2}(\d{3}[A-Z])[A-Z0-9]{3,12}$")

# Major components of the map unit under the point, largest share first, with NRCS's own
# rating of each for septic tank absorption fields (Not / Somewhat / Very limited).
QUERY = """
SELECT TOP 5 mu.muname, c.compname, c.comppct_r, c.drainagecl, mu.farmlndcl, c.hydgrp,
  (SELECT TOP 1 ci.interphrc FROM cointerp ci
   WHERE ci.cokey = c.cokey AND ci.mrulename = 'ENG - Septic Tank Absorption Fields'
     AND ci.ruledepth = 0) AS septic,
  c.frostact, c.rsprod_l, c.rsprod_r, c.rsprod_h,
  (SELECT TOP 1 e.ecoclassid FROM coecoclass e WHERE e.cokey = c.cokey
     AND e.ecoclasstypename LIKE 'NRCS%' ORDER BY e.ecoclassid) AS ecosite,
  aum.cropname AS aum_crop, aum.nonirryield_l AS aum_l, aum.nonirryield_r AS aum_r,
  aum.nonirryield_h AS aum_h,
  COALESCE(wheat.cropname, muwheat.cropname) AS wheat_crop,
  COALESCE(wheat.nonirryield_r, muwheat.nonirryield_r) AS wheat_bu,
  (SELECT TOP 1 sc.saverest FROM legend l JOIN sacatalog sc ON sc.areasymbol = l.areasymbol
     WHERE l.lkey = mu.lkey) AS saverest
FROM mapunit mu
INNER JOIN component c ON c.mukey = mu.mukey
OUTER APPLY (SELECT TOP 1 y.cropname, y.nonirryield_l, y.nonirryield_r, y.nonirryield_h
             FROM cocropyld y WHERE y.cokey = c.cokey AND y.yldunits = 'AUM'
               AND y.nonirryield_r IS NOT NULL ORDER BY y.nonirryield_r DESC) aum
OUTER APPLY (SELECT TOP 1 w.cropname, w.nonirryield_r FROM cocropyld w
             WHERE w.cokey = c.cokey AND w.cropname LIKE '%wheat%' AND w.yldunits = 'Bu'
               AND w.nonirryield_r IS NOT NULL ORDER BY w.nonirryield_r DESC) wheat
OUTER APPLY (SELECT TOP 1 m.cropname, m.nonirryield_r FROM mucropyld m
             WHERE m.mukey = mu.mukey AND m.cropname LIKE '%wheat%' AND m.yldunits = 'Bu'
               AND m.nonirryield_r IS NOT NULL ORDER BY m.nonirryield_r DESC) muwheat
WHERE mu.mukey IN (
  SELECT * FROM SDA_Get_Mukey_from_intersection_with_WktWgs84('point({lon} {lat})')
)
  AND c.majcompflag = 'Yes'
ORDER BY c.comppct_r DESC
"""


def cache_params(_settings: Settings) -> str:
    return "v3"  # v3: frost action, range production, pasture AUM, ecological site, wheat


async def query(client: httpx.AsyncClient, sql: str) -> list[dict]:
    """Run a Soil Data Access query; rows as dicts by column name ([] when nothing matched)."""
    body = {"format": "JSON+COLUMNNAME", "query": sql}
    res = check(await client.post(URL, json=body), "Soil Data Access")
    if "daily maintenance" in res.text[:500].lower():
        raise AdapterError(
            "USDA Soil Data Access is in its daily maintenance window "
            "(12:30-12:45 AM Central); reload after that"
        )
    data = json_of(res, "Soil Data Access")
    table = data.get("Table") if isinstance(data, dict) else None
    if not table or len(table) < 2:
        return []
    cols = table[0]
    return [dict(zip(cols, row, strict=False)) for row in table[1:]]


def _num(v) -> float | None:
    try:
        return float(v) if v not in (None, "") else None
    except (TypeError, ValueError):
        return None


def _survey_date(v) -> str | None:
    """SDA's "9/7/2026 4:46:36 PM" as 2026-09-07."""
    m = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{4})", str(v or ""))
    return f"{m.group(3)}-{int(m.group(1)):02d}-{int(m.group(2)):02d}" if m else None


async def ecosite_production(client: httpx.AsyncClient, ecosite: str) -> tuple | None:
    """(low, rv, high) total annual production in lb/acre of the ecological site's reference
    plant community (land use 1, state 1, community 1), or None. EDIT answers a retired site id
    with a page that names its new id: that's followed once."""
    m = ECOSITE.match(ecosite or "")
    if not m:
        return None
    url = f"{EDIT_URL}/{m.group(1)}/{ecosite}/1/1/1/annual-production.json"
    for _ in range(2):
        res = await client.get(url, headers={"User-Agent": USER_AGENT}, timeout=30,
                               follow_redirects=True)  # fmt: skip
        if res.status_code != 200:
            return None
        text = res.text
        moved = re.search(r"url='(https://edit\.sc\.egov\.usda\.gov/services/[^']+)'", text)
        if moved and text.lstrip().startswith("<"):
            url = moved.group(1)
            continue
        try:
            rows = res.json().get("annualProduction") or []
        except ValueError:
            return None
        total = next((r for r in rows if r.get("plantType") == "Total"), None)
        if not total or _num(total.get("rv")) in (None, 0):
            return None
        return (_num(total.get("low")), _num(total.get("rv")), _num(total.get("high")))
    return None


async def fetch(client: httpx.AsyncClient, lat: float, lon: float, _settings: Settings) -> Sourced:
    # lat/lon are validated floats, formatted here, so nothing user-typed reaches the SQL.
    rows = await query(client, QUERY.format(lat=f"{lat:.6f}", lon=f"{lon:.6f}"))
    if not rows:
        return sourced(
            None, SOURCE, note="No SSURGO soil survey here (unsurveyed area, water, or outside US)"
        )
    components = []
    used_edit = False
    for i, r in enumerate(rows):
        pct = r.get("comppct_r")
        prod = (_num(r.get("rsprod_l")), _num(r.get("rsprod_r")), _num(r.get("rsprod_h")))
        aum = _num(r.get("aum_r"))
        eco = (r.get("ecosite") or "").strip() or None
        eco_prod = None
        # The ecological site only where the survey has no production and no pasture yield,
        # for the three largest components (one small request each).
        if prod[1] is None and aum is None and eco and i < 3:
            try:
                eco_prod = await ecosite_production(client, eco)
            except httpx.HTTPError:
                eco_prod = None
            used_edit = used_edit or eco_prod is not None
        components.append(
            SoilComponent(
                map_unit=r.get("muname"),
                component=r.get("compname"),
                drainage=r.get("drainagecl"),
                farmland_class=r.get("farmlndcl"),
                hydrologic_group=r.get("hydgrp"),
                pct_of_map_unit=int(pct) if pct not in (None, "") else None,
                septic_rating=r.get("septic") or None,
                frost_action=r.get("frostact") or None,
                range_prod_low=prod[0],
                range_prod=prod[1],
                range_prod_high=prod[2],
                pasture_aum_low=_num(r.get("aum_l")),
                pasture_aum=aum,
                pasture_aum_high=_num(r.get("aum_h")),
                pasture_crop=r.get("aum_crop") if aum is not None else None,
                ecosite=eco,
                ecosite_prod_low=eco_prod[0] if eco_prod else None,
                ecosite_prod=eco_prod[1] if eco_prod else None,
                ecosite_prod_high=eco_prod[2] if eco_prod else None,
                wheat_bu=_num(r.get("wheat_bu")),
                wheat_crop=r.get("wheat_crop") if _num(r.get("wheat_bu")) is not None else None,
                survey_date=_survey_date(r.get("saverest")),
            )
        )
    return sourced(
        components,
        f"{SOURCE} · {EDIT_SOURCE}" if used_edit else SOURCE,
        note="Major components of the soil map unit at this point",
    )
