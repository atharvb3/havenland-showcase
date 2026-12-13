# Havenland: where things stand

Snapshot of the private repo, December 2026.

There are three parts:

1. What's built.
2. What's left for you to test on your machine.
3. What's left to build overall.

The session-by-session log and the long-range plan are kept in the private repo.

**Health check:**
- 967 API tests and 539 web tests, all passing (2026-11-07, round AH: NWS frost reports, Indiana's frost line, broiler weight, St. Clair IL parcels, licence rosters for VA, FL, MN, CA, AZ, NV, AL, MI and NJ; round AG: measured soil freezing, Minnesota's frost line, staples and paddock checked in the browser; round AF: design freezing index, frost heave, grazing, staple foods, 49 more parcel counties, Texas and Vermont licence records; round AD: designer licences, review fixes). Brief accuracy: docs/AI_ACCURACY.md. Launch checklist: docs/DEPLOY.md. Local road and water index: 17 states (state outlines, not boxes).
- Run everything on one localhost: `.\serve.ps1` (http://localhost:8080); accounts and settings at /settings.
- `ruff`, `eslint`, `tsc` and `prettier` are clean.
- About 155 commits since the Oct 8 rebuild.
- **Measured accuracy** (`api/tests/test_acres_audit.py`, 2026-10-30): over 103 recorded parcels in 40-odd jurisdictions, the app's mapped acreage is within 2% of the assessor's for 67%, within 5% for 78%, median error 1.1%. The rest are multi-piece parcels (the largest piece is drawn and the rest reported) or records counting land elsewhere; a gap over 10% is flagged on the record. No other figure in the app has a measured error yet: each shows its source instead.

---

## 1. What's built

### Roadmap tier status

| Tier | Status |
|---|---|
| **1 · Site Lens** | Done, except a real phone scan of a site. The 1–5M-splat frame rate passed on the RTX 5090 on 2026-10-26 with a public 4.4M-splat scan. |
| **2 · Land Intelligence** | Mostly done, including Ask the ordinance (answers quoted from the code, for the four places with ordinance text). Paid reports wait for the legal steps. |
| **3 · Design Studio** | About ¾ done: the editor, AI Architect, systems sizing, takeoff and shareable remixes. Retail furnishing and remodel scans aren't started. |
| **4 · Simulation & Handoff** | Mostly done: year-round balance, DXF/IFC export, the permit packet, and the build board (stages, dated updates with photos, and change orders, shared by the owner and the builder). Survey-grade capture isn't started. |
| **5–7 · Connect, Market, Platform** | Started, with no money: accounts, the directory with checked licences, listings with photos and their full record (land report, drawing set, 3D plan, build record), messages, projects and bids, email alerts. Payments and any fee wait for legal review. |

### Land data (every number carries its source and date; unknowns say why)

- **Site card:**
  - elevation (USGS 3DEP);
  - slope (OpenTopography 10 m, or the Open-Meteo 90 m fallback);
  - soils (NRCS SSURGO);
  - solar (NREL PVWatts);
  - climate (ERA5 10-year, NOAA 1991–2020 normals);
  - roads, water and the nearest town (OSM / GeoNames);
  - flood zone (FEMA NFHL);
  - wildfire (USFS);
  - groundwater (USGS wells);
  - growing season and hardiness zone;
  - future climate (LOCA2 / CMRA);
  - wind (NOAA hourly normals);
  - seismic design category (USGS ASCE 7-22).
- **Parcel lookup** (the **Look up parcel** button):
  - **US statewide:** Montana, Arkansas, Colorado, North Carolina, Vermont, Utah, Washington, Wisconsin, Indiana, New York (38 sharing counties), Virginia, Delaware, Maryland, New Jersey, West Virginia, Massachusetts, Connecticut, Maine (sharing towns and the Unorganized Territory), New Hampshire, Nebraska, Texas (StratMap, through `/identify`), Florida, Hawaii, Mississippi (tax year 2024), North Dakota, Ohio (county data current to 2023), Wyoming. Partial: Idaho (13 counties), Tennessee (86 of 95; public, non-commercial use), Minnesota (59 opt-in counties of 87).
  - **US counties:** Yavapai, Mohave, Cochise, Navajo, Coconino and Apache AZ; Nevada, Humboldt, Mendocino, Siskiyou, Placer, El Dorado and Shasta CA; Josephine and Klamath OR; Kenai and Fairbanks AK; Valencia and Luna NM; Washoe NV; Pennington SD; Marquette MI; Bradford PA; Union and Atkinson GA; Beckham OK. Since 2026-10-30 every state and DC has at least some coverage: 27 Oregon counties plus OWRD's 13-county view, 18 Missouri counties plus the Lake of the Ozarks, the District of Columbia, and 47 counties, parishes and towns across AL, SC, IL, IA, KS, KY, LA and RI. Still no open statewide layer for Oregon, Missouri, New Mexico, Kansas, Iowa, Georgia, Alabama, South Carolina, Kentucky, Illinois, Louisiana, Rhode Island, Michigan, Pennsylvania, South Dakota or California; about 70 rural Missouri counties are on one vendor's token-only servers; Nevada's statewide layer can't be shared.
  - **Abroad** (20 cadastres, `app/cadastres.py`): France, Netherlands, Poland, Spain, Czechia, Germany (NRW, Brandenburg, Hessen, Berlin), Estonia, Portugal (partial), Flanders, Norway, Switzerland, New Zealand, Australia (Queensland, NSW, ACT, Victoria), British Columbia. See `docs/INTERNATIONAL.md`.
  - **What you get:** the outline, parcel number, the assessor's (or register's) acres beside the mapped acres, the legal description, zoning and land use where given, and a link to the record.
  - **Privacy:** owner names are never stored.
