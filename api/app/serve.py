"""Havenland on one localhost: the API under /api and the built web app everywhere else.

Build the web app once (`cd web; npm run build`), then (PowerShell, from api\\):

    .venv\\Scripts\\python -m uvicorn app.serve:app --port 8080

and open http://localhost:8080. Pages the web app routes itself (/app, /settings, /report/…,
/packet/…, /compare) get index.html. HAVENLAND_WEB_DIST points elsewhere for the build; the API
reads its own settings (.env, HAVENLAND_DATA_DIR) as it does on its own.
"""

import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.main import create_app

DIST = Path(os.getenv("HAVENLAND_WEB_DIST", Path(__file__).resolve().parents[2] / "web" / "dist"))


class SinglePageApp(StaticFiles):
    """Static files, with index.html for any path that isn't a file (the app's own routes)."""

    async def get_response(self, path: str, scope):
        try:
            return await super().get_response(path, scope)
        except StarletteHTTPException as err:
            if err.status_code != 404:
                raise
            return await super().get_response("index.html", scope)


def build(dist: Path = DIST) -> FastAPI:
    api = create_app()

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        # A mounted app's own startup and shutdown don't run under the parent: run them here.
        async with api.router.lifespan_context(api):
            yield

    root = FastAPI(title="Havenland", lifespan=lifespan, docs_url=None, redoc_url=None)
    root.mount("/api", api)
    if (dist / "index.html").exists():
        root.mount("/", SinglePageApp(directory=dist, html=True), name="web")
    else:

        @root.get("/")
        def not_built() -> dict:
            return {"error": f"The web app isn't built: run `npm run build` in web/ ({dist})"}

    return root


app = build()
