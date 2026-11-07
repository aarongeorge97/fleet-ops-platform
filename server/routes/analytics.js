/**
 * Analytics Routes
 * Dashboard data from materialized views and real-time aggregations.
 */
import { Router } from 'express';
import { query } from '../db.js';
import { devAuth } from '../middleware/auth.js';

const router = Router();

// All analytics routes require authentication
router.use(devAuth);

/**
 * GET /fleet-overview
 * Fleet operations dashboard data from mv_fleet_operations.
 */
router.get('/fleet-overview', async (req, res) => {
  try {
    const { fleet_id } = req.query;

    let sql = 'SELECT * FROM mv_fleet_operations';
    const params = [];

    if (fleet_id) {
      sql += ' WHERE fleet_id = $1';
      params.push(fleet_id);
    }

    sql += ' ORDER BY fleet_name ASC';

    const result = await query(sql, params);

    res.json({ fleets: result.rows });
  } catch (err) {
    console.error('Fleet overview error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /driver-performance
 * All drivers performance data from mv_driver_performance.
 */
router.get('/driver-performance', async (req, res) => {
  try {
    const { fleet_id, sort_by = 'total_orders_delivered', order = 'DESC', limit = 50 } = req.query;
    const safeLimit = Math.min(parseInt(limit) || 50, 200);

    // Whitelist sortable columns to prevent SQL injection
    const allowedSortColumns = [
      'driver_name', 'total_routes_completed', 'total_orders_delivered',
      'total_active_days', 'avg_pickup_mins', 'avg_delivery_mins',
      'avg_service_mins', 'on_time_percentage', 'total_earnings',
      'last_active_date', 'avg_safety_score_30d',
    ];

    const sortColumn = allowedSortColumns.includes(sort_by) ? sort_by : 'total_orders_delivered';
    const sortOrder = order.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    const params = [];
    let whereClause = '';

    if (fleet_id) {
      params.push(fleet_id);
      whereClause = 'WHERE fleet_id = $1';
    }

    params.push(safeLimit);
    const result = await query(
      `SELECT * FROM mv_driver_performance
       ${whereClause}
       ORDER BY ${sortColumn} ${sortOrder} NULLS LAST
       LIMIT $${params.length}`,
      params
    );

    res.json({ drivers: result.rows });
  } catch (err) {
    console.error('Driver performance error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /vendor-financials
 * Vendor financial metrics from mv_vendor_financials.
 */
router.get('/vendor-financials', async (req, res) => {
  try {
    const { vendor_id, vendor_location_id, date_from, date_to } = req.query;

    const params = [];
    const conditions = [];

    if (vendor_id) {
      params.push(vendor_id);
      conditions.push(`vendor_id = $${params.length}`);
    }

    if (vendor_location_id) {
      params.push(vendor_location_id);
      conditions.push(`vendor_location_id = $${params.length}`);
    }

    if (date_from) {
      params.push(date_from);
      conditions.push(`metric_date >= $${params.length}::DATE`);
    }

    if (date_to) {
      params.push(date_to);
      conditions.push(`metric_date <= $${params.length}::DATE`);
    }

    const whereClause = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';

    const result = await query(
      `SELECT * FROM mv_vendor_financials
       ${whereClause}
       ORDER BY metric_date DESC, location_name ASC`,
      params
    );

    // Calculate aggregated summary
    const summaryResult = await query(
      `SELECT
        SUM(total_orders)::INT AS total_orders,
        SUM(unique_customers)::INT AS total_unique_customers,
        SUM(revenue_potential)::NUMERIC(12,2) AS total_revenue_potential,
        SUM(revenue_realized)::NUMERIC(12,2) AS total_revenue_realized,
        SUM(revenue_lost_to_oos)::NUMERIC(12,2) AS total_revenue_lost_to_oos,
        SUM(total_items_ordered)::INT AS total_items_ordered,
        SUM(total_items_oos)::INT AS total_items_oos,
        SUM(total_items_substituted)::INT AS total_items_substituted,
        (1.0 - SUM(total_items_oos)::FLOAT / NULLIF(SUM(total_items_ordered), 0))::NUMERIC(5,4) * 100
          AS overall_fulfillment_rate_pct
       FROM mv_vendor_financials
       ${whereClause}`,
      params
    );

    res.json({
      metrics: result.rows,
      summary: summaryResult.rows[0],
    });
  } catch (err) {
    console.error('Vendor financials error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /customer-health
 * Customer 360 and churn risk data from mv_customer_360.
 */
router.get('/customer-health', async (req, res) => {
  try {
    const { vendor_location_id, churn_risk_level, sort_by = 'days_inactive', order = 'DESC', limit = 100 } = req.query;
    const safeLimit = Math.min(parseInt(limit) || 100, 500);

    const allowedSortColumns = [
      'customer_name', 'total_orders', 'lifetime_value', 'avg_order_value',
      'last_order_date', 'days_inactive', 'oos_incidents', 'on_time_delivery_pct',
    ];

    const sortColumn = allowedSortColumns.includes(sort_by) ? sort_by : 'days_inactive';
    const sortOrder = order.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    const params = [];
    const conditions = [];

    if (vendor_location_id) {
      params.push(vendor_location_id);
      conditions.push(`vendor_location_id = $${params.length}`);
    }

    if (churn_risk_level) {
      params.push(churn_risk_level);
      conditions.push(`churn_risk_level = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';

    params.push(safeLimit);
    const result = await query(
      `SELECT * FROM mv_customer_360
       ${whereClause}
       ORDER BY ${sortColumn} ${sortOrder} NULLS LAST
       LIMIT $${params.length}`,
      params
    );

    // Churn risk distribution
    const distributionResult = await query(
      `SELECT churn_risk_level, COUNT(*)::INT AS count
       FROM mv_customer_360
       ${whereClause.replace(/\$(\d+)/g, (_, n) => `$${n}`)}
       GROUP BY churn_risk_level
       ORDER BY CASE churn_risk_level
         WHEN 'HIGH_RISK' THEN 1
         WHEN 'AT_RISK' THEN 2
         WHEN 'WATCH' THEN 3
         WHEN 'ACTIVE' THEN 4
         WHEN 'NO_ORDERS' THEN 5
       END`,
      params.slice(0, -1) // Exclude the limit param
    );

    res.json({
      customers: result.rows,
      churn_distribution: distributionResult.rows,
    });
  } catch (err) {
    console.error('Customer health error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /oos-report
 * Out of stock analysis — top OOS items and trends.
 */
router.get('/oos-report', async (req, res) => {
  try {
    const { vendor_location_id, date_from, date_to, limit = 50 } = req.query;
    const safeLimit = Math.min(parseInt(limit) || 50, 200);

    const params = [];
    const conditions = ["fr.status = 'OOS'"];

    if (vendor_location_id) {
      params.push(vendor_location_id);
      conditions.push(`o.vendor_location_id = $${params.length}`);
    }

    if (date_from) {
      params.push(date_from);
      conditions.push(`o.created_at >= $${params.length}::TIMESTAMPTZ`);
    }

    if (date_to) {
      params.push(date_to);
      conditions.push(`o.created_at <= $${params.length}::TIMESTAMPTZ`);
    }

    const whereClause = 'WHERE ' + conditions.join(' AND ');

    // Top OOS items by frequency
    params.push(safeLimit);
    const topOosItems = await query(
      `SELECT
        COALESCE(oi.detected_sku, 'UNKNOWN') AS sku,
        COALESCE(p.name, oi.raw_product_name) AS product_name,
        COUNT(*)::INT AS oos_count,
        SUM(oi.line_total_estimated)::NUMERIC(10,2) AS estimated_revenue_lost,
        COUNT(DISTINCT o.customer_id)::INT AS affected_customers,
        COUNT(DISTINCT o.vendor_location_id)::INT AS affected_locations,
        MAX(o.created_at) AS last_oos_date
       FROM fulfillment_records fr
       JOIN order_items oi ON fr.order_item_id = oi.id
       JOIN orders o ON oi.order_id = o.id
       LEFT JOIN products p ON oi.detected_product_id = p.id
       ${whereClause}
       GROUP BY COALESCE(oi.detected_sku, 'UNKNOWN'), COALESCE(p.name, oi.raw_product_name)
       ORDER BY oos_count DESC
       LIMIT $${params.length}`,
      params
    );

    // OOS trend by day (last 30 days default)
    const trendParams = [];
    const trendConditions = ["fr.status = 'OOS'"];

    if (vendor_location_id) {
      trendParams.push(vendor_location_id);
      trendConditions.push(`o.vendor_location_id = $${trendParams.length}`);
    }

    if (date_from) {
      trendParams.push(date_from);
      trendConditions.push(`o.created_at >= $${trendParams.length}::TIMESTAMPTZ`);
    } else {
      trendConditions.push("o.created_at >= NOW() - INTERVAL '30 days'");
    }

    if (date_to) {
      trendParams.push(date_to);
      trendConditions.push(`o.created_at <= $${trendParams.length}::TIMESTAMPTZ`);
    }

    const trendWhere = 'WHERE ' + trendConditions.join(' AND ');

    const oosTrend = await query(
      `SELECT
        DATE_TRUNC('day', o.created_at)::DATE AS date,
        COUNT(*)::INT AS oos_count,
        SUM(oi.line_total_estimated)::NUMERIC(10,2) AS revenue_lost
       FROM fulfillment_records fr
       JOIN order_items oi ON fr.order_item_id = oi.id
       JOIN orders o ON oi.order_id = o.id
       ${trendWhere}
       GROUP BY DATE_TRUNC('day', o.created_at)
       ORDER BY date DESC`,
      trendParams
    );

    // Summary stats
    const summaryParams = [];
    const summaryConditions = [];

    if (vendor_location_id) {
      summaryParams.push(vendor_location_id);
      summaryConditions.push(`o.vendor_location_id = $${summaryParams.length}`);
    }

    if (date_from) {
      summaryParams.push(date_from);
      summaryConditions.push(`o.created_at >= $${summaryParams.length}::TIMESTAMPTZ`);
    }

    if (date_to) {
      summaryParams.push(date_to);
      summaryConditions.push(`o.created_at <= $${summaryParams.length}::TIMESTAMPTZ`);
    }

    const summaryWhere = summaryConditions.length > 0 ? 'AND ' + summaryConditions.join(' AND ') : '';

    const summary = await query(
      `SELECT
        COUNT(*) FILTER (WHERE fr.status = 'OOS')::INT AS total_oos_incidents,
        COUNT(*) FILTER (WHERE fr.status = 'SUBSTITUTED')::INT AS total_substitutions,
        COUNT(*)::INT AS total_fulfillment_records,
        (COUNT(*) FILTER (WHERE fr.status = 'OOS')::FLOAT /
          NULLIF(COUNT(*), 0) * 100)::NUMERIC(5,2) AS oos_rate_pct,
        SUM(CASE WHEN fr.status = 'OOS' THEN oi.line_total_estimated ELSE 0 END)::NUMERIC(10,2) AS total_revenue_lost
       FROM fulfillment_records fr
       JOIN order_items oi ON fr.order_item_id = oi.id
       JOIN orders o ON oi.order_id = o.id
       WHERE 1=1 ${summaryWhere}`,
      summaryParams
    );

    res.json({
      top_oos_items: topOosItems.rows,
      daily_trend: oosTrend.rows,
      summary: summary.rows[0],
    });
  } catch (err) {
    console.error('OOS report error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /daily-summary
 * Today's operational summary — a single snapshot of current operations.
 */
router.get('/daily-summary', async (req, res) => {
  try {
    const { date } = req.query;
    const targetDate = date || 'CURRENT_DATE';
    const dateParam = date ? [date] : [];
    const datePlaceholder = date ? '$1::DATE' : 'CURRENT_DATE';

    // Orders summary
    const ordersQuery = query(
      `SELECT
        COUNT(*)::INT AS total_orders,
        COUNT(*) FILTER (WHERE status = 'PENDING_REVIEW')::INT AS pending_review,
        COUNT(*) FILTER (WHERE status = 'CONFIRMED')::INT AS confirmed,
        COUNT(*) FILTER (WHERE status = 'ASSIGNED')::INT AS assigned,
        COUNT(*) FILTER (WHERE status = 'IN_TRANSIT')::INT AS in_transit,
        COUNT(*) FILTER (WHERE status = 'DELIVERED')::INT AS delivered,
        COUNT(*) FILTER (WHERE status = 'COMPLETED')::INT AS completed,
        COUNT(*) FILTER (WHERE status = 'CANCELLED')::INT AS cancelled,
        COUNT(*) FILTER (WHERE requires_human_review = TRUE AND reviewed_at IS NULL)::INT AS needs_review,
        SUM(estimated_total)::NUMERIC(12,2) AS total_estimated_value,
        SUM(final_total)::NUMERIC(12,2) AS total_realized_value
       FROM orders
       WHERE created_at::DATE = ${datePlaceholder}`,
      dateParam
    );

    // Routes summary
    const routesQuery = query(
      `SELECT
        COUNT(*)::INT AS total_routes,
        COUNT(*) FILTER (WHERE status = 'PLANNED')::INT AS planned,
        COUNT(*) FILTER (WHERE status = 'IN_PROGRESS')::INT AS in_progress,
        COUNT(*) FILTER (WHERE status = 'COMPLETED')::INT AS completed,
        COUNT(*) FILTER (WHERE status = 'CANCELLED')::INT AS cancelled,
        COUNT(DISTINCT driver_id)::INT AS active_drivers,
        COUNT(DISTINCT vehicle_id)::INT AS vehicles_in_use,
        SUM(total_stops)::INT AS total_stops,
        SUM(actual_distance_meters)::INT AS total_distance_meters
       FROM routes
       WHERE date = ${datePlaceholder}`,
      dateParam
    );

    // Fulfillment summary (for today's orders)
    const fulfillmentQuery = query(
      `SELECT
        COUNT(*) FILTER (WHERE fr.status = 'FULFILLED')::INT AS fulfilled,
        COUNT(*) FILTER (WHERE fr.status = 'OOS')::INT AS out_of_stock,
        COUNT(*) FILTER (WHERE fr.status = 'SUBSTITUTED')::INT AS substituted,
        COUNT(*) FILTER (WHERE fr.status = 'PARTIAL')::INT AS partial,
        COUNT(*) FILTER (WHERE fr.status = 'REJECTED')::INT AS rejected,
        COUNT(*) FILTER (WHERE fr.status = 'DAMAGED')::INT AS damaged
       FROM fulfillment_records fr
       JOIN order_items oi ON fr.order_item_id = oi.id
       JOIN orders o ON oi.order_id = o.id
       WHERE o.created_at::DATE = ${datePlaceholder}`,
      dateParam
    );

    // Active alerts (temperature, speeding, etc.)
    const alertsQuery = query(
      `SELECT event_type, COUNT(*)::INT AS count
       FROM route_events
       WHERE event_type IN ('TEMPERATURE_ALERT', 'SPEED_ALERT', 'IDLE_ALERT')
         AND created_at::DATE = ${datePlaceholder}
       GROUP BY event_type`,
      dateParam
    );

    const [orders, routes, fulfillment, alerts] = await Promise.all([
      ordersQuery,
      routesQuery,
      fulfillmentQuery,
      alertsQuery,
    ]);

    res.json({
      date: date || new Date().toISOString().split('T')[0],
      orders: orders.rows[0],
      routes: routes.rows[0],
      fulfillment: fulfillment.rows[0],
      alerts: alerts.rows.reduce((acc, row) => {
        acc[row.event_type.toLowerCase()] = row.count;
        return acc;
      }, {}),
    });
  } catch (err) {
    console.error('Daily summary error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
