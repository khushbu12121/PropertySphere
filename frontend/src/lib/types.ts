export type Role = 'admin' | 'owner' | 'broker' | 'prospect' | 'tenant' | 'facility_manager';
export interface User { id: string; email: string; fullName: string; role: Role; phone?: string | null }

export interface Listing {
  id: string; title: string; description?: string; asking_rent: number; available_from: string; status: string; published_at?: string;
  unit_id: string; unit_number: string; bedrooms: number; bathrooms: number; area_sqft?: number; security_deposit: number; unit_status: string;
  property_id: string; property_name: string; property_type: string; address: string; city: string; state: string;
  latitude?: number; longitude?: number; image_url?: string; amenities: string[]; distance_km?: number;
  inquiry_count?: number; application_count?: number;
}

export interface Property {
  id: string; name: string; description?: string; property_type: string; address: string; city: string; state: string; postal_code?: string;
  latitude?: number; longitude?: number; image_url?: string; amenities: string[]; year_built?: number; purchase_price?: number; annual_operating_cost?: number;
  owner_id: string; broker_id?: string; owner_name?: string; broker_name?: string; unit_count?: number; occupied_count?: number; potential_rent?: number;
}

export interface Unit { id: string; unit_number: string; bedrooms: number; bathrooms: number; area_sqft?: number; monthly_rent: number; security_deposit: number; status: string; active_lease?: { id: string; tenant_name: string; end_date: string } | null }

export interface Lease {
  id: string; unit_id: string; tenant_id: string; start_date: string; end_date: string; monthly_rent: number; security_deposit: number; status: string;
  signature_status: string; property_name: string; unit_number: string; tenant_name: string; tenant_email?: string; image_url?: string; city?: string;
  arrears?: number; days_to_end?: number; previous_lease_id?: string | null; application_id?: string | null; esign_envelope_id?: string;
}

export interface Schedule { id: string; lease_id: string; period_start: string; period_end: string; due_date: string; amount_due: number; amount_paid: number; late_fee: number; status: string; outstanding?: number; tenant_name?: string; property_name?: string; unit_number?: string; tenant_id?: string }
export interface Payment { id: string; kind: string; amount: number; method: string; status: string; provider_ref: string; failure_reason?: string; created_at: string; payer_name?: string; property_name?: string; unit_number?: string }
export interface Deposit { id: string; lease_id: string; amount: number; amount_paid: number; deductions: number; refunded_amount: number; status: string; deduction_reason?: string; tenant_name?: string; property_name?: string; unit_number?: string; lease_status?: string; tenant_id?: string }
export interface Maintenance { id: string; title: string; description: string; category: string; priority: string; status: string; property_name: string; unit_number?: string; requested_by: string; requested_by_name: string; assigned_to?: string; assigned_to_name?: string; estimated_cost?: number; actual_cost?: number; created_at: string; resolved_at?: string }
export interface Application { id: string; listing_id: string; status: string; monthly_income: number; occupants_count: number; move_in_date: string; lease_months: number; message?: string; decision_note?: string; listing_title: string; asking_rent: number; property_name: string; city: string; unit_number: string; applicant_name: string; applicant_email: string; income_to_rent: number; lease_id?: string; created_at: string; applicant_id: string }
export interface Notification { id: string; type: string; title: string; body: string; link?: string; read_at?: string | null; created_at: string }
