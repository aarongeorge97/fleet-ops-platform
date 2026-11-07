-- =============================================
-- Seed Data: Fleet Ops demo network
-- SYNTHETIC: every company, person, address, email and phone below is fictional
-- =============================================

-- 1. VENDORS
INSERT INTO vendors (id, name, config, primary_contact_email, primary_contact_phone) VALUES
  ('a1000000-0000-0000-0000-000000000001', 'Anchor Wholesale', '{"payout_frequency": "weekly", "default_commission": 70}', 'ops@anchor.example', '212-555-0100'),
  ('a1000000-0000-0000-0000-000000000002', 'FleetOps Inc.', '{"payout_frequency": "weekly", "default_commission": 75}', 'admin@fleetops.example', '212-555-0101');

-- 2. VENDOR LOCATIONS (9 Anchor Wholesale stores)
INSERT INTO vendor_locations (id, vendor_id, name, address, city, state, zip, geo_location) VALUES
  ('b1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'Anchor Columbus',      '100 Warehouse Way',           'Columbus',      'OH', '43229', ST_SetSRID(ST_MakePoint(-82.99, 39.96), 4326)),
  ('b1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', 'Anchor Cleveland',     '200 Distribution Dr',   'Cleveland',     'OH', '44128', ST_SetSRID(ST_MakePoint(-81.69, 41.50), 4326)),
  ('b1000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000001', 'Anchor Pittsburgh',    '300 Depot Row',          'Pittsburgh',    'PA', '15206', ST_SetSRID(ST_MakePoint(-79.99, 40.44), 4326)),
  ('b1000000-0000-0000-0000-000000000004', 'a1000000-0000-0000-0000-000000000001', 'Anchor Detroit',       '400 Commerce Blvd',       'Detroit',       'MI', '48205', ST_SetSRID(ST_MakePoint(-83.04, 42.33), 4326)),
  ('b1000000-0000-0000-0000-000000000005', 'a1000000-0000-0000-0000-000000000001', 'Anchor Indianapolis',  '500 Industrial Ave',          'Indianapolis',  'IN', '46268', ST_SetSRID(ST_MakePoint(-86.16, 39.77), 4326)),
  ('b1000000-0000-0000-0000-000000000006', 'a1000000-0000-0000-0000-000000000001', 'Anchor Akron',         '600 Logistics Ln',    'Akron',         'OH', '44310', ST_SetSRID(ST_MakePoint(-81.52, 41.08), 4326)),
  ('b1000000-0000-0000-0000-000000000007', 'a1000000-0000-0000-0000-000000000001', 'Anchor Ypsilanti',     '700 Trade Pkwy',       'Ypsilanti',     'MI', '48197', ST_SetSRID(ST_MakePoint(-83.61, 42.24), 4326)),
  ('b1000000-0000-0000-0000-000000000008', 'a1000000-0000-0000-0000-000000000001', 'Anchor Wilkes-Barre',  '800 Harbor St',            'Wilkes-Barre',  'PA', '18702', ST_SetSRID(ST_MakePoint(-75.88, 41.25), 4326)),
  ('b1000000-0000-0000-0000-000000000009', 'a1000000-0000-0000-0000-000000000001', 'Anchor Troy',          '900 Cargo Way',        'Troy',          'OH', '45373', ST_SetSRID(ST_MakePoint(-84.22, 40.05), 4326));

-- 3. FLEETS
INSERT INTO fleets (id, name, is_platform_owner, commission_rate) VALUES
  ('c1000000-0000-0000-0000-000000000001', 'FleetOps Fleet', TRUE, 75.00),
  ('c1000000-0000-0000-0000-000000000002', 'Lakeshore Freight Co.', FALSE, 70.00),
  ('c1000000-0000-0000-0000-000000000003', 'Prairie Haul Logistics', FALSE, 68.00);

-- 4. VEHICLES (3-4 per store)
INSERT INTO vehicles (id, fleet_id, license_plate, make, model, year, vehicle_type, has_refrigeration, cargo_capacity_cubic_ft, status) VALUES
  -- FleetOps Fleet vehicles
  ('d1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'FO-COL-01', 'Ford', 'E-450 Box', 2023, 'REFRIGERATED', TRUE, 450, 'AVAILABLE'),
  ('d1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000001', 'FO-COL-02', 'Ford', 'Transit 350', 2024, 'CARGO_VAN', FALSE, 280, 'AVAILABLE'),
  ('d1000000-0000-0000-0000-000000000003', 'c1000000-0000-0000-0000-000000000001', 'FO-CLE-01', 'Isuzu', 'NPR-HD', 2023, 'REFRIGERATED', TRUE, 520, 'AVAILABLE'),
  ('d1000000-0000-0000-0000-000000000004', 'c1000000-0000-0000-0000-000000000001', 'FO-CLE-02', 'Mercedes', 'Sprinter 3500', 2024, 'SPRINTER', FALSE, 350, 'AVAILABLE'),
  ('d1000000-0000-0000-0000-000000000005', 'c1000000-0000-0000-0000-000000000001', 'FO-PIT-01', 'Ford', 'E-450 Box', 2022, 'REFRIGERATED', TRUE, 450, 'AVAILABLE'),
  ('d1000000-0000-0000-0000-000000000006', 'c1000000-0000-0000-0000-000000000001', 'FO-DET-01', 'Isuzu', 'NPR-HD', 2024, 'REFRIGERATED', TRUE, 520, 'IN_USE'),
  ('d1000000-0000-0000-0000-000000000007', 'c1000000-0000-0000-0000-000000000001', 'FO-IND-01', 'Ford', 'E-450 Box', 2023, 'BOX_TRUCK', FALSE, 450, 'AVAILABLE'),
  ('d1000000-0000-0000-0000-000000000008', 'c1000000-0000-0000-0000-000000000001', 'FO-AKR-01', 'Mercedes', 'Sprinter 3500', 2023, 'REFRIGERATED', TRUE, 350, 'AVAILABLE'),
  -- Lakeshore Freight vehicles
  ('d1000000-0000-0000-0000-000000000009', 'c1000000-0000-0000-0000-000000000002', 'LF-OH-01', 'Freightliner', 'M2 106', 2022, 'REFRIGERATED', TRUE, 800, 'AVAILABLE'),
  ('d1000000-0000-0000-0000-000000000010', 'c1000000-0000-0000-0000-000000000002', 'LF-OH-02', 'Hino', '338', 2023, 'BOX_TRUCK', FALSE, 600, 'IN_USE'),
  -- Prairie Haul vehicles
  ('d1000000-0000-0000-0000-000000000011', 'c1000000-0000-0000-0000-000000000003', 'PH-MI-01', 'Ford', 'E-450 Box', 2024, 'REFRIGERATED', TRUE, 450, 'AVAILABLE'),
  ('d1000000-0000-0000-0000-000000000012', 'c1000000-0000-0000-0000-000000000003', 'PH-MI-02', 'Ram', 'ProMaster 3500', 2023, 'CARGO_VAN', FALSE, 320, 'AVAILABLE');

-- 5. USERS
INSERT INTO users (id, email, role, name, phone_number, fleet_id, vendor_id, vendor_location_id, assigned_vehicle_id) VALUES
  -- Super Admin
  ('e1000000-0000-0000-0000-000000000001', 'admin@fleetops.example', 'SUPER_ADMIN', 'Alex Admin', '212-555-0101', NULL, 'a1000000-0000-0000-0000-000000000002', NULL, NULL),
  -- Fleet Owners
  ('e1000000-0000-0000-0000-000000000002', 'ops@fleetops.example', 'FLEET_OWNER', 'FleetOps Dispatch', '212-555-0102', 'c1000000-0000-0000-0000-000000000001', NULL, NULL, NULL),
  ('e1000000-0000-0000-0000-000000000003', 'owner@lakeshore.example', 'FLEET_OWNER', 'Fleet Owner One', '212-555-0103', 'c1000000-0000-0000-0000-000000000002', NULL, NULL, NULL),
  -- Vendor Admin
  ('e1000000-0000-0000-0000-000000000004', 'vendor.admin@anchor.example', 'VENDOR_ADMIN', 'Vendor Admin One', '212-555-0104', NULL, 'a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', NULL),
  -- Dispatchers
  ('e1000000-0000-0000-0000-000000000005', 'dispatch@fleetops.example', 'DISPATCHER', 'Dispatcher One', '212-555-0105', 'c1000000-0000-0000-0000-000000000001', NULL, NULL, NULL),
  -- Drivers (Columbus)
  ('e1000000-0000-0000-0000-000000000010', 'driver.one@fleetops.example', 'DRIVER', 'Driver One', '212-555-0106', 'c1000000-0000-0000-0000-000000000001', NULL, NULL, 'd1000000-0000-0000-0000-000000000001'),
  ('e1000000-0000-0000-0000-000000000011', 'driver.two@fleetops.example', 'DRIVER', 'Driver Two', '212-555-0107', 'c1000000-0000-0000-0000-000000000001', NULL, NULL, 'd1000000-0000-0000-0000-000000000002'),
  -- Drivers (Cleveland)
  ('e1000000-0000-0000-0000-000000000012', 'driver.three@fleetops.example', 'DRIVER', 'Driver Three', '212-555-0108', 'c1000000-0000-0000-0000-000000000001', NULL, NULL, 'd1000000-0000-0000-0000-000000000003'),
  ('e1000000-0000-0000-0000-000000000013', 'driver.four@fleetops.example', 'DRIVER', 'Driver Four', '212-555-0109', 'c1000000-0000-0000-0000-000000000001', NULL, NULL, 'd1000000-0000-0000-0000-000000000004'),
  -- Drivers (Pittsburgh)
  ('e1000000-0000-0000-0000-000000000014', 'driver.five@fleetops.example', 'DRIVER', 'Driver Five', '212-555-0110', 'c1000000-0000-0000-0000-000000000001', NULL, NULL, 'd1000000-0000-0000-0000-000000000005'),
  -- Drivers (Detroit - Lakeshore Freight)
  ('e1000000-0000-0000-0000-000000000015', 'driver.six@lakeshore.example', 'DRIVER', 'Driver Six', '212-555-0111', 'c1000000-0000-0000-0000-000000000002', NULL, NULL, 'd1000000-0000-0000-0000-000000000009');

-- 6. CUSTOMERS (sample per location)
INSERT INTO customers (id, vendor_location_id, name, business_type, phone_number, email) VALUES
  -- Columbus customers
  ('f1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'Harbor Pizza Shop', 'RESTAURANT', '212-555-0112', 'owner@harborpizza.example'),
  ('f1000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000001', 'Market Street Cafe', 'RESTAURANT', '212-555-0113', 'orders@marketcafe.example'),
  ('f1000000-0000-0000-0000-000000000003', 'b1000000-0000-0000-0000-000000000001', 'Riverside Catering Co.', 'CATERING', '212-555-0114', 'info@riversidecatering.example'),
  ('f1000000-0000-0000-0000-000000000004', 'b1000000-0000-0000-0000-000000000001', 'Smokehouse BBQ', 'RESTAURANT', '212-555-0115', 'orders@smokehousebbq.example'),
  -- Cleveland customers
  ('f1000000-0000-0000-0000-000000000005', 'b1000000-0000-0000-0000-000000000002', 'The Copper Fig', 'RESTAURANT', '212-555-0116', 'kitchen@copperfig.example'),
  ('f1000000-0000-0000-0000-000000000006', 'b1000000-0000-0000-0000-000000000002', 'Lakefront Meal Prep', 'CATERING', '212-555-0117', 'orders@lakefrontprep.example'),
  ('f1000000-0000-0000-0000-000000000007', 'b1000000-0000-0000-0000-000000000002', 'Westside Corner Deli', 'GROCERY', '212-555-0118', 'deli@westsidedeli.example'),
  -- Pittsburgh customers
  ('f1000000-0000-0000-0000-000000000008', 'b1000000-0000-0000-0000-000000000003', 'Steelworks Sandwich Co.', 'RESTAURANT', '212-555-0119', 'supply@steelworks.example'),
  ('f1000000-0000-0000-0000-000000000009', 'b1000000-0000-0000-0000-000000000003', 'Three Rivers Catering', 'CATERING', '212-555-0120', 'orders@threerivers.example'),
  -- Detroit customers
  ('f1000000-0000-0000-0000-000000000010', 'b1000000-0000-0000-0000-000000000004', 'Old Town Kitchen', 'RESTAURANT', '212-555-0121', 'chef@oldtownkitchen.example'),
  ('f1000000-0000-0000-0000-000000000011', 'b1000000-0000-0000-0000-000000000004', 'Gearhead Meals', 'CATERING', '212-555-0122', 'orders@gearheadmeals.example');

-- 7. CUSTOMER LOCATIONS
INSERT INTO customer_locations (customer_id, address_text, city, state, zip, geo_location, default_delivery_window_start, default_delivery_window_end, avg_unload_duration_min) VALUES
  ('f1000000-0000-0000-0000-000000000001', '101 Example St', 'Columbus', 'OH', '43201', ST_SetSRID(ST_MakePoint(-83.00, 39.98), 4326), '06:00', '12:00', 15),
  ('f1000000-0000-0000-0000-000000000002', '102 Example St', 'Columbus', 'OH', '43215', ST_SetSRID(ST_MakePoint(-82.99, 39.97), 4326), '07:00', '14:00', 10),
  ('f1000000-0000-0000-0000-000000000003', '103 Example St', 'Columbus', 'OH', '43205', ST_SetSRID(ST_MakePoint(-82.96, 39.96), 4326), '05:00', '10:00', 20),
  ('f1000000-0000-0000-0000-000000000004', '104 Example St', 'Columbus', 'OH', '43201', ST_SetSRID(ST_MakePoint(-83.01, 40.00), 4326), '08:00', '16:00', 10),
  ('f1000000-0000-0000-0000-000000000005', '105 Example St', 'Cleveland', 'OH', '44113', ST_SetSRID(ST_MakePoint(-81.70, 41.48), 4326), '06:00', '11:00', 15),
  ('f1000000-0000-0000-0000-000000000006', '106 Example St', 'Cleveland', 'OH', '44115', ST_SetSRID(ST_MakePoint(-81.68, 41.50), 4326), '05:00', '09:00', 20),
  ('f1000000-0000-0000-0000-000000000007', '107 Example St', 'Cleveland', 'OH', '44113', ST_SetSRID(ST_MakePoint(-81.70, 41.48), 4326), '06:00', '14:00', 15),
  ('f1000000-0000-0000-0000-000000000008', '108 Example St', 'Pittsburgh', 'PA', '15222', ST_SetSRID(ST_MakePoint(-80.00, 40.45), 4326), '07:00', '15:00', 10),
  ('f1000000-0000-0000-0000-000000000009', '109 Example St', 'Pittsburgh', 'PA', '15222', ST_SetSRID(ST_MakePoint(-79.99, 40.44), 4326), '06:00', '12:00', 20),
  ('f1000000-0000-0000-0000-000000000010', '110 Example St', 'Detroit', 'MI', '48216', ST_SetSRID(ST_MakePoint(-83.07, 42.33), 4326), '07:00', '14:00', 15),
  ('f1000000-0000-0000-0000-000000000011', '111 Example St', 'Detroit', 'MI', '48201', ST_SetSRID(ST_MakePoint(-83.06, 42.35), 4326), '06:00', '12:00', 15);

-- 8. PRODUCTS (Anchor Wholesale catalog sample)
INSERT INTO products (id, vendor_id, sku, name, description, category, subcategory, unit_of_measure, is_temperature_sensitive, min_temp_celsius, max_temp_celsius) VALUES
  -- Produce
  ('91000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'PRD-APPLE-GALA-40', 'Organic Gala Apples 40lb', 'Fresh organic gala apples, US Grade 1', 'PRODUCE', 'FRUIT', 'CS', TRUE, 1, 4),
  ('91000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', 'PRD-APPLE-FUJI-40', 'Organic Fuji Apples 40lb', 'Fresh organic fuji apples, US Grade 1', 'PRODUCE', 'FRUIT', 'CS', TRUE, 1, 4),
  ('91000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000001', 'PRD-LETTUCE-ROM-24', 'Romaine Lettuce 24ct', 'Fresh romaine lettuce heads, US Grade 1', 'PRODUCE', 'VEGETABLE', 'CS', TRUE, 1, 4),
  ('91000000-0000-0000-0000-000000000004', 'a1000000-0000-0000-0000-000000000001', 'PRD-TOMATO-ROMA-25', 'Roma Tomatoes 25lb', 'Fresh roma tomatoes for cooking', 'PRODUCE', 'VEGETABLE', 'CS', TRUE, 4, 10),
  -- Dairy
  ('91000000-0000-0000-0000-000000000005', 'a1000000-0000-0000-0000-000000000001', 'DRY-MILK-WHOLE-4G', 'Whole Milk 4 Gallon', 'Grade A whole milk, 4 gallon pack', 'DAIRY', 'MILK', 'CS', TRUE, 1, 4),
  ('91000000-0000-0000-0000-000000000006', 'a1000000-0000-0000-0000-000000000001', 'DRY-CHEESE-MOZZ-5', 'Mozzarella Cheese 5lb', 'Low moisture part skim mozzarella', 'DAIRY', 'CHEESE', 'EA', TRUE, 1, 4),
  ('91000000-0000-0000-0000-000000000007', 'a1000000-0000-0000-0000-000000000001', 'DRY-BUTTER-UNSALT-1', 'Unsalted Butter 1lb', 'Grade AA unsalted butter', 'DAIRY', 'BUTTER', 'CS', TRUE, 1, 4),
  -- Meat
  ('91000000-0000-0000-0000-000000000008', 'a1000000-0000-0000-0000-000000000001', 'MEAT-CHKN-BRST-40', 'Chicken Breast Boneless 40lb', 'IQF boneless skinless chicken breast', 'MEAT', 'POULTRY', 'CS', TRUE, -2, 2),
  ('91000000-0000-0000-0000-000000000009', 'a1000000-0000-0000-0000-000000000001', 'MEAT-BEEF-GRND-80', 'Ground Beef 80/20 10lb', 'Fresh ground beef 80% lean 20% fat', 'MEAT', 'BEEF', 'CS', TRUE, -2, 2),
  ('91000000-0000-0000-0000-000000000010', 'a1000000-0000-0000-0000-000000000001', 'MEAT-SALMON-FILT-10', 'Atlantic Salmon Fillet 10lb', 'Fresh Atlantic salmon fillets, skinless', 'MEAT', 'SEAFOOD', 'CS', TRUE, -2, 2),
  -- Frozen
  ('91000000-0000-0000-0000-000000000011', 'a1000000-0000-0000-0000-000000000001', 'FRZ-FRIES-SHSTR-30', 'Shoestring French Fries 30lb', 'Frozen shoestring cut french fries', 'FROZEN', 'POTATO', 'CS', TRUE, -18, -12),
  ('91000000-0000-0000-0000-000000000012', 'a1000000-0000-0000-0000-000000000001', 'FRZ-WINGS-BRDR-40', 'Breaded Chicken Wings 40lb', 'Frozen breaded chicken wings', 'FROZEN', 'POULTRY', 'CS', TRUE, -18, -12),
  -- Beverages
  ('91000000-0000-0000-0000-000000000013', 'a1000000-0000-0000-0000-000000000001', 'BEV-COLA-12PK', 'Cola Classic 12pk', 'Cola 12oz cans 12-pack', 'BEVERAGES', 'SODA', 'CS', FALSE, NULL, NULL),
  ('91000000-0000-0000-0000-000000000014', 'a1000000-0000-0000-0000-000000000001', 'BEV-WATER-24PK', 'Spring Water 24pk', 'Natural spring water 16.9oz bottles 24-pack', 'BEVERAGES', 'WATER', 'CS', FALSE, NULL, NULL),
  -- Dry Goods
  ('91000000-0000-0000-0000-000000000015', 'a1000000-0000-0000-0000-000000000001', 'DRY-FLOUR-AP-50', 'All Purpose Flour 50lb', 'Enriched bleached all purpose flour', 'DRY_GOODS', 'BAKING', 'EA', FALSE, NULL, NULL),
  ('91000000-0000-0000-0000-000000000016', 'a1000000-0000-0000-0000-000000000001', 'DRY-RICE-LONG-25', 'Long Grain White Rice 25lb', 'Premium long grain white rice', 'DRY_GOODS', 'GRAINS', 'EA', FALSE, NULL, NULL),
  ('91000000-0000-0000-0000-000000000017', 'a1000000-0000-0000-0000-000000000001', 'DRY-OIL-VEG-35', 'Vegetable Oil 35lb', 'Pure vegetable oil for frying', 'DRY_GOODS', 'OIL', 'EA', FALSE, NULL, NULL),
  ('91000000-0000-0000-0000-000000000018', 'a1000000-0000-0000-0000-000000000001', 'DRY-KETCHUP-GAL', 'Ketchup 1 Gallon', 'Tomato ketchup foodservice size', 'DRY_GOODS', 'CONDIMENTS', 'EA', FALSE, NULL, NULL);

-- 9. LOCATION INVENTORY (Columbus store)
INSERT INTO location_inventory (product_id, vendor_location_id, price, is_in_stock, quantity_on_hand) VALUES
  ('91000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 42.99, TRUE, 150),
  ('91000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000001', 44.99, TRUE, 120),
  ('91000000-0000-0000-0000-000000000003', 'b1000000-0000-0000-0000-000000000001', 28.50, TRUE, 200),
  ('91000000-0000-0000-0000-000000000004', 'b1000000-0000-0000-0000-000000000001', 22.99, TRUE, 180),
  ('91000000-0000-0000-0000-000000000005', 'b1000000-0000-0000-0000-000000000001', 16.99, TRUE, 300),
  ('91000000-0000-0000-0000-000000000006', 'b1000000-0000-0000-0000-000000000001', 14.99, TRUE, 250),
  ('91000000-0000-0000-0000-000000000007', 'b1000000-0000-0000-0000-000000000001', 4.99, TRUE, 400),
  ('91000000-0000-0000-0000-000000000008', 'b1000000-0000-0000-0000-000000000001', 62.99, TRUE, 100),
  ('91000000-0000-0000-0000-000000000009', 'b1000000-0000-0000-0000-000000000001', 45.99, TRUE, 80),
  ('91000000-0000-0000-0000-000000000010', 'b1000000-0000-0000-0000-000000000001', 89.99, TRUE, 40),
  ('91000000-0000-0000-0000-000000000011', 'b1000000-0000-0000-0000-000000000001', 18.99, TRUE, 200),
  ('91000000-0000-0000-0000-000000000012', 'b1000000-0000-0000-0000-000000000001', 52.99, FALSE, 0),  -- OUT OF STOCK
  ('91000000-0000-0000-0000-000000000013', 'b1000000-0000-0000-0000-000000000001', 6.99, TRUE, 500),
  ('91000000-0000-0000-0000-000000000014', 'b1000000-0000-0000-0000-000000000001', 4.49, TRUE, 600),
  ('91000000-0000-0000-0000-000000000015', 'b1000000-0000-0000-0000-000000000001', 15.99, TRUE, 100),
  ('91000000-0000-0000-0000-000000000016', 'b1000000-0000-0000-0000-000000000001', 12.99, TRUE, 150),
  ('91000000-0000-0000-0000-000000000017', 'b1000000-0000-0000-0000-000000000001', 24.99, TRUE, 80),
  ('91000000-0000-0000-0000-000000000018', 'b1000000-0000-0000-0000-000000000001', 8.99, TRUE, 200);

-- Set substitution rule: Gala Apples -> Fuji Apples when OOS
UPDATE location_inventory SET default_substitution_product_id = '91000000-0000-0000-0000-000000000002'
WHERE product_id = '91000000-0000-0000-0000-000000000001' AND vendor_location_id = 'b1000000-0000-0000-0000-000000000001';
