"""A site's parcel boundary: a ring of [lon, lat] points the user drew or imported.

Area and perimeter are computed on a sphere of the Earth's mean radius: within about 0.3% of the
ellipsoid for parcel-sized shapes, so the app says "about". They're geometry, not records: a
survey or the county assessor has the legal figure.
"""

import math

R_EARTH_M = 6_371_008.8  # IUGG mean radius
SQM_PER_ACRE = 4046.8564224
MAX_POINTS = 500
MIN_AREA_M2 = 1.0
MAX_AREA_M2 = (
    2_000e6  # 2,000 km² (about 500,000 acres): larger than any ranch, smaller than a mistake
)


def clean_ring(points: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """Drop a repeated closing point and consecutive duplicates; check ranges and count."""
    ring: list[tuple[float, float]] = []
    for lon, lat in points:
        if not (-180 <= lon <= 180 and -90 <= lat <= 90):
            raise ValueError(f"Point ({lon}, {lat}) is not a longitude, latitude pair")
        if not ring or ring[-1] != (lon, lat):
            ring.append((lon, lat))
    if len(ring) > 1 and ring[0] == ring[-1]:
        ring.pop()
    if len(ring) < 3:
        raise ValueError("A boundary needs at least 3 distinct points")
    if len(ring) > MAX_POINTS:
        raise ValueError(f"A boundary can have at most {MAX_POINTS} points")
    lons = [p[0] for p in ring]
    if max(lons) - min(lons) > 180:
        raise ValueError("The boundary crosses the 180th meridian, which isn't supported")
    if self_intersects(ring):
        raise ValueError("The boundary crosses or touches itself")
    area = area_m2(ring)
    if area < MIN_AREA_M2:
        raise ValueError("The boundary encloses no area (its points are in a line)")
    if area > MAX_AREA_M2:
        raise ValueError("The boundary encloses more than 2,000 km²; a parcel is smaller")
    return ring


def area_m2(ring: list[tuple[float, float]]) -> float:
    """Area enclosed by the ring on a sphere (either winding), in square metres."""
    total = 0.0
    for i, (lon1, lat1) in enumerate(ring):
        lon2, lat2 = ring[(i + 1) % len(ring)]
        dlon = math.radians(lon2 - lon1)
        total += dlon * (2 + math.sin(math.radians(lat1)) + math.sin(math.radians(lat2)))
    return abs(total) * R_EARTH_M**2 / 2


def perimeter_m(ring: list[tuple[float, float]]) -> float:
    """Length of the closed ring along great circles, in metres."""
    total = 0.0
    for i, (lon1, lat1) in enumerate(ring):
        lon2, lat2 = ring[(i + 1) % len(ring)]
        p1, p2 = math.radians(lat1), math.radians(lat2)
        h = (
            math.sin((p2 - p1) / 2) ** 2
            + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
        )
        total += 2 * R_EARTH_M * math.asin(math.sqrt(h))
    return total


def contains(ring: list[tuple[float, float]], lon: float, lat: float) -> bool:
    """Is the point inside the ring? (Even-odd rule in lon/lat; fine at parcel scale.)"""
    inside = False
    for i, (x1, y1) in enumerate(ring):
        x2, y2 = ring[(i + 1) % len(ring)]
        if (y1 > lat) != (y2 > lat) and lon < x1 + (lat - y1) * (x2 - x1) / (y2 - y1):
            inside = not inside
    return inside


def self_intersects(ring: list[tuple[float, float]]) -> bool:
    """Do any two edges cross, touch, or run along each other (beyond the corner that
    neighbouring edges share)? O(n²), fine for hand-drawn parcels."""
    n = len(ring)
    edges = [(ring[i], ring[(i + 1) % n]) for i in range(n)]

    def orient(a, b, c) -> float:
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

    def on_segment(a, b, p) -> bool:  # p collinear with a-b: is it within the segment?
        return min(a[0], b[0]) <= p[0] <= max(a[0], b[0]) and min(a[1], b[1]) <= p[1] <= max(
            a[1], b[1]
        )

    def meet(e, f) -> bool:
        (a, b), (c, d) = e, f
        d1, d2 = orient(a, b, c), orient(a, b, d)
        d3, d4 = orient(c, d, a), orient(c, d, b)
        if ((d1 > 0) != (d2 > 0)) and ((d3 > 0) != (d4 > 0)) and 0 not in (d1, d2, d3, d4):
            return True
        return (
            (d1 == 0 and on_segment(a, b, c))
            or (d2 == 0 and on_segment(a, b, d))
            or (d3 == 0 and on_segment(c, d, a))
            or (d4 == 0 and on_segment(c, d, b))
        )

    def folds_back(e, f) -> bool:
        """Neighbouring edges e = (a, v), f = (v, b) doubling back along each other."""
        (a, v), (_, b) = e, f
        if orient(a, v, b) != 0:
            return False
        return (a[0] - v[0]) * (b[0] - v[0]) + (a[1] - v[1]) * (b[1] - v[1]) > 0

    for i in range(n):
        if folds_back(edges[i], edges[(i + 1) % n]):
            return True
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue  # these two share the ring's first point
            if meet(edges[i], edges[j]):
                return True
    return False
