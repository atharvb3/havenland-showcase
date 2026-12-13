"""Settings loaded from the repo-root .env (never committed)."""

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

REPO_ROOT = Path(__file__).resolve().parents[2]
load_dotenv(REPO_ROOT / ".env")


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    nrel_api_key: str
    opentopo_api_key: str
    cors_origins: list[str]
    nrel_api_base: str = "https://developer.nlr.gov"
    overpass_url: str = "https://overpass-api.de/api/interpreter"
    adapter_timeout_s: float = 4.5
    ollama_url: str = "http://127.0.0.1:11434"
    ollama_model: str = ""  # empty = the largest chat model installed
    ollama_timeout_s: float = 300
    # Layers to put on the GPU: None = Ollama decides; 0 = CPU only (when the GPU is busy).
    ollama_num_gpu: int | None = None
    # The language model: "ollama" (free, local; the default) or "claude" (Anthropic API, billed:
    # ANTHROPIC_API_KEY in .env; app/claude_llm.py keeps a weekly dollar cap).
    llm: str = "ollama"
    claude_model: str = "claude-opus-5-5"
    claude_weekly_cap_usd: float = 15.0
    # Google Photorealistic 3D Tiles (optional, billed by Google past its free tier). The browser
    # needs this key; restrict it to your site's referrers in Google Cloud Console.
    google_maps_key: str = ""
    # Mapillary client access token (free account): street-level photos of buildings.
    mapillary_token: str = ""
    # Accounts that review reports (emails, lower case): HAVENLAND_ADMINS=a@x.com,b@y.com
    admins: tuple[str, ...] = ()
    # Sessions per calendar month before the app stops using Google and shows free USGS land.
    google_3d_monthly_sessions: int = 900
    cache_ttl_days: int = 30


def load_settings() -> Settings:
    data_dir = Path(os.getenv("HAVENLAND_DATA_DIR", REPO_ROOT / "data")).resolve()
    origins = os.getenv("HAVENLAND_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    return Settings(
        data_dir=data_dir,
        nrel_api_key=os.getenv("NREL_API_KEY", "").strip(),
        opentopo_api_key=os.getenv("OPENTOPO_API_KEY", "").strip(),
        cors_origins=[o.strip() for o in origins.split(",") if o.strip()],
        # NREL became the National Laboratory of the Rockies; developer.nrel.gov no longer resolves.
        nrel_api_base=os.getenv("NREL_API_BASE", "https://developer.nlr.gov").rstrip("/"),
        overpass_url=os.getenv("OVERPASS_URL", "https://overpass-api.de/api/interpreter"),
        adapter_timeout_s=float(os.getenv("HAVENLAND_ADAPTER_TIMEOUT_S", "4.5")),
        google_maps_key=os.getenv("GOOGLE_MAPS_API_KEY", "").strip(),
        mapillary_token=os.getenv("MAPILLARY_TOKEN", "").strip(),
        admins=tuple(
            e.strip().lower() for e in os.getenv("HAVENLAND_ADMINS", "").split(",") if e.strip()
        ),
        google_3d_monthly_sessions=int(os.getenv("GOOGLE_3D_MONTHLY_SESSIONS", "900")),
        ollama_url=os.getenv("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/"),
        ollama_model=os.getenv("OLLAMA_MODEL", "").strip(),
        ollama_timeout_s=float(os.getenv("OLLAMA_TIMEOUT_S", "300")),
        ollama_num_gpu=int(v) if (v := os.getenv("OLLAMA_NUM_GPU", "").strip()) else None,
        llm="claude" if os.getenv("HAVENLAND_LLM", "").strip().lower() == "claude" else "ollama",
        claude_model=os.getenv("CLAUDE_MODEL", "").strip() or "claude-opus-5-5",
        claude_weekly_cap_usd=float(os.getenv("CLAUDE_WEEKLY_CAP_USD", "15")),
    )