- **Neighboring parcel:** joins the lot next door, for listings that span several parcels.
- **Address search:**
  - Official address points are used first in seven places, so the pin lands on the house itself.
  - Otherwise OpenStreetMap, then the Census geocoder.
  - Approximate matches are flagged.
- **Listing details:** the listing's link, price and acres. The app checks the acres against the assessor's figure and works out price per listed acre and per mapped acre.
- **How it fits:** pass / watch / fail / unknown for a homestead, food, solar and cabins. Every check that isn't a pass has a rule-based **next step**, such as "ask for a perc test".
- **Buyer's summary** on the card and the report. It has a glossary, US units first and state-aware water-rights wording.
- **Parcel-wide analysis:**
  - a soil map with NRCS septic, dwelling, road and solar ratings;
  - septic siting;
  - slope shares and buildable acres.
- **Land report** (printable) and a **Compare** page. Compare shows price per acre, county acres, zoning, septic and flood, marks best and worst, and lists questions for the realtor.

### Design and simulation

- **3D:**
  - real terrain with a horizon and USGS aerial imagery (Google photorealistic tiles once a key is set);
  - realistic trees;
  - sun study, sun path and sun-hours map;
  - wind rose, slope, contours and water flow;
  - viewshed, fire zones and an elevation profile.
- **Layout:** houses, cabins, a commons, workshop, greenhouse, solar rows, tanks, a well and a septic system. Each block shows:
  - setbacks;
  - gravity (tank below the house, field below the tank);
  - the soil under the drain field;
  - pad earthworks.
- **Building designer:**
  - rooms, doors and windows, roof types and materials;
  - furnished interiors you can walk through;
  - a validator with IRC warnings;
  - a materials takeoff and rough cost.
- **AI Architect** (local Ollama): describe the goal and get three plan options with measured tradeoffs.
- **Systems and year-round balance:**
  - **Water:** rain to the tanks, the well, a drought scenario, and winter freeze notes.
  - **Power:** PVWatts monthly output against household use (scaled by occupants, EIA RECS) and a heat pump (COP that changes with temperature).
- **Exports:**
  - GLB, with named nodes;
  - DXF floor plans and site plan (ezdxf audit clean);
  - IFC4 with property and quantity sets and gable walls (ifcopenshell: 0 issues).
- **Permit packet:**
  - a landscape drawing set drawn to scale;
  - title blocks, schedules and setbacks;
  - a site-conditions sheet;
  - readable on a phone.
