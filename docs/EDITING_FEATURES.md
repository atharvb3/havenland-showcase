# Editing real places: what to build next (October 2026)

Havenland takes a real place (the land, the buildings on it, a scan) and lets people change
it without inventing detail. This list is the next round of that work: inside buildings, the
outside of buildings, the land around them, and the parcel itself. Laws come later (see the
last section). For now each feature records the numbers a rule will need, so the rules can
be added without rebuilding anything.

**Effort:** S = a session, M = two or three, L = a phase. **Data:** every source named is
free; anything with a licence to watch is flagged.

## Already built

- **Land:**
  - level a pad, dig a pond or hole, raise a berm, clear or plant trees;
  - grade a driveway to a set grade;
  - lay lawn, beds, gravel, paving or mulch; garden paths;
  - fences (wire, rail, board, deer);
  - hedgerows along a line.

  Every edit reports cut and fill, water held, material and length. Lines (drives, fences, paths, lot lines) can be reshaped by dragging their points. A drive flags where natural drainage crosses or runs along it.
- **Whole site:**
  - earthworks for every edit added up, with the topsoil to strip;
  - a grading plan sheet (C-102) in the permit packet;
  - stormwater from roofs and paving for a NOAA Atlas 14 design storm, and the rain garden that holds it;
  - a first culvert size where a drive crosses a drainage (Kirpich, Atlas 14, rational method, Manning);
  - topsoil depth from the soil survey under each edit;
  - swales and ditches (with where water would sit), retaining walls on a pad's sides, pools (fenced in one click), a fire-code hammerhead turnaround and parking at a drive's end;
  - erosion control: what covers disturbed ground afterwards, and silt fence along the downhill edges;
  - garden water for lawns and beds, month by month (FAO-56, Open-Meteo evapotranspiration);
  - notes pinned on the land ("big oak, keep"), in 3D and on the site plan sheet.
- **Viewing and comparing:**
  - layout versions, kept by name, opened (undoably) and compared side by side;
  - a before view: the land as mapped, without the layout;
  - a measure tool: distance on the map and over the ground, height, grade, area.
- **Buildings:**
  - designed buildings up to three storeys with a stair;
  - split and merge rooms;
  - doors, windows, materials and roof;
  - takeoff, DXF, IFC and the permit packet;
  - checks for stacked plumbing and bedroom escape windows (IRC R310.2 sizes);
  - passive solar: what the eave does for the sunny side's windows at the solstices' noons, month by month, and the depth that would shade them in summer and keep the winter sun;
  - a garage template and overhead garage doors (schedules, elevations, DXF, IFC);
  - accessibility checks (ICC A117.1 sizes), a finish schedule with paint, heating loads room by room with a heat-pump size;
  - gutters and downspouts, and the tank that carries the dry months (sequent peak on monthly rain);
  - the least outlets, switches, lights and smoke alarms by room; the attic's headroom; direct sun through each room's windows; panels on each roof face with PVWatts per face.
