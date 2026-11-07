-- =============================================
-- Migration 008: Vehicle Telemetry & GPS Tracking
-- Verizon Connect integration + TimescaleDB hypertable
-- =============================================

-- 1. Vehicle Telemetry (High-frequency GPS data)
-- Source: Verizon Connect API webhooks
CREATE TABLE vehicle_telemetry (
  time TIMESTAMPTZ NOT NULL,
  vehicle_id UUID NOT NULL REFERENCES vehicles(id),
  driver_id UUID REFERENCES users(id),
  -- Position
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  heading DOUBLE PRECISION,                    -- Compass bearing 0-360
  altitude_meters DOUBLE PRECISION,
  accuracy_meters DOUBLE PRECISION,
  -- Motion
  speed_kmh DOUBLE PRECISION,
  -- Vehicle Diagnostics (from Verizon Connect OBD)
  engine_status VARCHAR(10),                   -- ON, OFF, IDLE
  fuel_level_pct INT,
  battery_voltage DECIMAL(5,2),
  odometer_km DOUBLE PRECISION,
  -- Cold Chain (from reefer sensors)
  cargo_temp_celsius DECIMAL(5,2),
  ambient_temp_celsius DECIMAL(5,2),
  reefer_status VARCHAR(20),                   -- ON, OFF, DEFROST, ALARM
  door_status VARCHAR(10),                     -- OPEN, CLOSED
  -- Verizon Connect metadata
  verizon_event_id TEXT,
  verizon_event_type TEXT                      -- GPS, IGNITION_ON, IGNITION_OFF, SPEEDING, HARSH_BRAKE, etc.
);

-- Convert to TimescaleDB hypertable for optimal time-series performance
-- (Only runs if TimescaleDB extension is available)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'timescaledb') THEN
    PERFORM create_hypertable('vehicle_telemetry', 'time', if_not_exists => TRUE);
  END IF;
END $$;

-- Indexes for common query patterns
CREATE INDEX idx_telemetry_vehicle_time ON vehicle_telemetry(vehicle_id, time DESC);
CREATE INDEX idx_telemetry_driver_time ON vehicle_telemetry(driver_id, time DESC);
CREATE INDEX idx_telemetry_location ON vehicle_telemetry(latitude, longitude);

-- 2. Geofence Definitions (Virtual boundaries for auto-detection)
CREATE TABLE geofences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  -- Geofence shape
  boundary GEOMETRY(POLYGON, 4326),            -- PostGIS polygon
  center GEOMETRY(POINT, 4326),
  radius_meters INT,                           -- For circular geofences
  -- Association
  vendor_location_id UUID REFERENCES vendor_locations(id),
  customer_location_id UUID REFERENCES customer_locations(id),
  -- Behavior
  trigger_on_enter BOOLEAN DEFAULT TRUE,
  trigger_on_exit BOOLEAN DEFAULT TRUE,
  -- Verizon Connect geofence sync
  verizon_geofence_id TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_geofences_boundary ON geofences USING GIST(boundary);
CREATE INDEX idx_geofences_center ON geofences USING GIST(center);

-- 3. Geofence Events (Triggered when vehicle enters/exits a geofence)
CREATE TABLE geofence_events (
  id BIGSERIAL PRIMARY KEY,
  geofence_id UUID NOT NULL REFERENCES geofences(id),
  vehicle_id UUID NOT NULL REFERENCES vehicles(id),
  driver_id UUID REFERENCES users(id),
  event_type VARCHAR(10) NOT NULL CHECK (event_type IN ('ENTER', 'EXIT')),
  -- Context
  geo_location GEOMETRY(POINT, 4326),
  speed_kmh DOUBLE PRECISION,
  -- Associated route/stop (if applicable)
  route_id UUID REFERENCES routes(id),
  route_stop_id UUID REFERENCES route_stops(id),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_geofence_events_geofence ON geofence_events(geofence_id);
CREATE INDEX idx_geofence_events_vehicle ON geofence_events(vehicle_id);
CREATE INDEX idx_geofence_events_time ON geofence_events(created_at);

-- 4. Driver Safety Scores (Aggregated from Verizon Connect)
CREATE TABLE driver_safety_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id UUID NOT NULL REFERENCES users(id),
  period_date DATE NOT NULL,
  -- Verizon Connect Safety Metrics
  harsh_braking_count INT DEFAULT 0,
  harsh_acceleration_count INT DEFAULT 0,
  speeding_events_count INT DEFAULT 0,
  idle_time_minutes INT DEFAULT 0,
  total_drive_time_minutes INT DEFAULT 0,
  total_distance_km DECIMAL(10,2),
  -- Composite Score (0-100, higher is better)
  safety_score DECIMAL(5,2),
  -- Source
  verizon_scorecard_id TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(driver_id, period_date)
);

CREATE INDEX idx_driver_safety_driver ON driver_safety_scores(driver_id);
CREATE INDEX idx_driver_safety_date ON driver_safety_scores(period_date);
