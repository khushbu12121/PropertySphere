"""Small correctness + performance benchmark for the geo search (run: python -m benchmarks.bench_geo)."""
import random
import time

from app import geo


def run(n=20000, radius=10.0):
    random.seed(42)
    items = [{"id": str(i), "lat": 12.8 + random.random() * 0.4, "lng": 77.4 + random.random() * 0.4, "rent": random.randint(10000, 90000)} for i in range(n)]
    origin = (12.9716, 77.5946)
    t = time.perf_counter()
    res = geo.search(origin, radius, items)
    ms = (time.perf_counter() - t) * 1000
    # Correctness: brute force check of the radius filter
    brute = sum(1 for it in items if geo.haversine_km(*origin, it["lat"], it["lng"]) <= radius)
    assert brute == res["summary"]["count"], "radius filter mismatch"
    assert all(res["results"][i]["distance_km"] <= res["results"][i + 1]["distance_km"] for i in range(len(res["results"]) - 1))
    print(f"items={n} radius_km={radius} matches={res['summary']['count']} time_ms={ms:.1f} ({n / ms * 1000:,.0f} items/s)")
    t = time.perf_counter()
    areas = geo.area_analytics(items, "grid", 5)
    print(f"area_analytics grid=5km cells={len(areas)} time_ms={(time.perf_counter() - t) * 1000:.1f}")


if __name__ == "__main__":
    run()
