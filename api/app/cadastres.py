"""Parcels outside the US: national and state cadastres' own open services (no key).

Each is a `parcels.Service` with its own `query`, since few are ArcGIS layers: France's IGN API
Carto, the Dutch Kadaster's OGC API on PDOK, Poland's ULDK, INSPIRE and ALKIS WFS in Spain,
Czechia and three German states (GML, latitude first), GeoServer WFS (GeoJSON) in Berlin,
Estonia, Portugal, Flanders, Victoria and British Columbia, Norway's property API, Switzerland's
geo.admin identify, and ArcGIS layers in New Zealand and three Australian jurisdictions.

The EU's High-Value Datasets regulation (2023/138) has required cadastral parcels to be free
through an API since June 2024, which is why most of Europe needs no key. Areas are the
register's own (square metres, kept here as acres) only where the record gives one; Poland,
Norway, Switzerland, Victoria, Flanders and British Columbia give none, so the register area
reads as unknown and only the mapped area shows. Owner names aren't in any of these.

Verified live 2026-10-26 at the test points in tests/test_cadastres.py.
"""

import json
import math
import xml.etree.ElementTree as ET

import httpx

from app.adapters.base import AdapterError, check, json_of
from app.parcels import (
    SERVICES,
    Service,
    _acres_m2,
    _num,
    _text,
    _title,
    _url,
    esri_rings_to_geojson,
)


def _box(lat: float, lon: float, metres: float) -> tuple[float, float, float, float]:
    """(south, west, north, east) `metres` around the point."""
    dlat = metres / 111_320
    dlon = metres / (111_320 * max(math.cos(math.radians(lat)), 0.01))
    return lat - dlat, lon - dlon, lat + dlat, lon + dlon


def _reach(near: float) -> float:
    # A point query is a box half a metre across. Services match the box against each parcel's
    # envelope, so a concave neighbour can come back too: they're sorted by distance after.
    return max(near, 0.25)


async def _json(client: httpx.AsyncClient, svc: Service, params: dict, url: str | None = None):
    res = check(await client.get(url or svc.url, params=params, timeout=30), svc.name)
    data = json_of(res, svc.name)
    if isinstance(data, dict) and ("error" in data or "exception" in data):
        raise AdapterError(f"{svc.name} answered: {str(data)[:200]}")
    return data


def _features(data) -> list[dict]:
    return (data.get("features") or []) if isinstance(data, dict) else []


# --- query functions -------------------------------------------------------------------------


async def apicarto_features(client, svc, lat, lon, near):
    """IGN API Carto's cadastre module: parcels intersecting a GeoJSON geometry."""
    if near:
        s, w, n, e = _box(lat, lon, near)
        geom = {"type": "Polygon", "coordinates": [[[w, s], [e, s], [e, n], [w, n], [w, s]]]}
    else:
        geom = {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]}
    params = {"geom": json.dumps(geom, separators=(",", ":")), "_limit": "20"}
    return _features(await _json(client, svc, params))


async def ogcapi_features(client, svc, lat, lon, near):
    """OGC API Features items in a box (lon/lat order, CRS84)."""
    s, w, n, e = _box(lat, lon, _reach(near))
    params = {"bbox": f"{w:.7f},{s:.7f},{e:.7f},{n:.7f}", "f": "json", "limit": "20"}
    return _features(await _json(client, svc, params))


def wfs_geojson(type_name: str):
    """A WFS 2.0 GetFeature as GeoJSON in a box (EPSG:4326, latitude first in the bbox)."""

    async def query(client, svc, lat, lon, near):
        s, w, n, e = _box(lat, lon, _reach(near))
        params = {
            "service": "WFS",
            "version": "2.0.0",
            "request": "GetFeature",
            "typeNames": type_name,
            "outputFormat": "application/json",
            "srsName": "EPSG:4326",
            "count": "20",
            "bbox": f"{s:.7f},{w:.7f},{n:.7f},{e:.7f},urn:ogc:def:crs:EPSG::4326",
        }
        return _features(await _json(client, svc, params))

    return query


