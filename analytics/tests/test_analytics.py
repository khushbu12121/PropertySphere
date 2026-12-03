from datetime import date, datetime

import pytest

from app import analytics as a

AS_OF = date(2026, 6, 15)


def units(*spec):
    return [{"unit_id": str(i), "status": s, "monthly_rent": r, "area_sqft": 1000, "bedrooms": 2} for i, (s, r) in enumerate(spec)]


def test_occupancy_counts_only_occupied_units():
    r = a.occupancy(units(("occupied", 30000), ("vacant", 20000), ("reserved", 25000), ("occupied", 25000)))
    assert r["total_units"] == 4 and r["occupied_units"] == 2
    assert r["occupancy_rate"] == 50.0
    assert r["economic_occupancy_rate"] == pytest.approx(55000 / 100000 * 100)
    assert r["units_by_status"] == {"occupied": 2, "vacant": 1, "reserved": 1}


def test_occupancy_empty_portfolio_is_zero_not_error():
    assert a.occupancy([])["occupancy_rate"] == 0.0


def test_rental_yield_gross_and_net():
    r = a.rental_yield(10_000_000, 600_000, 100_000, 20_000)
    assert r["gross_yield_pct"] == 6.0
    assert r["net_yield_pct"] == 4.8
    assert r["net_operating_income"] == 480_000


def test_rental_yield_without_price_is_explicit():
    r = a.rental_yield(None, 600_000, 0, 0)
    assert r["gross_yield_pct"] is None and "unknown" in r["note"]


def test_arrears_aging_and_collection_rate():
    s = [
        {"due_date": date(2026, 6, 1), "amount_due": 10000, "amount_paid": 0, "late_fee": 500, "status": "overdue"},    # 14 days
        {"due_date": date(2026, 4, 1), "amount_due": 10000, "amount_paid": 4000, "late_fee": 0, "status": "overdue"},   # 75 days
        {"due_date": date(2026, 1, 1), "amount_due": 10000, "amount_paid": 10000, "late_fee": 0, "status": "paid"},
        {"due_date": date(2026, 2, 1), "amount_due": 10000, "amount_paid": 0, "late_fee": 0, "status": "waived"},       # excluded
        {"due_date": date(2026, 7, 1), "amount_due": 10000, "amount_paid": 0, "late_fee": 0, "status": "pending"},      # future
    ]
    r = a.arrears(s, AS_OF)
    assert r["total_arrears"] == 16500
    assert r["aging"] == {"0_30": 10500, "31_60": 0, "61_90": 6000, "90_plus": 0}
    assert r["unpaid_instalments"] == 2
    assert r["collection_rate_pct"] == pytest.approx(14000 / 30500 * 100, rel=1e-3)


def test_maintenance_cost_and_resolution_time():
    reqs = [
        {"category": "plumbing", "priority": "high", "status": "resolved", "cost": 3000, "created_at": datetime(2026, 5, 1), "resolved_at": datetime(2026, 5, 3)},
        {"category": "plumbing", "priority": "low", "status": "open", "cost": 1000, "created_at": datetime(2026, 5, 2), "resolved_at": None},
        {"category": "hvac", "priority": "urgent", "status": "closed", "cost": 6000, "created_at": datetime(2026, 5, 1), "resolved_at": datetime(2026, 5, 5)},
    ]
    r = a.maintenance(reqs, annual_in_place_rent=200000)
    assert r["total_cost"] == 10000 and r["open_requests"] == 1
    assert r["cost_by_category"] == {"hvac": 6000, "plumbing": 4000}
    assert r["avg_resolution_days"] == 3.0
    assert r["cost_pct_of_rent"] == 5.0


def test_valuation_income_approach_uses_segment_cap_rate():
    res = a.valuation("apartment", 50000, 60000, 0, 1000, 12_000_000)
    noi = 50000 * 12 * 0.95 - 60000
    assert res["stabilised_noi"] == noi
    assert res["estimated_value"] == pytest.approx(noi / 0.04)
    com = a.valuation("commercial", 50000, 60000, 0, 1000, None)
    assert com["cap_rate"] == 0.075 and com["change_vs_purchase_pct"] is None


def test_valuation_never_negative():
    assert a.valuation("apartment", 1000, 1_000_000, 0, 0, None)["estimated_value"] == 0


def test_performance_score_bounds_and_band():
    best = a.performance_score(100, 100, 10, 0, "residential")
    assert best["score"] == 100 and best["band"] == "excellent"
    worst = a.performance_score(0, 0, -5, 200, "residential")
    assert worst["score"] == 0 and worst["band"] == "poor"


def test_portfolio_aggregates_properties():
    props = [
        {"property_id": "p1", "name": "A", "property_type": "apartment", "purchase_price": 10_000_000, "annual_operating_cost": 50000,
         "units": units(("occupied", 40000), ("vacant", 30000)), "rent_schedules": [], "maintenance": []},
        {"property_id": "p2", "name": "B", "property_type": "commercial", "purchase_price": None, "annual_operating_cost": 0,
         "units": units(("occupied", 100000)), "rent_schedules": [], "maintenance": []},
    ]
    r = a.portfolio(props, AS_OF)
    assert r["portfolio"]["total_units"] == 3 and r["portfolio"]["occupied_units"] == 2
    assert r["portfolio"]["monthly_in_place_rent"] == 140000
    assert len(r["properties"]) == 2 and "assumptions" in r
