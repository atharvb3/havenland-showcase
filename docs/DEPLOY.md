# Putting Havenland online: the checklist

For Atharv. The code runs as one process (`api/app/serve.py`: the built web app plus the API
under `/api`). This is what to set up around it. Legal and business steps are kept separately.

## 1. The machine

- **Hardware:** a server or VM with Python 3.12+, Node 20+ (to build the web app) and about
  10 GB of disk for the data folder.
- **AI features:** the site brief, Ask the ordinance, the designer and the AI site editor need
  Ollama with a GPU. Without one, the rest of the app works and those features say Ollama isn't
  running.
- **Build and run:** `cd web; npm ci; npm run build`, then `cd api; .venv\Scripts\python -m
  uvicorn app.serve:app --host 0.0.0.0 --port 8080`.
- **HTTPS:** put it behind something that terminates HTTPS, such as Caddy, nginx or Cloudflare.
  Behind one, add `--proxy-headers --forwarded-allow-ips <the proxy's address>` to uvicorn:
  sign-in limits count wrong passwords per email and address, and without it every visitor
  looks like the proxy (one person's wrong guesses would then lock everyone out of that
  account for 15 minutes).

## 2. `.env` (every name is in `.env.example`)

| Setting | What for |
|---|---|
| `HAVENLAND_SECURE_COOKIES=1` | **Required online:** sign-in cookies over HTTPS only |
| `HAVENLAND_PUBLIC_URL` | The site's address, used for links in alert emails |
| `HAVENLAND_ADMINS` | Your account's email: sees and resolves reports at `/admin/reports` |
| `HAVENLAND_CORS_ORIGINS` | Only if the web app is served from another domain |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Email alerts and password reset links. Leave `SMTP_HOST` empty to send none; then nobody can reset a forgotten password |
| `NREL_API_KEY`, `OPENTOPO_API_KEY` | Free keys: solar figures and finer slope (the demo key runs out) |
| `OLLAMA_URL`, `OLLAMA_MODEL` | The local AI, if it isn't on the same machine |
| `GOOGLE_MAPS_API_KEY` | Optional and billed past Google's free tier: ask first |

## 3. The data folder (`data/`, kept out of git)

- **Back up:**
  - `accounts.sqlite`: accounts, listings, messages, projects, bids and reports;
  - `havenland.sqlite`: sites and layouts;
  - `listing_photos/` and `build_photos/`.
- **Rebuildable:** everything else in `data/` is a cache or can be rebuilt.
- **Road and water index:** `api\.venv\Scripts\python pipeline\build_osm_index.py <states>`
  (monthly). Without it, points use the public Overpass server.
- **Ordinances for Ask the ordinance:** `api\.venv\Scripts\python pipeline\fetch_ordinances.py`.
  Save Yavapai's PDF by hand; the script says where.
- **Building materials:** `api\.venv\Scripts\python pipeline\fetch_assets.py`.
- **Local AI models:**
  - `ollama pull qwen3.8:27b`, or another chat model;
  - `ollama pull nomic-embed-text`;
  - `ollama pull qwen2.5vl:7b`, which reads scans.

## 4. Before real traffic (see `ATTRIBUTIONS.md`)

- **Self-hosted services:** the public OSRM, Nominatim and Overpass servers aren't for a busy
  site. Self-host OSRM (drive times) and Overpass, or keep the road index current.
- **Data licences:** Arizona's layers need commercial-purpose statements, and Tennessee parcels
  and the free Open-Meteo tier are non-commercial.
- **Legal steps:**
  - terms of service and a privacy policy (messages are stored, not end-to-end encrypted);
  - a DMCA agent before photos are public;
  - flat fees only;
  - the trademark.
- **Example people and listings:** they're on by default, and each viewer can hide them in
  Settings. To launch without them, empty `EXAMPLE_PEOPLE` and `EXAMPLE_LISTINGS` in
  `api/app/examples.py`.