def wfs_gml(type_name: str, count: int = 20):
    """A WFS 2.0 GetFeature in a box, answered in GML 3.2 (read by gml_features)."""

    async def query(client, svc, lat, lon, near):
        s, w, n, e = _box(lat, lon, _reach(near))
        params = {
            "service": "WFS",
            "version": "2.0.0",
            "request": "GetFeature",
            "typeNames": type_name,
            "count": str(count),
            "srsName": "urn:ogc:def:crs:EPSG::4326",
            "bbox": f"{s:.7f},{w:.7f},{n:.7f},{e:.7f},urn:ogc:def:crs:EPSG::4326",
        }
        res = check(await client.get(svc.url, params=params, timeout=30), svc.name)
        return gml_features(res.content, svc.name)

    return query


async def uldk_features(client, svc, lat, lon, near):
    """Poland's ULDK GetParcelByXY: one parcel, as pipe-separated text with EWKT. It can't
    search nearby, so a point off every parcel is a miss."""
    if near:
        return []
    params = {
        "request": "GetParcelByXY",
        "xy": f"{lon:.6f},{lat:.6f},4326",
        "result": "geom_wkt,id,voivodeship,county,commune,region,parcel",
        "srid": "4326",
    }
    res = check(await client.get(svc.url, params=params, timeout=30), svc.name)
    return uldk_parse(res.text, svc.name)


async def kartverket_features(client, svc, lat, lon, near):
    """Kartverket's property API: the land parcels (teiger) at or within a radius of a point
    (ETRS89, within a metre of WGS84)."""
    params = {
        "nord": f"{lat:.6f}",
        "ost": f"{lon:.6f}",
        "koordsys": "4258",
        "utkoordsys": "4258",
        "radius": str(int(_reach(near))),
    }
    data = await _json(client, svc, params)
    return [f for f in _features(data) if (f.get("properties") or {}).get("objekttype") == "Teig"]


async def geoadmin_features(client, svc, lat, lon, near):
    """geo.admin.ch identify on the cantons' CadastralWebMap (official survey parcels)."""
    s, w, n, e = _box(lat, lon, 50)
    params = {
        "geometry": f"{lon:.6f},{lat:.6f}",
        "geometryType": "esriGeometryPoint",
        "layers": "all:ch.kantone.cadastralwebmap-farbe",
        "sr": "4326",
        # 100 px across 100 m: a pixel is a metre.
        "tolerance": str(int(near)),
        "mapExtent": f"{w:.6f},{s:.6f},{e:.6f},{n:.6f}",
        "imageDisplay": "100,100,96",
        "returnGeometry": "true",
        "geometryFormat": "geojson",
    }
    data = await _json(client, svc, params)
    feats = []
    for r in (data.get("results") or []) if isinstance(data, dict) else []:
        geom = r.get("geometry") or {}
        if "rings" in geom:
            geom = esri_rings_to_geojson(geom)
        if geom:
            feats.append({"geometry": geom, "properties": r.get("properties") or {}})
    return feats


# --- parsers ---------------------------------------------------------------------------------

GML = "{http://www.opengis.net/gml/3.2}"
XLINK_TITLE = "{http://www.w3.org/1999/xlink}title"


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _pos_list(text: str) -> list[list[float]]:
    """A GML posList in EPSG:4326 (latitude first) as [lon, lat] pairs."""
    v = [float(x) for x in text.split()]
    return [[v[i + 1], v[i]] for i in range(0, len(v) - 1, 2)]


