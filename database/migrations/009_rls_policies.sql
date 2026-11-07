-- =============================================
-- Migration 009: Row-Level Security (RLS) Policies
-- Session variables: app.current_user_id, app.current_role,
--   app.current_fleet_id, app.current_vendor_id
-- =============================================

-- ---- ENABLE RLS ON ALL TENANT-SCOPED TABLES ----

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE fulfillment_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE route_stops ENABLE ROW LEVEL SECURITY;
ALTER TABLE payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE location_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE vehicles ENABLE ROW LEVEL SECURITY;

-- ---- USERS ----
-- Users can see themselves and their org's subordinates
CREATE POLICY user_visibility ON users
  USING (
    current_setting('app.current_role', TRUE) = 'SUPER_ADMIN'
    OR id = current_setting('app.current_user_id', TRUE)::UUID
    OR fleet_id = current_setting('app.current_fleet_id', TRUE)::UUID
    OR vendor_id = current_setting('app.current_vendor_id', TRUE)::UUID
  );

-- ---- CUSTOMERS ----
-- Vendor admins see their location's customers; drivers see only active delivery customers
CREATE POLICY customer_isolation ON customers
  USING (
    current_setting('app.current_role', TRUE) = 'SUPER_ADMIN'
    OR vendor_location_id IN (
      SELECT id FROM vendor_locations
      WHERE vendor_id = current_setting('app.current_vendor_id', TRUE)::UUID
    )
    OR id IN (
      SELECT o.customer_id FROM orders o
      JOIN route_stops rs ON o.id = rs.order_id
      JOIN routes r ON rs.route_id = r.id
      WHERE r.driver_id = current_setting('app.current_user_id', TRUE)::UUID
        AND r.status IN ('IN_PROGRESS', 'ASSIGNED')
    )
  );

-- ---- CUSTOMER LOCATIONS ----
CREATE POLICY customer_location_isolation ON customer_locations
  USING (
    current_setting('app.current_role', TRUE) = 'SUPER_ADMIN'
    OR customer_id IN (SELECT id FROM customers)  -- Leverages customer RLS
  );

-- ---- ORDERS ----
-- Vendors see their location's orders; fleets/drivers see assigned orders
CREATE POLICY order_access_policy ON orders
  USING (
    current_setting('app.current_role', TRUE) = 'SUPER_ADMIN'
    OR vendor_location_id IN (
      SELECT id FROM vendor_locations
      WHERE vendor_id = current_setting('app.current_vendor_id', TRUE)::UUID
    )
    OR id IN (
      SELECT order_id FROM route_stops rs
      JOIN routes r ON rs.route_id = r.id
      WHERE r.fleet_id = current_setting('app.current_fleet_id', TRUE)::UUID
    )
  );

-- ---- ORDER ITEMS ----
CREATE POLICY order_items_access ON order_items
  USING (
    current_setting('app.current_role', TRUE) = 'SUPER_ADMIN'
    OR order_id IN (SELECT id FROM orders)  -- Leverages order RLS
  );

-- ---- FULFILLMENT RECORDS ----
CREATE POLICY fulfillment_access ON fulfillment_records
  USING (
    current_setting('app.current_role', TRUE) = 'SUPER_ADMIN'
    OR order_item_id IN (SELECT id FROM order_items)  -- Cascades through order RLS
  );

-- ---- ROUTES ----
-- Fleet owners see all their fleet's routes; drivers see only their own
CREATE POLICY route_access_policy ON routes
  USING (
    current_setting('app.current_role', TRUE) = 'SUPER_ADMIN'
    OR (current_setting('app.current_role', TRUE) = 'FLEET_OWNER'
        AND fleet_id = current_setting('app.current_fleet_id', TRUE)::UUID)
    OR (current_setting('app.current_role', TRUE) = 'DRIVER'
        AND driver_id = current_setting('app.current_user_id', TRUE)::UUID)
    OR (current_setting('app.current_role', TRUE) = 'DISPATCHER'
        AND fleet_id = current_setting('app.current_fleet_id', TRUE)::UUID)
    OR (current_setting('app.current_role', TRUE) = 'VENDOR_ADMIN'
        AND vendor_location_id IN (
          SELECT id FROM vendor_locations
          WHERE vendor_id = current_setting('app.current_vendor_id', TRUE)::UUID
        ))
  );

-- ---- ROUTE STOPS ----
CREATE POLICY route_stops_access ON route_stops
  USING (
    current_setting('app.current_role', TRUE) = 'SUPER_ADMIN'
    OR route_id IN (SELECT id FROM routes)  -- Leverages route RLS
  );

-- ---- PAYOUTS ----
-- Users see their own payouts; fleet owners see their fleet's payouts
CREATE POLICY payout_access ON payouts
  USING (
    current_setting('app.current_role', TRUE) = 'SUPER_ADMIN'
    OR payee_user_id = current_setting('app.current_user_id', TRUE)::UUID
    OR payee_fleet_id = current_setting('app.current_fleet_id', TRUE)::UUID
  );

-- ---- PRODUCTS ----
-- Vendor admins see their own products; everyone can read (for ordering)
CREATE POLICY product_read ON products FOR SELECT
  USING (TRUE);  -- All authenticated users can view products

CREATE POLICY product_write ON products FOR ALL
  USING (
    current_setting('app.current_role', TRUE) = 'SUPER_ADMIN'
    OR vendor_id = current_setting('app.current_vendor_id', TRUE)::UUID
  );

-- ---- LOCATION INVENTORY ----
CREATE POLICY inventory_access ON location_inventory
  USING (
    current_setting('app.current_role', TRUE) = 'SUPER_ADMIN'
    OR vendor_location_id IN (
      SELECT id FROM vendor_locations
      WHERE vendor_id = current_setting('app.current_vendor_id', TRUE)::UUID
    )
    OR product_id IN (SELECT id FROM products)  -- Leverages product RLS
  );

-- ---- VEHICLES ----
CREATE POLICY vehicle_access ON vehicles
  USING (
    current_setting('app.current_role', TRUE) = 'SUPER_ADMIN'
    OR fleet_id = current_setting('app.current_fleet_id', TRUE)::UUID
  );
