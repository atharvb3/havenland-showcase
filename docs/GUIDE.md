# Havenland: setup and feature guide

How to run Havenland locally and what every part of the app does. The overview is in the [README](../README.md); where things stand is in [STATUS.md](STATUS.md).

## Prerequisites

- Node 20+ (tested on 22) and Python 3.11+ (tested on 3.14)
- Optional free keys in `.env` (copy `.env.example`): `NREL_API_KEY`, `OPENTOPO_API_KEY`. The app runs without them, with fallbacks noted in the Site Card.

## First-time setup (PowerShell)

```powershell
copy .env.example .env          # then paste your free keys (optional)

cd api
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
cd ..\web
npm install
```

## Run

```powershell
.\dev.ps1                       # opens both servers in two windows
```

or by hand, in two terminals:

```powershell
cd api; .venv\Scripts\python -m uvicorn app.main:app --reload --port 8000   # http://127.0.0.1:8000/health
cd web; npm run dev                                                         # http://localhost:5173
```

The web dev server proxies `/api/*` to the API on port 8000. Pages:

- http://localhost:5173/ is the landing page.
- http://localhost:5173/app is the app (old `/#site=…` links still open it).
- `/report/<siteId>` is a printable land report.
- `/compare?sites=<id>,<id>` compares saved sites side by side.

No scan yet? `.\pipeline\fetch_sample.ps1` downloads a sample splat into `data/splats/`. On first use, the API also downloads GeoNames towns (~11 MB) into `data/places.tsv`.

**Local roads/water index (recommended, one-time, ~15 min):** `api\.venv\Scripts\python pipeline\build_osm_index.py` downloads OpenStreetMap extracts for the pilot states (AZ, ID, MT, WY, AR, MO) from Geofabrik and builds `data/osm_index.sqlite`. Inside those states, "nearest road / water" then answers locally in milliseconds. Elsewhere it falls back to the public Overpass API, which is often slow or down. Re-run it monthly to refresh, and add states by name (`... build_osm_index.py utah colorado`).

## One-time downloads (free)

```powershell
api\.venv\Scripts\python pipeline\fetch_assets.py      # ~90 MB: Poly Haven materials + furniture (CC0) for realistic buildings
api\.venv\Scripts\python pipeline\build_osm_index.py   # ~15 min: local roads/water for the pilot states
.\pipeline\fetch_sample.ps1                           # a sample splat for the Scan view
```

Without them the app still runs: buildings use plain colours and simple furniture, and nearest road/water fall back to the public Overpass API.

## Using it

1. **Map:** click anywhere. The Site Card fills in field by field, and every number shows its source and date (click the source line for details).
   - **How it fits** sits at the top. It runs pass / watch / fail checks for a home, growing food, solar, and cabins or a small community. Each check names its number, its rule, and its source.
   - Besides terrain, soil, sun, climate and nearby places, the card covers **Groundwater**: the nearest USGS-monitored wells and their latest depth to water, with dates.
   - It also covers **Hazards**: the FEMA flood zone, and the USDA Forest Service's yearly wildfire chance.
   - **Climate ahead** shows how the site's watershed (or county) is projected to change: days at or above 95 and 100 °F, nights at or below 32 °F, average high, precipitation, wettest day and longest dry spell, for the 2010s, 2050s and 2080s, on a lower and a very high emissions path. The figures are the Fifth National Climate Assessment's downscaled models (LOCA2), via the federal CMRA portal.
   - The NOAA station also gives **degree days** (heating and cooling, base 65 °F). The layout's Systems panel turns heating degree days into the heat the buildings need a year, from each plan's walls, glass, ceiling and volume with editable U-values and air changes, and the power a heat pump would use.
   - **Wind** comes from the nearest NOAA station with hourly normals (mostly airports): mean speed, calm share, the prevailing direction and a wind rose, with the windiest month. In 3D, **Analyze → Wind** lays the rose on the ground around the selected building.
   - **Earthquake design** (under Hazards): the USGS Seismic Design service's ASCE 7-22 values for homes on untested soil: the seismic design category and the design accelerations an engineer starts from.
   - **Growing season** comes from the nearest NOAA weather station with 1991–2020 normals: median last and first frost, frost-free days, and the USDA hardiness zone computed from that station's coldest night each year. The station's name, distance and elevation are shown with the numbers.
   - **Search** (top left) takes a place, an address, or typed coordinates (`34.59, -112.42`); places come from OpenStreetMap's Nominatim, coordinates never leave the browser.
   - **Elevation profile** (bottom left): click along a route (a driveway, a road, a path) and finish with a double-click or Enter. A chart shows the heights along it, the climb and descent, the overall grade, and the steepest 20 m stretch; moving over the chart marks the point on the map. Heights come from the open Terrain Tiles, read in the browser.
   - **Layers** (bottom left) adds the USGS satellite photo, **3D terrain** (the map tilts over true-scale elevation; right-drag to turn), hillshade, FEMA flood zones (zoom in past ~1:36,000 to see them), and the Forest Service's wildfire burn probability, each with the publisher's own legend. Wildfire tiles come through the API, which caches them in `data/tiles/`.
   - **Soil map** (bottom left) draws the USDA soil survey's (SSURGO) map units around the point, labelled with their symbols, coloured by NRCS's own rating for **septic fields**, a **house** without a basement, a **gravel road** or **ground-mounted solar**, or by drainage or farmland class. Hover a unit for its main soil and the reasons behind each rating (shrink-swell, depth to bedrock, slow water movement…). With a parcel drawn, the legend shows each class's share of it. The API caches each map (`data/soils/`).
