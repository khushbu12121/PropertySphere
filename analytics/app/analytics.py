"""Property analytics (pure functions). All assumptions are explicit and returned with every response.

Assumptions (defaults, overridable per request):
* Occupancy: physical occupancy = occupied units / total units. 'reserved' and 'maintenance' count as not occupied.
  Economic occupancy = monthly rent of occupied units / monthly rent of all units.
* Rental yield: gross yield = in-place annual rent / purchase price.
  Net yield = (in-place annual rent − annual operating cost − trailing-12-month maintenance cost) / purchase price.
* Arrears: any instalment due on/before `as_of` that is not paid or waived, outstanding = amount_due + late_fee − amount_paid.
  Aged by days past due: 0-30, 31-60, 61-90, 90+. Collection rate = paid / billed for instalments due by `as_of` (waived excluded).
* Maintenance: cost = actual cost when known, otherwise estimated cost. Resolution time uses created_at → resolved_at.
* Valuation indicator (income approach, NOT an appraisal): NOI = potential annual rent × (1 − vacancy allowance)
  − operating cost − maintenance cost; value = NOI / cap rate. Default cap rates: residential 4.0 %, commercial 7.5 %
  (typical Indian metro ranges); default vacancy allowance 5 %.
* Performance score (0-100) = 40 % occupancy + 30 % collection rate + 20 % net yield vs target
  (residential 3.5 %, commercial 7 %, capped at 100 %) + 10 % maintenance efficiency (1 − maintenance/rent, floored at 0).
"""
from __future__ import annotations

from collections import defaultdict
from datetime import date

RESIDENTIAL_CAP_RATE = 0.04
COMMERCIAL_CAP_RATE = 0.075
VACANCY_ALLOWANCE = 0.05
TARGET_NET_YIELD = {"residential": 0.035, "commercial": 0.07}


def r2(x: float | None) -> float | None:
    return None if x is None else round(x + 0.0, 2)


def segment(property_type: str) -> str:
    return "commercial" if property_type == "commercial" else "residential"


def occupancy(units: list[dict]) -> dict:
    total = len(units)
    occupied = [u for u in units if u["status"] == "occupied"]
    potential = sum(u["monthly_rent"] for u in units)
    in_place = sum(u["monthly_rent"] for u in occupied)
    by_status: dict[str, int] = defaultdict(int)
    for u in units:
        by_status[u["status"]] += 1
    return {
        "total_units": total,
        "occupied_units": len(occupied),
        "occupancy_rate": r2(len(occupied) / total * 100) if total else 0.0,
        "economic_occupancy_rate": r2(in_place / potential * 100) if potential else 0.0,
        "monthly_potential_rent": r2(potential),
        "monthly_in_place_rent": r2(in_place),
        "units_by_status": dict(by_status),
    }


def rental_yield(purchase_price: float | None, annual_in_place_rent: float, annual_operating_cost: float, annual_maintenance_cost: float) -> dict:
    if not purchase_price:
        return {"gross_yield_pct": None, "net_yield_pct": None, "net_operating_income": r2(annual_in_place_rent - annual_operating_cost - annual_maintenance_cost),
                "note": "purchase price unknown; yield not computed"}
    noi = annual_in_place_rent - annual_operating_cost - annual_maintenance_cost
    return {
        "gross_yield_pct": r2(annual_in_place_rent / purchase_price * 100),
        "net_yield_pct": r2(noi / purchase_price * 100),
        "net_operating_income": r2(noi),
    }


def arrears(schedules: list[dict], as_of: date) -> dict:
    buckets = {"0_30": 0.0, "31_60": 0.0, "61_90": 0.0, "90_plus": 0.0}
    billed = paid = total = 0.0
    overdue_count = 0
    for s in schedules:
        if s["status"] == "waived" or s["due_date"] > as_of:
            continue
        due = s["amount_due"] + s.get("late_fee", 0)
        billed += due
        paid += s["amount_paid"]
        outstanding = round(due - s["amount_paid"], 2)
        if outstanding <= 0:
            continue
        overdue_count += 1
        total += outstanding
        days = (as_of - s["due_date"]).days
        key = "0_30" if days <= 30 else "31_60" if days <= 60 else "61_90" if days <= 90 else "90_plus"
        buckets[key] += outstanding
    return {
        "total_arrears": r2(total),
        "unpaid_instalments": overdue_count,
        "aging": {k: r2(v) for k, v in buckets.items()},
        "billed_to_date": r2(billed),
        "collected_to_date": r2(paid),
        "collection_rate_pct": r2(paid / billed * 100) if billed else 100.0,
    }


