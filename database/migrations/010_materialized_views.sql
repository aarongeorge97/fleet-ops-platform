-- =============================================
-- Migration 010: Materialized Views for AI Analytics
-- Pre-calculated "Long Term Memory" for AI Agent
-- Refresh hourly via pg_cron
-- =============================================

-- ---- A. DRIVER PERFORMANCE VIEW ----
-- Used when Fleet Owner asks: "Who are my fastest drivers?" or "How is John doing?"
CREATE MATERIALIZED VIEW mv_driver_performance AS
SELECT
  u.id AS driver_id,
  u.name AS driver_name,
  u.fleet_id,
  f.name AS fleet_name,
  u.phone_number,
  -- Volume Metrics
  COUNT(DISTINCT r.id) AS total_routes_completed,
  COUNT(DISTINCT rs.order_id) AS total_orders_delivered,
  COUNT(DISTINCT r.date) AS total_active_days,
  -- Efficiency Metrics (in minutes)
  AVG(rs.load_duration_seconds / 60.0)::NUMERIC(10,2) AS avg_pickup_mins,
  AVG(rs.delivery_duration_seconds / 60.0)::NUMERIC(10,2) AS avg_delivery_mins,
  AVG(rs.service_duration_seconds / 60.0)::NUMERIC(10,2) AS avg_service_mins,
  -- On-Time Rate
  (COUNT(CASE WHEN rs.arrival_time <= rs.eta THEN 1 END)::FLOAT /
    NULLIF(COUNT(*), 0) * 100)::NUMERIC(5,2) AS on_time_percentage,
  -- Revenue
  COALESCE(SUM(p.amount), 0)::NUMERIC(10,2) AS total_earnings,
  -- Recent Context
  MAX(r.date) AS last_active_date,
  -- Safety (if available)
  (SELECT AVG(safety_score) FROM driver_safety_scores dss
   WHERE dss.driver_id = u.id AND dss.period_date >= CURRENT_DATE - 30)::NUMERIC(5,2) AS avg_safety_score_30d
FROM users u
JOIN routes r ON u.id = r.driver_id
JOIN route_stops rs ON r.id = rs.route_id
JOIN fleets f ON u.fleet_id = f.id
LEFT JOIN payouts p ON p.payee_user_id = u.id AND p.type = 'DRIVER_COMMISSION' AND p.status = 'CLEARED'
WHERE u.role = 'DRIVER'
  AND rs.delivery_end_time IS NOT NULL  -- Only completed stops
GROUP BY u.id, u.name, u.fleet_id, f.name, u.phone_number;

CREATE UNIQUE INDEX idx_mv_driver_perf_id ON mv_driver_performance(driver_id);
CREATE INDEX idx_mv_driver_perf_fleet ON mv_driver_performance(fleet_id);

-- ---- B. VENDOR FINANCIALS & OOS VIEW ----
-- Used when Vendor asks: "How much did I lose to out-of-stock items last week?"
CREATE MATERIALIZED VIEW mv_vendor_financials AS
SELECT
  o.vendor_location_id,
  vl.name AS location_name,
  vl.vendor_id,
  DATE_TRUNC('day', o.created_at) AS metric_date,
  -- Volume
  COUNT(o.id) AS total_orders,
  COUNT(DISTINCT o.customer_id) AS unique_customers,
  -- Revenue
  SUM(o.estimated_total)::NUMERIC(10,2) AS revenue_potential,
  SUM(o.final_total)::NUMERIC(10,2) AS revenue_realized,
  (SUM(o.estimated_total) - COALESCE(SUM(o.final_total), 0))::NUMERIC(10,2) AS revenue_lost_to_oos,
  -- Item Metrics
  SUM((SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id)) AS total_items_ordered,
  SUM((SELECT COUNT(*) FROM order_items oi
       JOIN fulfillment_records fr ON oi.id = fr.order_item_id
       WHERE oi.order_id = o.id AND fr.status = 'OOS')) AS total_items_oos,
  SUM((SELECT COUNT(*) FROM order_items oi
       JOIN fulfillment_records fr ON oi.id = fr.order_item_id
       WHERE oi.order_id = o.id AND fr.status = 'SUBSTITUTED')) AS total_items_substituted,
  -- Fulfillment Rate
  (1.0 - SUM((SELECT COUNT(*) FROM order_items oi
              JOIN fulfillment_records fr ON oi.id = fr.order_item_id
              WHERE oi.order_id = o.id AND fr.status = 'OOS'))::FLOAT /
    NULLIF(SUM((SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id)), 0))::NUMERIC(5,4) * 100
    AS fulfillment_rate_pct
FROM orders o
JOIN vendor_locations vl ON o.vendor_location_id = vl.id
WHERE o.status IN ('DELIVERED', 'COMPLETED')
GROUP BY o.vendor_location_id, vl.name, vl.vendor_id, DATE_TRUNC('day', o.created_at);

CREATE INDEX idx_mv_vendor_fin_location ON mv_vendor_financials(vendor_location_id);
CREATE INDEX idx_mv_vendor_fin_date ON mv_vendor_financials(metric_date);
CREATE INDEX idx_mv_vendor_fin_vendor ON mv_vendor_financials(vendor_id);

