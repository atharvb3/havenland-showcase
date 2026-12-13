# Havenland as an MCP server

Ask Claude about land, and it answers from Havenland's own engine: the same sources, caches and
"unknown"s as the app. The server (`api/app/mcp_server.py`, MIT-licensed `mcp` SDK) calls the
running Havenland API, so start the API first.

## Tools

| Tool | What it answers |
|---|---|
| `find_place` | A place, address or "lat, lon" → coordinates and how well each matched |
| `site_facts` | Elevation, slope, soil, solar, climate, growing season, wind, roads, water, towns, groundwater, flood, wildfire, seismic, radon at a point; each with source and date |
| `how_it_fits` | Pass / watch / fail / unknown for a homestead, food, solar and cabins, with next steps |
| `parcel_at` | The county's parcel: number, assessor and mapped acres, legal description, zoning, record link (no owner names) |
| `zoning_at` | The zoning district and its rules, cited to section and page; "unknown" where not read yet |
| `soils_at` | Soil map units with NRCS ratings for septic, a house, roads and solar |
| `flood_and_wetlands` | FEMA floodplain and USFWS wetlands within up to 600 m |
| `list_sites` | Saved sites |
| `scout_area` | Where land that fits lies across an area up to 40 km: acres that fit, what keeps the rest out, the largest fitting areas with a point in each |

## Run it

The API (PowerShell): `cd api; .venv\Scripts\python -m uvicorn app.main:app --port 8000`

**Claude Code** (from the repo root, PowerShell):

```
claude mcp add havenland -e HAVENLAND_API_URL=http://127.0.0.1:8000 -- D:\Havenland\api\.venv\Scripts\python.exe -m app.mcp_server
```

(it runs from `api\`: add `--cwd`-style setup by running the command from `D:\Havenland\api`, or use the Desktop config below, which sets the working directory through `PYTHONPATH`).

**Claude Desktop** (`%APPDATA%\Claude\claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "havenland": {
      "command": "D:\Havenland\api\.venv\Scripts\python.exe",
      "args": ["-m", "app.mcp_server"],
      "env": { "HAVENLAND_API_URL": "http://127.0.0.1:8000", "PYTHONPATH": "D:\Havenland\api" }
    }
  }
}
```

Then ask: "What's the zoning at 34.6822, -112.5306, and could I put an ADU there?" or "Scout
-112.65, 34.60 to -112.43, 34.78 for land under 10% slope with septic-suitable soil within a
mile of a road."
