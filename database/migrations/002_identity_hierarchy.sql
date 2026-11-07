-- =============================================
-- Migration 002: Identity & Hierarchy (Security Backbone)
-- Vendors -> Locations -> Fleets -> Users
-- =============================================

-- 1. Vendors (The Client - e.g., a wholesale chain)
CREATE TABLE vendors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  config JSONB DEFAULT '{}',  -- { "payout_frequency": "weekly", "default_commission": 70 }
  logo_url TEXT,
  primary_contact_email TEXT,
  primary_contact_phone TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Vendor Locations (Physical Warehouses / Distribution Centers)
CREATE TABLE vendor_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  name TEXT NOT NULL,                          -- e.g., "RD Columbus"
  address TEXT,
  city TEXT,
  state VARCHAR(2),
  zip VARCHAR(10),
  geo_location GEOMETRY(POINT, 4326),          -- PostGIS point
  geofence_radius_meters INT DEFAULT 100,      -- Arrival detection radius
  authorized_email_sources TEXT[],             -- e.g., ARRAY['orders@rdcolumbus.com']
  operating_hours JSONB DEFAULT '{}',          -- { "mon": { "open": "06:00", "close": "20:00" } }
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_vendor_locations_vendor ON vendor_locations(vendor_id);
CREATE INDEX idx_vendor_locations_geo ON vendor_locations USING GIST(geo_location);

-- 3. Fleets (3PL / Delivery Companies / FleetOps itself)
CREATE TABLE fleets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  is_platform_owner BOOLEAN DEFAULT FALSE,     -- TRUE for FleetOps's own fleet
  commission_rate DECIMAL(5,2) DEFAULT 70.00,  -- % of delivery fee given to fleet
  contact_email TEXT,
  contact_phone TEXT,
  -- Verizon Connect Integration
  verizon_connect_account_id TEXT,             -- Verizon Connect fleet account ID
  verizon_connect_api_key TEXT,                -- Encrypted API key
  -- Routific Integration
  routific_api_key TEXT,                       -- Routific API key for this fleet
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Vehicles (Fleet Assets - tracked via Verizon Connect)
CREATE TABLE vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fleet_id UUID NOT NULL REFERENCES fleets(id) ON DELETE CASCADE,
  vin VARCHAR(17),
  license_plate VARCHAR(20),
  make TEXT,
  model TEXT,
  year INT,
  vehicle_type VARCHAR(50) CHECK (vehicle_type IN ('BOX_TRUCK', 'REFRIGERATED', 'SPRINTER', 'CARGO_VAN', 'PICKUP')),
  cargo_capacity_cubic_ft DECIMAL(10,2),
  has_refrigeration BOOLEAN DEFAULT FALSE,
  refrigeration_min_temp_celsius DECIMAL(5,2),
  refrigeration_max_temp_celsius DECIMAL(5,2),
  -- Verizon Connect Device
  verizon_device_id TEXT,                      -- Verizon Connect GPS device ID
  verizon_device_serial TEXT,
  -- Status
  status VARCHAR(30) DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'IN_USE', 'MAINTENANCE', 'DECOMMISSIONED')),
  current_mileage INT,
  last_maintenance_date DATE,
  next_maintenance_date DATE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_vehicles_fleet ON vehicles(fleet_id);
CREATE INDEX idx_vehicles_status ON vehicles(status);

-- 5. Users (Unified Auth - all roles in one table)
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT,                          -- bcrypt hash (null if SSO)
  role VARCHAR(50) NOT NULL CHECK (role IN ('SUPER_ADMIN', 'VENDOR_ADMIN', 'FLEET_OWNER', 'DISPATCHER', 'DRIVER')),
  -- Hierarchy Mapping (A user belongs to ONE context)
  vendor_id UUID REFERENCES vendors(id),
  vendor_location_id UUID REFERENCES vendor_locations(id),
  fleet_id UUID REFERENCES fleets(id),
  -- Profile
  name TEXT NOT NULL,
  phone_number TEXT,                           -- For WhatsApp AI Bot
  avatar_url TEXT,
  -- Driver-specific fields
  driver_license_number TEXT,
  driver_license_expiry DATE,
  assigned_vehicle_id UUID REFERENCES vehicles(id),
  -- Integration IDs
  verizon_driver_id TEXT,                      -- Verizon Connect driver ID
  routific_driver_id TEXT,                     -- Routific driver reference
  airtable_record_id TEXT,                     -- Airtable sync reference
  -- Status
  is_active BOOLEAN DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_role ON users(role);
CREATE INDEX idx_users_fleet ON users(fleet_id);
CREATE INDEX idx_users_vendor_location ON users(vendor_location_id);

-- 6. Audit Log (track all changes for compliance)
CREATE TABLE audit_log (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id),
  action VARCHAR(50) NOT NULL,                 -- CREATE, UPDATE, DELETE, LOGIN, etc.
  table_name TEXT,
  record_id UUID,
  old_data JSONB,
  new_data JSONB,
  ip_address INET,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_audit_log_user ON audit_log(user_id);
CREATE INDEX idx_audit_log_table ON audit_log(table_name, record_id);
CREATE INDEX idx_audit_log_created ON audit_log(created_at);
