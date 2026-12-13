import asyncio
import logging
import shutil
import uuid
from contextlib import asynccontextmanager
from typing import Annotated, Literal

import httpx
from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app import claude_llm
from app.accounts import Accounts
from app.accounts import router as accounts_router
from app.adapters import loadprofile, pvwatts, pvwatts_hourly, pvwatts_weather
from app.adapters.base import USER_AGENT, AdapterError
from app.adapters.loadprofile import STATES as FIPS_STATES
from app.brief import Brief, OllamaUnavailable, build_facts, pick_model, write_brief
from app.builds import Builds
from app.builds import router as builds_router
from app.cache import ResponseCache
from app.canopy import Trees, get_trees
from app.config import Settings, load_settings
from app.constraints import Constraints, constraints_at
from app.emergency import Emergency, emergency_at
from app.fit import FitReport, assess
from app.garden_guide import GardenGuide, garden_guide
from app.geocode import GeocodeError, GeocodeResult, geocode
from app.google3d import Google3dSession, Google3dStatus, SessionCapReached, SessionLedger
from app.intake import MAX_PDF_BYTES, Intake, read_document, read_text
from app.land import RINGS, Land, LandError, get_land, land_dir
from app.land_sales import DIRECTORY, LandSales, SalePage, blm_sales, cosl_sales
from app.lidar import RoofMeasure, RoofQuery, roof_at
from app.listing_ai import Draft as ListingDraft
from app.listing_ai import DraftIn, draft_listing
from app.market import Market
from app.market import router as market_router
from app.messages import Messages
from app.messages import router as messages_router
from app.models import (
    Layout,
    LayoutIn,
    LayoutVersion,
    LayoutVersionIn,
    OffGrid,
    Sandbox,
    SandboxCreate,
    SandboxUpdate,
    Site,
    SiteCreate,
    SiteData,
    SiteUpdate,
    Solar,
    Sourced,
)
from app.notify import Notifier
from app.notify import from_env as notify_from_env
from app.parcel_search import ParcelSearch, parcel_by_number
from app.parcels import SERVICES, ParcelRecord, coverage_summary, parcel_at, services_at
from app.photos_street import StreetPhotos, photos_near
from app.plan_ai import PlanDraft, PlanOptions, PlanRejected, generate_options, generate_plan
from app.plans import BuildingPlan
from app.plants import PlantList, plants_for
from app.projects import Projects
from app.projects import router as projects_router
from app.protected import Protected, protected_at
from app.rainfall import Rainfall, rainfall_at
from app.reports import Reports
from app.reports import router as reports_router
from app.roads import Roads, roads_near
from app.scout import Scout, ScoutError, scout
from app.site_ai import EditRejected, EditRequest, SiteEdit, plan_edit
from app.sitedata import ADAPTERS, get_field, get_site_data, run_adapter
from app.soilmap import SoilMap, soil_map
from app.staples import Staples, staples
from app.store import Store
from app.structures import Structures, structures_at
from app.terrain import ParcelSlope, parcel_slope
from app.tiles import TileError, wildfire_legend, wildfire_tile
from app.utilities import Utilities, utilities_at
from app.water_rights import WaterRights, water_rights_at
from app.wells import WellsNearby, wells_nearby
from app.zoning import Zoning, county_at, zoning_at
from app.zoning_qa import Answer as ZoningAnswer
from app.zoning_qa import Question as ZoningQuestion
from app.zoning_qa import ask as ask_zoning

SPLAT_EXTS = {".spz", ".ply", ".splat", ".ksplat", ".sog"}
DataField = Literal[
    "elevation_m",
    "slope",
    "soil",
    "solar_10kw",
    "climate_10yr",
    "nearby",
    "hazards",
    "groundwater",
    "growing",
    "future",
    "wind",
    "seismic",
    "radon",
    "frost",
    "soil_frost",
]
assert set(DataField.__args__) == set(ADAPTERS)


log = logging.getLogger("havenland")