def maintenance(requests: list[dict], annual_in_place_rent: float) -> dict:
    total = sum(m["cost"] for m in requests)
    by_cat: dict[str, float] = defaultdict(float)
    by_prio: dict[str, int] = defaultdict(int)
    durations = []
    open_count = 0
    for m in requests:
        by_cat[m["category"]] += m["cost"]
        by_prio[m["priority"]] += 1
        if m["status"] not in ("resolved", "closed", "cancelled"):
            open_count += 1
        if m.get("resolved_at") and m.get("created_at"):
            durations.append((m["resolved_at"] - m["created_at"]).total_seconds() / 86400)
    return {
        "request_count": len(requests),
        "open_requests": open_count,
        "total_cost": r2(total),
        "cost_by_category": {k: r2(v) for k, v in sorted(by_cat.items(), key=lambda kv: -kv[1])},
        "requests_by_priority": dict(by_prio),
        "avg_resolution_days": r2(sum(durations) / len(durations)) if durations else None,
        "cost_pct_of_rent": r2(total / annual_in_place_rent * 100) if annual_in_place_rent else None,
    }


def valuation(property_type: str, monthly_potential_rent: float, annual_operating_cost: float, annual_maintenance_cost: float,
              total_area_sqft: float, purchase_price: float | None, cap_rate: float | None = None,
              vacancy_allowance: float = VACANCY_ALLOWANCE) -> dict:
    seg = segment(property_type)
    rate = cap_rate or (COMMERCIAL_CAP_RATE if seg == "commercial" else RESIDENTIAL_CAP_RATE)
    stabilised_noi = monthly_potential_rent * 12 * (1 - vacancy_allowance) - annual_operating_cost - annual_maintenance_cost
    value = max(stabilised_noi, 0) / rate
    return {
        "method": "income_capitalisation",
        "cap_rate": rate,
        "vacancy_allowance": vacancy_allowance,
        "stabilised_noi": r2(stabilised_noi),
        "estimated_value": r2(value),
        "value_per_sqft": r2(value / total_area_sqft) if total_area_sqft else None,
        "change_vs_purchase_pct": r2((value - purchase_price) / purchase_price * 100) if purchase_price else None,
        "disclaimer": "Indicative estimate from rental income only; not a professional appraisal.",
    }


def performance_score(occupancy_rate: float, collection_rate: float, net_yield_pct: float | None, maintenance_pct: float | None, seg: str) -> dict:
    occ = min(max(occupancy_rate / 100, 0), 1)
    col = min(max(collection_rate / 100, 0), 1)
    yld = 0.0 if net_yield_pct is None else min(max((net_yield_pct / 100) / TARGET_NET_YIELD[seg], 0), 1)
    mnt = 1.0 if maintenance_pct is None else max(1 - maintenance_pct / 100, 0)
    score = 100 * (0.4 * occ + 0.3 * col + 0.2 * yld + 0.1 * mnt)
    band = "excellent" if score >= 85 else "good" if score >= 70 else "fair" if score >= 50 else "poor"
    return {"score": r2(score), "band": band, "components": {"occupancy": r2(occ * 100), "collection": r2(col * 100), "yield_vs_target": r2(yld * 100), "maintenance_efficiency": r2(mnt * 100)}}


