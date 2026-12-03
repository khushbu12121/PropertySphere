"""Pydantic request contracts. Every field is validated; unknown fields are ignored."""
from __future__ import annotations

from datetime import date, datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field, model_validator

UnitStatus = Literal["vacant", "reserved", "occupied", "maintenance"]


class Point(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)


class GeoItem(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    rent: Optional[float] = Field(default=None, ge=0)
    bedrooms: Optional[int] = Field(default=None, ge=0, le=20)
    area_sqft: Optional[float] = Field(default=None, gt=0)
    city: Optional[str] = Field(default=None, max_length=80)


class GeoSearchRequest(BaseModel):
    origin: Point
    radius_km: float = Field(gt=0, le=500)
    items: list[GeoItem] = Field(max_length=20000)
    min_rent: Optional[float] = Field(default=None, ge=0)
    max_rent: Optional[float] = Field(default=None, gt=0)
    min_bedrooms: Optional[int] = Field(default=None, ge=0)
    sort: Literal["distance", "rent_asc", "rent_desc"] = "distance"
    limit: Optional[int] = Field(default=None, ge=1, le=1000)

    @model_validator(mode="after")
    def rent_range(self):
        if self.min_rent is not None and self.max_rent is not None and self.min_rent > self.max_rent:
            raise ValueError("min_rent cannot exceed max_rent")
        return self


class DistanceRequest(BaseModel):
    origin: Point
    destination: Point


class AreaRequest(BaseModel):
    items: list[GeoItem] = Field(min_length=1, max_length=20000)
    group_by: Literal["city", "grid"] = "city"
    grid_km: float = Field(default=5.0, gt=0.1, le=100)


class UnitIn(BaseModel):
    unit_id: str
    status: UnitStatus
    monthly_rent: float = Field(gt=0)
    area_sqft: Optional[float] = Field(default=None, gt=0)
    bedrooms: Optional[int] = Field(default=None, ge=0)


class ScheduleIn(BaseModel):
    due_date: date
    amount_due: float = Field(ge=0)
    amount_paid: float = Field(ge=0)
    late_fee: float = Field(default=0, ge=0)
    status: Literal["pending", "partially_paid", "paid", "overdue", "waived"]

    @model_validator(mode="after")
    def not_overpaid(self):
        if self.amount_paid > self.amount_due + self.late_fee + 0.005:
            raise ValueError("amount_paid cannot exceed amount_due + late_fee")
        return self


class MaintenanceIn(BaseModel):
    category: str = Field(max_length=40)
    priority: Literal["low", "medium", "high", "urgent"]
    status: str = Field(max_length=20)
    cost: float = Field(ge=0)
    created_at: Optional[datetime] = None
    resolved_at: Optional[datetime] = None


class PropertyIn(BaseModel):
    property_id: str
    name: str = Field(max_length=200)
    city: Optional[str] = None
    property_type: Literal["apartment", "house", "villa", "studio", "commercial"]
    purchase_price: Optional[float] = Field(default=None, ge=0)
    annual_operating_cost: float = Field(default=0, ge=0)
    units: list[UnitIn] = Field(default_factory=list, max_length=5000)
    rent_schedules: list[ScheduleIn] = Field(default_factory=list, max_length=100000)
    maintenance: list[MaintenanceIn] = Field(default_factory=list, max_length=50000)


class Assumptions(BaseModel):
    cap_rate: Optional[float] = Field(default=None, gt=0, le=0.25)
    vacancy_allowance: float = Field(default=0.05, ge=0, le=0.5)


class PortfolioRequest(BaseModel):
    as_of: date
    properties: list[PropertyIn] = Field(min_length=1, max_length=2000)
    assumptions: Assumptions = Field(default_factory=Assumptions)


class OccupancyRequest(BaseModel):
    units: list[UnitIn] = Field(min_length=1)


class YieldRequest(BaseModel):
    purchase_price: float = Field(gt=0)
    annual_rent: float = Field(ge=0)
    annual_operating_cost: float = Field(default=0, ge=0)
    annual_maintenance_cost: float = Field(default=0, ge=0)


class ArrearsRequest(BaseModel):
    as_of: date
    schedules: list[ScheduleIn]


class ValuationRequest(BaseModel):
    property_type: Literal["apartment", "house", "villa", "studio", "commercial"]
    monthly_potential_rent: float = Field(gt=0)
    annual_operating_cost: float = Field(default=0, ge=0)
    annual_maintenance_cost: float = Field(default=0, ge=0)
    total_area_sqft: float = Field(default=0, ge=0)
    purchase_price: Optional[float] = Field(default=None, gt=0)
    cap_rate: Optional[float] = Field(default=None, gt=0, le=0.25)
    vacancy_allowance: float = Field(default=0.05, ge=0, le=0.5)
