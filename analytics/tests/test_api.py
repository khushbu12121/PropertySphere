from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health():
    r = client.get("/health")
    assert r.status_code == 200 and r.json()["status"] == "ok"
    assert "x-request-id" in r.headers


def test_geo_search_endpoint_success():
    body = {"origin": {"lat": 12.97, "lng": 77.59}, "radius_km": 5,
            "items": [{"id": "1", "lat": 12.975, "lng": 77.6, "rent": 30000}, {"id": "2", "lat": 13.5, "lng": 77.6, "rent": 1}]}
    r = client.post("/geo/search", json=body)
    assert r.status_code == 200
    assert [x["id"] for x in r.json()["results"]] == ["1"]


def test_geo_search_rejects_invalid_coordinates():
    r = client.post("/geo/search", json={"origin": {"lat": 120, "lng": 0}, "radius_km": 5, "items": []})
    assert r.status_code == 422
    assert any("origin.lat" in e["loc"] for e in r.json()["detail"])


def test_geo_search_rejects_inverted_rent_range():
    r = client.post("/geo/search", json={"origin": {"lat": 1, "lng": 1}, "radius_km": 5, "items": [], "min_rent": 10, "max_rent": 5})
    assert r.status_code == 422


def test_distance_endpoint():
    r = client.post("/geo/distance", json={"origin": {"lat": 12.9716, "lng": 77.5946}, "destination": {"lat": 19.076, "lng": 72.8777}})
    assert r.status_code == 200 and 840 < r.json()["distance_km"] < 850


def test_portfolio_endpoint_and_validation():
    body = {"as_of": "2026-06-15", "properties": [{"property_id": "p", "name": "P", "property_type": "apartment", "purchase_price": 1000000,
            "units": [{"unit_id": "u", "status": "occupied", "monthly_rent": 10000}],
            "rent_schedules": [{"due_date": "2026-06-01", "amount_due": 10000, "amount_paid": 10000, "status": "paid"}]}]}
    r = client.post("/analytics/portfolio", json=body)
    assert r.status_code == 200
    data = r.json()
    assert data["portfolio"]["occupancy_rate"] == 100 and data["portfolio"]["collection_rate_pct"] == 100
    assert data["properties"][0]["yield"]["gross_yield_pct"] == 12.0

    bad = {**body, "properties": [{**body["properties"][0], "rent_schedules": [{"due_date": "2026-06-01", "amount_due": 100, "amount_paid": 500, "status": "paid"}]}]}
    assert client.post("/analytics/portfolio", json=bad).status_code == 422
    assert client.post("/analytics/portfolio", json={"as_of": "2026-06-15", "properties": []}).status_code == 422


def test_single_metric_endpoints():
    assert client.post("/analytics/yield", json={"purchase_price": 100, "annual_rent": 10}).json()["gross_yield_pct"] == 10
    assert client.post("/analytics/yield", json={"purchase_price": 0, "annual_rent": 10}).status_code == 422
    occ = client.post("/analytics/occupancy", json={"units": [{"unit_id": "a", "status": "vacant", "monthly_rent": 5}]}).json()
    assert occ["occupancy_rate"] == 0
    v = client.post("/analytics/valuation", json={"property_type": "commercial", "monthly_potential_rent": 100000}).json()
    assert v["cap_rate"] == 0.075
    ar = client.post("/analytics/arrears", json={"as_of": "2026-06-15", "schedules": [{"due_date": "2026-05-01", "amount_due": 100, "amount_paid": 0, "status": "overdue"}]}).json()
    assert ar["aging"]["31_60"] == 100


def test_area_analytics_endpoint():
    r = client.post("/geo/area-analytics", json={"items": [{"id": "1", "lat": 1, "lng": 1, "city": "x", "rent": 5}], "group_by": "city"})
    assert r.status_code == 200 and r.json()["areas"][0]["count"] == 1
    assert client.post("/geo/area-analytics", json={"items": []}).status_code == 422