def property_report(p: dict, as_of: date, cap_rate: float | None, vacancy_allowance: float) -> dict:
    occ = occupancy(p["units"])
    annual_in_place = occ["monthly_in_place_rent"] * 12
    maint = maintenance(p["maintenance"], annual_in_place)
    arr = arrears(p["rent_schedules"], as_of)
    yld = rental_yield(p.get("purchase_price"), annual_in_place, p.get("annual_operating_cost", 0), maint["total_cost"])
    area = sum(u.get("area_sqft") or 0 for u in p["units"])
    val = valuation(p["property_type"], occ["monthly_potential_rent"], p.get("annual_operating_cost", 0), maint["total_cost"], area, p.get("purchase_price"), cap_rate, vacancy_allowance)
    perf = performance_score(occ["occupancy_rate"], arr["collection_rate_pct"], yld["net_yield_pct"], maint["cost_pct_of_rent"], segment(p["property_type"]))
    return {"property_id": p["property_id"], "name": p["name"], "city": p.get("city"), "property_type": p["property_type"],
            "occupancy": occ, "yield": yld, "arrears": arr, "maintenance": maint, "valuation": val, "performance": perf}


def portfolio(properties: list[dict], as_of: date, cap_rate: float | None = None, vacancy_allowance: float = VACANCY_ALLOWANCE) -> dict:
    reports = [property_report(p, as_of, cap_rate, vacancy_allowance) for p in properties]
    units = sum(r["occupancy"]["total_units"] for r in reports)
    occupied = sum(r["occupancy"]["occupied_units"] for r in reports)
    potential = sum(r["occupancy"]["monthly_potential_rent"] for r in reports)
    in_place = sum(r["occupancy"]["monthly_in_place_rent"] for r in reports)
    price = sum(p.get("purchase_price") or 0 for p in properties)
    noi = sum(r["yield"]["net_operating_income"] or 0 for r in reports)
    billed = sum(r["arrears"]["billed_to_date"] for r in reports)
    collected = sum(r["arrears"]["collected_to_date"] for r in reports)
    aging = defaultdict(float)
    for r in reports:
        for k, v in r["arrears"]["aging"].items():
            aging[k] += v
    cost_by_cat = defaultdict(float)
    for r in reports:
        for k, v in r["maintenance"]["cost_by_category"].items():
            cost_by_cat[k] += v
    summary = {
        "property_count": len(reports),
        "total_units": units,
        "occupied_units": occupied,
        "occupancy_rate": r2(occupied / units * 100) if units else 0.0,
        "economic_occupancy_rate": r2(in_place / potential * 100) if potential else 0.0,
        "monthly_in_place_rent": r2(in_place),
        "annual_in_place_rent": r2(in_place * 12),
        "gross_yield_pct": r2(in_place * 12 / price * 100) if price else None,
        "net_yield_pct": r2(noi / price * 100) if price else None,
        "total_arrears": r2(sum(r["arrears"]["total_arrears"] for r in reports)),
        "arrears_aging": {k: r2(v) for k, v in aging.items()},
        "collection_rate_pct": r2(collected / billed * 100) if billed else 100.0,
        "maintenance_cost": r2(sum(r["maintenance"]["total_cost"] for r in reports)),
        "maintenance_cost_by_category": {k: r2(v) for k, v in sorted(cost_by_cat.items(), key=lambda kv: -kv[1])},
        "estimated_portfolio_value": r2(sum(r["valuation"]["estimated_value"] for r in reports)),
        "purchase_value": r2(price),
        "avg_performance_score": r2(sum(r["performance"]["score"] for r in reports) / len(reports)) if reports else None,
    }
    return {"as_of": as_of.isoformat(), "portfolio": summary, "properties": sorted(reports, key=lambda r: -r["performance"]["score"]),
            "assumptions": {"cap_rate_override": cap_rate, "default_cap_rates": {"residential": RESIDENTIAL_CAP_RATE, "commercial": COMMERCIAL_CAP_RATE},
                            "vacancy_allowance": vacancy_allowance, "target_net_yield": TARGET_NET_YIELD,
                            "score_weights": {"occupancy": 0.4, "collection": 0.3, "yield": 0.2, "maintenance": 0.1}, "arrears_window": "instalments due on or before as_of"}}
