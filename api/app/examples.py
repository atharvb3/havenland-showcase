"""Example people and listings for the directory and listings pages, so they show what they're
for before real people join. Every one is made up: no real person, business, licence or offer.
They carry example=True, the web app badges them "Example" wherever they appear, and a setting
hides them. Places are real rural areas (so "Open in Havenland" shows real land data there),
named only to the nearest town; nothing here is for sale.
"""

from app.market import Lister, Listing, Person

JOINED = "2026-10-31T12:00:00+00:00"
NOTE = "Example profile: made up to show the directory. Not a real person or business."
LNOTE = "Example listing: made up to show the listings page. Not for sale."


def _p(pid: str, name: str, type_: str, **kw) -> Person:
    about = kw.pop("about", "")
    return Person(id=pid, name=name, type=type_, about=f"{about} {NOTE}".strip(),  # type: ignore[arg-type]
                  joined=JOINED, example=True, messages=False, **kw)  # fmt: skip


EXAMPLE_PEOPLE: list[Person] = [
    _p("ex-p1", "Cedar & Quartz Homebuilding", "builder", state="AZ",
       area="Yavapai County: Prescott, Chino Valley, Skull Valley",
       trades=["General contractor", "Custom homes", "Straw bale", "Off-grid solar"],
       licence="EXAMPLE-ONLY", listings=1,
       about="Small crew building owner-designed homes on rural lots; we price from Havenland "
       "builder packages."),
    _p("ex-p2", "Highline Modular Set Crew", "builder", state="MT",
       area="Gallatin and Park counties",
       trades=["Modular and manufactured home setting", "Foundations", "Crane set"],
       licence="EXAMPLE-ONLY",
       about="Foundations and setting for modular and manufactured homes, including steep "
       "driveways."),
    _p("ex-p3", "Two Forks Well & Septic", "builder", state="AR",
       area="Baxter, Marion and Fulton counties",
       trades=["Well drilling", "Septic design and install", "Perc tests"],
       licence="EXAMPLE-ONLY",
       about="Perc tests, engineered septic systems and wells in the Ozarks."),
    _p("ex-p4", "Rowan Ellery", "agent", state="MT", area="Bozeman and the Gallatin Valley",
       brokerage="Example Land Realty", licence="EXAMPLE-ONLY", licence_state="MT", listings=2,
       about="Rural land and ranch agent; water rights and access are where I start."),
    _p("ex-p5", "Marisol Tenney", "agent", state="AZ", area="Central Arizona: Yavapai County",
       brokerage="Example Desert Properties", licence="EXAMPLE-ONLY", licence_state="AZ",
       listings=1,
       about="Buyer's and seller's agent for acreage, off-grid and horse property."),
    _p("ex-p6", "Okonkwo Family", "regular", state="ID", area="Treasure Valley",
       interests=["buying", "building"],
       about="Looking for 5 to 20 acres with a well, to build a small home and a shop."),
    _p("ex-p7", "Hal & June Brandt", "regular", state="AR", area="Mountain Home",
       interests=["selling"], listings=1,
       about="Selling the family hunting land; plans for a cabin are on the listing."),
    _p("ex-p8", "Priya Venkataraman", "regular", state="NC", area="Ashe and Watauga counties",
       interests=["buying"],
       about="Remote worker looking for a few wooded acres within an hour of a hospital."),
    _p("ex-p9", "Teo Marchetti", "regular", state="VT", area="Northeast Kingdom",
       interests=["selling", "building"], listings=1,
       about="Built our own place with Havenland's plans; now selling the lot next door."),
    _p("ex-p10", "Lindqvist Ames Architecture", "designer", state="MT",
       area="Southwest Montana", discipline="architect", firm="Lindqvist Ames Architecture",
       trades=["Custom homes", "Passive solar", "Permit drawings", "Site planning"],
       licence="EXAMPLE-ONLY", licence_state="MT",
       about="Small studio for houses on rural land: we start from the site's sun, slope and "
       "wind."),
    _p("ex-p11", "Juniper Draft Studio", "designer", state="AZ", area="Yavapai County",
       discipline="designer", firm="Juniper Draft Studio",
       trades=["Permit drawings", "ADUs and casitas", "Remodels"],
       about="Building designer: permit sets for homes, casitas and additions, from Havenland "
       "plans or your sketch."),
    _p("ex-p12", "Ozark Timber & Truss", "supplier", state="AR",
       area="North-central Arkansas and southern Missouri", firm="Ozark Timber & Truss",
       delivers=True, trades=["Lumber", "Roof trusses", "Metal roofing", "Post-frame kits"],
       about="Lumber yard and truss shop; we price from a Havenland bill of materials."),
    _p("ex-p13", "High Desert Off-Grid Supply", "supplier", state="AZ",
       area="Northern and central Arizona", firm="High Desert Off-Grid Supply", delivers=True,
       trades=["Solar and batteries", "Water storage", "Well pumps", "Composting toilets"],
       about="Solar, batteries, cisterns and pumps for places off the grid."),
]  # fmt: skip


