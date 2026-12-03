# Analytics & geospatial service (FastAPI)

Location: `analytics/` · docs at `http://localhost:8013/docs` · stateless (no database).

The Express API reads the data from PostgreSQL (scoped to the caller's permissions), posts it to this service and returns the result. The service validates every input with Pydantic and returns the assumptions it used.

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/health`, `/metrics` | Liveness, request counters |
| POST | `/analytics/portfolio` | Per-property + portfolio report (all metrics below) |
| POST | `/analytics/occupancy` · `/analytics/yield` · `/analytics/arrears` · `/analytics/valuation` | Single metrics |
| POST | `/geo/search` | Radius filter + distance ranking (+ rent/bedroom filters, sort) |
| POST | `/geo/distance` · `/geo/bounding-box` | Haversine distance; bounding box for SQL pre-filters |
| POST | `/geo/area-analytics` | Group listings by city or by an N-km grid: count, avg/median/min/max rent, ₹/sqft, centroid |

## Calculation assumptions

| Metric | Formula / rule |
|---|---|
| Physical occupancy | occupied units ÷ total units × 100 (`reserved` and `maintenance` count as not occupied) |
| Economic occupancy | Σ rent of occupied units ÷ Σ rent of all units × 100 |
| Gross yield | in-place annual rent (occupied monthly rent × 12) ÷ purchase price × 100 |
| Net yield | (in-place annual rent − annual operating cost − trailing-12-month maintenance cost) ÷ purchase price × 100 |
| Arrears | Instalments due on/before `as_of` that are not paid/waived; outstanding = amount_due + late_fee − amount_paid. Aged 0–30 / 31–60 / 61–90 / 90+ days past due |
| Collection rate | paid ÷ billed for instalments due on/before `as_of` (waived excluded) |
| Maintenance cost | actual cost if known, otherwise estimate; by category & priority; average resolution days (created → resolved); cost as % of in-place rent |
| Valuation indicator | Income approach: NOI = potential annual rent × (1 − vacancy allowance 5 %) − operating cost − maintenance; value = NOI ÷ cap rate. Default cap rates 4.0 % residential, 7.5 % commercial (override per request). Never negative. **Not an appraisal.** |
| Performance score | 0–100 = 40 % occupancy + 30 % collection + 20 % net yield vs target (3.5 % residential / 7 % commercial, capped) + 10 % maintenance efficiency (1 − maintenance/rent). Bands: ≥85 excellent, ≥70 good, ≥50 fair, else poor |

Note: the API's dashboard "arrears" counts only instalments already marked `overdue` (past the 5-day grace period), while the analytics "unpaid rent to date" includes instalments still within grace. Both are labelled accordingly in the UI.

## Geospatial approach (documented approximation)

- Distance: haversine great-circle formula on a sphere with mean Earth radius 6 371.0088 km (error < 0.5 % vs WGS-84 — far below city-level geocode precision).
- Search pipeline: API computes a bounding box (`Δlat = r/111.32`, `Δlng = r/(111.32·cos φ)`) and uses the `(latitude, longitude)` index to fetch candidates → service computes exact distances, filters by radius, sorts → API joins back the listing details.
- Grid analytics: cells of `grid_km` using the cell-centre latitude for longitude width.
- PostGIS was deliberately not added: the dataset is small and city-scale; the adapter boundary allows swapping in `ST_DWithin` later.

## Sample request / response

Full files in `analytics/samples/` (`geo_search_*`, `portfolio_*`, `area_analytics_*`).

```bash
curl -s localhost:8013/geo/search -H 'content-type: application/json' -d @analytics/samples/geo_search_request.json
```
```json
{ "results": [ { "id": "lst-1", "distance_km": 1.252, "rent": 52000.0, "...": "..." }, { "id": "lst-2", "distance_km": 5.063 } ],
  "summary": { "count": 2, "nearest_km": 1.252, "avg_rent": 98500.0, "median_rent": 98500.0 } }
```

Invalid input → `422` with field paths, e.g. `{"detail":[{"loc":"body.origin.lat","msg":"Input should be less than or equal to 90"}]}`.

## Benchmark (correctness + performance)

`python -m benchmarks.bench_geo` — 20 000 random points around Bengaluru, verifies the radius filter against brute force and the sort order:

```
items=20000 radius_km=10.0 matches=3266 time_ms=19.0 (1,053,657 items/s)
area_analytics grid=5km cells=97 time_ms=63.2
```
(measured in the authoring sandbox; numbers vary by machine)
