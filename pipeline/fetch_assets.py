"""Runs in: PowerShell or WSL2, with the API's venv:

    api\\.venv\\Scripts\\python pipeline\\fetch_assets.py

Downloads the photo-scanned materials and furniture the building designer uses (Phase 7) from
Poly Haven (polyhaven.com; all CC0, free for any use) into data/assets/, and writes
data/assets/manifest.json. ~150 MB, gitignored. Re-running skips files already present.
Without these the app still works, with plain colours and simple procedural furniture.
"""

import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "assets"
API = "https://api.polyhaven.com"
RES = "1k"

# Material key used by building plans -> Poly Haven texture id.
TEXTURES = {
    # exterior walls
    "cedar_siding": "japanese_cedar_planks",
    "weathered_siding": "weathered_plank_siding",
    "black_planks": "black_painted_planks",
    "white_planks": "white_planks_clean",
    "stucco": "white_stucco",
    "brick": "brick_wall_001",
    "concrete": "concrete_wall_001",
    "corrugated_metal": "corrugated_iron_02",
    # roofs
    "standing_seam": "box_profile_metal_sheet",
    "slate": "roof_slates_02",
    "clay_tile": "clay_roof_tiles",
    # floors and interior
    "oak_floor": "oak_wood_planks",
    "plank_floor": "plank_flooring_02",
    "tile_floor": "interior_tiles",
    "terrazzo": "terrazzo_tiles",
    "concrete_floor": "concrete_floor_02",
    "plaster": "plastered_wall",
    "deck": "brown_planks_05",
    # grounds and props
    "bark": "bark_brown_02",
    "gravel": "gravel_floor",
    # soft furnishings
    "linen": "rough_linen",
    "leather": "fabric_leather_02",
}

# Furniture key -> Poly Haven model id (real dimensions come from Poly Haven's metadata).
MODELS = {
    "sofa": "sofa_02",
    "sofa_large": "sofa_03",
    "armchair": "modern_arm_chair_01",
    "coffee_table": "modern_coffee_table_01",
    "side_table": "side_table_01",
    "dining_table": "wooden_table_02",
    "dining_table_large": "painted_wooden_table",
    "dining_chair": "painted_wooden_chair_01",
    "nightstand": "painted_wooden_nightstand",
    "shelf": "Shelf_01",
    "bookshelf": "wooden_bookshelf_worn",
    "cabinet": "modern_wooden_cabinet",
    "stove": "electric_stove",
    "desk": "SchoolDesk_01",
    "office_chair": "SchoolChair_01",
    "stool": "wooden_stool_01",
    "steel_shelves": "steel_frame_shelves_01",
    "tool_cart": "tool_cart",
    "drill_press": "drill_press_01",
    "metal_desk": "metal_office_desk",
    "pendant_lamp": "hanging_industrial_lamp",
    "masonry_heater": "scandinavian_masonry_heater",
    "fire_pit": "stone_fire_pit",
    "picnic_table": "wooden_picnic_table",
    "bench": "painted_wooden_bench",
    "plant": "potted_plant_02",
}


def download(client: httpx.Client, url: str, dest: Path) -> None:
    if dest.exists() and dest.stat().st_size > 0:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_suffix(dest.suffix + ".part")
    with client.stream("GET", url) as r:
        r.raise_for_status()
        with part.open("wb") as f:
            for chunk in r.iter_bytes(1 << 16):
                f.write(chunk)
    part.replace(dest)


def fetch_texture(client: httpx.Client, key: str, pid: str) -> dict:
    files = client.get(f"{API}/files/{pid}").raise_for_status().json()
    info = client.get(f"{API}/info/{pid}").raise_for_status().json()
    maps = {"map": "Diffuse", "normal": "nor_gl", "arm": "arm"}
    out = {}
    for name, field in maps.items():
        if field not in files:
            continue
        url = files[field][RES]["jpg"]["url"]
        dest = OUT / "textures" / key / f"{name}.jpg"
        download(client, url, dest)
        out[name] = f"/files/assets/textures/{key}/{name}.jpg"
    # Real-world size of one texture tile, so walls and floors repeat at true scale.
    dims = info.get("dimensions") or [2000, 2000]
    return {"id": pid, "size_m": [dims[0] / 1000, dims[1] / 1000], "files": out}


def fetch_model(client: httpx.Client, key: str, pid: str) -> dict:
    files = client.get(f"{API}/files/{pid}").raise_for_status().json()
    info = client.get(f"{API}/info/{pid}").raise_for_status().json()
    gltf = files["gltf"][RES]["gltf"]
    folder = OUT / "models" / key
    name = gltf["url"].rsplit("/", 1)[-1]
    download(client, gltf["url"], folder / name)
    for rel, meta in (gltf.get("include") or {}).items():
        download(client, meta["url"], folder / rel)
    dims = info.get("dimensions") or [1000, 1000, 1000]
    return {
        "id": pid,
        "name": info.get("name", pid),
        "url": f"/files/assets/models/{key}/{name}",
        "size_m": [round(d / 1000, 3) for d in dims],  # width, depth, height
    }


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = {"source": "Poly Haven (polyhaven.com), CC0", "textures": {}, "models": {}}
    failures = []
    with httpx.Client(timeout=120, follow_redirects=True) as client:
        with ThreadPoolExecutor(max_workers=6) as pool:
            tex = {k: pool.submit(fetch_texture, client, k, v) for k, v in TEXTURES.items()}
            mod = {k: pool.submit(fetch_model, client, k, v) for k, v in MODELS.items()}
            for k, fut in tex.items():
                try:
                    manifest["textures"][k] = fut.result()
                except Exception as err:  # keep going; the app falls back per item
                    failures.append(f"texture {k}: {err}")
            for k, fut in mod.items():
                try:
                    manifest["models"][k] = fut.result()
                except Exception as err:
                    failures.append(f"model {k}: {err}")
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    size = sum(p.stat().st_size for p in OUT.rglob("*") if p.is_file()) / 1e6
    print(
        f"{len(manifest['textures'])} materials, {len(manifest['models'])} models, {size:.0f} MB "
        f"in {OUT}"
    )
    for f in failures:
        print("  skipped", f)
    return 0


if __name__ == "__main__":
    sys.exit(main())
