# Free data sources for the gaps (researched 2026-11-07)

Five research passes, each tested live. Details per topic:

- `parcels.md`: every county parcel layer found, with its URL, fields and flags.
- `licences.md`: VA, FL, TX, VT in full, plus the TDLR filter.
- `licences-batch-a.md`, `licences-batch-b.md`, `licences-batch-c.md`: the other states.

Personal names and personal email addresses were removed from these notes.

**Built 2026-11-07 (round AF):**
- the NCEI 100-year AFI and SSURGO frost action;
- grazing from SSURGO, EDIT and the NRPH;
- staples from ERS, NASS, AH-697 and Penn State;
- 9 Missouri, 34 Illinois and 6 Kansas parcel counties;
- Vermont trades;
- Texas architects and engineers (a local roster).

**Built 2026-11-07 (round AG):** SCAN and SNOTEL frost brackets; Minnesota's depths by county.

**Built 2026-11-07 (round AH):** the NCRFC frost reports; Indiana's depths by county (Oregon has none: its counties set it by elevation); the broiler's ready-to-cook weight (NASS Poultry Slaughter 2025: 5.01 lb); St. Clair IL parcels (acres unknown: its acreage is the outline's); more licence states.

Still open: the NASS key and the FCC pipeline (both need Atharv's sign-ups).

## Frost depth

There is no free national dataset of frost depth or of code footing depth.

- **NOAA NCEI 1981–2010 air freezing index return periods** (5,600 stations, public domain,
  static files: `ncei.noaa.gov/data/normals-old/1981-2010/supplemental/products/air-freezing-index/`).
  - NCEI: use the 100-year value for frost-protected shallow foundations (IRC R403.3 and ASCE 32).
  - Live: Trident MT, 9 km from Three Forks, 1,811 °F-days; Prescott AZ 186; Mountain Home AR
    992.
  - The app's own per-winter AFI (ERA5) isn't this design value.
- **NRCS SCAN / SNOTEL soil temperature** at 2, 4, 8, 20 and 40 in. AWDB REST, no key.
  - The deepest sensor below freezing each winter gives an observed bracket. Table Mountain
    SCAN, near Three Forks: frozen to at least 8 in and under 20 in in 8 of 9 winters.
  - Use only when a station is near (about 50 km) and at a similar height.
- **USCRN soil temperature** (5 to 100 cm): sparse; second to SCAN.
- **NWS NCRFC frost tubes:** measured frost depth, Midwest only (WI, MI, MN, IL, IA), not
  quality-controlled.
- **SSURGO `component.frostact`** (frost-heave potential): a new field from the soil survey the
  app already reads.
- **State code depths:** Minnesota Rule 1303.1600 sets 5 ft (Zone I) and 3.5 ft (Zone II) by
  county. Indiana and Oregon reportedly list depths by county (not verified: the ICC site
  refused automated reads). Elsewhere the depth is set by the town or county.
- **Computed depth** (modified Berggren, US Army TM 5-852-6): possible from the AFI and SSURGO
  soil properties, but very sensitive to snow and sod cover. Last, and labelled as an estimate.

**Build order:**
1. The NCEI 100-year AFI with the IRC R403.3 context and "frost line set locally".
2. SSURGO frost action.
3. The SCAN observed bracket.
4. Minnesota's table.
5. The Midwest frost tubes.

## Livestock stocking rates

- **SSURGO** (Soil Data Access, already used):
  - `component.rsprod_l/r/h` is range production in lb/acre/year, mostly in the West: 83% of
    Montana's major components, 57% of Arizona's.
  - `cocropyld` with `yldunits = 'AUM'` is pasture in animal-unit months per acre, mostly in
    the East: 73% in Arkansas, 72% in Tennessee.
  - `coecoclass` is the ecological site.
- **NRCS EDIT ecological sites** (`edit.sc.egov.usda.gov/services/...`, no key, follow
  redirects): annual production by ecosite when SSURGO has none. Prescott's reference community
  gives 392 / 905 / 1,555 lb/acre. EDIT has no structured stocking rates.
- **NRCS National Range and Pasture Handbook** (190-645-H, 2022), the published constants:
  - 30 lb air-dry forage a day per animal unit.
  - Animal-unit equivalents in Table H-12: horse 1.25, sheep 0.20, goat 0.15.
  - Harvest efficiency: range 25%, pasture 30%.
- **Method:** AUM/acre = production × 0.25 ÷ (30 lb × 30.4 days), weighted by each component's
  share. Pasture AUM is used as published. Results at the test points:
  - Three Forks: about 0.33 AUM/acre.
  - Mountain Home tall fescue: 5.5 AUM/acre, about 2.2 acres per cow for a year.
- Every result is labelled "reference / high-management estimate, normal year, not a lease
  rate", with the unfavourable and favourable range. Where there's no value: unknown, ask the
  county extension office.
- Not used: Rangeland Analysis Platform (custom terms).

## Food staples (grain, eggs, meat, milk)

- **Per person per year: USDA ERS Food Availability and Loss-Adjusted Food Availability**
  (CSV, public).
  - Wheat flour 132.9 lb (93.6 after losses), eggs 279.6, beef 84.0 lb carcass, chicken 113.1,
    fluid milk 134.4 lb.
  - Latest years are 2021–2022. The fresh-potato row appears twice: check it before use.
- **Per acre, site-specific:** SSURGO `cocropyld` (wheat, corn and others), patchy coverage.
- **Per acre, county average:** USDA NASS Quick Stats API. Needs a **free key**; the API only,
  since the website's robots.txt forbids crawling. Required notice: "This product uses the NASS
  API but is not endorsed or certified by NASS."
- **Per animal:**
  - NASS Chickens and Eggs 2025: 288 eggs per layer a year.
  - NASS Livestock Slaughter 2025: dressed weights, cattle about 870 lb, hogs 217, sheep 64.
  - Both are commercial animals; homestead results usually run lower, and the app must say so.
- **Homestead figures:** Penn State Extension.
  - Dairy goats, milk per lactation: Alpine 2,715 lb, Nubian 2,018, Nigerian Dwarf 795.
  - Rabbits: 25–50 kits per doe a year.
  - Meat goats: 1.9–2.3 kids per doe.
  - Cite with attribution; don't copy whole tables.
- **Unit conversions:** USDA ERS AH-697 (wheat 60 lb/bu, corn 56, oats 32).

## Broadband

- **FCC Broadband Data Collection, as a pipeline:** state files twice a year. Needs a **free
  FCC account and API token**.
  - Columns: provider, technology, maximum advertised down and up, low latency, census block and
    H3 resolution-8 hexagon. No coordinates.
  - Index by hexagon into SQLite like the OSM index; a point looks up its hexagon (about
    0.7 km²).
  - Rough sizes: Montana 3.2M rows, Arizona 22M, the whole US 844M.
  - Required notice: "This product uses the FCC Data API but is not endorsed or certified by
    the FCC."
  - Shown as "providers' own claims to the FCC, for homes in this area, not this parcel".
  - Don't use the FCC Fabric (addresses), which needs a paid licence for commercial use.
- **FCC Form 477 (June 2021):** public domain, no key, by census block. Stale, so a fallback
  labelled 2021.
- **Census ACS B28002:** households with a subscription, not availability. Needs a free key.
- **Not usable:**
  - Ookla open data: CC BY-NC-SA, non-commercial.
  - Esri's Living Atlas copy of the BDC: Esri licence.
  - Arizona's state map: Fabric addresses, no licence stated.
  - M-Lab: CC0, but its current data needs BigQuery; optional.

## Parcels: about 140 more county layers

None of these services state terms. Check each county's own disclaimer before a paid launch.
Full table: `parcels.md`.

- **Missouri:**
  - No open statewide layer.
  - 9 agency-hosted counties to add: Cape Girardeau, Washington, Cole, Buchanan, Callaway,
    Christian, Osage, Saline, Warren.
  - Stone once its date is confirmed.
  - Vendor and personal copies (Lafayette, Shannon, Webster, New Madrid) only after asking the
    county.
  - Not Howell: anyone can edit that layer.
- **Illinois:**
  - No statewide layer.
  - About 38 rural county-run layers with acres, several sharing field names.
  - Hold until the county is asked: copies hosted by vendors (Magnasoft, Devnet, Bruce Harris &
    Associates).
  - Not reachable: Bruce Harris's own server (expired certificate).
- **Kansas:**
  - The state's DASC service, already used, also holds Chautauqua and Gray.
  - Its ORKA service adds Cheyenne, Rawlins, Sherman and Thomas, without acres.
- **Iowa, Kentucky, South Dakota:** about 30 more counties between them, to check one by one.

## Licence records

- **Fixed 2026-11-07:** Texas TDLR's dataset holds every TDLR licence (cosmetologists, tow
  trucks). Builders now match construction trades only, and apprentices and trainees count
  nowhere (TX, CO, CT).
- **To add, in this order:**

  | State | Kinds | Source |
  |---|---|---|
  | TX | architect, engineer | TBAE and TBPELS rosters, daily |
  | VT | trades | Socrata `cy8e-89cz`, ODbL |
  | VA | builder, agent, architect, engineer | DPOR regulant lists, every 5 business days |
  | FL | builder, agent, architect | DBPR extracts, weekly |
  | CA | builder, agent, architect, engineer | CSLB, DRE and DCA |
  | MN | builder | DLI export, nightly |
  | AZ | agent | ADRE |
  | MI | agent, architect, engineer | LARA |
  | NJ, NV, AL | various | terms unverified |

- Most of these are bulk files: download into `data/`, keep only number, type, status, expiry
  and name, and drop addresses and emails.
- Not available openly: WI, UT, ID, MT, NC, TN, SC, GA, KY, MO and others (lookup pages only,
  CAPTCHAs, or paid). SC's roster form forbids "commercial solicitation".

## Decisions for Atharv

1. **Open-Meteo** (the app's evaporation and per-winter AFI today): its free API is for
   non-commercial use only. Before a paid launch, either buy its commercial plan (ask first) or
   move to ERA5 from Copernicus (free) and NOAA.
2. **Free sign-ups that unlock data:**
   - an FCC account and token (broadband);
   - a NASS Quick Stats key (county yields);
   - a Census API key (subscription rates, optional).
3. **ODbL share-alike** (Vermont's trades, like Illinois already): fine for checks, but a
   database built from it would have to be shared alike.
4. **County parcel layers with no stated terms:** ask, or accept the risk, before a paid launch.
