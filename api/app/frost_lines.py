"""Footing depths for frost that a state sets by county in its own building code.

Most states leave the frost line to the town or county building department (IRC Table
R301.2(1)), and no national dataset has it. A few set it by county in rule; those are typed in
here from the rule's own text, with its citation and the date it was read:

- Minnesota Rules 1303.1600: Zone I 5 ft, Zone II 3½ ft.
- Indiana, 675 IAC 14-4.4-5 (the 2020 Indiana Residential Code's Table R301.2(1)): 24, 30 or
  36 in by county. Reviewed for readoption in 2025 (LSA #24-566) and still in force.

Oregon was looked at (2026-11-07) and has no county table: its counties and cities set the depth,
mostly by elevation, and they differ.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class CodeDepth:
    depth_ft: float
    zone: str | None
    county: str
    rule: str
    url: str
    published: str  # the rule text's own publication or effective date
    read: str  # when it was read for this table
    note: str


@dataclass(frozen=True)
class StateTable:
    state: str  # two letters
    rule: str
    url: str
    published: str
    read: str
    note: str
    box: tuple[float, float, float, float]  # south, west, north, east: around the state
    counties: dict[str, tuple[str | None, float]]  # key -> (zone, depth ft)


def _names(text: str) -> list[str]:
    return [n.strip() for n in text.split(",")]


def _key(name: str) -> str:
    """ "St. Louis" and Census's "St. Louis" or "Saint Louis", "Lac qui Parle" in any case."""
    k = " ".join(name.lower().replace(".", "").split())
    return k.replace("saint ", "st ")


# Minnesota Rules 1303.1600 subpart 1, verbatim county lists.
MN_ZONE_I = (
    "Aitkin, Becker, Beltrami, Carlton, Cass, Clay, Clearwater, Cook, Crow Wing, Douglas, Grant, "
    "Hubbard, Itasca, Kanabec, Kittson, Koochiching, Lake, Lake of the Woods, Mahnomen, Marshall, "
    "Mille Lacs, Morrison, Norman, Otter Tail, Pennington, Pine, Polk, Red Lake, Roseau, "
    "St. Louis, Todd, Traverse, Wadena, Wilkin"
)
MN_ZONE_II = (
    "Anoka, Benton, Big Stone, Blue Earth, Brown, Carver, Chippewa, Chisago, Cottonwood, Dakota, "
    "Dodge, Faribault, Fillmore, Freeborn, Goodhue, Hennepin, Houston, Isanti, Jackson, "
    "Kandiyohi, Lac qui Parle, Le Sueur, Lincoln, Lyon, McLeod, Martin, Meeker, Mower, Murray, "
    "Nicollet, Nobles, Olmsted, Pipestone, Pope, Ramsey, Redwood, Renville, Rice, Rock, Scott, "
    "Sibley, Sherburne, Stearns, Steele, Stevens, Swift, Wabasha, Waseca, Washington, Watonwan, "
    "Winona, Wright, Yellow Medicine"
)
# 675 IAC 14-4.4-5, Table R301.2(1), the "Foundation" column (note c: "the minimum depth, in
# inches, from the finish grade to the bottom of the footing"), grouped by depth.
IN_24 = (
    "Bartholomew, Brown, Clark, Clay, Crawford, Daviess, Dearborn, Decatur, Dubois, Floyd, "
    "Franklin, Gibson, Greene, Harrison, Jackson, Jefferson, Jennings, Knox, Lawrence, Martin, "
    "Monroe, Ohio, Orange, Owen, Perry, Pike, Posey, Ripley, Scott, Spencer, Sullivan, "
    "Switzerland, Vanderburgh, Vigo, Warrick, Washington"
)
IN_30 = (
    "Blackford, Boone, Clinton, Delaware, Fayette, Fountain, Grant, Hamilton, Hancock, Hendricks, "
    "Henry, Howard, Jay, Johnson, Madison, Marion, Montgomery, Morgan, Parke, Putnam, Randolph, "
    "Rush, Shelby, Tippecanoe, Tipton, Union, Vermillion, Warren, Wayne"
)
IN_36 = (
    "Adams, Allen, Benton, Carroll, Cass, DeKalb, Elkhart, Fulton, Huntington, Jasper, Kosciusko, "
    "LaGrange, Lake, LaPorte, Marshall, Miami, Newton, Noble, Porter, Pulaski, St. Joseph, "
    "Starke, Steuben, Wabash, Wells, White, Whitley"
)

TABLES: dict[str, StateTable] = {
    "27": StateTable(
        state="MN",
        rule="Minnesota Rules 1303.1600",
        url="https://www.revisor.mn.gov/rules/1303.1600/",
        published="2015-01-23",
        read="2026-11-07",
        note=(
            "The minimum footing depth for frost unless an engineer competent in soil mechanics "
            "determines otherwise; less may be permitted on an engineer's evidence."
        ),
        box=(43.49, -97.24, 49.39, -89.48),
        counties={_key(n): ("Zone I", 5.0) for n in _names(MN_ZONE_I)}
        | {_key(n): ("Zone II", 3.5) for n in _names(MN_ZONE_II)},
    ),
    "18": StateTable(
        state="IN",
        rule="675 IAC 14-4.4-5 (2020 Indiana Residential Code, Table R301.2(1))",
        url="https://www.in.gov/dhs/fire-and-building-safety/fpbsc-rules/",
        published="2019-12-26",
        read="2026-11-07",
        note=(
            "The minimum depth from finish grade to the bottom of the footing (the table's note "
            "c). R403.1.4.1 also allows a frost-protected shallow foundation, ASCE 32, or solid "
            "rock instead."
        ),
        box=(37.77, -88.10, 41.77, -84.78),
        counties={_key(n): (None, 2.0) for n in _names(IN_24)}
        | {_key(n): (None, 2.5) for n in _names(IN_30)}
        | {_key(n): (None, 3.0) for n in _names(IN_36)},
    ),
}
MN = TABLES["27"].counties  # kept for tests and callers


def in_a_table_state(lat: float, lon: float) -> bool:
    return any(s <= lat <= n and w <= lon <= e for s, w, n, e in (t.box for t in TABLES.values()))


def code_depth(county: dict | None) -> CodeDepth | None:
    """The rule's depth for a Census county (its STATE fips and BASENAME), or None."""
    if not county:
        return None
    table = TABLES.get(str(county.get("STATE")))
    if table is None:
        return None
    name = str(county.get("BASENAME") or "")
    hit = table.counties.get(_key(name))
    if hit is None:
        return None
    zone, depth = hit
    return CodeDepth(
        depth_ft=depth,
        zone=zone,
        county=f"{name} County, {table.state}",
        rule=table.rule,
        url=table.url,
        published=table.published,
        read=table.read,
        note=table.note,
    )