-- ---- C. CUSTOMER 360 & CHURN RISK VIEW ----
-- Used when Vendor asks: "Which customers haven't ordered in 2 weeks?"
CREATE MATERIALIZED VIEW mv_customer_360 AS
SELECT
  c.id AS customer_id,
  c.name AS customer_name,
  c.vendor_location_id,
  c.business_type,
  c.phone_number,
  c.email,
  -- Order History
  COUNT(o.id) AS total_orders,
  SUM(o.final_total)::NUMERIC(10,2) AS lifetime_value,
  AVG(o.final_total)::NUMERIC(10,2) AS avg_order_value,
  MAX(o.created_at) AS last_order_date,
  MIN(o.created_at) AS first_order_date,
  -- Churn Risk
  EXTRACT(DAY FROM NOW() - MAX(o.created_at))::INT AS days_inactive,
  CASE
    WHEN MAX(o.created_at) IS NULL THEN 'NO_ORDERS'
    WHEN EXTRACT(DAY FROM NOW() - MAX(o.created_at)) > 30 THEN 'HIGH_RISK'
    WHEN EXTRACT(DAY FROM NOW() - MAX(o.created_at)) > 14 THEN 'AT_RISK'
    WHEN EXTRACT(DAY FROM NOW() - MAX(o.created_at)) > 7 THEN 'WATCH'
    ELSE 'ACTIVE'
  END AS churn_risk_level,
  -- OOS Frustration Score
  COUNT(CASE WHEN fr.status = 'OOS' THEN 1 END) AS oos_incidents,
  COUNT(CASE WHEN fr.status = 'SUBSTITUTED' THEN 1 END) AS substitution_incidents,
  -- Delivery Quality
  AVG(CASE WHEN rs.arrival_time <= rs.eta THEN 1.0 ELSE 0.0 END)::NUMERIC(5,2) * 100 AS on_time_delivery_pct
FROM customers c
LEFT JOIN orders o ON c.id = o.customer_id AND o.status IN ('DELIVERED', 'COMPLETED')
LEFT JOIN order_items oi ON o.id = oi.order_id
LEFT JOIN fulfillment_records fr ON oi.id = fr.order_item_id
LEFT JOIN route_stops rs ON o.id = rs.order_id
GROUP BY c.id, c.name, c.vendor_location_id, c.business_type, c.phone_number, c.email;

CREATE UNIQUE INDEX idx_mv_cust360_id ON mv_customer_360(customer_id);
CREATE INDEX idx_mv_cust360_location ON mv_customer_360(vendor_location_id);
CREATE INDEX idx_mv_cust360_churn ON mv_customer_360(churn_risk_level);

-- ---- D. FLEET OPERATIONS DASHBOARD VIEW ----
-- Used by ops-cop dashboard for real-time fleet overview
CREATE MATERIALIZED VIEW mv_fleet_operations AS
SELECT
  f.id AS fleet_id,
  f.name AS fleet_name,
  -- Fleet Size
  (SELECT COUNT(*) FROM vehicles v WHERE v.fleet_id = f.id AND v.status = 'AVAILABLE') AS vehicles_available,
  (SELECT COUNT(*) FROM vehicles v WHERE v.fleet_id = f.id AND v.status = 'IN_USE') AS vehicles_in_use,
  (SELECT COUNT(*) FROM users u WHERE u.fleet_id = f.id AND u.role = 'DRIVER' AND u.is_active) AS active_drivers,
  -- Today's Operations
  (SELECT COUNT(*) FROM routes r WHERE r.fleet_id = f.id AND r.date = CURRENT_DATE) AS routes_today,
  (SELECT COUNT(*) FROM routes r WHERE r.fleet_id = f.id AND r.date = CURRENT_DATE AND r.status = 'COMPLETED') AS routes_completed_today,
  (SELECT COUNT(*) FROM routes r WHERE r.fleet_id = f.id AND r.date = CURRENT_DATE AND r.status = 'IN_PROGRESS') AS routes_active_today,
  -- This Week
  (SELECT COUNT(DISTINCT r.id) FROM routes r
   WHERE r.fleet_id = f.id AND r.date >= CURRENT_DATE - 7) AS routes_this_week,
  (SELECT COALESCE(SUM(r.actual_distance_meters), 0) FROM routes r
   WHERE r.fleet_id = f.id AND r.date >= CURRENT_DATE - 7) AS total_distance_this_week_m,
  -- Financials
  (SELECT COALESCE(SUM(p.amount), 0) FROM payouts p
   WHERE p.payee_fleet_id = f.id AND p.created_at >= CURRENT_DATE - 30) AS revenue_30d
FROM fleets f
WHERE f.is_active = TRUE;

CREATE UNIQUE INDEX idx_mv_fleet_ops_id ON mv_fleet_operations(fleet_id);

-- ---- REFRESH SCHEDULE (via pg_cron) ----
-- These run hourly during business hours
-- SELECT cron.schedule('refresh-driver-perf', '0 * * * *', 'REFRESH MATERIALIZED VIEW CONCURRENTLY mv_driver_performance');
-- SELECT cron.schedule('refresh-vendor-fin', '0 * * * *', 'REFRESH MATERIALIZED VIEW CONCURRENTLY mv_vendor_financials');
-- SELECT cron.schedule('refresh-customer-360', '0 * * * *', 'REFRESH MATERIALIZED VIEW CONCURRENTLY mv_customer_360');
-- SELECT cron.schedule('refresh-fleet-ops', '*/15 * * * *', 'REFRESH MATERIALIZED VIEW CONCURRENTLY mv_fleet_operations');
