-- =============================================
-- Migration 006: Logistics, Routing & Metrics
-- Routes, Stops, Verizon Connect + Routific Integration
-- =============================================

-- 1. Routes (Daily Delivery Plans)
CREATE TABLE routes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id UUID REFERENCES users(id),         -- Assigned driver
  fleet_id UUID NOT NULL REFERENCES fleets(id),
  vehicle_id UUID REFERENCES vehicles(id),
  vendor_location_id UUID REFERENCES vendor_locations(id),  -- Pickup point
  date DATE NOT NULL,
  -- Routific Integration
  routific_solution_id TEXT,                   -- Reference to Routific API solution
  routific_project_id TEXT,
  routific_status TEXT,                        -- PENDING, OPTIMIZED, DISPATCHED
  -- Route Metrics (from Routific optimization)
  total_distance_meters INT,
  estimated_duration_seconds INT,
  total_stops INT,
  -- Verizon Connect Tracking
  verizon_trip_id TEXT,                        -- Verizon Connect trip reference
  actual_distance_meters INT,                  -- From Verizon Connect telemetry
  actual_duration_seconds INT,
  -- Status
  status VARCHAR(30) DEFAULT 'PLANNED'
    CHECK (status IN ('PLANNED', 'OPTIMIZED', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  -- Timestamps
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_routes_driver ON routes(driver_id);
CREATE INDEX idx_routes_fleet ON routes(fleet_id);
CREATE INDEX idx_routes_date ON routes(date);
CREATE INDEX idx_routes_status ON routes(status);

-- 2. Route Stops (Individual delivery stops within a route)
CREATE TABLE route_stops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id UUID NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  order_id UUID REFERENCES orders(id),
  customer_location_id UUID REFERENCES customer_locations(id),
  sequence_number INT NOT NULL,                -- Stop order: 1, 2, 3...
  stop_type VARCHAR(20) DEFAULT 'DELIVERY' CHECK (stop_type IN ('PICKUP', 'DELIVERY', 'RETURN')),
  -- Planned (From Routific optimization)
  eta TIMESTAMPTZ,
  planned_service_minutes INT DEFAULT 15,
  -- Actuals (Captured by driver app) -> KEY METRICS DATA
  arrival_time TIMESTAMPTZ,                    -- GPS/geofence auto-detected or manual
  departure_time TIMESTAMPTZ,
  -- Pickup Metrics (at vendor warehouse)
  pickup_start_time TIMESTAMPTZ,               -- Driver clicks "Arrived at Vendor"
  pickup_end_time TIMESTAMPTZ,                 -- Driver clicks "Pickup Complete"
  load_duration_seconds INT GENERATED ALWAYS AS (
    EXTRACT(EPOCH FROM (pickup_end_time - pickup_start_time))
  ) STORED,
  -- Delivery Metrics (at customer)
  delivery_start_time TIMESTAMPTZ,             -- Driver clicks "Arrived at Customer"
  delivery_end_time TIMESTAMPTZ,               -- Driver clicks "Delivered"
  delivery_duration_seconds INT GENERATED ALWAYS AS (
    EXTRACT(EPOCH FROM (delivery_end_time - delivery_start_time))
  ) STORED,
  -- Service duration (total time at stop)
  service_duration_seconds INT GENERATED ALWAYS AS (
    EXTRACT(EPOCH FROM (COALESCE(departure_time, delivery_end_time) - arrival_time))
  ) STORED,
  -- Compliance / Quality
  cargo_temperature_celsius DECIMAL(5,2),      -- Manual entry or IoT sensor
  proof_of_delivery_signature TEXT,             -- Base64 signature or S3 URL
  proof_of_delivery_photo_url TEXT,
  delivery_notes TEXT,
  -- Status
  status VARCHAR(30) DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'EN_ROUTE', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED', 'FAILED')),
  -- Failure reason if skipped/failed
  failure_reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_route_stops_route ON route_stops(route_id);
CREATE INDEX idx_route_stops_order ON route_stops(order_id);
CREATE INDEX idx_route_stops_sequence ON route_stops(route_id, sequence_number);
CREATE INDEX idx_route_stops_status ON route_stops(status);

-- 3. Route Events (Real-time event log for route execution)
CREATE TABLE route_events (
  id BIGSERIAL PRIMARY KEY,
  route_id UUID NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  route_stop_id UUID REFERENCES route_stops(id),
  driver_id UUID REFERENCES users(id),
  event_type VARCHAR(50) NOT NULL CHECK (event_type IN (
    'ROUTE_STARTED', 'ROUTE_COMPLETED', 'ROUTE_CANCELLED',
    'STOP_ARRIVED', 'STOP_DEPARTED', 'STOP_SKIPPED',
    'PICKUP_STARTED', 'PICKUP_COMPLETED',
    'DELIVERY_STARTED', 'DELIVERY_COMPLETED', 'DELIVERY_FAILED',
    'GEOFENCE_ENTER', 'GEOFENCE_EXIT',
    'TEMPERATURE_ALERT', 'SPEED_ALERT', 'IDLE_ALERT',
    'DRIVER_NOTE', 'PHOTO_CAPTURED'
  )),
  event_data JSONB DEFAULT '{}',               -- Flexible event payload
  geo_location GEOMETRY(POINT, 4326),          -- Where it happened
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_route_events_route ON route_events(route_id);
CREATE INDEX idx_route_events_type ON route_events(event_type);
CREATE INDEX idx_route_events_time ON route_events(created_at);
