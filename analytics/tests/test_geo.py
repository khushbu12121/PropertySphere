import math

import pytest

from app import geo

BLR = (12.9716, 77.5946)
MUM = (19.0760, 72.8777)


def test_haversine_known_distance_bengaluru_mumbai():
    # Great-circle distance is ~845 km
    assert geo.haversine_km(*BLR, *MUM) == pytest.approx(845, abs=5)


def test_haversine_zero_and_symmetry():
    assert geo.haversine_km(*BLR, *BLR) == 0
    assert geo.haversine_km(*BLR, *MUM) == pytest.approx(geo.haversine_km(*MUM, *BLR))


def test_one_degree_latitude_is_about_111_km():
    assert geo.haversine_km(10, 77, 11, 77) == pytest.approx(111.2, abs=0.3)


def test_bounding_box_contains_radius():
    box = geo.bounding_box(*BLR, 10)
    # A point exactly 10 km north must be inside the box
    north = BLR[0] + 10 / 111.32
    assert box["min_lat"] <= north <= box["max_lat"]
    assert box["max_lng"] - box["min_lng"] > box["max_lat"] - box["min_lat"]  # 1° of longitude is shorter than 1° of latitude, so the lng span is wider


ITEMS = [
    {"id": "near", "lat": 12.975, "lng": 77.6, "rent": 30000, "bedrooms": 2},
    {"id": "mid", "lat": 13.02, "lng": 77.62, "rent": 20000, "bedrooms": 1},
    {"id": "far", "lat": 19.07, "lng": 72.87, "rent": 90000, "bedrooms": 3},
]


def test_search_filters_by_radius_and_sorts_by_distance():
    r = geo.search(BLR, 10, ITEMS)
    assert [x["id"] for x in r["results"]] == ["near", "mid"]
    assert r["summary"]["count"] == 2 and r["summary"]["nearest_km"] < 1
    assert all(x["distance_km"] <= 10 for x in r["results"])


def test_search_attribute_filters_and_rent_sort():
    r = geo.search(BLR, 1000, ITEMS, min_rent=25000, sort="rent_desc")
    assert [x["id"] for x in r["results"]] == ["far", "near"]
    r2 = geo.search(BLR, 1000, ITEMS, min_bedrooms=2, sort="rent_asc")
    assert [x["id"] for x in r2["results"]] == ["near", "far"]


def test_search_empty_result_has_null_summary():
    r = geo.search((0, 0), 1, ITEMS)
    assert r["results"] == [] and r["summary"]["avg_rent"] is None


def test_area_analytics_by_city():
    items = [{"id": str(i), "lat": 12.9 + i * 0.01, "lng": 77.6, "city": "bengaluru", "rent": 10000 * (i + 1), "area_sqft": 1000, "bedrooms": 2} for i in range(3)]
    items.append({"id": "m", "lat": 19.07, "lng": 72.87, "city": "Mumbai", "rent": 50000, "area_sqft": 500, "bedrooms": 1})
    areas = geo.area_analytics(items, "city")
    blr = next(a for a in areas if a["area"] == "Bengaluru")
    assert blr["count"] == 3 and blr["avg_rent"] == 20000 and blr["median_rent"] == 20000
    assert blr["avg_rent_per_sqft"] == 20.0
    assert areas[0]["area"] == "Bengaluru"  # sorted by count


def test_area_analytics_grid_groups_nearby_points():
    items = [{"id": "a", "lat": 12.9700, "lng": 77.5900, "rent": 1}, {"id": "b", "lat": 12.9701, "lng": 77.5901, "rent": 3},
             {"id": "c", "lat": 13.5, "lng": 78.2, "rent": 5}]
    areas = geo.area_analytics(items, "grid", 2)
    assert sorted(a["count"] for a in areas) == [1, 2]
    assert not math.isnan(areas[0]["centroid"]["lat"])
