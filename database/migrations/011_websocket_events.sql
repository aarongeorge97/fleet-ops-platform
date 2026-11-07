-- =============================================
-- Migration 011: WebSocket Event Log & Notifications
-- Real-time event infrastructure for ops-cop dashboard
-- =============================================

-- 1. Real-time Event Log (for WebSocket broadcast history)
CREATE TABLE realtime_events (
  id BIGSERIAL PRIMARY KEY,
  event_type VARCHAR(50) NOT NULL CHECK (event_type IN (
    'vehicle_position', 'order_status', 'delivery_complete',
    'temp_alert', 'route_update', 'driver_status',
    'oos_alert', 'geofence_event', 'system_notification'
  )),
  source VARCHAR(30) DEFAULT 'system' CHECK (source IN (
    'system', 'verizon_connect', 'routific', 'airtable', 'google_sheets',
    'driver_app', 'sensor', 'manual'
  )),
  payload JSONB NOT NULL DEFAULT '{}',
  severity VARCHAR(10) DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
  -- Context
  fleet_id UUID REFERENCES fleets(id),
  vendor_location_id UUID REFERENCES vendor_locations(id),
  driver_id UUID REFERENCES users(id),
  vehicle_id UUID REFERENCES vehicles(id),
  order_id UUID REFERENCES orders(id),
  route_id UUID REFERENCES routes(id),
  -- Metadata
  acknowledged BOOLEAN DEFAULT FALSE,
  acknowledged_by UUID REFERENCES users(id),
  acknowledged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_realtime_events_type ON realtime_events(event_type);
CREATE INDEX idx_realtime_events_severity ON realtime_events(severity) WHERE severity != 'info';
CREATE INDEX idx_realtime_events_created ON realtime_events(created_at);
CREATE INDEX idx_realtime_events_unacked ON realtime_events(acknowledged) WHERE acknowledged = FALSE;

-- 2. Notification Preferences (per-user notification settings)
CREATE TABLE notification_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type VARCHAR(50) NOT NULL,
  channel VARCHAR(20) DEFAULT 'websocket' CHECK (channel IN ('websocket', 'email', 'sms', 'push')),
  enabled BOOLEAN DEFAULT TRUE,
  min_severity VARCHAR(10) DEFAULT 'info' CHECK (min_severity IN ('info', 'warning', 'critical')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, event_type, channel)
);

-- 3. Dashboard Snapshots (periodic state captures for historical analysis)
CREATE TABLE dashboard_snapshots (
  id BIGSERIAL PRIMARY KEY,
  snapshot_type VARCHAR(30) NOT NULL CHECK (snapshot_type IN ('hourly', 'daily', 'weekly')),
  data JSONB NOT NULL DEFAULT '{}',
  -- Key metrics for quick querying
  total_orders INT,
  total_revenue DECIMAL(12,2),
  fulfillment_rate DECIMAL(5,2),
  active_drivers INT,
  active_routes INT,
  avg_delivery_minutes DECIMAL(5,1),
  oos_count INT,
  -- Timestamp
  snapshot_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_dashboard_snapshots_type ON dashboard_snapshots(snapshot_type);
CREATE INDEX idx_dashboard_snapshots_at ON dashboard_snapshots(snapshot_at);

-- 4. API Request Log (for monitoring and analytics)
CREATE TABLE api_request_log (
  id BIGSERIAL PRIMARY KEY,
  method VARCHAR(10) NOT NULL,
  path TEXT NOT NULL,
  status_code INT,
  response_time_ms INT,
  user_id UUID REFERENCES users(id),
  ip_address INET,
  user_agent TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Partition by month for efficient querying
CREATE INDEX idx_api_log_created ON api_request_log(created_at);
CREATE INDEX idx_api_log_path ON api_request_log(path);
CREATE INDEX idx_api_log_slow ON api_request_log(response_time_ms) WHERE response_time_ms > 1000;
