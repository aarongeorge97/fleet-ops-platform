-- =============================================
-- Migration 005: Orders & Fulfillment
-- Email-to-Database flow: Request (Order) vs Reality (Fulfillment)
-- =============================================

-- 1. Orders (Source of Truth - created from email parsing)
CREATE TABLE orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_location_id UUID NOT NULL REFERENCES vendor_locations(id),
  customer_id UUID REFERENCES customers(id),
  customer_location_id UUID REFERENCES customer_locations(id),
  -- Order Reference
  order_number TEXT,                           -- Human-readable order # (auto-generated)
  po_number TEXT,                              -- Customer's PO number (from email)
  -- Ingestion Metadata
  source_type VARCHAR(30) DEFAULT 'EMAIL' CHECK (source_type IN ('EMAIL', 'API', 'MANUAL', 'WHATSAPP', 'AIRTABLE')),
  source_email_s3_key TEXT,                    -- Link to raw PDF in S3
  email_raw_text TEXT,                         -- OCR-extracted text (for debugging)
  email_subject TEXT,
  email_from TEXT,
  email_received_at TIMESTAMPTZ,
  -- AI Context
  customer_name TEXT,                          -- AI-extracted customer name
  delivery_address TEXT,                       -- AI-extracted address
  delivery_geo GEOMETRY(POINT, 4326),          -- Geocoded delivery point
  delivery_window_start TIMESTAMPTZ,
  delivery_window_end TIMESTAMPTZ,
  special_instructions TEXT,                   -- AI-extracted special instructions
  -- Financials
  estimated_total DECIMAL(10,2),               -- Sum of estimated item prices
  final_total DECIMAL(10,2),                   -- Sum of actual fulfilled prices
  -- Status
  status VARCHAR(50) DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'PENDING_REVIEW', 'CONFIRMED', 'OPTIMIZED', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED', 'CANCELLED', 'DISPUTED')),
  -- AI Confidence
  ai_parse_confidence DECIMAL(5,2),            -- 0-100% confidence in parsing accuracy
  requires_human_review BOOLEAN DEFAULT FALSE,
  reviewed_by UUID REFERENCES users(id),
  reviewed_at TIMESTAMPTZ,
  -- Timestamps
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  delivered_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
);

CREATE INDEX idx_orders_vendor_location ON orders(vendor_location_id);
CREATE INDEX idx_orders_customer ON orders(customer_id);
CREATE INDEX idx_orders_status ON orders(status);
CREATE INDEX idx_orders_date ON orders(created_at);
CREATE INDEX idx_orders_delivery_geo ON orders USING GIST(delivery_geo);

-- Auto-generate order numbers
CREATE SEQUENCE order_number_seq START 10001;

CREATE OR REPLACE FUNCTION generate_order_number()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.order_number IS NULL THEN
    NEW.order_number := 'SN-' || to_char(NOW(), 'YYMMDD') || '-' || lpad(nextval('order_number_seq')::TEXT, 5, '0');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_order_number
  BEFORE INSERT ON orders
  FOR EACH ROW EXECUTE FUNCTION generate_order_number();

-- 2. Order Items (Individual line items - extracted via AI from email/PDF)
CREATE TABLE order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  -- AI Extraction Data
  raw_product_name TEXT,                       -- "3 crates of red soda" (original text)
  detected_sku TEXT,                           -- "SODA-RED-12PK" (AI prediction)
  detected_product_id UUID REFERENCES products(id),  -- Resolved product reference
  quantity_requested INT NOT NULL DEFAULT 1,
  unit_of_measure TEXT DEFAULT 'EA',           -- EA, CS (case), LB, etc.
  unit_price_estimated DECIMAL(10,2),
  line_total_estimated DECIMAL(10,2) GENERATED ALWAYS AS (quantity_requested * COALESCE(unit_price_estimated, 0)) STORED,
  -- AI Matching
  ai_match_confidence DECIMAL(5,2),            -- How confident AI is in the SKU match
  ai_match_alternatives JSONB,                 -- Top 3 alternative matches with scores
  -- Vector Embedding for Semantic Search
  -- Allows AI to answer "How much soda did we deliver?" even if SKU is missing
  description_embedding VECTOR(1536),
  -- Status
  is_confirmed BOOLEAN DEFAULT FALSE,          -- Human confirmed the AI match
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_order_items_order ON order_items(order_id);
CREATE INDEX idx_order_items_product ON order_items(detected_product_id);
-- HNSW index for vector search on item descriptions
CREATE INDEX idx_order_items_embedding ON order_items
  USING hnsw (description_embedding vector_cosine_ops);

-- 3. Fulfillment Records (Reality - filled by driver at delivery)
-- This table drives PAYOUT logic
CREATE TABLE fulfillment_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id UUID NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  -- Fulfillment Status
  status VARCHAR(50) NOT NULL CHECK (status IN ('FULFILLED', 'OOS', 'SUBSTITUTED', 'PARTIAL', 'REJECTED', 'DAMAGED')),
  -- Actual quantities
  final_quantity INT,
  final_product_name TEXT,                     -- If substituted, what was delivered
  final_product_id UUID REFERENCES products(id),
  final_unit_price DECIMAL(10,2),
  final_line_total DECIMAL(10,2) GENERATED ALWAYS AS (COALESCE(final_quantity, 0) * COALESCE(final_unit_price, 0)) STORED,
  -- Evidence / Documentation
  receipt_image_url TEXT,                      -- Photo of receipt
  product_image_url TEXT,                      -- Photo of substituted product
  driver_notes TEXT,
  -- Timestamps
  fulfilled_at TIMESTAMPTZ DEFAULT NOW(),
  fulfilled_by UUID REFERENCES users(id)       -- Driver who fulfilled
);

CREATE INDEX idx_fulfillment_order_item ON fulfillment_records(order_item_id);
CREATE INDEX idx_fulfillment_status ON fulfillment_records(status);