def gml_features(content: bytes, name: str) -> list[dict]:
    """WFS 2.0 GML 3.2 members as GeoJSON-like features: every gml:Polygon or PolygonPatch's
    rings (exterior first), and the member's simple fields (an xlink title as `<field>_title`).
    """
    try:
        root = ET.fromstring(content)
    except ET.ParseError as err:
        raise AdapterError(f"{name} sent a response that isn't XML: {content[:200]!r}") from err
    if _local(root.tag) == "ExceptionReport":
        raise AdapterError(f"{name} answered: {ET.tostring(root, 'unicode')[:200]}")
    feats = []
    for member in root:
        if _local(member.tag) != "member":
            continue
        for feat in member:
            polys = []
            for poly in feat.iter():
                if _local(poly.tag) not in ("Polygon", "PolygonPatch"):
                    continue
                rings = []
                for part in poly:
                    pl = part.find(f".//{GML}posList")
                    if _local(part.tag) in ("exterior", "interior") and pl is not None:
                        ring = _pos_list(pl.text or "")
                        if _local(part.tag) == "exterior":
                            rings.insert(0, ring)
                        else:
                            rings.append(ring)
                if rings:
                    polys.append(rings)
            props = {}
            for el in feat.iter():
                if el is feat or el.tag.startswith(GML) or len(el):
                    continue
                key = _local(el.tag)
                if el.get(XLINK_TITLE):
                    props[f"{key}_title"] = el.get(XLINK_TITLE)
                if (el.text or "").strip():
                    props.setdefault(key, el.text.strip())
            if polys:
                geom = (
                    {"type": "Polygon", "coordinates": polys[0]}
                    if len(polys) == 1
                    else {"type": "MultiPolygon", "coordinates": polys}
                )
                feats.append({"geometry": geom, "properties": props})
    return feats


def _wkt_rings(body: str) -> list[list[list[float]]]:
    """'(x y, x y, ...), (...)' -> rings."""
    rings = []
    for part in body.split("),"):
        pts = part.strip().strip("()").split(",")
        rings.append([[float(c) for c in p.split()[:2]] for p in pts if p.strip()])
    return rings


def uldk_parse(text: str, name: str) -> list[dict]:
    """ULDK's answer: "0" then "SRID=4326;POLYGON((...))|id|voivodeship|county|commune|region|
    parcel" on success; "-1 ..." (no parcel there) otherwise."""
    lines = [ln for ln in text.strip().splitlines() if ln.strip()]
    if not lines or lines[0].strip() != "0" or len(lines) < 2:
        return []
    fields = lines[1].split("|")
    if len(fields) < 7:
        raise AdapterError(f"{name} sent an answer it doesn't usually send: {text[:200]!r}")
    wkt = fields[0].split(";", 1)[-1].strip()
    feats = []
    if wkt.upper().startswith("POLYGON"):
        polys = [_wkt_rings(wkt[wkt.index("(") + 1 : wkt.rindex(")")])]
    elif wkt.upper().startswith("MULTIPOLYGON"):
        inner = wkt[wkt.index("(") + 1 : wkt.rindex(")")]
        polys = [_wkt_rings(p.strip().strip("()") + ")") for p in inner.split(")),")]
    else:
        return []
    keys = ("id", "voivodeship", "county", "commune", "region", "parcel")
    props = dict(zip(keys, (f.strip() for f in fields[1:7]), strict=True))
    geom = (
        {"type": "Polygon", "coordinates": polys[0]}
        if len(polys) == 1
        else {"type": "MultiPolygon", "coordinates": polys}
    )
    feats.append({"geometry": geom, "properties": props})
    return feats


# --- readers ---------------------------------------------------------------------------------


def _s(v) -> str | None:
    v = str(v if v is not None else "").strip()
    return v or None


def _alkis(a: dict) -> dict:
    """The ALKIS-vereinfacht Flurstück (NRW, Brandenburg, Hessen)."""
    nr = "/".join(x for x in (_s(a.get("flstnrzae")), _s(a.get("flstnrnen"))) if x)
    uses = []
    for part in str(a.get("tntxt") or "").split("|"):
        use, _, m2 = part.partition(";")
        if use.strip():
            area = _num(m2)
            uses.append(f"{use.strip()} ({area:,.0f} m²)" if area else use.strip())
    return {
        "parcel_id": _s(a.get("flstkennz")),
        "county": _s(a.get("gemeinde")),
        "acres": _acres_m2(a.get("flaeche")),
        "legal": _text(
            f"Gemarkung {a['gemarkung']}" if a.get("gemarkung") else None,
            f"Flur {a['flur']}" if a.get("flur") else None,
            f"Flurstück {nr}" if nr else None,
            _s(a.get("lagebeztxt")),
        ),
        "zoning": None,
        "land_use": ", ".join(uses)[:120] or None,
    }


