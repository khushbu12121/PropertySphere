"""PropertySphere analytics & geospatial service (FastAPI).

Stateless by design: the Express API (owner of all business data in PostgreSQL) sends the data to analyse,
this service returns computed results. It never writes business data, so it can be scaled or restarted freely.
"""
from __future__ import annotations

import json
import logging
import time
import uuid

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from . import analytics, geo
from .schemas import (
    AreaRequest,
    ArrearsRequest,
    DistanceRequest,
    GeoSearchRequest,
    OccupancyRequest,
    PortfolioRequest,
    ValuationRequest,
    YieldRequest,
)

logger = logging.getLogger("propertysphere.analytics")
logging.basicConfig(level=logging.INFO, format="%(message)s")

app = FastAPI(title="PropertySphere Analytics & Geo Service", version="1.0.0",
              description="Occupancy, yield, arrears, maintenance cost, valuation indicators and geospatial search.")

METRICS = {"requests": 0, "errors": 0, "started_at": time.time()}


@app.middleware("http")
async def request_context(request: Request, call_next):
    rid = request.headers.get("x-request-id") or str(uuid.uuid4())
    start = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception as exc:  # never leak stack traces to callers
        METRICS["errors"] += 1
        logger.error(json.dumps({"level": "error", "service": "analytics", "requestId": rid, "path": request.url.path, "err": str(exc)}))
        response = JSONResponse(status_code=500, content={"detail": "Internal analytics error", "requestId": rid})
    METRICS["requests"] += 1
    response.headers["x-request-id"] = rid
    if request.url.path != "/health":
        logger.info(json.dumps({"level": "info", "service": "analytics", "requestId": rid, "method": request.method, "path": request.url.path,
                                "status": response.status_code, "ms": round((time.perf_counter() - start) * 1000, 1)}))
    return response


@app.exception_handler(RequestValidationError)
async def validation_handler(request: Request, exc: RequestValidationError):
    errors = [{"loc": ".".join(str(x) for x in e["loc"]), "msg": e["msg"]} for e in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": errors})


@app.get("/health")
def health():
    return {"status": "ok", "service": "propertysphere-analytics", "uptime_sec": round(time.time() - METRICS["started_at"])}


@app.get("/metrics")
def metrics():
    return METRICS


# ───── Analytics ─────
@app.post("/analytics/portfolio")
def portfolio(req: PortfolioRequest):
    props = [p.model_dump() for p in req.properties]
    return analytics.portfolio(props, req.as_of, req.assumptions.cap_rate, req.assumptions.vacancy_allowance)


@app.post("/analytics/occupancy")
def occupancy(req: OccupancyRequest):
    return analytics.occupancy([u.model_dump() for u in req.units])


@app.post("/analytics/yield")
def rental_yield(req: YieldRequest):
    return analytics.rental_yield(req.purchase_price, req.annual_rent, req.annual_operating_cost, req.annual_maintenance_cost)


@app.post("/analytics/arrears")
def arrears(req: ArrearsRequest):
    return analytics.arrears([s.model_dump() for s in req.schedules], req.as_of)


@app.post("/analytics/valuation")
def valuation(req: ValuationRequest):
    return analytics.valuation(req.property_type, req.monthly_potential_rent, req.annual_operating_cost, req.annual_maintenance_cost,
                               req.total_area_sqft, req.purchase_price, req.cap_rate, req.vacancy_allowance)


# ───── Geospatial ─────
@app.post("/geo/search")
def geo_search(req: GeoSearchRequest):
    items = [i.model_dump() for i in req.items]
    return geo.search((req.origin.lat, req.origin.lng), req.radius_km, items, min_rent=req.min_rent, max_rent=req.max_rent,
                      min_bedrooms=req.min_bedrooms, sort=req.sort, limit=req.limit)


@app.post("/geo/distance")
def geo_distance(req: DistanceRequest):
    d = geo.haversine_km(req.origin.lat, req.origin.lng, req.destination.lat, req.destination.lng)
    return {"distance_km": round(d, 3), "method": "haversine", "earth_radius_km": geo.EARTH_RADIUS_KM}


@app.post("/geo/bounding-box")
def geo_bbox(req: GeoSearchRequest):
    return geo.bounding_box(req.origin.lat, req.origin.lng, req.radius_km)


@app.post("/geo/area-analytics")
def geo_areas(req: AreaRequest):
    return {"group_by": req.group_by, "grid_km": req.grid_km if req.group_by == "grid" else None,
            "areas": geo.area_analytics([i.model_dump() for i in req.items], req.group_by, req.grid_km)}
