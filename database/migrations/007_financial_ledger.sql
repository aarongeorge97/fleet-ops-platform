-- =============================================
-- Migration 007: Financial Ledger & Payouts
-- Double-entry style for transparency
-- =============================================

-- 1. Payouts Ledger (Who gets paid, how much, why)
CREATE TABLE payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID REFERENCES orders(id),
  route_id UUID REFERENCES routes(id),
  -- Who gets paid?
  payee_user_id UUID REFERENCES users(id),     -- Driver
  payee_fleet_id UUID REFERENCES fleets(id),   -- Fleet Owner
  -- Financial Details
  amount DECIMAL(10,2) NOT NULL,
  type VARCHAR(50) NOT NULL CHECK (type IN (
    'DRIVER_COMMISSION', 'FLEET_FEE', 'PLATFORM_FEE',
    'BONUS', 'DEDUCTION', 'REIMBURSEMENT', 'ADJUSTMENT'
  )),
  -- Calculation snapshot (for audit trail)
  calculation_basis JSONB,                     -- { "delivered_value": 500.00, "fee_pct": 10, "items_delivered": 15 }
  -- Status
  status VARCHAR(30) DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'APPROVED', 'PROCESSING', 'CLEARED', 'DISPUTED', 'CANCELLED')),
  -- Payment Method
  payment_method VARCHAR(30),                  -- BANK_TRANSFER, CHECK, CASH, PAYPAL
  payment_reference TEXT,                      -- Transaction ID
  -- Period
  period_start DATE,
  period_end DATE,
  -- Timestamps
  approved_at TIMESTAMPTZ,
  approved_by UUID REFERENCES users(id),
  cleared_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_payouts_order ON payouts(order_id);
CREATE INDEX idx_payouts_route ON payouts(route_id);
CREATE INDEX idx_payouts_payee_user ON payouts(payee_user_id);
CREATE INDEX idx_payouts_payee_fleet ON payouts(payee_fleet_id);
CREATE INDEX idx_payouts_status ON payouts(status);
CREATE INDEX idx_payouts_period ON payouts(period_start, period_end);

-- 2. Invoices (Generated for vendors)
CREATE TABLE invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL REFERENCES vendors(id),
  vendor_location_id UUID REFERENCES vendor_locations(id),
  invoice_number TEXT NOT NULL UNIQUE,
  -- Period
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  -- Financials
  subtotal DECIMAL(10,2) NOT NULL,
  tax_amount DECIMAL(10,2) DEFAULT 0,
  total DECIMAL(10,2) NOT NULL,
  -- Status
  status VARCHAR(30) DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'SENT', 'PAID', 'OVERDUE', 'CANCELLED')),
  -- Delivery
  sent_to_email TEXT,
  sent_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  due_date DATE,
  -- Document
  pdf_url TEXT,                                -- Generated invoice PDF
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_invoices_vendor ON invoices(vendor_id);
CREATE INDEX idx_invoices_status ON invoices(status);
CREATE INDEX idx_invoices_period ON invoices(period_start, period_end);

-- 3. Invoice Line Items
CREATE TABLE invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  order_id UUID REFERENCES orders(id),
  description TEXT NOT NULL,
  quantity INT DEFAULT 1,
  unit_price DECIMAL(10,2) NOT NULL,
  line_total DECIMAL(10,2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_invoice_items_invoice ON invoice_items(invoice_id);