2. **Save site:** name the point. It appears in *Saved sites* and as a pin. The URL (`#site=…`) reopens it after a reload.
   - **Parcel:** on a saved site, **Draw boundary** and click the parcel's corners on the map (click the first corner or press Enter to finish; Backspace undoes, Esc cancels), or **Import file** for a GeoJSON or KML outline (county GIS, Google Earth), or **Look up parcel** where a county, state or country publishes its parcels openly (30 US states statewide, 26 rural counties in states without a statewide layer, and 20 national or state cadastres abroad, from France and the Netherlands to Queensland and British Columbia; `GET /parcels/coverage` lists them, and [INTERNATIONAL.md](INTERNATIONAL.md) covers the countries): it previews the assessor's outline at the pin on the map, with the parcel number, the assessor's acreage beside the mapped acreage, the legal description and (Yavapai) the zoning code, and notes when the pin sits off the parcel, the outline has holes or more pieces, or the two acreages disagree. **Use this boundary** saves it with its source; owner names are never stored. **Listing** (under the parcel) keeps what the land listing says: its link, asking price and acres, as entered and dated. The API checks the acres against the assessor's (or the measured boundary) and works out the price per listed acre and per measured acre; the report and Compare page show them. For a listing that spans several parcels, **+ Neighbouring parcel** then a click on the parcel next door joins it to the boundary (their parcel numbers and assessor acres are combined). Place search reads a street address from published address points first (Yavapai County, Montana, Arkansas, Colorado, Utah, North Carolina, Vermont) (the house's own point), then OpenStreetMap, then the Census Bureau's geocoder; a search with no match in the US is asked again worldwide. See [REAL_LISTINGS.md](REAL_LISTINGS.md) for a run on real land listings. The panel shows the acreage and perimeter. These are computed from the drawing, not a survey. The boundary appears as a fence line on the 3D land, on the report's aerial photo, and in the *Parcel size* fit checks and the site brief. The API also measures the parcel's slope from USGS 3DEP (`/sites/<id>/parcel/slope`): the report lists its gentle / moderate / steep shares, and *Buildable ground* (acres under 15°) is checked for a home and for cabins. With a parcel, the septic check reads the whole parcel's soil map: it passes when about 1,000 m² (a field and its replacement) is on soil NRCS rates not limited for septic fields. The report adds a soils section (map and table) and, from the saved land layout, the well and septic setbacks, each building's pad earthworks, the trees in each fire zone and the heat the buildings need.
3. **Open 3D → Real land:** the real terrain around the site, in metres, with the sun where it really is (the **sun study** dock at the bottom picks the day, today or a solstice or the equinox, scrubs or plays it sunrise to sunset, and reads out the sun's height, bearing and hours of daylight; **Sun hours** (on free USGS land) maps the hours of direct sun on the ground for the chosen day within 120 m of the selected building or site point, shaded by the terrain, the mapped tree crowns and your buildings; computed in a background worker; **Sun path** draws the sun's arcs for the June and December solstices and the equinox over the selected building, with solar hours, a compass ring and the sun's position now). The parcel (±600 m) is in full detail. Coarser rings of the same data reach a real horizon about 24 km out. The parcel's trees stand in 3D where the canopy height map finds them.
   - **Contours** draws contour lines (an interval picked for the relief, heavier every fifth) and **Water flow** traces where rain gathers and runs: depressions filled, then each cell drains to its steepest neighbour (D8), and lines show channels draining at least 0.5 acre, heavier at 1 ha and 10 ha. Both are computed in the browser from the same elevation grid.
   - **Views** shows which land in the detailed square can be seen from the selected building's windows (or the site point) at eye height, with sight lines blocked by the ground and the mapped tree crowns, and how many hectares are in view.
   - **Fire zones** draws defensible-space zones around the placed buildings (0–5, 5–30 and 30–100 ft, as CAL FIRE and NFPA Firewise define them) and counts the canopy map's trees standing in each, next to the site's wildfire likelihood.
   - **Soils** drapes the same soil map on the land, with a key for the chosen rating.
   - **Slope** (toolbar) tints the parcel square by slope class (gentle under 8°, moderate 8–15°, steep 15–25°, very steep) from the same USGS elevation grid, and lists how much of the drawn parcel falls in each.
   - It's free by default: USGS lidar/10 m elevation with a ~0.3 m USGS aerial photo, cached per parcel. The first visit takes up to ~1 minute, while the photo and the horizon rings download. After that it loads from the cache.
   - **Google Photorealistic 3D Tiles** are optional: real 3D buildings and trees, streamed from Google. Billing has to be on in Google Cloud; check Google's current Map Tiles pricing, which has a monthly free allowance. To set it up:
     1. In Google Cloud Console, enable the **Map Tiles API** and create an API key. Restrict the key to that API, and to your site's HTTP referrers if you host the app.
     2. Put the key in `.env` as `GOOGLE_MAPS_API_KEY`, then restart the API. **Google 3D** becomes the default in the land menu, which shows this month's sessions.
   - **Spend guard:** the API hands out the key one counted session at a time; each opening of the Google land view is one session, logged in `data/google_3d_sessions.jsonl`. Past `GOOGLE_3D_MONTHLY_SESSIONS` (default 900) in a calendar month, the app shows the free USGS land instead. It also falls back if Google refuses the key, and says why under the credits. Google Cloud Console stays the source of truth for billing. In development, React mounts the view twice, so Google sees two root requests per opening (the guard still counts one).
4. **Lay out the place:** pick a block on the left, then click the ground. Buildings (house, cabin, commons, workshop, greenhouse) are full buildings at true size: walls, windows, roofs, and furnished rooms. **Well** and **Septic system** blocks (a tank and a nominal 9 × 18 m trench field) get a **Setbacks** list: well to tank (≥ 50 ft) and drain field (≥ 100 ft), the well uphill of the field, tank and field to buildings, both to the property line (inside the drawn parcel), and the field's slope; a selected well shows its 50 and 100 ft rings. These are rules of thumb; the county sets the real ones. Drag to move, use the gizmo to rotate, and press Delete to remove. **See inside** takes the roofs off. On real land, a selected building's **Ground** panel shows how far the ground falls across its pad and what levelling it takes: balanced cut and fill for a level pad, or the stem-wall height for a raised floor (from the elevation grid; not a survey). **Walk inside** puts you in the building at eye height: drag to look, WASD or the arrow keys to walk, Shift to hurry, and Esc to leave. Walls stop you; doorways don't. **Save layout** stores it per site. **Export 3D model (.glb)** at the bottom of the layout panel downloads the placed buildings (with rooms and furniture), props and trees as one glTF file in metres, y up, at their layout positions, for Blender, SketchUp (with a glTF importer) or any glTF viewer. The land isn't included. Homestead blocks: **Barn** (a 40 × 30 ft pole barn; its roof counts toward rain into the tanks), **Garden** (six 4 × 16 ft raised beds, counted in growing area), **Cistern** (buried, 10,000 gal, counted in water storage) and **Driveway** (20 m segments of 12 ft gravel that lie on the terrain; place several end to end; a setback check fails one that crosses the septic tank or field).
5. **Design a building:** select it, then **Design this building**.
   - **Describe it** ("3-bedroom home, open kitchen facing south, stucco and a metal roof") and click **Design new**, or **Revise this plan** for changes ("make bedroom 2 bigger"). A local AI model writes a short room brief (rows of rooms, north to south), the app lays out the exact plan from it (rooms always fill the footprint; doors and windows placed automatically), and every draft is checked before it's used.
   - **3 options** (the AI Architect) drafts three different designs for the description (say, one compact, one built around the sun, one roomier), each laid out and checked like a single design. They're compared side by side on what Havenland measures off each plan: floor area, rough cost, heat loss, south-facing glass and roofing, with the best on each marked. The model only supplies each option's one-line idea. **Use this one** takes it into the editor. On a CPU this takes several minutes.
   - **Edit the blueprint:** drag walls to resize rooms; use **+ Door / + Glass door / + Window** and click a wall; drag doors and windows along their wall; click a room or opening to edit it.
   - **Building settings:** wall height, roof type, pitch and direction, and materials (siding, stucco, brick, metal, glass…).
   - The 3D model updates as soon as the plan is valid. Undo and redo with Ctrl+Z / Ctrl+Y.
   - **IFC** downloads the building for BIM tools (Revit, ArchiCAD, Bonsai/BlenderBIM, FreeCAD): IFC4 walls with real openings, doors and windows filling them, the floor slab and a space per room; the roof as a sloped slab per face; on real land it is placed where it stands and the site is geo-referenced.
   - **DXF** (next to Undo/Redo) downloads the floor plan for CAD (AutoCAD, LibreCAD, QCAD…): walls, door swings, windows, room names and areas, overall dimensions; metres, north up, AIA layer names (A-WALL, A-DOOR, A-GLAZ…).
   - **Materials and rough cost** lists the plan's quantities (floor, slab, net wall areas, windows, roofing, drywall, insulation, doors) and prices finished space at $166/ft², the 2024 US median for custom homes (NAHB from the Census Survey of Construction, land excluded). A first look, not a bid.
6. **Scan:** the 3D tab's other view shows a site's Gaussian-splat scan (put a `.spz`/`.ply` in `data/splats/`; see [pipeline/README.md](../pipeline/README.md)). Scan layouts are separate from land layouts. If a scan isn't metric, set **Block scale**; if the auto ground is off, drag **Ground height**.
7. **Sandbox:** the third tab. Build for fun on a flat gravel plot (or a sample splat) with no site, no location, and no data calls. Builds save like site layouts. **Share** makes a link that holds the whole build (compressed into the link itself; nothing is uploaded): whoever opens it gets their own copy to remix.
8. **Systems:** with a site's land layout open, the layout panel sizes water and power:
   - rain off the roofs (roof area × the site's measured rainfall) against what the bedrooms' people need;
   - tank storage in days;
   - placed solar (NREL PVWatts) against the homes' use.

   Every assumption is listed with its reason and is editable.

   **Year round, month by month** runs the layout through a normal year from the NOAA station's 1991–2020 monthly normals: rain into the tanks against water use (when the tanks run dry and how much a well or hauling must supply), and PVWatts' monthly solar against household electricity plus a heat pump's heating and cooling (which months fall short). What-ifs: a drought year at half the rain, a colder winter, a hotter summer. **Size a battery and generator** (on a site with solar placed) runs the same year hour by hour: PVWatts hourly solar against the household's hours from NREL's End-Use Load Profiles for the county (the first time in a county downloads ~28 MB, kept in `data/loadprofiles/`), for battery sizes from 5 to 100 kWh: how much a generator must still supply, for how many hours, and where more battery stops helping. The land layout panel also has **Export site plan (.dxf)**: every building's floor plan where it stands, the well, septic, tanks, solar and the parcel line.
9. **Permit packet** (in a site's actions) opens a printable drawing set for a licensed professional to review and stamp: a cover with the sheet index, the site plan (the development area, a key plan of the whole parcel, north arrow, scale bar) with the setback checks, a floor plan per building with tagged doors and windows and its door, window and room schedules, and the site conditions a plan reviewer asks about, each with its source. Print it to PDF: one sheet per landscape page. It is not a permit application, a survey or an engineered design, and says so.
10. **Land report and comparison:** **Land report** (in a site's actions) opens a print-ready page: the aerial photo, fit checks, every number with its source, the plan's systems, and a verify-in-person list. With two or more saved sites, **Compare side by side** puts them in columns.
10. **Site brief:** a one-page plain-English summary from a local Ollama model (free). Every number in it is checked against the site data.

**Theme:** Havenland follows your system's light or dark setting; the button at the top right picks Auto, Light or Dark (kept in this browser). The land report and the permit packet stay light: they're made to print.

### Local AI (free)

The site brief and the building designer use [Ollama](https://ollama.com) on this machine. By default they pick the largest chat model installed. In `.env`:

- `OLLAMA_MODEL=qwen3:4b` picks a model (small models are faster; large ones design better).
- `OLLAMA_NUM_GPU=0` keeps it on the CPU (slower; leaves the GPU free for other work).

## Checks

```powershell
cd api; .venv\Scripts\python -m pytest; .venv\Scripts\ruff check .
cd web; npm run typecheck; npm run lint; npm test
api\.venv\Scripts\python -m pytest pipeline\tests
```

## Layout

```
api/        FastAPI: data adapters, land (elevation + imagery), plans + AI drafting, sites + layouts
web/        React app: map, site card, 3D (real land, scans, sandbox), building designer
pipeline/   Offline capture → Gaussian splat guide and scripts
data/       Local state (gitignored): splats/, *.sqlite
docs/       Guides, status, accuracy, research
```
