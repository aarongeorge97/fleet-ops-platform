-- =============================================
-- Migration 003: Customer Management
-- Customers, Locations, Embeddings
-- =============================================

-- 1. Customers (Delivery Recipients - e.g., "Joe's Pizza Shop")
CREATE TABLE customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_location_id UUID NOT NULL REFERENCES vendor_locations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,                          -- e.g., "Joe's Pizza Shop"
  phone_number TEXT,                           -- For WhatsApp notifications
  email TEXT,                                  -- For invoice delivery
  -- Business Info
  business_type VARCHAR(50),                   -- RESTAURANT, GROCERY, CATERING, etc.
  account_number TEXT,                         -- Customer's account at the vendor
  -- Status
  is_active BOOLEAN DEFAULT TRUE,
  -- AI Context (Preferences)
  delivery_preferences JSONB DEFAULT '{}',     -- { "prefer_back_door": true, "no_deliveries_12_to_1pm": true }
  notes TEXT,                                  -- Free-form notes for drivers
  -- Airtable / Google Sheets sync
  airtable_record_id TEXT,
  google_sheet_row_id TEXT,
  -- Timestamps
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_customers_vendor_location ON customers(vendor_location_id);
CREATE INDEX idx_customers_name_trgm ON customers USING GIN(name gin_trgm_ops);  -- Fuzzy search
CREATE INDEX idx_customers_active ON customers(is_active) WHERE is_active = TRUE;

-- 2. Customer Locations (Delivery Points - a chain may have multiple)
CREATE TABLE customer_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  label TEXT,                                  -- e.g., "Main Store", "Warehouse B"
  address_text TEXT NOT NULL,
  city TEXT,
  state VARCHAR(2),
  zip VARCHAR(10),
  geo_location GEOMETRY(POINT, 4326),          -- PostGIS for routing
  -- Delivery Constraints
  default_delivery_window_start TIME,
  default_delivery_window_end TIME,
  avg_unload_duration_min INT DEFAULT 15,
  -- Geofencing
  geofence_radius_meters INT DEFAULT 50,       -- Auto-detect arrival
  -- Access Instructions
  access_instructions TEXT,                    -- "Use loading dock B, ring bell twice"
  parking_instructions TEXT,
  -- Routific metadata
  routific_location_id TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_customer_locations_customer ON customer_locations(customer_id);
CREATE INDEX idx_customer_locations_geo ON customer_locations USING GIST(geo_location);

-- 3. Customer Embeddings (AI Intelligence - vector store)
-- Allows AI to answer: "Find customers who usually order Vegan products"
CREATE TABLE customer_embeddings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  -- Embedding of aggregate order history & notes
  -- e.g., "Vegan friendly, late night delivery, difficult parking"
  profile_vector VECTOR(1536),                 -- OpenAI text-embedding-3-small
  profile_summary TEXT,                        -- Human-readable version of what the vector encodes
  last_updated TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_customer_embeddings_customer ON customer_embeddings(customer_id);
-- HNSW index for fast vector similarity search
CREATE INDEX idx_customer_embeddings_vector ON customer_embeddings
  USING hnsw (profile_vector vector_cosine_ops);
