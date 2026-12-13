# Havenland

**Due diligence and design for real land, in one browser page.** Click a spot on the map and Havenland tells you what is really there (terrain, soil, sun, water, climate, hazards, the parcel's legal outline). It checks whether the land fits what you want to build, and lets you design that build in 3D on the real terrain.

![The real terrain around a 20-acre parcel, with the parcel outlined](web/public/landing/hero.jpg)

> This is a public snapshot of a private, actively developed project by **Atharv Balyan**. It's shared to show the work; no licence is granted to reuse the code.

---

## The problem

Buying rural land, or planning to build on it, means piecing together dozens of separate public sources: FEMA flood maps, USDA soil surveys, county parcel records, NOAA climate normals, USGS wells, wildfire models, building-code frost lines and zoning text. Most buyers never check them all, and the surprises arrive after closing: soil that won't take a septic field, a floodplain, too little winter sun, a well 400 ft down.

Havenland pulls those sources into one place and turns them into a decision: **what fits, why, and what to check in person**.

## What it does

| | |
|---|---|
| ![Site card with fit checks](web/public/landing/site-card.jpg) | **Site Card and fit checks.** Click anywhere in the US: elevation, slope, soils, solar yield, climate history and projections to 2080, groundwater, flood zone, wildfire, seismic design values, frost line, growing season, wind, nearby roads and water. **How it fits** gives pass / watch / fail for a home, food growing, solar, and cabins, and each check names its number, its rule and its source. |
| ![A homestead laid out on real terrain](web/public/landing/homestead.jpg) | **3D on the real land.** USGS lidar terrain and aerial imagery out to a 24 km horizon, with trees from canopy-height data and the sun where it really is. Lay out houses, cabins, greenhouses, wells, septic, tanks and solar. Studies cover sun hours, views, water flow, contours, fire zones, slope, and well and septic setbacks. Gaussian-splat scans of real places render in the same scene. |
| ![Inside a designed house](web/public/landing/interior.jpg) | **Building design.** Describe a house in plain words; an LLM writes a room brief and a deterministic layout engine turns it into a valid floor plan. Edit the blueprint, walk inside, and export **IFC** (BIM), **DXF** (CAD) and **glTF**. Includes a materials takeoff, rough cost, heat loss, and water and power sizing hour by hour through a typical year. |

**Also built:**
- **Parcels:** official parcel lookup in 30 US states statewide, many rural counties and 20 national land registries abroad. It compares mapped acreage against the assessor's (over 103 recorded parcels, median error 1.1%). Owner names are never stored.
- **Reports and handoff:** a printable land report, side-by-side site comparison, and a permit-review drawing set.
- **AI site brief:** a plain-English summary of the site, written only from facts the app already has. A checker strips any number not in those facts, and a repeatable eval measures how accurate the briefs are ([docs/AI_ACCURACY.md](docs/AI_ACCURACY.md)).
- **Community:** accounts, a directory of builders, designers, agents and suppliers with licences checked against state rosters, listings that carry a property's full record, messages, projects and bids.
- **MCP server:** ask Claude about land and it answers from Havenland's own engine ([docs/MCP.md](docs/MCP.md)).

## Engineering highlights

- **Never invent data.** Every number in the UI comes from an API response with a source and a timestamp. Missing data says "unknown" and why. Rate limits, timeouts and partial failures are never cached as answers.
- **Dozens of public data sources behind one adapter pattern** (about 100 listed in ATTRIBUTIONS.md: USGS, NRCS, NREL, NOAA, FEMA, USFS, Census, NWS, state and county GIS), with caching, timeouts and graceful fallbacks. Every adapter has a unit test against a recorded or mocked response.
- **LLMs on a short leash.** Models write prose and room briefs; deterministic code does the geometry, the numbers and the checking. AI runs on local Ollama for free, or on the Claude API behind a hard weekly spend cap: a ledger refuses a call *before* sending if its worst-case cost would pass the cap.
- **Heavy geometry in the browser:** D8 flow routing, viewshed, terrain-shaded sun hours in a Web Worker, and IFC4/DXF writers, all in TypeScript.
- **Free-first.** It runs entirely on free and open data and open-source libraries. Optional paid services sit behind keys and spend guards.
- **Tested:** about 975 API tests, 540 web unit tests and pipeline tests. Checks: `pytest`, `ruff`, `tsc`, `eslint`, `prettier`, `vitest`.

**Scale:** about 26k lines of Python, 57k lines of TypeScript, and 21k lines of tests.

## Tech stack

| Layer | Choices |
|---|---|
| Frontend | React, TypeScript, Vite, three.js, Spark (Gaussian splats), MapLibre GL, Zustand, Tailwind |
| Backend | Python, FastAPI, Pydantic, SQLite, httpx (async), respx for recorded tests |
| AI | Ollama (local), Anthropic Claude API (optional, capped), MCP server |
| Data pipeline | OpenStreetMap extracts, USGS 3DEP lidar, COLMAP / splat training scripts, state licence rosters |

## Repository layout

```
api/        FastAPI app: data adapters, parcels, fit checks, plans and AI drafting, accounts, market
web/        React app: map, Site Card, 3D (real land, scans, sandbox), building designer, reports
pipeline/   Offline jobs: local road/water index, lidar index, licence rosters, scan capture, brief eval
docs/       Setup and feature guide, status, AI accuracy, deployment checklist, data research
```

## Running it locally

Needs Node 20+ and Python 3.11+. The scripts target Windows PowerShell.

```powershell
copy .env.example .env      # every key is optional; the app falls back to free sources
cd api; python -m venv .venv; .venv\Scripts\python -m pip install -r requirements-dev.txt
cd ..\web; npm install
cd ..; .\serve.ps1          # builds the web app and serves everything at http://localhost:8080
```

The full setup and a walkthrough of every feature are in [docs/GUIDE.md](docs/GUIDE.md). Where each part stands is in [docs/STATUS.md](docs/STATUS.md).

## Data and credits

Havenland stands on public data from USGS, USDA NRCS, NREL, NOAA, FEMA, the USDA Forest Service, the US Census Bureau, the National Weather Service, OpenStreetMap contributors, Poly Haven and many state and county GIS offices. Full attributions and licences are in [ATTRIBUTIONS.md](ATTRIBUTIONS.md).

## Status

Under active development as a solo project. Land analysis and the 3D planner are largely complete. The marketplace pieces run locally with no payments: fees and payments wait for legal review. There's no public deployment yet.

---

© 2026 Atharv Balyan. All rights reserved. Shared for viewing only.