class IntakeText(BaseModel):
    text: str = Field(min_length=1, max_length=400_000)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or load_settings()
    splat_dir = settings.data_dir / "splats"
    splat_dir.mkdir(parents=True, exist_ok=True)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.client = httpx.AsyncClient(
            timeout=httpx.Timeout(10.0, connect=5.0), headers={"User-Agent": USER_AGENT}
        )
        app.state.cache = ResponseCache(settings.data_dir / "cache.sqlite", settings.cache_ttl_days)
        app.state.store = Store(settings.data_dir / "havenland.sqlite")
        app.state.accounts = Accounts(settings.data_dir / "accounts.sqlite", settings.admins)
        app.state.market = Market(app.state.accounts, settings.data_dir / "listing_photos")
        app.state.messages = Messages(app.state.accounts)
        app.state.reports = Reports(app.state)
        app.state.projects = Projects(app.state.accounts)
        app.state.builds = Builds(app.state.projects, settings.data_dir / "build_photos")
        app.state.notifier = Notifier(app.state.accounts, notify_from_env())
        yield
        await app.state.client.aclose()
        app.state.cache.close()
        app.state.store.close()
        app.state.accounts.close()

    app = FastAPI(title="Havenland API", version="0.0.0", lifespan=lifespan)
    app.state.settings = settings
    app.include_router(accounts_router())
    app.include_router(market_router())
    app.include_router(messages_router())
    app.include_router(reports_router())
    app.include_router(projects_router())
    app.include_router(builds_router())

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request: Request, err: RequestValidationError) -> JSONResponse:
        """422 with where and why, without echoing the input back (it can be huge, or hold
        a NaN that JSON can't carry)."""
        detail = [
            {"loc": list(e.get("loc", ())), "msg": e.get("msg", ""), "type": e.get("type", "")}
            for e in err.errors()
        ]
        return JSONResponse({"detail": detail}, status_code=422)

    @app.exception_handler(Exception)
    async def internal_error(request: Request, err: Exception) -> JSONResponse:
        log.exception("Unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse({"detail": "Internal error; the server log has the details"}, 500)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.mount("/files/splats", StaticFiles(directory=splat_dir), name="splats")
    app.mount("/files/land", StaticFiles(directory=land_dir(settings.data_dir)), name="land")
    # Poly Haven materials and furniture (pipeline/fetch_assets.py); the app falls back to plain
    # colours and procedural furniture when they haven't been downloaded.
    assets_dir = settings.data_dir / "assets"
    assets_dir.mkdir(parents=True, exist_ok=True)
    app.mount("/files/assets", StaticFiles(directory=assets_dir), name="assets")
    # Photos people add to notes on their sites, kept on this machine (no upload service).
    photos_dir = settings.data_dir / "photos"
    photos_dir.mkdir(parents=True, exist_ok=True)
    app.mount("/files/photos", StaticFiles(directory=photos_dir), name="photos")

    def store(request: Request) -> Store:
        return request.app.state.store

    StoreDep = Annotated[Store, Depends(store)]

    def site_or_404(site_id: str, s: StoreDep) -> Site:
        site = s.get_site(site_id)
        if not site:
            raise HTTPException(404, f"No site {site_id}")
        return site

    SiteDep = Annotated[Site, Depends(site_or_404)]

    async def data_for(request: Request, lat: float, lon: float, site_id: str | None, refresh):
        return await get_site_data(
            lat,
            lon,
            site_id=site_id,
            client=request.app.state.client,
            cache=request.app.state.cache,
            settings=settings,
            refresh=refresh,
        )

    async def field_for(request: Request, field: str, lat: float, lon: float, refresh: bool):
        return await get_field(
            field,
            lat,
            lon,
            client=request.app.state.client,
            cache=request.app.state.cache,
            settings=settings,
            refresh=refresh,
        )

    @app.get("/health")
    def health() -> dict:
        return {"status": "ok"}

    class PlanRequest(BaseModel):
        prompt: str = Field(min_length=3, max_length=2000)
        current: BuildingPlan | None = None

    @app.post("/plans/generate")
    async def plan_generate(request: Request, body: PlanRequest) -> PlanDraft:
        """Phase 7: a local model drafts (or revises) a building plan; the API validates it."""
        try:
            return await generate_plan(
                request.app.state.client, settings, body.prompt, body.current
            )
        except OllamaUnavailable as err:
            raise HTTPException(503, str(err)) from err
        except PlanRejected as err:
            raise HTTPException(
                422,
                {
                    "message": err.message or "The model couldn't produce a valid plan",
                    "errors": err.errors,
                },
            ) from err

    @app.post("/site-edit")
    async def site_edit(request: Request, body: EditRequest) -> SiteEdit:
        """The AI site editor: a described change, as the app's own edit actions, checked
        against the layout the request describes. The app carries them out and measures them."""
        try:
            return await plan_edit(request.app.state.client, settings, body)
        except OllamaUnavailable as err:
            raise HTTPException(503, str(err)) from err
        except EditRejected as err:
            raise HTTPException(
                422, {"message": "The model couldn't produce valid edits", "errors": err.errors}
            ) from err

    class OptionsRequest(BaseModel):
        prompt: str = Field(min_length=3, max_length=2000)

    @app.post("/plans/options")
    async def plan_options(request: Request, body: OptionsRequest) -> PlanOptions:
        """The AI Architect: three different plans for one description, each validated. The
        tradeoffs between them are measured by the app, not written by the model."""
        try:
            return await generate_options(request.app.state.client, settings, body.prompt)
        except OllamaUnavailable as err:
            raise HTTPException(503, str(err)) from err
        except PlanRejected as err:
            raise HTTPException(
                422,
                {
                    "message": err.message or "The model couldn't produce a valid option",
                    "errors": err.errors,
                },
            ) from err

    google_ledger = SessionLedger(settings.data_dir, settings.google_3d_monthly_sessions)

    @app.get("/config/client")
    def client_config() -> dict:
        """What the browser needs to know: whether Google 3D Tiles are set up, and this month's
        use. (The key itself comes per session from POST /google/3dtiles/session.)"""
        return {
            "google_3d": Google3dStatus(
                enabled=bool(settings.google_maps_key),
                used_this_month=google_ledger.used_this_month(),
                monthly_cap=settings.google_3d_monthly_sessions,
            ).model_dump(),
            # Which optional keys the server has (never the keys themselves), for Settings.
            "keys": {
                "nrel": bool(settings.nrel_api_key),
                "opentopo": bool(settings.opentopo_api_key),
                "google_maps": bool(settings.google_maps_key),
                "mapillary": bool(settings.mapillary_token),
            },
            "ollama_model": settings.ollama_model or None,
            # Whether the server can send alert emails (SMTP set in .env).
            "email_alerts": bool(
                getattr(app.state, "notifier", None) and app.state.notifier.enabled
            ),
        }

    @app.post("/google/3dtiles/session")
    def google_3d_session() -> Google3dSession:
        """Start one Google 3D Tiles session: counts it, then hands the browser the key. 404 when
        no key is set; 429 once this month's cap is used."""
        if not settings.google_maps_key:
            raise HTTPException(404, "Google 3D Tiles aren't set up (no GOOGLE_MAPS_API_KEY)")
        try:
            used = google_ledger.start()
        except SessionCapReached as err:
            raise HTTPException(429, str(err)) from err
        return Google3dSession(
            key=settings.google_maps_key,
            used_this_month=used,
            monthly_cap=settings.google_3d_monthly_sessions,
        )

    @app.get("/land")
    async def land(
        request: Request,
        lat: Annotated[float, Query(ge=-90, le=90)],
        lon: Annotated[float, Query(ge=-180, le=180)],
        ring: Literal["near", "mid", "far"] = "near",
    ) -> Land:
        """Elevation grid + aerial photo of the square around a point (cached). `near` is the
        parcel in full detail; `mid` and `far` are coarser rings out to the horizon."""
        radius_m, n, px = RINGS[ring]
        try:
            return await get_land(
                request.app.state.client, settings.data_dir, lat, lon, radius_m, n, px
            )
        except LandError as err:
            raise HTTPException(502, str(err)) from err

    @app.get("/land/trees")
    async def land_trees(
        lat: Annotated[float, Query(ge=-90, le=90)],
        lon: Annotated[float, Query(ge=-180, le=180)],
    ) -> Trees:
        """Each tree on the parcel (the near land square), with its height and crown radius
        from the canopy height map. Empty, with a note, where the map can't answer."""
        return await get_trees(settings.data_dir, lat, lon, RINGS["near"][0])

    @app.get("/constraints")
    async def constraints(
        request: Request,
        lat: Annotated[float, Query(ge=-90, le=90)],
        lon: Annotated[float, Query(ge=-180, le=180)],
        radius_m: Annotated[float, Query(gt=0, le=600)] = 300,
    ) -> Constraints:
        """Mapped limits on building around a point: FEMA 100-year floodplain and USFWS
        wetlands outlines. A source that can't be read comes back "unknown" with a note."""
        return await constraints_at(
            request.app.state.client, request.app.state.cache, lat, lon, radius_m
        )

    @app.get("/parcels/by-number")
    async def parcels_by_number(
        request: Request,
        state: Annotated[str, Query(pattern="^[A-Za-z]{2}$")],
        number: Annotated[str, Query(min_length=3, max_length=60)],
        county: Annotated[str | None, Query(max_length=60)] = None,
    ) -> ParcelSearch:
        """A parcel by its number (APN, PIN, tax ID) in a state, from the county and state
        parcel layers "Look up parcel" uses; the county's own layers first when one is given."""
        return await parcel_by_number(request.app.state.client, state, number, county)

    @app.post("/intake/text")
    async def intake_text(body: IntakeText) -> Intake:
        """Facts from pasted text (a listing page copied, an email, a tax bill): parcel numbers,
        acres, prices, addresses, county and state, the legal description, township-range."""
        return read_text(body.text)

    @app.post("/intake/pdf")
    async def intake_pdf(request: Request) -> Intake:
        """Facts from a PDF (deed, plat notes, listing flyer, tax bill) sent as the request body
        (application/pdf, up to 20 MB)."""
        kind = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
        if kind != "application/pdf":
            raise HTTPException(415, "Send a PDF")
        data = await request.body()
        if not data:
            raise HTTPException(422, "The PDF is empty")
        if len(data) > MAX_PDF_BYTES:
            raise HTTPException(413, "PDFs are read up to 20 MB")
        try:
            return await read_document(request.app.state.client, settings, data, "pdf")
        except Exception as err:  # pypdf raises its own errors on a damaged or locked file
            raise HTTPException(422, f"Couldn't read this PDF ({type(err).__name__})") from err

    @app.post("/intake/image")
    async def intake_image(request: Request) -> Intake:
        """Facts from a photo or scan of a document (JPEG or PNG, up to 20 MB), read by the local
        vision model."""
        kind = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
        if kind not in ("image/jpeg", "image/png", "image/webp", "image/tiff"):
            raise HTTPException(415, "Send a JPEG, PNG, WebP or TIFF picture")
        data = await request.body()
        if not data:
            raise HTTPException(422, "The picture is empty")
        if len(data) > MAX_PDF_BYTES:
            raise HTTPException(413, "Pictures are read up to 20 MB")
        try:
            return await read_document(request.app.state.client, settings, data, "image")
        except Exception as err:  # noqa: BLE001 - Pillow can't open it
            raise HTTPException(422, f"Couldn't read this picture ({type(err).__name__})") from err

    @app.get("/land-sales/arkansas")
    async def land_sales_arkansas(
        request: Request, county: Annotated[str | None, Query(max_length=40)] = None
    ) -> LandSales:
        """Arkansas state land for sale (tax-delinquent land after auction), statewide or one
        county, as the Commissioner of State Lands publishes it; owner names dropped."""
        try:
            return await cosl_sales(request.app.state.client, settings.data_dir, county)
        except (AdapterError, httpx.HTTPError, ValueError) as err:
            raise HTTPException(502, f"COSL unavailable: {err}") from err

    @app.get("/land-sales/blm")
    async def land_sales_blm(request: Request) -> LandSales:
        """BLM competitive sales of public land, from the Federal Register."""
        try:
            return await blm_sales(request.app.state.client, settings.data_dir)
        except (AdapterError, httpx.HTTPError, ValueError) as err:
            raise HTTPException(502, f"Federal Register unavailable: {err}") from err

    @app.get("/land-sales/directory")
    async def land_sales_directory() -> list[SalePage]:
        """Official pages that publish land for sale, to link to."""
        return DIRECTORY

    @app.get("/wells/nearby")
    async def wells_near(
        request: Request,
        lat: Annotated[float, Query(ge=-90, le=90)],
        lon: Annotated[float, Query(ge=-180, le=180)],
    ) -> WellsNearby:
        """What drillers reported for the water wells around a point (depth, water level when
        drilled, test yield, year, use), from the state's well-log registry where connected."""
        return await wells_nearby(request.app.state.client, settings.data_dir, lat, lon)

    @app.get("/protected")
    async def protected(
        request: Request,
        lat: Annotated[float, Query(ge=-90, le=90)],
        lon: Annotated[float, Query(ge=-180, le=180)],
    ) -> Protected:
        """Whether the point is public or protected land (a national park or forest, state or
        tribal land, a conservation easement), from USGS PAD-US."""
        return await protected_at(request.app.state.client, settings.data_dir, lat, lon)

    @app.get("/water-rights")
    async def water_rights(
        request: Request,
        lat: Annotated[float, Query(ge=-90, le=90)],
        lon: Annotated[float, Query(ge=-180, le=180)],
    ) -> WaterRights:
        """Water rights recorded as used on the land at a point and diverted within a mile,
        from the state water agency (MT, ID, UT, CO), without owners."""
        return await water_rights_at(request.app.state.client, settings.data_dir, lat, lon)

    @app.get("/emergency")
    async def emergency(
        request: Request,
        lat: Annotated[float, Query(ge=-90, le=90)],
        lon: Annotated[float, Query(ge=-180, le=180)],
    ) -> Emergency:
        """The nearest hospitals with an ER and fire stations, with drive times by road
        (OpenStreetMap through Overpass, routed by OSRM)."""
        return await emergency_at(
            request.app.state.client, settings.data_dir, settings.overpass_url, lat, lon
        )

    @app.post("/zoning/ask")
    async def zoning_ask(body: ZoningQuestion, request: Request) -> ZoningAnswer:
        """A plain-English question about the zoning at a point, answered from the ordinance's
        own words with each quote checked against its page (local AI)."""
        return await ask_zoning(
            request.app.state.client, settings, body.lat, body.lon, body.question
        )

    @app.get("/zoning")
    async def zoning(
        request: Request,
        lat: Annotated[float, Query(ge=-90, le=90)],
        lon: Annotated[float, Query(ge=-180, le=180)],
    ) -> Zoning:
        """Zoning at a point: the district from the county's or city's own layer, and its rules
        as the ordinance states them, each cited. "unknown" where it isn't read yet."""
        return await zoning_at(request.app.state.client, lat, lon)

    @app.get("/scout")
    async def scout_area(
        request: Request,
        west: Annotated[float, Query(ge=-180, le=180)],
        south: Annotated[float, Query(ge=-90, le=90)],
        east: Annotated[float, Query(ge=-180, le=180)],
        north: Annotated[float, Query(ge=-90, le=90)],
    ) -> Scout:
        """Land scout: slope, floodplain, wetland, wildfire, soil, road and town layers across
        an area, cell by cell, each with its source; a layer that can't be read is "unknown"."""
        try:
            return await scout(request.app.state.client, settings, (west, south, east, north))
        except ScoutError as err:
            raise HTTPException(422, str(err)) from err

    @app.get("/rainfall")
    async def rainfall(
        request: Request,
        lat: Annotated[float, Query(ge=-90, le=90)],
        lon: Annotated[float, Query(ge=-180, le=180)],
    ) -> Rainfall:
        """Design storm depths at a point (NOAA Atlas 14): rain in each duration at each
        recurrence interval, mm. "unknown" with NOAA's reason where Atlas 14 doesn't cover."""
        return await rainfall_at(request.app.state.client, request.app.state.cache, lat, lon)

    @app.get("/utilities")
    async def utilities(
        request: Request,
        lat: Annotated[float, Query(ge=-90, le=90)],
        lon: Annotated[float, Query(ge=-180, le=180)],
        radius_m: Annotated[float, Query(gt=0, le=3000)] = 1500,
    ) -> Utilities:
        """Power lines round a point: HIFLD transmission lines and OpenStreetMap's local lines
        and poles. Each source that can't be read comes back "unknown" with a note."""
        return await utilities_at(
            request.app.state.client, request.app.state.cache, settings, lat, lon, radius_m
        )

    @app.get("/street-photos")
    async def street_photos(
        request: Request,
        lat: Annotated[float, Query(ge=-90, le=90)],
        lon: Annotated[float, Query(ge=-180, le=180)],
        radius_m: Annotated[float, Query(gt=0, le=200)] = 60,
    ) -> StreetPhotos:
        """Street-level photos round a point (Mapillary; needs MAPILLARY_TOKEN), those facing
        it first. "unknown" with the reason without a token or when Mapillary can't answer."""
        return await photos_near(
            request.app.state.client, request.app.state.cache, settings, lat, lon, radius_m
        )

    @app.post("/lidar/roof")
    async def lidar_roof(request: Request, body: RoofQuery) -> RoofMeasure:
        """A building's roof from the USGS 3DEP lidar over its footprint ([lon, lat] ring):
        ground, eave and ridge heights, shape and pitch. "unknown" with the reason where there's
        no lidar, no index, or too few points (cached)."""
        return await roof_at(
            request.app.state.client, request.app.state.cache, settings, body.footprint
        )

    @app.get("/plants")
    def plants(
        min_temp_f: Annotated[float, Query(ge=-80, le=80)],
        frost_free_days: Annotated[float | None, Query(ge=0, le=366)] = None,
        precip_in: Annotated[float | None, Query(ge=0, le=500)] = None,
        habit: Annotated[str | None, Query(max_length=20)] = None,
        native_only: bool = False,
    ) -> PlantList:
        """Plants (USDA PLANTS) that take a site's cold, fit its frost-free season and aren't
        drowned by its rain: natives first. "unknown" if the plant list isn't built here."""
        return plants_for(
            settings.data_dir, min_temp_f, frost_free_days, precip_in, habit, native_only
        )

    @app.get("/garden/guide")
    async def garden_guide_route(request: Request) -> GardenGuide:
        """How much of each vegetable to plant per person, its spacing and days to harvest
        (MU Extension G6201, read once a year). "unknown" if the guide can't be read."""
        return await garden_guide(request.app.state.client, settings)

    @app.get("/food/staples")
    async def food_staples(request: Request) -> Staples:
        """What a person eats in a year of flour, eggs, meat and milk (USDA ERS, read once a
        year), and what a hen, an animal or a bushel gives (NASS, ERS, Penn State), each with
        its source."""
        try:
            return await staples(request.app.state.client, settings)
        except AdapterError as err:
            raise HTTPException(502, str(err)) from err

    @app.get("/roads")
    async def roads(
        request: Request,
        lat: Annotated[float, Query(ge=-90, le=90)],
        lon: Annotated[float, Query(ge=-180, le=180)],
        radius_m: Annotated[float, Query(gt=0, le=1500)] = 600,
    ) -> Roads:
        """Roads around a point as lines (OpenStreetMap), for lot frontage and access."""
        try:
            return await roads_near(
                request.app.state.client, request.app.state.cache, settings, lat, lon, radius_m
            )
        except AdapterError as err:
            raise HTTPException(502, str(err)) from err

    @app.get("/structures")
    async def structures(
        request: Request,
        lat: Annotated[float, Query(ge=-90, le=90)],
        lon: Annotated[float, Query(ge=-180, le=180)],
        radius_m: Annotated[float, Query(gt=0, le=600)] = 300,
    ) -> Structures:
        """Existing buildings around a point: FEMA USA Structures footprints, occupancy, area
        and height where measured (US only)."""
        try:
            return await structures_at(
                request.app.state.client, request.app.state.cache, lat, lon, radius_m
            )
        except AdapterError as err:
            raise HTTPException(502, str(err)) from err

    @app.get("/assets/splats")
    def list_splats() -> list[dict]:
        """Splat files in data/splats/, as URLs relative to this API."""
        files = sorted(p for p in splat_dir.iterdir() if p.suffix.lower() in SPLAT_EXTS)
        return [
            {
                "name": p.name,
                "url": f"/files/splats/{p.name}",
                "size_bytes": p.stat().st_size,
            }
            for p in files
        ]

    @app.get("/data")
    async def point_data(
        request: Request,
        lat: Annotated[float, Query(ge=-90, le=90)],
        lon: Annotated[float, Query(ge=-180, le=180)],
        refresh: bool = False,
    ) -> SiteData:
        """Site data for any point, before it's saved as a site."""
        return await data_for(request, lat, lon, None, refresh)

    @app.get("/data/{field}")
    async def point_field(
        request: Request,
        field: DataField,
        lat: Annotated[float, Query(ge=-90, le=90)],
        lon: Annotated[float, Query(ge=-180, le=180)],
        refresh: bool = False,
    ) -> Sourced:
        """One SiteData field for a point; the web app loads fields in parallel."""
        return await field_for(request, field, lat, lon, refresh)

    @app.post("/sites", status_code=201)
    def create_site(body: SiteCreate, s: StoreDep) -> Site:
        return s.create_site(body)

    @app.get("/sites")
    def list_sites(s: StoreDep) -> list[Site]:
        return s.list_sites()

    @app.get("/sites/{site_id}")
    def get_site(site: SiteDep) -> Site:
        return site

    @app.get("/tiles/wildfire/legend")
    async def wildfire_legend_json(request: Request) -> dict:
        """The wildfire layer's legend, as the USDA Forest Service publishes it."""
        try:
            return await wildfire_legend(request.app.state.client, settings.data_dir)
        except TileError as err:
            raise HTTPException(502, str(err)) from err

    @app.get("/tiles/wildfire/{z}/{x}/{y}.png")
    async def wildfire_tile_png(request: Request, z: int, x: int, y: int) -> Response:
        """Annual burn probability tiles (USDA Forest Service, CC BY 4.0), cached on disk."""
        try:
            png = await wildfire_tile(request.app.state.client, settings.data_dir, z, x, y)
        except TileError as err:
            code = 404 if "No such tile" in str(err) else 502
            raise HTTPException(code, str(err)) from err
        return Response(png, media_type="image/png", headers={"Cache-Control": "max-age=86400"})

    @app.get("/geocode")
    async def place_search(
        request: Request,
        q: Annotated[str, Query(min_length=2, max_length=200)],
        country: Annotated[str, Query(pattern="^([a-z]{2}|all)$")] = "us",
    ) -> GeocodeResult:
        """An address, town, landmark, or typed coordinates → places to fly to: in the US
        first (worldwide when it has no match), one country, or `all`."""
        where = None if country == "all" else country
        try:
            return await geocode(request.app.state.client, request.app.state.cache, q, where)
        except GeocodeError as err:
            raise HTTPException(502, str(err)) from err

    @app.get("/fit")
    async def point_fit(
        request: Request,
        lat: Annotated[float, Query(ge=-90, le=90)],
        lon: Annotated[float, Query(ge=-180, le=180)],
    ) -> FitReport:
        """How the point suits each intended use: pass / watch / fail checks on its data."""
        return assess(await data_for(request, lat, lon, None, False))

    async def slope_of(request: Request, site: Site) -> ParcelSlope | str | None:
        """The drawn parcel's slope analysis, why it failed, or None with no parcel."""
        if not site.boundary:
            return None
        try:
            return await parcel_slope(request.app.state.client, settings.data_dir, site.boundary)
        except (LandError, httpx.HTTPError) as err:
            return f"elevation unavailable: {str(err) or type(err).__name__}"

    async def soils_of(request: Request, site: Site) -> SoilMap | None:
        """The drawn parcel's soil map, or None (no parcel, or the survey didn't answer: the
        septic check falls back to the soil at the pin)."""
        if not site.boundary:
            return None
        try:
            return await soil_map(
                request.app.state.client, settings.data_dir, site.lat, site.lon, site.boundary
            )
        except (AdapterError, httpx.HTTPError):
            return None

    @app.get("/sites/{site_id}/fit")
    async def site_fit(request: Request, site: SiteDep) -> FitReport:
        data = await data_for(request, site.lat, site.lon, site.id, False)
        slope = await slope_of(request, site)
        soils = await soils_of(request, site)
        return assess(data, site.parcel, slope, soils, site.parcel_source)

    @app.get("/sites/{site_id}/parcel/slope")
    async def site_parcel_slope(request: Request, site: SiteDep) -> ParcelSlope:
        """How the drawn parcel divides up by slope (gentle / moderate / steep / very steep)."""
        result = await slope_of(request, site)
        if result is None:
            raise HTTPException(404, "This site has no parcel boundary yet")
        if isinstance(result, str):
            raise HTTPException(502, result)
        return result

    async def soils_or_502(request: Request, lat: float, lon: float, ring) -> SoilMap:
        try:
            return await soil_map(request.app.state.client, settings.data_dir, lat, lon, ring)
        except (AdapterError, httpx.HTTPError) as err:
            raise HTTPException(502, str(err) or type(err).__name__) from err

    @app.get("/parcels/coverage")
    def parcels_coverage() -> list[dict]:
        """Where County parcel works: each public service, what it covers and its source."""
        return [
            {"covers": s.covers, "state": s.state, "country": s.country, "source": s.name}
            for s in SERVICES
        ]

    @app.get("/parcels/at")
    async def parcels_at(
        request: Request,
        lat: Annotated[float, Query(ge=-90, le=90)],
        lon: Annotated[float, Query(ge=-180, le=180)],
    ) -> ParcelRecord:
        """The county's mapped parcel under (or nearest) a point, from a free public parcel
        service (see /parcels/coverage); 404 where none covers it."""
        if not services_at(lat, lon):
            raise HTTPException(
                404,
                "No free public parcel service covers this spot yet (Havenland has "
                f"{coverage_summary()}; GET /parcels/coverage lists them); draw the boundary "
                "or import a file instead",
            )
        try:
            found = await parcel_at(request.app.state.client, settings.data_dir, lat, lon)
        except (AdapterError, httpx.HTTPError) as err:
            raise HTTPException(502, str(err) or type(err).__name__) from err
        if found is None:
            here = services_at(lat, lon)
            # Map boxes overlap at borders: name only the layers for the state the point is in
            # (from the Census county map), and say plainly when none is.
            try:
                county = await county_at(request.app.state.client, lat, lon)
            except (AdapterError, httpx.HTTPError, ValueError):
                county = None
            state = FIPS_STATES.get(county[0][:2]) if county else None
            if state and here and all(svc.state != state for svc in here):
                raise HTTPException(
                    404,
                    f"No free public parcel service Havenland reads covers {state} yet "
                    f"({county[1]}). Draw the boundary or import a file instead",
                )
            if state:
                here = [svc for svc in here if svc.state == state] or here
            covers = " or ".join(svc.covers for svc in here)
            gaps = "".join(f" {svc.gaps}." for svc in here if svc.gaps)
            raise HTTPException(
                404,
                f"No parcel here in the map for {covers}: the point may be outside "
                f"{covers}, or on a road or water.{gaps} Draw the boundary or import a file "
                "instead",
            )
        return found

    @app.get("/soils/map")
    async def soils_map(
        request: Request,
        lat: Annotated[float, Query(ge=-90, le=90)],
        lon: Annotated[float, Query(ge=-180, le=180)],
    ) -> SoilMap:
        """SSURGO map units around a point, each with NRCS's ratings for septic fields, a
        house, an unpaved road and ground-mounted solar (cached)."""
        return await soils_or_502(request, lat, lon, None)

    @app.get("/sites/{site_id}/soils/map")
    async def site_soils_map(request: Request, site: SiteDep) -> SoilMap:
        """The soil map around a site, covering its parcel, with each unit's share of it."""
        return await soils_or_502(request, site.lat, site.lon, site.boundary)

    @app.get("/sites/{site_id}/data")
    async def site_data(request: Request, site: SiteDep, refresh: bool = False) -> SiteData:
        return await data_for(request, site.lat, site.lon, site.id, refresh)

    @app.get("/sites/{site_id}/data/{field}")
    async def site_field(
        request: Request, site: SiteDep, field: DataField, refresh: bool = False
    ) -> Sourced:
        return await field_for(request, field, site.lat, site.lon, refresh)

    # Sandbox: the same layout engine on a sample plot. No location, so no data calls.

    def sandbox_or_404(sandbox_id: str, s: StoreDep) -> Sandbox:
        box = s.get_sandbox(sandbox_id)
        if not box:
            raise HTTPException(404, f"No sandbox {sandbox_id}")
        return box

    SandboxDep = Annotated[Sandbox, Depends(sandbox_or_404)]

    @app.get("/sandboxes")
    def list_sandboxes(s: StoreDep) -> list[Sandbox]:
        return s.list_sandboxes()

    @app.post("/sandboxes", status_code=201)
    def create_sandbox(body: SandboxCreate, s: StoreDep) -> Sandbox:
        return s.create_sandbox(body)

    @app.patch("/sandboxes/{sandbox_id}")
    def update_sandbox(box: SandboxDep, body: SandboxUpdate, s: StoreDep) -> Sandbox:
        return s.update_sandbox(box.id, body)

    @app.delete("/sandboxes/{sandbox_id}", status_code=204)
    def delete_sandbox(box: SandboxDep, s: StoreDep) -> None:
        s.delete_sandbox(box.id)

    @app.get("/sandboxes/{sandbox_id}/layout")
    def get_sandbox_layout(box: SandboxDep, s: StoreDep) -> Layout:
        return s.get_layout(box.id, "sandbox") or Layout(sandbox_id=box.id, updated_at="")

    @app.put("/sandboxes/{sandbox_id}/layout")
    def save_sandbox_layout(box: SandboxDep, body: LayoutIn, s: StoreDep) -> Layout:
        return s.save_layout(box.id, body, "sandbox")

    Frame = Literal["scan", "land"]

    @app.get("/sites/{site_id}/layout")
    def get_layout(site: SiteDep, s: StoreDep, frame: Frame = "scan") -> Layout:
        """frame=scan: blocks on the site's splat scan; frame=land: on the real land, in metres."""
        kind = "land" if frame == "land" else "site"
        return s.get_layout(site.id, kind) or Layout(site_id=site.id, updated_at="")

    @app.put("/sites/{site_id}/layout")
    def save_layout(site: SiteDep, body: LayoutIn, s: StoreDep, frame: Frame = "scan") -> Layout:
        return s.save_layout(site.id, body, "land" if frame == "land" else "site")

    # Versions: named copies of a layout, to compare or go back to.

    def _new_version(s: Store, owner_id: str, kind: str, body: LayoutVersionIn) -> LayoutVersion:
        version = s.save_version(owner_id, kind, body)
        if version is None:
            raise HTTPException(
                409, f"This layout already keeps {s.MAX_VERSIONS} versions; delete one first."
            )
        return version

    def _drop_version(s: Store, owner_id: str, kind: str, version_id: str) -> None:
        if not s.delete_version(owner_id, kind, version_id):
            raise HTTPException(404, "No such version")

    @app.get("/sites/{site_id}/layout/versions")
    def list_versions(site: SiteDep, s: StoreDep, frame: Frame = "scan") -> list[LayoutVersion]:
        return s.list_versions(site.id, "land" if frame == "land" else "site")

    @app.post("/sites/{site_id}/layout/versions", status_code=201)
    def save_version(
        site: SiteDep, body: LayoutVersionIn, s: StoreDep, frame: Frame = "scan"
    ) -> LayoutVersion:
        return _new_version(s, site.id, "land" if frame == "land" else "site", body)

    @app.delete("/sites/{site_id}/layout/versions/{version_id}", status_code=204)
    def delete_version(site: SiteDep, version_id: str, s: StoreDep, frame: Frame = "scan") -> None:
        _drop_version(s, site.id, "land" if frame == "land" else "site", version_id)

    @app.get("/sandboxes/{sandbox_id}/layout/versions")
    def list_sandbox_versions(box: SandboxDep, s: StoreDep) -> list[LayoutVersion]:
        return s.list_versions(box.id, "sandbox")

    @app.post("/sandboxes/{sandbox_id}/layout/versions", status_code=201)
    def save_sandbox_version(box: SandboxDep, body: LayoutVersionIn, s: StoreDep) -> LayoutVersion:
        return _new_version(s, box.id, "sandbox", body)

    @app.delete("/sandboxes/{sandbox_id}/layout/versions/{version_id}", status_code=204)
    def delete_sandbox_version(box: SandboxDep, version_id: str, s: StoreDep) -> None:
        _drop_version(s, box.id, "sandbox", version_id)

    @app.get("/sites/{site_id}/solar")
    async def site_solar(
        request: Request,
        site: SiteDep,
        kw: Annotated[float, Query(gt=0, le=10_000)],
        tilt: Annotated[float | None, Query(ge=0, le=90)] = None,
        azimuth: Annotated[float | None, Query(ge=0, lt=360)] = None,
        roof: bool = False,
    ) -> Sourced:
        """PVWatts yield for the solar capacity placed in the layout (cached per kW), or for
        panels on one roof face: its tilt and azimuth, flush-mounted."""
        face = {} if tilt is None or azimuth is None else {
            "tilt": round(tilt, 1), "azimuth": round(azimuth), "roof": roof
        }  # fmt: skip
        return await run_adapter(
            pvwatts,
            site.lat,
            site.lon,
            client=request.app.state.client,
            cache=request.app.state.cache,
            settings=settings,
            kw=round(kw, 2),
            **face,
        )

    @app.get("/sites/{site_id}/offgrid")
    async def site_offgrid(request: Request, site: SiteDep) -> OffGrid:
        """Hourly solar per kW (PVWatts) and a county home's hourly electricity (NREL End-Use
        Load Profiles), for sizing a battery and generator. Each is cached; the load profile's
        first fetch in a county downloads ~28 MB."""
        args = dict(
            client=request.app.state.client, cache=request.app.state.cache, settings=settings
        )
        solar, load = await asyncio.gather(
            run_adapter(pvwatts_hourly, site.lat, site.lon, **args),
            run_adapter(loadprofile, site.lat, site.lon, **args),
        )
        return OffGrid(solar=solar, load=load)

    @app.get("/sites/{site_id}/weather")
    async def site_weather(request: Request, site: SiteDep) -> Sourced:
        """The typical year hour by hour (PVWatts' NSRDB weather): outdoor temperature, beam
        and diffuse sun. For cooling loads (cached)."""
        return await run_adapter(
            pvwatts_weather,
            site.lat,
            site.lon,
            client=request.app.state.client,
            cache=request.app.state.cache,
            settings=settings,
        )

    async def site_facts(request: Request, site: Site, s: Store) -> list[str]:
        """The brief's facts about a site, each with its source (the listing draft uses them
        too): site data, the layout and its solar, and the zoning."""
        data = await data_for(request, site.lat, site.lon, site.id, False)
        # The layout built on the real land (what the report reads), else one on the scan.
        layout = s.get_layout(site.id, "land") or s.get_layout(site.id)
        kw = sum(b.kw or 0 for b in layout.blocks if b.type == "solar_row") if layout else 0
        placed = (
            await run_adapter(
                pvwatts,
                site.lat,
                site.lon,
                client=request.app.state.client,
                cache=request.app.state.cache,
                settings=settings,
                kw=round(kw, 2),
            )
            if kw
            else None
        )
        if placed is not None:
            # Cached adapter results come back untyped; give the brief a typed Solar value.
            placed = Sourced[Solar].model_validate(placed.model_dump())
        try:
            zoning_here = await zoning_at(request.app.state.client, site.lat, site.lon)
        except (httpx.HTTPError, AdapterError, ValueError):
            zoning_here = None  # the brief says zoning is unknown
        return build_facts(site, data, layout, placed, zoning_here)

    @app.post("/listings/draft")
    async def listing_draft(body: DraftIn, request: Request, s: StoreDep) -> ListingDraft:
        """A first draft of a listing's description from the site's land report (local AI):
        every number from the facts, nothing about who should buy."""
        site = s.get_site(body.site_id)
        if not site:
            raise HTTPException(404, f"No site {body.site_id}")
        try:
            await pick_model(request.app.state.client, settings)
        except OllamaUnavailable as err:
            raise HTTPException(503, str(err)) from err
        facts = await site_facts(request, site, s)
        try:
            return await draft_listing(request.app.state.client, settings, facts, body)
        except OllamaUnavailable as err:
            raise HTTPException(503, str(err)) from err

    @app.get("/llm")
    def llm_status() -> dict:
        """Which language model the AI features use, and Claude's spend this week against its
        cap (app/claude_llm.py). No key or secret is ever returned."""
        out: dict = {"llm": settings.llm}
        if settings.llm == "claude":
            out |= {
                "model": settings.claude_model,
                "key_set": claude_llm.has_key(),
                "week_usd": round(claude_llm.spent_this_week(settings.data_dir), 4),
                "cap_usd": settings.claude_weekly_cap_usd,
            }
        return out

    @app.get("/sites/{site_id}/brief/facts")
    async def site_brief_facts(request: Request, site: SiteDep, s: StoreDep) -> list[str]:
        """The facts a brief is written from, exactly as the model is given them (no model)."""
        return await site_facts(request, site, s)

    @app.post("/sites/{site_id}/brief")
    async def site_brief(request: Request, site: SiteDep, s: StoreDep) -> Brief:
        """Phase 5: plain-English brief from a local Ollama model, numbers checked against facts."""
        # Ask for the model first: no point gathering a dozen sources for nobody to read.
        try:
            model = await pick_model(request.app.state.client, settings)
        except OllamaUnavailable as err:
            raise HTTPException(503, str(err)) from err
        facts = await site_facts(request, site, s)
        try:
            return await write_brief(request.app.state.client, settings, site, facts, model)
        except OllamaUnavailable as err:
            raise HTTPException(503, str(err)) from err

    @app.patch("/sites/{site_id}")
    def update_site(site_id: str, body: SiteUpdate, s: StoreDep) -> Site:
        site = s.update_site(site_id, body)
        if not site:
            raise HTTPException(404, f"No site {site_id}")
        return site

    @app.delete("/sites/{site_id}", status_code=204)
    def delete_site(site_id: str, s: StoreDep) -> None:
        if not s.delete_site(site_id):
            raise HTTPException(404, f"No site {site_id}")
        shutil.rmtree(photos_dir / site_id, ignore_errors=True)

    PHOTO_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
    PHOTO_MAX = 8 * 1024 * 1024

    @app.post("/sites/{site_id}/photos", status_code=201)
    async def add_photo(site: SiteDep, request: Request) -> dict[str, str]:
        """A photo for a note on the site: the image as the request body (JPEG, PNG or WebP,
        up to 8 MB), kept under data/photos. Returns its served path."""
        kind = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
        if kind not in PHOTO_TYPES:
            raise HTTPException(415, "Send a JPEG, PNG or WebP image")
        body = await request.body()
        if not body:
            raise HTTPException(422, "The image is empty")
        if len(body) > PHOTO_MAX:
            raise HTTPException(413, "Photos are kept to 8 MB")
        folder = photos_dir / site.id
        folder.mkdir(parents=True, exist_ok=True)
        name = f"{uuid.uuid4().hex}.{PHOTO_TYPES[kind]}"
        (folder / name).write_bytes(body)
        return {"url": f"/files/photos/{site.id}/{name}"}

    return app


app = create_app()
