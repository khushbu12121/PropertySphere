"""Geospatial helpers (pure functions, no external infrastructure).

Approach: great-circle distance with the haversine formula on a spherical Earth (mean radius 6371.0088 km).
Error versus the WGS-84 ellipsoid is < 0.5 %, which is well below the precision of property geocodes.
The core API pre-filters candidates with an indexed SQL bounding box; this service computes exact distances,
filters by radius and ranks the results. PostGIS was intentionally not introduced (documented trade-off).
"""
from __future__ import annotations

import math
from collections import defaultdict
from statistics import mean, median
from typing import Iterable

EARTH_RADIUS_KM = 6371.0088


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_RADIUS_KM * math.asin(min(1.0, math.sqrt(a)))


def bounding_box(lat: float, lng: float, radius_km: float) -> dict:
    d_lat = radius_km / 111.32
    d_lng = radius_km / (111.32 * max(math.cos(math.radians(lat)), 1e-6))
    return {
        "min_lat": max(-90.0, lat - d_lat), "max_lat": min(90.0, lat + d_lat),
        "min_lng": lng - d_lng, "max_lng": lng + d_lng,
    }


def search(origin: tuple[float, float], radius_km: float, items: Iterable[dict], *, min_rent=None, max_rent=None,
           min_bedrooms=None, sort: str = "distance", limit: int | None = None) -> dict:
    lat0, lng0 = origin
    results = []
    for it in items:
        if min_rent is not None and (it.get("rent") is None or it["rent"] < min_rent):
            continue
        if max_rent is not None and (it.get("rent") is None or it["rent"] > max_rent):
            continue
        if min_bedrooms is not None and (it.get("bedrooms") or 0) < min_bedrooms:
            continue
        d = haversine_km(lat0, lng0, it["lat"], it["lng"])
        if d <= radius_km:
            results.append({**it, "distance_km": round(d, 3)})
    key = {"distance": lambda r: (r["distance_km"], str(r["id"])),
           "rent_asc": lambda r: (r.get("rent") or 0, r["distance_km"]),
           "rent_desc": lambda r: (-(r.get("rent") or 0), r["distance_km"])}[sort]
    results.sort(key=key)
    if limit:
        results = results[:limit]
    rents = [r["rent"] for r in results if r.get("rent") is not None]
    summary = {
        "count": len(results),
        "nearest_km": results[0]["distance_km"] if results and sort == "distance" else (min((r["distance_km"] for r in results), default=None)),
        "avg_rent": round(mean(rents), 2) if rents else None,
        "median_rent": round(median(rents), 2) if rents else None,
    }
    return {"results": results, "summary": summary}


def _grid_key(lat: float, lng: float, grid_km: float) -> tuple[int, int, float, float]:
    d_lat = grid_km / 111.32
    row = math.floor(lat / d_lat)
    # Use the cell's centre latitude so all points in a row share one longitude step.
    center_lat = (row + 0.5) * d_lat
    d_lng = grid_km / (111.32 * max(math.cos(math.radians(center_lat)), 1e-6))
    col = math.floor(lng / d_lng)
    return row, col, d_lat, d_lng


def area_analytics(items: Iterable[dict], group_by: str = "city", grid_km: float = 5.0) -> list[dict]:
    groups: dict[str, list[dict]] = defaultdict(list)
    labels: dict[str, str] = {}
    for it in items:
        if group_by == "city":
            key = (it.get("city") or "Unknown").strip().title()
            labels[key] = key
        else:
            row, col, d_lat, d_lng = _grid_key(it["lat"], it["lng"], grid_km)
            key = f"{row}:{col}"
            labels[key] = f"Cell {row}:{col} (~{grid_km:g} km)"
        groups[key].append(it)
    out = []
    for key, rows in groups.items():
        rents = [r["rent"] for r in rows if r.get("rent") is not None]
        per_sqft = [r["rent"] / r["area_sqft"] for r in rows if r.get("rent") and r.get("area_sqft")]
        beds = [r["bedrooms"] for r in rows if r.get("bedrooms") is not None]
        out.append({
            "area": labels[key],
            "count": len(rows),
            "centroid": {"lat": round(mean(r["lat"] for r in rows), 6), "lng": round(mean(r["lng"] for r in rows), 6)},
            "avg_rent": round(mean(rents), 2) if rents else None,
            "median_rent": round(median(rents), 2) if rents else None,
            "min_rent": min(rents) if rents else None,
            "max_rent": max(rents) if rents else None,
            "avg_rent_per_sqft": round(mean(per_sqft), 2) if per_sqft else None,
            "avg_bedrooms": round(mean(beds), 2) if beds else None,
        })
    out.sort(key=lambda a: (-a["count"], a["area"]))
    return out