- **Existing buildings** (FEMA USA Structures): bring them in, set or add storeys, demolish.
- **Scans:** hide boxes; ground the scan never saw is drawn as a plain floor.
- **Remodel mode:** keep the building as it stands, change a copy, and see what changes: walls out (dashed) and in (marked) on the plan and the packet, rooms, doors and windows, storeys, and the takeoff difference.
- **Parcel:**
  - a buildable-area map: the parcel less a setback strip, steep ground, FEMA's 100-year floodplain and NWI wetlands with a buffer, plus the largest buildable piece;
  - an impervious-surface total;
  - easements for access or a utility, with how much crosses a neighbour's land;
  - phases: every block and edit tagged, each phase's quantities and building cost, and the view up to a phase;
  - lot splits with area, road frontage (OSM, and a drive marked as the lots' shared road) and buildable ground per lot, checked against your smallest lot and least frontage.
- **House siting** (2026-10-30): where a house could go and the best three spots, each explained: every few metres is tried as the centre at three turns (east–west, north–south, along the contours), kept off the Buildable map's exclusions, 10 ft clear of buildings and drain fields, and off drainage lines; then scored by the ground's fall across the footprint, direct sun on the shortest day past the hills, trees and buildings, the straight run to the nearest mapped road, the mapped trees it would clear, NRCS's dwelling rating, standing above the drain field, and the run to the well. A part with no data is left out and named. One click places the house template there, or moves the selected building.
- **AI site editor:** a local model picks from the app's own actions (now including driveways from the nearest road, surfaces and fences); the app measures and checks each step.

## Inside buildings (interior and remodel)

| Feature | Why it matters | Data / method | Effort |
|---|---|---|---|
| ~~**Remodel mode: existing vs proposed**~~ (built) | Remodels are priced on the change, not the whole house. Keep the "as built" plan, edit a copy, and show walls removed and added, rooms changed, and the quantity and cost difference. | Two plans per building; a diff of `deriveWalls` and `takeoff` | M |
| **Import a measured floor plan** | The only honest way to get an existing interior. A phone LiDAR room scan or a DXF becomes rooms, doors and windows. | Apple RoomPlan JSON (needs an iPhone or iPad with LiDAR), DXF import, IFC import | M–L |
| **Kitchens and baths as fixtures** | People remodel kitchens and baths most. Cabinets, appliances, toilet, tub and shower would be placed objects with the usual clearances shown. | The furnish catalogue (Poly Haven, CC0) plus clearance boxes | M |
| **Move furniture by hand** | Furniture is auto-placed today. Dragging it, with clear walkways shown, answers "does my sofa fit". | Existing furniture meshes | S |
| ~~**Finish schedule per room**~~ (built) | Floor, wall and ceiling finish per room, with areas to order (m² of tile, litres of paint). | Room clear areas (already measured) | S |
| ~~**Attic and loft rooms**~~ (headroom and the pitch a loft needs, built) | Turn roof space into rooms: usable floor where headroom is at least the set height, and dormers to add it. | Roof geometry (`roof.ts`) | M |
| ~~**Basement storey**~~ (the dig, a walkout, groundwater and soil, built; not drawn in 3D yet) | A storey below grade. Shows dig volume from the real ground, and warns from the soil and groundwater data already loaded. | Land edits (dig), SSURGO, groundwater adapter | M |
| ~~**Daylight per room**~~ (direct sun through each room's windows, solstices and equinox, built) | Hours of direct sun through each window over the year, from the sun model and the real horizon. | `sun.ts`, `sunhours.ts`, window geometry | M |
| ~~**Accessibility checks**~~ (built) | Door widths, turning circles and step-free entries, for ageing in place. Shown as warnings, like the stair check. | Plan geometry | S |

## Outside of buildings (exterior and additions)

| Feature | Why it matters | Data / method | Effort |
|---|---|---|---|
| **Measured roofs and heights for existing buildings** | Mapped buildings have no height in rural areas, so storeys are asked for. LiDAR gives the real roof height and shape: measured, not guessed. | USGS 3DEP point clouds (public domain): building-class points inside each footprint | M |
| **Additions: garage, porch, deck, sunroom, bump-out** | The most common exterior change, and the one the AI designer refuses today ("an attached garage" is a notice). These are footprints attached to a side of the plan, with their own roof. | Plan "wings" (rectangles on a side); takeoff per wing | L |
| ~~**Decks and porches with stairs and rails**~~ (decks: height, stairs, guards, framing, built) | A big part of rural homes; real quantities for joists, decking and rails. | Wing geometry plus the ground under it (height above grade sets the stair and rail) | M |
| ~~**Rooftop solar on roof faces**~~ (built, PVWatts per face) | Panels laid out on each real roof face, with yearly output per face. | `roofFaces`, the solar estimate the app already uses, horizon shading | M |
| **Dormers and pitch changes** | Common remodels; they change headroom and the elevations. | Roof geometry | M |
| **Facade photos for existing buildings** | Show the real outside instead of a plain massing. Street-level imagery exists for many roads. | Mapillary (CC BY-SA 4.0: share-alike, flag before use) | M |
| ~~**Gutters, downspouts and a cistern**~~ (built) | Rain capture is already computed; draw where it runs and size the tank. | Roof faces, NOAA normals (already used) | S |

## The land around buildings

| Feature | Why it matters | Data / method | Effort |
|---|---|---|---|
| ~~**Retaining walls and terraces**~~ (walls on a pad's sides, built) | On slopes, a wall replaces a long fill slope. Show wall height and length, and the ground area saved. | Land edits plus a vertical step along a path | M |
| ~~**Culverts where water crosses the drive**~~ (crossings flagged; sizing still to do) | The flow model already finds where water runs. Flag where a driveway or pad crosses a flow line, and size a culvert from rainfall depth. | `terrain/flow.ts`, NOAA Atlas 14 rainfall frequency (public) | M |
| ~~**Swales and drainage ditches**~~ (built) | Move water around a house or into a pond. A path edit that digs a shallow channel at a set fall. | Path edits plus `flow.ts` to check the result | S |
| ~~**Utility trenches**~~ (water, sewer and power runs, built) | Power from the nearest line or pole, water from the well, the septic line: trench lengths, and whether they cross the drive or a flow line. | OSM `power=line/pole/transformer` (ODbL), blocks | M |
| ~~**Turnarounds and parking**~~ (built) | A hammerhead or loop at the end of a drive for trucks and fire engines. A shape tool on the drive's end, with its turning room. | Path and pad edits | S |
| **Planting plans by climate** | Pick plants that survive the site's winters, sized at maturity, with water needs. | USDA Plant Hardiness Zone map (check the data terms) | M |
| ~~**Irrigation and garden water**~~ (built, FAO-56) | Litres per week for lawns and beds, against the well, cistern and rain already modelled. | Surfaces (new), `systems.ts` | S |
| ~~**Pools and hot tubs**~~ (pools, built) | A dig plus a structure, with water volume and fencing round it. | Land edits (dig), fences | S |
| ~~**Defensible-space thinning**~~ (built: crowns spaced by CAL FIRE's guidance) | The fire zones exist. Make them editable: thin or limb trees in zone 1 and 2 and see the result. | Canopy data (Meta/WRI), `defensible.ts` | M |
| ~~**Erosion control on disturbed ground**~~ (built) | Every edit knows how much ground it disturbs. Add seeding or mulch, and track bare-earth area. | Edit volumes (`areaM2`) | S |

## The parcel and land development

| Feature | Why it matters | Data / method | Effort |
|---|---|---|---|
| ~~**Buildable area map**~~ (built) | The parcel minus steep ground, flood zones, wetlands and setback strips. "Where can anything go?" is the first question on raw land. | Slope (have), FEMA NFHL (have), USFWS National Wetlands Inventory (public), setbacks (have) | M |
| ~~**Split a parcel into lots**~~ (built) | Draw lines across a parcel and get each lot's area, frontage on a road, and buildable area. This is the core of small land development. | Parcel ring, OSM roads (local index), buildable area | L |
| ~~**Lot line adjustment**~~ (drag a lot line's points: the lots re-measure) | Move a shared boundary and see both parcels' new areas. | Parcel geometry | S |
| ~~**Access and easements**~~ (built) | A drive across a neighbour's land needs an easement. Draw it, measure it, and keep it with the layout. | Path edits, parcel rings | S |
| ~~**Impervious surface total**~~ (built) | Roofs, drives, patios and gravel add up. Stormwater rules key on this, so compute it now. | Blocks plus surfaces and drives (all measured) | S |
| ~~**Project cost roll-up**~~ (by phase: buildings priced, the rest as quantities) | One sheet with earthworks, gravel, fencing, buildings and wells, each with its quantity and its unit cost's source. Missing costs show as unknown. | Takeoffs that exist; unit costs from public sources only | M |
| ~~**Phasing**~~ (built) | Year 1: drive, well and cabin. Year 3: house. Each phase gets its own cost and checks. | A phase tag on blocks and edits | S |

## More features found this round

These are features people expect from design tools and land work that the lists above don't
cover yet.

| Feature | Why it matters | Data / method | Effort |
|---|---|---|---|
| ~~**Layout versions and side-by-side compare**~~ (built) | "Barn here or there?" Save variants of a layout and compare their cost, earthworks, sun, views and checks. This is the most-asked feature in design tools. | Layout snapshots; existing compare page | M |
| ~~**Before / after on the real land**~~ (built, as a toggle) | A slider between the land as mapped and as designed. Edits already keep the unedited ground. | `baseHeightAt`, a second patch set | S |
| ~~**Measure tool**~~ (built) | Distance, area and height difference between points on the land, for any question the panels don't answer. | Raycast on the land, `heightAt` | S |
| ~~**Site-wide earthworks balance**~~ (built) | One number for the whole project: total cut, fill and net soil to haul, plus topsoil to strip and stockpile (disturbed area × depth). | `allVolumes`, edit areas | S |
| ~~**Grading plan sheet**~~ (built) | Existing and proposed contours with cut and fill shaded, added to the permit packet. Counties ask for exactly this. | `contours.ts` on base and edited grids | M |
| ~~**Passive-solar overhangs**~~ (built) | How deep a south eave must be to shade the windows at midsummer noon and let the sun in at midwinter, from the site's latitude and each window's height. | `sun.ts`, opening sills and heads | S |
| ~~**Egress and fire checks per window**~~ (escape windows built; fire ratings still to do) | A bedroom window's net clear opening, sill height and size against the code limits, computed from the window sizes. The rule values come with the law layer. | Opening sizes | S |
| ~~**Electrical and lighting plan**~~ (counts by room, built; drawn symbols still to do) | Outlets along walls at a set spacing, switches by doors, and lights per room, with counts for the takeoff. | Plan walls and doors | M |
| ~~**Heating and cooling sizing**~~ (heating loads by room and a heat-pump size, built; cooling still to do) | Heat loss already exists. Add room-by-room loads, then a heat-pump size and where the outdoor unit goes. | `systems.ts`, NOAA normals | M |
| ~~**Wet walls lined up across floors**~~ (built) | Baths and kitchens over each other save plumbing. Warn when an upper bath has no wet wall below it. | Upper floors (built) | S |
| ~~**Icy drives and snow**~~ (midwinter sun along drives, hills counted, built) | A steep stretch of drive that gets no winter sun stays icy. Flag it from the drive's grade and the sun-hours map. Snow storage beside the drive. | `sunhours.ts`, drive profile | S |
| ~~**Stormwater: rain gardens and swales sized**~~ (rain gardens built; swales still to do) | Runoff from roofs and paving (the impervious total) for a design storm, and the rain garden or swale that holds it. | Impervious total (built), NOAA Atlas 14 (public) | M |
| ~~**Utility availability**~~ (transmission lines from HIFLD; local lines from OSM when Overpass answers; broadband still to do) | Distance to the nearest power line and transformer (OSM), and broadband at the address. | OSM `power=*` (ODbL); FCC National Broadband Map (check its API terms) | M |
| ~~**Pasture and paddocks**~~ (closed fences measure their paddocks; 2026-11-07: what a paddock carries, from the soil survey's range production or pasture yield, or the ecological site, by the NRCS Range and Pasture Handbook) | Fence paddocks with a gate plan and grazing rotation. Areas from the fences; stocking rates need a local source, so they stay unknown until one is found. | Fences (built), soils | M |
| ~~**Interior road for a subdivision**~~ (a drive marked as the lots' shared road) | A shared road serving the lots from a lot split, graded like a drive, with frontage counted on it. | Drives (built), lots (built) | M |
| ~~**Lot yield**~~ (an upper bound by area and frontage, built) | Given a minimum lot size and frontage (entered now, the county's later), suggest how many lots fit and where the lines go. | Lot split, buildable map | M |
| ~~**Notes pinned on the land**~~ (built) | "Big oak, keep", "soft ground after rain". Notes on points that show in the 3D view and the report. | A small new layout field | S |
| ~~**Phase and cost roll-up**~~ (built) | Each edit and block tagged with a phase; a sheet adds up its quantities. Unit costs only from cited public sources; the rest are unknown. | Takeoffs, edit reports | M |

## Found while building this round

| Feature | Why it matters | Data / method | Effort |
|---|---|---|---|
| ~~**Culvert sizing at drive crossings**~~ (built) | The crossings are found; a culvert's size comes from the peak flow off the drainage area in the design storm. | Atlas 14 short-duration depths (built), rational method, the flow model's areas | M |
| ~~**Versions in the share link and the packet**~~ (packet sheet G-003 built; share link still to do) | Send a "barn east or west?" choice to someone, or print the compare table with the packet. | Versions (built), share links | S |
| **A before/after slider** | Today it's a toggle; a split view (left as mapped, right as designed) reads faster. | Two land patch sets | M |
| ~~**Notes with photos**~~ (built, kept on this machine) | A photo on a note ("this is the spring") from the phone on site. | Local file store; no upload service | M |
| ~~**Measured topsoil depth**~~ (built, from SSURGO) | The topsoil strip uses the person's depth; the soil survey's A horizon gives it per map unit. | SSURGO horizons (already read for the soil map) | S |
| ~~**Sun on the windows all year**~~ (noon by month, built) | The overhang check is at the solstices' noons; a month-by-hour table of how much of each window is in sun. | `sun.ts`, the overhang geometry | S |
| ~~**Measure along a drive or fence**~~ (a profile on every drawn line) | The measure tool on a drawn line: its profile and grades, like the drive panel's. | `measure.ts`, `driveProfile` | S |

## What's left, and why

Everything above that isn't struck through needs something this machine can't supply alone:

| Feature | What it needs |
|---|---|
| **Import a measured floor plan** | A sample to build against: an iPhone RoomPlan export (needs an iPhone with LiDAR) or a DXF of a real measured home. The plan model is rectangular rooms, so the importer has to fit walls to rooms. |
| ~~**Measured roofs from LiDAR**~~ | Built (round H): an existing building's eave, ridge, shape and pitch from the USGS 3DEP point cloud over it (laspy BSD-2, lazrs MIT). |
| ~~**Kitchens and baths as placed fixtures; moving furniture by hand**~~ (built, round I) | Fixtures and furniture stored in the plan (today they're generated from the room each time). That's a plan-model change across the designer, the 3D model, the API validator and the exports. The bath-size check covers the room for now. |
| ~~**Dormers**~~ | Built (round J): shed and gable dormers on gable roofs, in 3D, the elevations, the takeoff, IFC and the loft's headroom. |
| ~~**Facade photos**~~ | Built (round K): Mapillary street photos of an existing building, credited (CC BY-SA 4.0). Needs a free `MAPILLARY_TOKEN` in `.env`; until then it says unknown. |
| ~~**Planting plans by climate**~~ | Built (round H): USDA PLANTS' characteristics (cold, season, rain, drought, shade) matched to the site. |
| ~~**Cooling loads**~~ | Built (round H): hour by hour through the typical year (PVWatts' NSRDB weather). |
| **Broadband availability** | Checked: the FCC's public data API needs a free FCC account (username and token) and serves bulk files by state and filing, not a lookup at a point; the map's point lookup isn't a public API. Doable as a pipeline over the state files once there's an account. |
| ~~**Local power lines**~~ | Built into the local OpenStreetMap index (`pipeline/build_osm_index.py`), so they no longer wait on Overpass. Distribution lines are only as complete as OpenStreetMap's volunteers have mapped them. |
| ~~**A before/after slider; versions in the share link; electrical symbols on the plan; the basement drawn in 3D**~~ | Built (2026-10-28, round G). |

## Laws later: how each feature is ready for them

Each edit keeps the numbers a rule needs, so the law layer can check a layout without
rebuilding anything:

- **Zoning** (use, setbacks, height, lot coverage, floor area): footprints, storeys and heights, gross floor area, impervious total.
- **Building code** (IRC: egress, stairs, headroom, smoke and CO alarms): plan checks already cover egress doors, bedroom windows and stair risers. Laws plug in as more checks of the same kind.
- **Grading permits:** many counties require one above a cut or fill volume, or a disturbed area. Both are measured per edit.
- **Driveways and fire access:** grade, width, length and turnaround. The drive report has the first three.
- **Fences:** height limits differ by yard (front or back); fences know their height and line.
- **Water:** ponds and dams, wells, septic setbacks, and wetland buffers. Volumes and distances are measured.
- **Trees:** removal ordinances. Clearings know which mapped trees they take.
- **Subdivision:** minimum lot size, frontage and access. These are the lot-split outputs.

The country-by-country research is in `docs/research/land-laws-2026-10.md`. Its "best open
zoning and planning APIs" section is where to start for the data.

## Suggested order (updated)

Built since the last order: versions and compare, before / after, the measure tool, whole-site
earthworks, the grading plan sheet, stormwater sizing, passive-solar overhangs, stacked
plumbing and escape-window checks, and pinned notes.

1. **Import a measured floor plan.** This makes remodel mode work on real homes, not only on designed ones.
2. **Measured roofs and heights from LiDAR.** This removes the biggest "unknown" on existing buildings.
3. **Additions: porch and deck** (the garage is built), then **decks with stairs**, and an **attached** garage (a garage room inside a house plan works today).
4. **Lot yield** on top of the lot split and the shared road. This is the land-development set, and the first place the law layer plugs in.
6. **Versions in the share link and the packet**, and the **before/after slider**.