def _inspire_cp(a: dict) -> dict:
    """An INSPIRE CadastralParcel (Czechia, Spain)."""
    return {
        "parcel_id": _s(a.get("nationalCadastralReference")),
        "county": _s(a.get("administrativeUnit_title")),
        "acres": _acres_m2(a.get("areaValue")),
        "legal": _text(
            f"Cadastral area {a['zoning_title']}" if a.get("zoning_title") else None,
            f"Parcel {a['label']}" if a.get("label") else None,
        ),
        "zoning": None,
    }


def _bc(a: dict) -> dict:
    muni = _s(a.get("MUNICIPALITY"))
    return {
        "parcel_id": _s(a.get("PID_FORMATTED")) or _s(a.get("PARCEL_NAME")),
        "county": muni if muni and muni != "Rural" else _s(a.get("REGIONAL_DISTRICT")),
        "acres": None,  # FEATURE_AREA_SQM is the outline's own area, not the titled area
        "legal": _text(
            f"Plan {a['PLAN_NUMBER']}" if a.get("PLAN_NUMBER") else None,
            _s(a.get("PARCEL_CLASS")),
        ),
        "zoning": None,
    }


INTERNATIONAL = [
    Service(
        name="Parcellaire Express (IGN, from the DGFiP cadastre) via API Carto",
        covers="France",
        country="FR",
        state="",
        url="https://apicarto.ign.fr/api/cadastre/parcelle",
        bbox=(-5.2, 41.3, 9.6, 51.1),
        query=apicarto_features,
        read=lambda a: {
            "parcel_id": _s(a.get("idu")),
            "county": _s(a.get("nom_com")),
            "acres": _acres_m2(a.get("contenance")),
            "legal": _text(
                f"Section {a['section']}" if a.get("section") else None,
                f"No. {a['numero']}" if a.get("numero") else None,
            ),
            "zoning": None,
        },
    ),
    Service(
        name="Kadastrale Kaart (Kadaster, BRK) via PDOK",
        covers="Netherlands",
        country="NL",
        state="",
        url="https://api.pdok.nl/kadaster/brk-kadastrale-kaart/ogc/v1/collections/perceel/items",
        bbox=(3.3, 50.75, 7.23, 53.56),
        query=ogcapi_features,
        read=lambda a: {
            # "Akkrum C 584": the cadastral municipality, section and number, as the
            # Kadaster writes a parcel.
            "parcel_id": " ".join(
                str(a[k]).strip()
                for k in ("kadastrale_gemeente_waarde", "sectie", "perceelnummer")
                if _s(a.get(k))
            )
            or None,
            "county": _s(a.get("kadastrale_gemeente_waarde")),
            "acres": _acres_m2(a.get("kadastrale_grootte_waarde")),
            "legal": _text(
                f"Kadastrale gemeente {a['kadastrale_gemeente_waarde']}"
                if a.get("kadastrale_gemeente_waarde")
                else None,
                f"sectie {a['sectie']}" if a.get("sectie") else None,
                f"perceel {a['perceelnummer']}" if a.get("perceelnummer") else None,
            ),
            "zoning": None,
        },
    ),
    Service(
        name="ULDK parcel service (GUGiK, Polish Head Office of Geodesy and Cartography)",
        covers="Poland",
        country="PL",
        state="",
        url="https://uldk.gugik.gov.pl/",
        bbox=(14.1, 49.0, 24.2, 54.9),
        query=uldk_features,
        read=lambda a: {
            "parcel_id": _s(a.get("id")),
            "county": _s(a.get("commune")),
            "acres": None,  # ULDK gives no register area
            "legal": _text(
                f"Obręb {a['region']}" if a.get("region") else None,
                f"działka {a['parcel']}" if a.get("parcel") else None,
                _s(a.get("county")),
                f"woj. {a['voivodeship']}" if a.get("voivodeship") else None,
            ),
            "zoning": None,
        },
    ),
    Service(
        # Navarra and the Basque Country keep their own (foral) cadastres.
        name="Catastro INSPIRE cadastral parcels (Dirección General del Catastro)",
        covers="Spain",
        gaps="Navarra and the Basque Country keep their own cadastres, outside the national one",
        country="ES",
        state="",
        url="https://ovc.catastro.meh.es/INSPIRE/wfsCP.aspx",
        bbox=(-9.4, 35.9, 4.4, 43.8),
        more_boxes=((-18.2, 27.6, -13.4, 29.5),),  # the Canaries
        query=wfs_gml("CP.CadastralParcel"),
        read=_inspire_cp,
    ),
    Service(
        name="INSPIRE cadastral parcels (ČÚZK, Czech Office for Surveying, Mapping and Cadastre)",
        covers="Czechia",
        country="CZ",
        state="",
        url="https://services.cuzk.cz/wfs/inspire-cp-wfs.asp",
        bbox=(12.09, 48.55, 18.86, 51.06),
        query=wfs_gml("CP:CadastralParcel"),
        read=_inspire_cp,
    ),
    Service(
        name="ALKIS Flurstücke, vereinfacht (Geobasis NRW; dl-de/zero-2.0)",
        covers="North Rhine-Westphalia, Germany",
        country="DE",
        state="NW",
        url="https://www.wfs.nrw.de/geobasis/wfs_nw_alkis_vereinfacht",
        bbox=(5.86, 50.32, 9.46, 52.53),
        query=wfs_gml("ave:Flurstueck"),
        read=_alkis,
    ),
    Service(
        name="ALKIS Flurstücke, vereinfacht (© GeoBasis-DE/LGB; dl-de/by-2.0)",
        covers="Brandenburg, Germany",
        country="DE",
        state="BB",
        url="https://isk.geobasis-bb.de/ows/alkis_vereinf_wfs",
        bbox=(11.26, 51.36, 14.77, 53.56),
        query=wfs_gml("ave:Flurstueck"),
        read=_alkis,
    ),
    Service(
        name="ALKIS Flurstücke, vereinfacht (Hessische Verwaltung für Bodenmanagement und "
        "Geoinformation)",
        covers="Hesse, Germany",
        country="DE",
        state="HE",
        url="https://www.gds.hessen.de/wfs2/aaa-suite/cgi-bin/alkis/vereinf/wfs",
        bbox=(7.77, 49.39, 10.24, 51.66),
        query=wfs_gml("ave:Flurstueck"),
        read=_alkis,
    ),
    Service(
        name="ALKIS Flurstücke Berlin (Geoportal Berlin; dl-de/zero-2.0)",
        covers="Berlin, Germany",
        country="DE",
        state="BE",
        url="https://gdi.berlin.de/services/wfs/alkis_flurstuecke",
        bbox=(13.08, 52.33, 13.77, 52.68),
        query=wfs_geojson("alkis_flurstuecke:flurstuecke"),
        read=lambda a: {
            "parcel_id": _s(a.get("fsko")),
            "county": _s(a.get("namgem")),
            "acres": _acres_m2(a.get("afl")),
            "legal": _text(
                f"Gemarkung {a['namgmk']}" if a.get("namgmk") else None,
                f"Flur {a['fln']}" if a.get("fln") else None,
                "Flurstück " + "/".join(x for x in (_s(a.get("zae")), _s(a.get("nen"))) if x)
                if a.get("zae")
                else None,
            ),
            "zoning": None,
        },
    ),
    Service(
        name="Katastriüksused (Maa- ja Ruumiamet, Estonian Land and Spatial Development Board)",
        covers="Estonia",
        country="EE",
        state="",
        url="https://gsavalik.envir.ee/geoserver/kataster/ows",
        bbox=(21.7, 57.5, 28.3, 59.8),
        query=wfs_geojson("kataster:ky_kehtiv"),
        read=lambda a: {
            "parcel_id": _s(a.get("tunnus")),
            "county": _s(a.get("ov_nimi")),
            "acres": _acres_m2(a.get("pindala")),
            "legal": _text(_s(a.get("ay_nimi")), _s(a.get("l_aadress")), _s(a.get("mk_nimi"))),
            "zoning": None,
            "land_use": _title(a.get("siht1")),  # the register's intended use, in Estonian
        },
    ),
    Service(
        # The cadastro predial covers about half the country, mostly the south; the north and
        # centre are being mapped through BUPi, which has no open point service.
        name="INSPIRE cadastral parcels (Direção-Geral do Território, DGT)",
        covers="Portugal (where the cadastro predial is complete)",
        gaps="Only where the cadastro predial exists, mostly the south; most of the north and "
        "centre are mapped through BUPi instead, which has no open point service",
        country="PT",
        state="",
        url="https://snicws.dgterritorio.gov.pt/geoserver/inspire/ows",
        bbox=(-9.6, 36.9, -6.1, 42.2),
        query=wfs_geojson("inspire:cadastralparcel"),
        read=lambda a: {
            "parcel_id": _s(a.get("nationalcadastralreference")),
            "county": None,  # only the parish's code
            "acres": _acres_m2(a.get("areavalue")),
            "legal": None,  # its label is the reference again, spaced
            "zoning": None,
        },
    ),
    Service(
        name="Administratieve percelen (Digitaal Vlaanderen, from the FPS Finance cadastre)",
        covers="Flanders, Belgium",
        country="BE",
        state="VLG",
        url="https://geo.api.vlaanderen.be/Adpf/wfs",
        bbox=(2.5, 50.68, 5.95, 51.51),
        query=wfs_geojson("Adpf:Adpf"),
        read=lambda a: {
            "parcel_id": _s(a.get("CAPAKEY")),
            "county": None,  # a NIS code only
            "acres": None,  # no area in the administrative parcels
            "legal": _text(f"Perceel {a['CANU']}" if a.get("CANU") else None),
            "zoning": None,
        },
    ),
    Service(
        name="Eiendomsdata (Kartverket, Norwegian Mapping Authority; matrikkelen)",
        covers="Norway",
        country="NO",
        state="",
        url="https://api.kartverket.no/eiendom/v1/punkt/omrader",
        bbox=(4.5, 57.9, 31.2, 71.2),
        query=kartverket_features,
        read=lambda a: {
            "parcel_id": _text(
                f"{a['kommunenummer']}-{a['matrikkelnummertekst']}"
                if a.get("kommunenummer") and a.get("matrikkelnummertekst")
                else a.get("matrikkelnummertekst")
            ),
            "county": None,  # a municipality number only
            "acres": None,  # the API gives no area
            "legal": _text(
                f"gnr/bnr {a['matrikkelnummertekst']}" if a.get("matrikkelnummertekst") else None,
                f"kommune {a['kommunenummer']}" if a.get("kommunenummer") else None,
            ),
            "zoning": None,
        },
    ),
    Service(
        name="CadastralWebMap (cantonal official surveys, Amtliche Vermessung) via geo.admin.ch",
        covers="Switzerland",
        country="CH",
        state="",
        url="https://api3.geo.admin.ch/rest/services/api/MapServer/identify",
        bbox=(5.95, 45.81, 10.5, 47.81),
        query=geoadmin_features,
        read=lambda a: {
            "parcel_id": _s(a.get("egris_egrid")) or _s(a.get("identnd")),
            "county": None,
            "acres": None,  # no area in the web map's records
            "legal": _text(
                f"Parcel {a['number']}" if a.get("number") else None,
                f"canton {a['ak']}" if a.get("ak") else None,
            ),
            "zoning": None,
            "state": _s(a.get("ak")),
            "record_url": _url(a.get("geoportal_url")),
        },
    ),
    Service(
        name="NZ Primary Parcels (Land Information New Zealand; CC BY 4.0)",
        covers="New Zealand",
        country="NZ",
        state="",
        url="https://services.arcgis.com/xdsHIIxuCWByZiCB/ArcGIS/rest/services/LINZ_NZ_Primary_Parcels/FeatureServer/0/query",
        bbox=(166.0, -47.5, 178.7, -34.0),
        read=lambda a: {
            "parcel_id": _s(a.get("appellation")) or _s(a.get("id")),
            "county": _s(a.get("land_district")),
            "acres": _acres_m2(a.get("survey_area")),
            "legal": _text(_s(a.get("parcel_intent")), _s(a.get("affected_surveys"))),
            "zoning": None,
        },
    ),
    Service(
        name="Queensland Digital Cadastral Database (State of Queensland; CC BY 4.0)",
        covers="Queensland, Australia",
        country="AU",
        state="QLD",
        url="https://spatial-gis.information.qld.gov.au/arcgis/rest/services/PlanningCadastre/LandParcelPropertyFramework/MapServer/4/query",
        bbox=(137.9, -29.2, 153.6, -9.1),
        read=lambda a: {
            "parcel_id": _s(a.get("lotplan")),
            "county": _s(a.get("shire_name")),
            "acres": _acres_m2(a.get("lot_area")),
            "legal": _text(
                f"Lot {a['lot']} on {a['plan']}" if a.get("lot") and a.get("plan") else None,
                _s(a.get("locality")),
            ),
            "zoning": None,
            "land_use": _s(a.get("tenure")),
            "record_url": _url(a.get("smis_map")),
        },
    ),
    Service(
        name="NSW Cadastre (Spatial Services NSW; CC BY 4.0)",
        covers="New South Wales, Australia",
        country="AU",
        state="NSW",
        url="https://maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_Cadastre/MapServer/9/query",
        bbox=(140.99, -37.6, 153.7, -28.1),
        read=lambda a: {
            "parcel_id": _s(a.get("lotidstring")),
            "county": None,
            # The plan's own area where it's recorded (often not): shape_Area is Web Mercator.
            "acres": _acres_m2(a.get("planlotarea"))
            if str(a.get("planlotareaunits") or "").strip().lower() in ("m2", "sqm", "m²")
            else None,
            "legal": _text(
                f"Lot {a['lotnumber']}" if a.get("lotnumber") else None,
                f"Section {a['sectionnumber']}" if _s(a.get("sectionnumber")) else None,
                _s(a.get("planlabel")),
            ),
            "zoning": None,
        },
    ),
    Service(
        name="ACT Blocks (ACT Government; CC BY 4.0)",
        covers="Australian Capital Territory",
        country="AU",
        state="ACT",
        url="https://services1.arcgis.com/E5n4f1VY84i0xSjy/arcgis/rest/services/ACTGOV_BLOCKS/FeatureServer/0/query",
        bbox=(148.76, -35.93, 149.4, -35.12),
        read=lambda a: {
            "parcel_id": _s(a.get("BLOCK_KEY")),
            "county": _title(a.get("DIVISION_NAME")) or _title(a.get("DISTRICT_NAME")),
            "acres": None,  # BLOCK_DERIVED_AREA is computed from the outline
            "legal": _text(
                f"Block {a['BLOCK_SECTION']}" if a.get("BLOCK_SECTION") else None,
                _title(a.get("DISTRICT_NAME")),
            ),
            "zoning": _s(a.get("LAND_USE_POLICY_ZONES")),
            "land_use": _title(a.get("TYPE")),
        },
    ),
    Service(
        name="Vicmap Property parcels (State of Victoria, DTP; CC BY 4.0)",
        covers="Victoria, Australia",
        country="AU",
        state="VIC",
        url="https://opendata.maps.vic.gov.au/geoserver/wfs",
        bbox=(140.9, -39.2, 150.0, -33.9),
        query=wfs_geojson("open-data-platform:v_parcel_mp"),
        read=lambda a: {
            "parcel_id": _s(a.get("parcel_spi")),
            "county": None,  # a council code only
            "acres": None,  # Vicmap parcels carry no area
            "legal": _text(_s(a.get("parcel_further_description"))),
            "zoning": None,
        },
    ),
    Service(
        name="ParcelMap BC Parcel Fabric (LTSA via DataBC; Open Government Licence – BC)",
        covers="British Columbia, Canada",
        country="CA",
        state="BC",
        url="https://openmaps.gov.bc.ca/geo/pub/WHSE_CADASTRE.PMBC_PARCEL_FABRIC_POLY_SVW/ows",
        bbox=(-139.1, 48.2, -114.0, 60.0),
        query=wfs_geojson("pub:WHSE_CADASTRE.PMBC_PARCEL_FABRIC_POLY_SVW"),
        read=_bc,
    ),
]

if not any(s.country != "US" for s in SERVICES):
    SERVICES.extend(INTERNATIONAL)