def _lister(pid: str) -> Lister:
    p = next(x for x in EXAMPLE_PEOPLE if x.id == pid)
    return Lister(id=p.id, name=p.name, type=p.type, brokerage=p.brokerage, listed=True)


def _l(lid: str, pid: str, **kw) -> Listing:
    desc = kw.pop("description")
    return Listing(id=lid, lister=_lister(pid), created_at=JOINED,
                   updated_at=JOINED, example=True,
                   description=f"{desc}\n\n{LNOTE}", **kw)  # fmt: skip


EXAMPLE_LISTINGS: list[Listing] = [
    _l("ex-l1", "ex-p4", title="40 acres with a 1890s irrigation right", kind="land",
       price_usd=890_000, acres=40, lat=45.7297, lon=-110.8865, place="Bridger Canyon, MT",
       state="MT",
       description="Open meadow and aspen along a creek, county road frontage. Zoned "
       "Agriculture Exclusive: one home and one accessory dwelling."),
    _l("ex-l2", "ex-p4", title="Modular-ready 20 acres near Bozeman", kind="land",
       price_usd=525_000, acres=20, lat=45.75, lon=-111.15, place="Near Bozeman, MT",
       state="MT", description="Gentle slope, power at the road, wells nearby at 120-200 ft."),
    _l("ex-l3", "ex-p5", title="Off-grid acreage with plans for a straw-bale home",
       kind="land_with_plans", price_usd=129_000, acres=36, lat=34.505, lon=-112.69,
       place="Near Skull Valley, AZ", state="AZ",
       description="Level building site, views west. Comes with a Havenland layout: house, "
       "solar rows, cistern and septic."),
    _l("ex-l4", "ex-p1", title="Finished 2-bed cabin, built 2026", kind="home",
       price_usd=389_000, acres=5.2, lat=34.62, lon=-112.43, place="Near Prescott, AZ",
       state="AZ",
       description="Straw-bale cabin, 1,100 sq ft, solar with battery, rainwater and well. "
       "The full build record (land report, plans, materials) is with the listing."),
    _l("ex-l5", "ex-p7", title="Wooded hunting land with a cabin plan", kind="land_with_plans",
       price_usd=74_500, acres=18, lat=36.30, lon=-92.30, place="Near Mountain Home, AR",
       state="AR",
       description="Hardwoods and a wet-weather creek; perc test passed on the ridge. A cabin "
       "and septic layout are drawn."),
    _l("ex-l6", "ex-p9", title="Lot next to our self-built home", kind="land", price_usd=None,
       acres=3.1, lat=44.70, lon=-72.05, place="Northeast Kingdom, VT", state="VT",
       description="South-facing, town road, shared driveway easement. Price on request."),
    _l("ex-l7", "ex-p5", title="Horse property, 10 acres, under contract", kind="home",
       status="pending", price_usd=615_000, acres=10, lat=34.74, lon=-112.45,
       place="Chino Valley, AZ", state="AZ",
       description="Three-bed home, barn and arena; irrigation well."),
]  # fmt: skip
