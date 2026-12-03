-- PropertySphere initial schema
-- PostgreSQL is the system of record. The FastAPI analytics service is stateless and owns no data.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ───────────── Identity & access ─────────────
CREATE TABLE roles (
  id          SMALLSERIAL PRIMARY KEY,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL
);

CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  full_name     TEXT NOT NULL,
  phone         TEXT,
  role_id       SMALLINT NOT NULL REFERENCES roles(id),
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_uq ON users (lower(email));
CREATE INDEX users_role_idx ON users (role_id);

CREATE TABLE refresh_tokens (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);

-- ───────────── Property portfolio ─────────────
CREATE TABLE properties (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       UUID NOT NULL REFERENCES users(id),
  broker_id      UUID REFERENCES users(id),
  name           TEXT NOT NULL,
  description    TEXT,
  property_type  TEXT NOT NULL CHECK (property_type IN ('apartment','house','villa','studio','commercial')),
  address        TEXT NOT NULL,
  city           TEXT NOT NULL,
  state          TEXT NOT NULL,
  postal_code    TEXT,
  latitude       NUMERIC(9,6) CHECK (latitude BETWEEN -90 AND 90),
  longitude      NUMERIC(9,6) CHECK (longitude BETWEEN -180 AND 180),
  image_url      TEXT,
  amenities      TEXT[] NOT NULL DEFAULT '{}',
  year_built     INT CHECK (year_built BETWEEN 1800 AND 2100),
  purchase_price NUMERIC(14,2) CHECK (purchase_price >= 0),
  annual_operating_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (annual_operating_cost >= 0),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at     TIMESTAMPTZ
);
CREATE INDEX properties_owner_idx  ON properties (owner_id) WHERE deleted_at IS NULL;
CREATE INDEX properties_broker_idx ON properties (broker_id) WHERE deleted_at IS NULL;
CREATE INDEX properties_city_idx   ON properties (lower(city));
CREATE INDEX properties_geo_idx    ON properties (latitude, longitude);

