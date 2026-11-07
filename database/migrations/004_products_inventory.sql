-- =============================================
-- Migration 004: Product Catalog & Inventory
-- RAG-enabled product matching + substitution logic
-- =============================================

-- 1. Products (Global Product Master - vendor's catalog)
CREATE TABLE products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  sku VARCHAR(100) NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  image_url TEXT,
  -- Categorization
  category VARCHAR(100),                       -- PRODUCE, DAIRY, MEAT, FROZEN, DRY_GOODS, BEVERAGES, etc.
  subcategory VARCHAR(100),
  brand TEXT,
  -- Units
  unit_of_measure TEXT DEFAULT 'EA',           -- EA, CS (case), LB, OZ, GAL, etc.
  units_per_case INT,
  weight_lbs DECIMAL(10,2),
  -- AI SEARCH VECTOR (1536 dimensions for OpenAI text-embedding-3-small)
  -- Allows AI to match "Red fizzy drink" -> "Coca Cola 12pk"
  embedding VECTOR(1536),
  -- Cold Chain
  is_temperature_sensitive BOOLEAN DEFAULT FALSE,
  min_temp_celsius DECIMAL(5,2),
  max_temp_celsius DECIMAL(5,2),
  -- Status
  is_active BOOLEAN DEFAULT TRUE,
  -- Airtable / Google Sheets sync
  airtable_record_id TEXT,
  google_sheet_row_id TEXT,
  -- Timestamps
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(vendor_id, sku)
);

CREATE INDEX idx_products_vendor ON products(vendor_id);
CREATE INDEX idx_products_sku ON products(vendor_id, sku);
CREATE INDEX idx_products_category ON products(category);
CREATE INDEX idx_products_name_trgm ON products USING GIN(name gin_trgm_ops);  -- Fuzzy search
-- HNSW vector index for fast AI product matching
CREATE INDEX idx_products_embedding ON products
  USING hnsw (embedding vector_cosine_ops);

-- 2. Location Inventory (Price & Availability per warehouse)
CREATE TABLE location_inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  vendor_location_id UUID NOT NULL REFERENCES vendor_locations(id) ON DELETE CASCADE,
  -- Pricing
  price DECIMAL(10,2) NOT NULL,
  cost DECIMAL(10,2),                          -- Vendor's cost (for margin calculation)
  -- Stock
  is_in_stock BOOLEAN DEFAULT TRUE,
  quantity_on_hand INT,
  reorder_point INT,
  last_stock_check TIMESTAMPTZ,
  -- Substitution Rules (Graph-like relationship)
  -- If this item is OOS, what does the vendor prefer we use?
  default_substitution_product_id UUID REFERENCES products(id),
  substitution_notes TEXT,                     -- "Only substitute with organic alternatives"
  -- Airtable sync
  airtable_record_id TEXT,
  -- Timestamps
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(product_id, vendor_location_id)
);

CREATE INDEX idx_location_inventory_product ON location_inventory(product_id);
CREATE INDEX idx_location_inventory_location ON location_inventory(vendor_location_id);
CREATE INDEX idx_location_inventory_stock ON location_inventory(is_in_stock);

-- 3. Product Aliases (Multiple names for same product - improves AI matching)
CREATE TABLE product_aliases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  alias_name TEXT NOT NULL,                    -- "Coke", "Cola", "Red soda", "Coca-Cola"
  alias_embedding VECTOR(1536),                -- Pre-computed embedding for the alias
  source VARCHAR(30) DEFAULT 'MANUAL',         -- MANUAL, AI_LEARNED, EMAIL_EXTRACTION
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_product_aliases_product ON product_aliases(product_id);
CREATE INDEX idx_product_aliases_name ON product_aliases USING GIN(alias_name gin_trgm_ops);
CREATE INDEX idx_product_aliases_embedding ON product_aliases
  USING hnsw (alias_embedding vector_cosine_ops);