- **Sandbox and share links:** remix a build from a link. A real-land layout shares as a building-only remix.

### Quality work this session

Five persona agents tested the app and reported:

| Persona | Role |
|---|---|
| Maya | First-time land buyer |
| Dale | Off-grid homesteader |
| Priya | Licensed architect |
| Sam | QA / data skeptic |
| Jordan | Phone, keyboard and screen-reader user |

Every P0 and P1 finding is fixed, and so are most P2s. Examples:

- A crash where USGS has no elevation coverage.
- Open ocean passing the "buildable" checks.
- Buildable acres larger than the parcel.
- Address search sending people to the wrong road.
- A flood zone that changed between visits.
- A drain field uphill of its tank that passed the setbacks.
- Drawings that disagreed on the building's size.
- A permit packet unreadable on phones.
- Contrast and keyboard-focus gaps.

The persona reports are in the session scratchpad, not in git.

---

## 2. What's left for you to test

Rough order: quick setup first, then the checks only your hardware or accounts can do.

### Setup (once)
1. `cd api; .venv\Scripts\pip install -r requirements.txt`. Requirements gained `rasterio` and others since your last install.
2. `cd web; npm install`. Adds `polygon-clipping`.
3. Put free keys in the repo-root `.env` (copy `.env.example`; `api/app/config.py` reads it from there):
   - **`NREL_API_KEY`** ([developer.nlr.gov/signup](https://developer.nlr.gov/signup/)). Without it, solar shows "unknown (rate limit)" after a few sites.
   - **`OPENTOPO_API_KEY`** (optional). Gives 10 m slope. This path has only been tested against a synthetic grid, so check it live.
   - **`GOOGLE_MAPS_API_KEY`** (optional, paid past the free tier). Turns on the photorealistic 3D tiles. Restrict the key to your HTTP referrers, and keep `GOOGLE_3D_MONTHLY_SESSIONS` under the free tier.
4. Optional:
   - `api\.venv\Scripts\python pipeline\build_osm_index.py` builds a local roads and water index, so Overpass outages don't blank road access.
   - `pipeline\fetch_assets.py` downloads the Poly Haven materials and furniture.

### Things only your machine can check
5. **RTX 5090 performance** (Tier 1 gate):
   - ~~a real 1–5M-splat scan at 60 fps~~: done 2026-10-26 with a public 4.4M-splat outdoor
     scan (Mip-NeRF 360 *garden*, 3DGS at 7k steps; a local benchmark only, not in the repo, as
     its host states no licence) attached to a scratch site in Scan mode. Orbiting averaged 176
     fps at 1920×1080 and 172 at 2560×1440 (Chromium's normal frame pacing); the slowest 1% of
     frames took 25–33 ms, and at most 15 of ~1,700 frames went over 33 ms. It loaded in 6–8 s.
     Your own site's scan is still item 6;
   - ~~real-land 3D, Sun hours, Walk inside~~: done 2026-10-26 on Atharv's RTX 5090 Laptop GPU
     (Chromium, ANGLE Direct3D 11, 1920×1080, vsync off), on *Win smoke Oak View* with its
     10-block homestead. Median and lowest of 8 one-second samples from the viewer's fps counter:
     real land orbiting 67 fps (min 61); Sun hours on 75 (min 60); walking inside the house 67
     (min 63). The land was ready 31 s after opening 3D.
6. **A real phone scan** of one site, through `pipeline/README.md`. Attach it to a site and run the Phase 1 and Phase 4 acceptance checks (blocks sitting on the scan, scale).
7. ~~**Ollama on the GPU**~~: done 2026-10-26 with `qwen3.8:27b` (17 GB, 100% on the GPU,
   8k context):
   - **Site brief:** 17.5 s warm (36.7 s with the model load). All 42 of its numbers matched the
     facts, none removed, first attempt.
   - **3 options** in the designer: 23.8 s, against 8½ minutes on the cloud CPU. Three valid plans
     on the first attempt (8, 8 and 9 rooms).
8. ~~**Windows:**~~ Done 2026-10-26 on Atharv's machine: all API, web and pipeline tests pass, the production build works, and the buyer flow runs against the live services. It found and fixed two Windows-only bugs (future climate crashed on pre-1970 dates; `dev.ps1` printed garbled arrows).

### Walk-throughs worth doing by hand
9. **Buyer flow:**
   - Search one of the real listings in `docs/REAL_LISTINGS.md` (e.g. *3655 W Oak View Ln, Prescott, AZ* or *12598 Old Coach, Three Forks, MT*).
   - Click **Look up parcel**, add the listing's price and acres, read the buyer's summary.
   - Open the **Land report** and print it.
   - **Compare** two or three sites.
10. **Neighboring parcel:** on *3044 Buford Cutoff, Mountain Home, AR*, join the lot next door and check that the combined acreage makes sense.
11. **Homestead flow:**
    - Open 3D on a real site. Place a house, a well and a septic system, then watch the gravity and soil rows in Setbacks.
    - Try "Move the septic field here".
    - Open **Year round**.
12. **Architect flow:**
    - Open a building in the designer and export the DXF and IFC. Open them in your CAD/BIM tool (e.g. Revit, ArchiCAD, BlenderBIM or FreeCAD).
    - Print the **Permit packet**, which should give one landscape page per sheet.
13. **Phone:** open the landing page, the app, a report and the packet on your actual phone.

### Things to sanity-check
- **Rough cost** went up about 4%: it's now priced on the outside-face floor area, which is correct.
- **Some older saved plans may now fail** the stricter checks (overlapping or tiny openings). The designer shows why, and export stays off until they're fixed.
- **Doors are now US stock sizes** (3′-0″ × 6′-8″, 2′-8″ bath doors, 6′-0″ sliding glass). Saved plans keep their old 0.9 × 2.1 m doors until edited; the designer's **Stock size** menu converts one.
- **Household electricity** is now scaled by occupants (EIA RECS 2020), so a one-bedroom cabin no longer counts as a full average home.

---

## 3. What's left to build

### Near-term (no accounts needed)
- ~~Editing real places~~: done 2026-10-27: shape the land (pads, ponds, holes, berms, clearings, planted trees, with cut and fill), the AI site editor (a described change carried out through the app's own tools), existing buildings from FEMA USA Structures (bring in, set storeys, add storeys, demolish), and removing things from a splat scan. Later the same day: designed buildings up to three storeys with a stair, split and merge rooms, graded driveways, surfaces (lawn, beds, gravel, paving, mulch, garden paths) and fences. Then remodel mode (existing vs proposed), a buildable-area map (setbacks, slope, FEMA floodplain, NWI wetlands) with impervious surface, lot splits with frontage, AI-placed drives, surfaces and fences, draggable path points, and drainage crossings on drives. Then (later still) layout versions with a side-by-side compare, a before view and a measure tool, whole-site earthworks with topsoil and a grading plan sheet (C-102), stormwater from roofs and paving for a NOAA Atlas 14 design storm with rain-garden sizing, passive-solar overhangs, stacked-plumbing and escape-window checks, and notes pinned on the land. Then culvert sizes at drive crossings, topsoil depth from the soil survey, a shared road for lots with minimum-size checks, noon sun on windows by month, a garage with overhead doors, and AI actions for notes and the shared road. The next round of editing features, with data sources and an order, is in `docs/EDITING_FEATURES.md`. Still open: the AI site editor's check on the full model with the GPU free; relighting new buildings to match a scan; the law layer (zoning, grading permits, driveway and fence rules) over all of it.
- ~~Well distance~~, ~~door hinge/hand toggle~~, ~~standard 6′-8″ door sizes~~ and ~~the property line in the site plan's detail frame~~: done 2026-10-26.
- ~~Permit packet: elevations, sections and a roof plan~~: done 2026-10-26 (sheet A-20x per building). Since then: an electrical plan per floor (E-10x) and a foundation plan per building (S-10x), 2026-10-28. Then a typical wall section per building (A-30x) and interior elevations of kitchens, baths and utility rooms (A-40x), 2026-10-29.
- ~~Battery and generator sizing~~: done 2026-10-26 (hourly PVWatts against NREL End-Use Load Profiles for the county; **Size a battery and generator** in Year round).
- ~~Homestead blocks: barn, garden beds, cistern, driveway~~: done 2026-10-26 (a 40 × 30 ft pole barn whose roof feeds the tanks, six raised beds counted in growing area, a buried 10,000 gal cistern counted in storage, 20 m gravel driveway segments that lie on the terrain, with a check that keeps them off the septic field).
- **More county parcel services:** done for Oregon and Missouri 2026-10-30, and a first set for every state that had none. Still thin: most of rural Missouri (token-only vendor), Illinois, and many counties in the partial states.
- ~~**Radon zone**~~: done 2026-10-28 from EPA's own county table (epa.gov/radon), on the site card under Hazards.
- ~~**Where should the house go?**~~: done 2026-10-30 (**House siting** in the 3D view's Analyze menu: every spot tried and scored on level ground, winter sun, the drive, trees, soil, septic and the well, with the best three explained and placed in one click).
- **Frost depth:** no free national dataset of frost depth or code footing depth exists (researched 2026-11-07, `docs/research/data-sources-2026-11/`). Built instead: NOAA NCEI's design (100-year) air freezing index at the nearest station, which sizes frost-protected shallow foundations (IRC R403.3), and NRCS frost-heave potential per soil. Since round AG: measured soil freezing at NRCS SCAN and SNOTEL stations within 50 km and 300 m of height (the deepest sensor below 32 °F each winter), and Minnesota's code footing depth by county (Rules 1303.1600). Since round AH: frost depth reported to the NWS North Central River Forecast Center (frost tubes, probes, diggers; about 300 upper-Midwest sites, 2004-2024, not quality-controlled, screened for impossible values and lone spikes) and Indiana's code depth by county (675 IAC 14-4.4-5: 24, 30 or 36 in). Oregon has no county table: its counties set the depth, mostly by elevation.
- ~~**Food check**~~: done 2026-10-29: beds and greenhouses against a household's vegetables, from University of Missouri Extension's planting guide (G6201: feet of row per person, spacing, days to harvest) and the site's frost-free days. Vegetables only; staples (grain, meat, eggs, dairy) still need a source. Staples since 2026-11-07: flour, eggs, meat and milk per person a year (USDA ERS), with the hens, animals, goats and wheat that raise them (NASS 2025, ERS AH-697, Penn State Extension), and wheat acres where the soil survey gives a yield.
- ~~Dark mode, and a pass over the remaining 10–11 px text~~: done 2026-10-26 (follows the system setting, or Auto / Light / Dark from the header; the land report and permit packet stay light as paper; app text is 11 px or more, the packet keeps its paper sizes).
- ~~**Zoning Q&A**~~: done 2026-11-02 as Ask the ordinance (each answer quoted from the code, with its page). More counties need their ordinance text added.

### Later tiers (need accounts, servers or payments; ask first, per the project rules)
- **Tier 2 business:** paid land reports, plans for brokers, and a public gallery for sandbox builds.
- **Tier 3:** remodel mode from a scan of an existing house, and furnishing with real retail products (affiliate links).
- **Tier 4:** survey-grade capture (drone LiDAR plus splats). ~~A project board for bids~~: done (projects and bids 2026-11-04; the build board 2026-11-06; design bids and materials quotes 2026-11-06).
- **Tiers 5–7:** the free parts of Connect and Market are built (see the tier table), including designers and suppliers in the directory (2026-11-06), change orders on the build board, and listings that link to their site's 3D scan. Left: payments, which wait for a lawyer; a real phone scan to attach.

### Known limits to keep in mind
- **Parcel outlines** are assessor maps, not surveys. Statewide maps can be coarse: Webber Rd's outline is a 5-corner box covering 12.4 of its 21.7 acres. The app flags gaps over 10%.
- **Public services can be slow or down:** USGS elevation is sometimes slow on a first load, Overpass is sometimes busy, and FEMA can answer empty. These are shown as "unknown, reload to retry" and not cached.
- **"Next steps" and setbacks** are general practice, not local code. The county and a licensed professional have the final word, and the app says so.