-- Ownership history (supports co-ownership and transfers)
CREATE TABLE ownership_records (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id   UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  owner_id      UUID NOT NULL REFERENCES users(id),
  share_percent NUMERIC(5,2) NOT NULL DEFAULT 100 CHECK (share_percent > 0 AND share_percent <= 100),
  start_date    DATE NOT NULL,
  end_date      DATE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX ownership_property_idx ON ownership_records (property_id);

CREATE TABLE units (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id      UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  unit_number      TEXT NOT NULL,
  bedrooms         SMALLINT NOT NULL DEFAULT 1 CHECK (bedrooms BETWEEN 0 AND 20),
  bathrooms        SMALLINT NOT NULL DEFAULT 1 CHECK (bathrooms BETWEEN 0 AND 20),
  area_sqft        INT CHECK (area_sqft > 0),
  monthly_rent     NUMERIC(12,2) NOT NULL CHECK (monthly_rent > 0),
  security_deposit NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (security_deposit >= 0),
  status           TEXT NOT NULL DEFAULT 'vacant' CHECK (status IN ('vacant','reserved','occupied','maintenance')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (property_id, unit_number)
);
CREATE INDEX units_property_idx ON units (property_id);
CREATE INDEX units_status_idx ON units (status);

-- ───────────── Listings & leads ─────────────
CREATE TABLE listings (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id        UUID NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  title          TEXT NOT NULL,
  description    TEXT,
  asking_rent    NUMERIC(12,2) NOT NULL CHECK (asking_rent > 0),
  available_from DATE NOT NULL DEFAULT CURRENT_DATE,
  status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','paused','leased','archived')),
  published_at   TIMESTAMPTZ,
  created_by     UUID NOT NULL REFERENCES users(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- At most one live (published/paused) listing per unit
CREATE UNIQUE INDEX listings_one_live_per_unit ON listings (unit_id) WHERE status IN ('published','paused');
CREATE INDEX listings_status_rent_idx ON listings (status, asking_rent);

CREATE TABLE listing_history (
  id          BIGSERIAL PRIMARY KEY,
  listing_id  UUID NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status   TEXT NOT NULL,
  changed_by  UUID REFERENCES users(id),
  note        TEXT,
  changed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX listing_history_listing_idx ON listing_history (listing_id);

CREATE TABLE inquiries (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id  UUID NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  prospect_id UUID NOT NULL REFERENCES users(id),
  message     TEXT NOT NULL,
  response    TEXT,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','responded','closed')),
  responded_by UUID REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX inquiries_listing_idx ON inquiries (listing_id);
CREATE INDEX inquiries_prospect_idx ON inquiries (prospect_id);

CREATE TABLE site_visits (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id   UUID NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  prospect_id  UUID NOT NULL REFERENCES users(id),
  inquiry_id   UUID REFERENCES inquiries(id) ON DELETE SET NULL,
  scheduled_at TIMESTAMPTZ NOT NULL,
  status       TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','confirmed','completed','cancelled','no_show')),
  notes        TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- A listing cannot have two live visits booked in the same slot
CREATE UNIQUE INDEX site_visits_slot_uq ON site_visits (listing_id, scheduled_at) WHERE status IN ('requested','confirmed');
CREATE INDEX site_visits_prospect_idx ON site_visits (prospect_id);

-- ───────────── Applications & leases ─────────────
CREATE TABLE applications (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id      UUID NOT NULL REFERENCES listings(id),
  unit_id         UUID NOT NULL REFERENCES units(id),
  applicant_id    UUID NOT NULL REFERENCES users(id),
  status          TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','under_review','approved','rejected','withdrawn')),
  monthly_income  NUMERIC(12,2) NOT NULL CHECK (monthly_income >= 0),
  occupants_count SMALLINT NOT NULL DEFAULT 1 CHECK (occupants_count BETWEEN 1 AND 20),
  move_in_date    DATE NOT NULL,
  lease_months    SMALLINT NOT NULL DEFAULT 11 CHECK (lease_months BETWEEN 1 AND 60),
  message         TEXT,
  decision_note   TEXT,
  decided_by      UUID REFERENCES users(id),
  decided_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Duplicate-application guard: one live application per applicant per listing
CREATE UNIQUE INDEX applications_one_live_uq ON applications (listing_id, applicant_id)
  WHERE status IN ('submitted','under_review','approved');
CREATE INDEX applications_unit_idx ON applications (unit_id);
CREATE INDEX applications_applicant_idx ON applications (applicant_id);

CREATE TABLE leases (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id           UUID NOT NULL REFERENCES units(id),
  tenant_id         UUID NOT NULL REFERENCES users(id),
  application_id    UUID UNIQUE REFERENCES applications(id),
  previous_lease_id UUID REFERENCES leases(id),
  start_date        DATE NOT NULL,
  end_date          DATE NOT NULL,
  monthly_rent      NUMERIC(12,2) NOT NULL CHECK (monthly_rent > 0),
  security_deposit  NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (security_deposit >= 0),
  status            TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_signature','active','renewed','expired','terminated','cancelled')),
  signature_status  TEXT NOT NULL DEFAULT 'not_sent' CHECK (signature_status IN ('not_sent','sent','signed','declined')),
  esign_envelope_id TEXT,
  signed_at         TIMESTAMPTZ,
  activated_at      TIMESTAMPTZ,
  terminated_at     TIMESTAMPTZ,
  termination_reason TEXT,
  created_by        UUID NOT NULL REFERENCES users(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date > start_date),
  -- Contract step must be complete for an active lease (capstone rule)
  CHECK (status NOT IN ('active','renewed','expired') OR signature_status = 'signed'),
  -- Capstone rule enforced by the database: no overlapping ACTIVE leases on one unit
  CONSTRAINT leases_no_overlap_active EXCLUDE USING gist (
    unit_id WITH =,
    daterange(start_date, end_date, '[]') WITH &&
  ) WHERE (status = 'active')
);
CREATE INDEX leases_tenant_idx ON leases (tenant_id);
CREATE INDEX leases_unit_status_idx ON leases (unit_id, status);
-- Only one pending renewal per lease
CREATE UNIQUE INDEX leases_one_renewal_uq ON leases (previous_lease_id)
  WHERE previous_lease_id IS NOT NULL AND status IN ('draft','pending_signature','active');

CREATE TABLE occupants (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lease_id     UUID NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
  full_name    TEXT NOT NULL,
  relationship TEXT NOT NULL DEFAULT 'self',
  is_primary   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX occupants_lease_idx ON occupants (lease_id);

-- ───────────── Money ─────────────
CREATE TABLE rent_schedules (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lease_id     UUID NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
  period_start DATE NOT NULL,
  period_end   DATE NOT NULL,
  due_date     DATE NOT NULL,
  amount_due   NUMERIC(12,2) NOT NULL CHECK (amount_due >= 0),
  amount_paid  NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  late_fee     NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (late_fee >= 0),
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','partially_paid','paid','overdue','waived')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (lease_id, period_start),
  CHECK (period_end >= period_start),
  CHECK (amount_paid <= amount_due + late_fee)
);
CREATE INDEX rent_schedules_due_idx ON rent_schedules (status, due_date);

CREATE TABLE deposits (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lease_id         UUID NOT NULL UNIQUE REFERENCES leases(id) ON DELETE CASCADE,
  amount           NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  amount_paid      NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  deductions       NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (deductions >= 0),
  refunded_amount  NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (refunded_amount >= 0),
  deduction_reason TEXT,
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','held','refunded','partially_refunded','forfeited')),
  held_at          TIMESTAMPTZ,
  settled_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (amount_paid <= amount),
  CHECK (deductions + refunded_amount <= amount_paid)
);

CREATE TABLE payments (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lease_id         UUID NOT NULL REFERENCES leases(id),
  rent_schedule_id UUID REFERENCES rent_schedules(id),
  deposit_id       UUID REFERENCES deposits(id),
  payer_id         UUID NOT NULL REFERENCES users(id),
  kind             TEXT NOT NULL CHECK (kind IN ('rent','deposit')),
  amount           NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  method           TEXT NOT NULL CHECK (method IN ('upi','card','bank_transfer','cash')),
  status           TEXT NOT NULL CHECK (status IN ('succeeded','failed','refunded')),
  provider         TEXT NOT NULL DEFAULT 'sandbox',
  provider_ref     TEXT,
  failure_reason   TEXT,
  idempotency_key  TEXT NOT NULL,
  request_hash     TEXT NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Repeated requests with the same key can never create a second payment
  CONSTRAINT payments_idempotency_uq UNIQUE (payer_id, idempotency_key),
  CHECK ((kind = 'rent' AND rent_schedule_id IS NOT NULL) OR (kind = 'deposit' AND deposit_id IS NOT NULL))
);
CREATE INDEX payments_lease_idx ON payments (lease_id, created_at DESC);

-- ───────────── Maintenance ─────────────
CREATE TABLE maintenance_requests (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id    UUID NOT NULL REFERENCES properties(id),
  unit_id        UUID REFERENCES units(id),
  lease_id       UUID REFERENCES leases(id),
  requested_by   UUID NOT NULL REFERENCES users(id),
  assigned_to    UUID REFERENCES users(id),
  title          TEXT NOT NULL,
  description    TEXT NOT NULL,
  category       TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('plumbing','electrical','hvac','appliance','structural','pest','cleaning','general')),
  priority       TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','urgent')),
  status         TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','assigned','in_progress','on_hold','resolved','closed','cancelled')),
  estimated_cost NUMERIC(12,2) CHECK (estimated_cost >= 0),
  actual_cost    NUMERIC(12,2) CHECK (actual_cost >= 0),
  resolved_at    TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX maintenance_property_idx ON maintenance_requests (property_id, status);
CREATE INDEX maintenance_assignee_idx ON maintenance_requests (assigned_to);
CREATE INDEX maintenance_requester_idx ON maintenance_requests (requested_by);

CREATE TABLE maintenance_updates (
  id          BIGSERIAL PRIMARY KEY,
  request_id  UUID NOT NULL REFERENCES maintenance_requests(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status   TEXT NOT NULL,
  note        TEXT,
  author_id   UUID REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX maintenance_updates_req_idx ON maintenance_updates (request_id);

-- ───────────── Documents, notifications, audit, integrations ─────────────
CREATE TABLE documents (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id  UUID REFERENCES properties(id) ON DELETE CASCADE,
  lease_id     UUID REFERENCES leases(id) ON DELETE CASCADE,
  uploaded_by  UUID NOT NULL REFERENCES users(id),
  doc_type     TEXT NOT NULL CHECK (doc_type IN ('title_deed','lease_contract','id_proof','inspection_report','invoice','floor_plan','image','other')),
  file_name    TEXT NOT NULL,
  storage_key  TEXT NOT NULL UNIQUE,
  mime_type    TEXT NOT NULL,
  size_bytes   INT NOT NULL CHECK (size_bytes > 0),
  checksum     TEXT NOT NULL,
  visibility   TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','lease_parties','public')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (property_id IS NOT NULL OR lease_id IS NOT NULL)
);
CREATE INDEX documents_property_idx ON documents (property_id);
CREATE INDEX documents_lease_idx ON documents (lease_id);

CREATE TABLE notifications (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  link       TEXT,
  read_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications (user_id, read_at, created_at DESC);

CREATE TABLE audit_logs (
  id          BIGSERIAL PRIMARY KEY,
  actor_id    UUID REFERENCES users(id),
  action      TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id   TEXT,
  details     JSONB NOT NULL DEFAULT '{}',
  request_id  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_entity_idx ON audit_logs (entity_type, entity_id);
CREATE INDEX audit_created_idx ON audit_logs (created_at DESC);

-- Inbound webhook de-duplication (payment + e-sign sandboxes)
CREATE TABLE webhook_events (
  id           BIGSERIAL PRIMARY KEY,
  provider     TEXT NOT NULL,
  event_id     TEXT NOT NULL,
  event_type   TEXT NOT NULL,
  payload      JSONB NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, event_id)
);

-- Background jobs (outbox pattern): retry-safe, failures recorded, admin recovery path
CREATE TABLE jobs (
  id           BIGSERIAL PRIMARY KEY,
  type         TEXT NOT NULL,
  payload      JSONB NOT NULL DEFAULT '{}',
  dedupe_key   TEXT UNIQUE,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','done','failed')),
  attempts     INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 3,
  last_error   TEXT,
  run_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX jobs_pending_idx ON jobs (status, run_at);

INSERT INTO roles (code, name) VALUES
  ('admin','Administrator'),
  ('owner','Property Owner'),
  ('broker','Broker'),
  ('prospect','Prospective Tenant'),
  ('tenant','Active Tenant'),
  ('facility_manager','Facility Manager');
