/**
 * Driver Routes
 * Driver profiles, performance stats, route history, earnings, and safety scores.
 */
import { Router } from 'express';
import { query } from '../db.js';
import { devAuth } from '../middleware/auth.js';

const router = Router();

// All driver routes require authentication
router.use(devAuth);

/**
 * GET /
 * List all drivers, optionally filtered by fleet_id.
 */
router.get('/', async (req, res) => {
  try {
    const { fleet_id, is_active, page = 1, limit = 50 } = req.query;
    const offset = (Math.max(parseInt(page) || 1, 1) - 1) * (parseInt(limit) || 50);
    const safeLimit = Math.min(parseInt(limit) || 50, 200);

    const params = [];
    const conditions = ["u.role = 'DRIVER'"];

    if (fleet_id) {
      params.push(fleet_id);
      conditions.push(`u.fleet_id = $${params.length}`);
    }

    if (is_active !== undefined) {
      params.push(is_active === 'true');
      conditions.push(`u.is_active = $${params.length}`);
    }

    const whereClause = 'WHERE ' + conditions.join(' AND ');

    // Count total
    const countResult = await query(
      `SELECT COUNT(*)::INT AS total FROM users u ${whereClause}`,
      params
    );

    // Fetch page
    params.push(safeLimit, offset);
    const result = await query(
      `SELECT u.id, u.name, u.email, u.phone_number, u.avatar_url,
              u.fleet_id, u.vendor_id, u.vendor_location_id,
              u.driver_license_number, u.driver_license_expiry,
              u.assigned_vehicle_id, u.is_active, u.last_login_at,
              u.created_at,
              f.name AS fleet_name,
              v.license_plate AS vehicle_plate,
              v.vehicle_type,
              v.make AS vehicle_make,
              v.model AS vehicle_model,
              (SELECT COUNT(*)::INT FROM routes r WHERE r.driver_id = u.id AND r.date = CURRENT_DATE) AS routes_today,
              (SELECT COUNT(*)::INT FROM routes r WHERE r.driver_id = u.id AND r.status = 'IN_PROGRESS') AS active_routes
       FROM users u
       LEFT JOIN fleets f ON u.fleet_id = f.id
       LEFT JOIN vehicles v ON u.assigned_vehicle_id = v.id
       ${whereClause}
       ORDER BY u.name ASC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({
      drivers: result.rows,
      pagination: {
        page: parseInt(page) || 1,
        limit: safeLimit,
        total: countResult.rows[0].total,
        pages: Math.ceil(countResult.rows[0].total / safeLimit),
      },
    });
  } catch (err) {
    console.error('List drivers error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /:id
 * Get a driver's profile with current assignment info.
 */
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const driverResult = await query(
      `SELECT u.id, u.name, u.email, u.phone_number, u.avatar_url,
              u.role, u.fleet_id, u.vendor_id, u.vendor_location_id,
              u.driver_license_number, u.driver_license_expiry,
              u.assigned_vehicle_id, u.verizon_driver_id, u.routific_driver_id,
              u.is_active, u.last_login_at, u.created_at, u.updated_at,
              f.name AS fleet_name,
              v.license_plate AS vehicle_plate,
              v.vehicle_type,
              v.make AS vehicle_make,
              v.model AS vehicle_model,
              v.vin AS vehicle_vin,
              v.has_refrigeration AS vehicle_has_refrigeration
       FROM users u
       LEFT JOIN fleets f ON u.fleet_id = f.id
       LEFT JOIN vehicles v ON u.assigned_vehicle_id = v.id
       WHERE u.id = $1 AND u.role = 'DRIVER'`,
      [id]
    );

    if (driverResult.rows.length === 0) {
      return res.status(404).json({ error: 'Driver not found' });
    }

    // Get current active route if any
    const activeRoute = await query(
      `SELECT r.id, r.date, r.status, r.started_at,
              vl.name AS vendor_location_name,
              (SELECT COUNT(*)::INT FROM route_stops rs WHERE rs.route_id = r.id) AS total_stops,
              (SELECT COUNT(*)::INT FROM route_stops rs WHERE rs.route_id = r.id AND rs.status = 'COMPLETED') AS completed_stops
       FROM routes r
       LEFT JOIN vendor_locations vl ON r.vendor_location_id = vl.id
       WHERE r.driver_id = $1 AND r.status = 'IN_PROGRESS'
       LIMIT 1`,
      [id]
    );

    res.json({
      driver: driverResult.rows[0],
      current_route: activeRoute.rows[0] || null,
    });
  } catch (err) {
    console.error('Get driver error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /:id/performance
 * Get driver performance stats from the materialized view.
 */
router.get('/:id/performance', async (req, res) => {
  try {
    const { id } = req.params;

    // Try materialized view first
    const mvResult = await query(
      'SELECT * FROM mv_driver_performance WHERE driver_id = $1',
      [id]
    );

    if (mvResult.rows.length > 0) {
      return res.json({ performance: mvResult.rows[0] });
    }

    // Fallback: calculate on the fly
    const result = await query(
      `SELECT
        u.id AS driver_id,
        u.name AS driver_name,
        u.fleet_id,
        f.name AS fleet_name,
        COUNT(DISTINCT r.id)::INT AS total_routes_completed,
        COUNT(DISTINCT rs.order_id)::INT AS total_orders_delivered,
        COUNT(DISTINCT r.date)::INT AS total_active_days,
        AVG(rs.load_duration_seconds / 60.0)::NUMERIC(10,2) AS avg_pickup_mins,
        AVG(rs.delivery_duration_seconds / 60.0)::NUMERIC(10,2) AS avg_delivery_mins,
        AVG(rs.service_duration_seconds / 60.0)::NUMERIC(10,2) AS avg_service_mins,
        (COUNT(CASE WHEN rs.arrival_time <= rs.eta THEN 1 END)::FLOAT /
          NULLIF(COUNT(rs.arrival_time), 0) * 100)::NUMERIC(5,2) AS on_time_percentage,
        MAX(r.date) AS last_active_date
       FROM users u
       JOIN routes r ON u.id = r.driver_id AND r.status = 'COMPLETED'
       JOIN route_stops rs ON r.id = rs.route_id AND rs.delivery_end_time IS NOT NULL
       LEFT JOIN fleets f ON u.fleet_id = f.id
       WHERE u.id = $1 AND u.role = 'DRIVER'
       GROUP BY u.id, u.name, u.fleet_id, f.name`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.json({
        performance: {
          driver_id: id,
          total_routes_completed: 0,
          total_orders_delivered: 0,
          total_active_days: 0,
          message: 'No completed deliveries found for this driver',
        },
      });
    }

    res.json({ performance: result.rows[0] });
  } catch (err) {
    console.error('Get driver performance error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /:id/routes
 * Get a driver's route history with pagination.
 */
router.get('/:id/routes', async (req, res) => {
  try {
    const { id } = req.params;
    const { status, date_from, date_to, page = 1, limit = 25 } = req.query;
    const offset = (Math.max(parseInt(page) || 1, 1) - 1) * (parseInt(limit) || 25);
    const safeLimit = Math.min(parseInt(limit) || 25, 100);

    const params = [id];
    const conditions = ['r.driver_id = $1'];

    if (status) {
      params.push(status);
      conditions.push(`r.status = $${params.length}`);
    }

    if (date_from) {
      params.push(date_from);
      conditions.push(`r.date >= $${params.length}::DATE`);
    }

    if (date_to) {
      params.push(date_to);
      conditions.push(`r.date <= $${params.length}::DATE`);
    }

    const whereClause = 'WHERE ' + conditions.join(' AND ');

    params.push(safeLimit, offset);
    const result = await query(
      `SELECT r.id, r.date, r.status, r.total_stops,
              r.total_distance_meters, r.actual_distance_meters,
              r.estimated_duration_seconds, r.actual_duration_seconds,
              r.started_at, r.completed_at, r.created_at,
              f.name AS fleet_name,
              v.license_plate AS vehicle_plate,
              vl.name AS vendor_location_name,
              (SELECT COUNT(*)::INT FROM route_stops rs WHERE rs.route_id = r.id AND rs.status = 'COMPLETED') AS stops_completed
       FROM routes r
       JOIN fleets f ON r.fleet_id = f.id
       LEFT JOIN vehicles v ON r.vehicle_id = v.id
       LEFT JOIN vendor_locations vl ON r.vendor_location_id = vl.id
       ${whereClause}
       ORDER BY r.date DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({ routes: result.rows });
  } catch (err) {
    console.error('Get driver routes error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /:id/earnings
 * Get a driver's earnings from the payouts table.
 */
router.get('/:id/earnings', async (req, res) => {
  try {
    const { id } = req.params;
    const { period_start, period_end, status } = req.query;

    const params = [id];
    const conditions = ['p.payee_user_id = $1'];

    if (period_start) {
      params.push(period_start);
      conditions.push(`p.period_start >= $${params.length}::DATE`);
    }

    if (period_end) {
      params.push(period_end);
      conditions.push(`p.period_end <= $${params.length}::DATE`);
    }

    if (status) {
      params.push(status);
      conditions.push(`p.status = $${params.length}`);
    }

    const whereClause = 'WHERE ' + conditions.join(' AND ');

    // Summary
    const summaryResult = await query(
      `SELECT
        SUM(p.amount)::NUMERIC(10,2) AS total_earnings,
        SUM(CASE WHEN p.status = 'CLEARED' THEN p.amount ELSE 0 END)::NUMERIC(10,2) AS cleared_earnings,
        SUM(CASE WHEN p.status = 'PENDING' THEN p.amount ELSE 0 END)::NUMERIC(10,2) AS pending_earnings,
        COUNT(*)::INT AS total_payouts,
        SUM(CASE WHEN p.type = 'DRIVER_COMMISSION' THEN p.amount ELSE 0 END)::NUMERIC(10,2) AS commission_total,
        SUM(CASE WHEN p.type = 'BONUS' THEN p.amount ELSE 0 END)::NUMERIC(10,2) AS bonus_total,
        SUM(CASE WHEN p.type = 'DEDUCTION' THEN p.amount ELSE 0 END)::NUMERIC(10,2) AS deductions_total
       FROM payouts p
       ${whereClause}`,
      params
    );

    // Detailed payouts
    const detailParams = [...params];
    detailParams.push(50);
    const detailResult = await query(
      `SELECT p.id, p.amount, p.type, p.status, p.payment_method,
              p.period_start, p.period_end, p.calculation_basis,
              p.cleared_at, p.created_at,
              o.order_number,
              r.date AS route_date
       FROM payouts p
       LEFT JOIN orders o ON p.order_id = o.id
       LEFT JOIN routes r ON p.route_id = r.id
       ${whereClause}
       ORDER BY p.created_at DESC
       LIMIT $${detailParams.length}`,
      detailParams
    );

    res.json({
      summary: summaryResult.rows[0],
      payouts: detailResult.rows,
    });
  } catch (err) {
    console.error('Get driver earnings error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /:id/safety
 * Get driver safety scores from Verizon Connect data.
 */
router.get('/:id/safety', async (req, res) => {
  try {
    const { id } = req.params;
    const { days = 30 } = req.query;
    const safeDays = Math.min(Math.max(parseInt(days) || 30, 1), 365);

    // Verify driver exists
    const driverCheck = await query(
      "SELECT id, name, verizon_driver_id FROM users WHERE id = $1 AND role = 'DRIVER'",
      [id]
    );
    if (driverCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Driver not found' });
    }

    // Get safety scores over the requested period
    const scoresResult = await query(
      `SELECT dss.*
       FROM driver_safety_scores dss
       WHERE dss.driver_id = $1
         AND dss.period_date >= CURRENT_DATE - $2::INT
       ORDER BY dss.period_date DESC`,
      [id, safeDays]
    );

    // Aggregate summary
    const summaryResult = await query(
      `SELECT
        AVG(dss.safety_score)::NUMERIC(5,2) AS avg_safety_score,
        MIN(dss.safety_score)::NUMERIC(5,2) AS min_safety_score,
        MAX(dss.safety_score)::NUMERIC(5,2) AS max_safety_score,
        SUM(dss.harsh_braking_count)::INT AS total_harsh_braking,
        SUM(dss.harsh_acceleration_count)::INT AS total_harsh_acceleration,
        SUM(dss.speeding_events_count)::INT AS total_speeding_events,
        SUM(dss.idle_time_minutes)::INT AS total_idle_minutes,
        SUM(dss.total_drive_time_minutes)::INT AS total_drive_minutes,
        SUM(dss.total_distance_km)::NUMERIC(10,2) AS total_distance_km,
        COUNT(*)::INT AS data_points
       FROM driver_safety_scores dss
       WHERE dss.driver_id = $1
         AND dss.period_date >= CURRENT_DATE - $2::INT`,
      [id, safeDays]
    );

    res.json({
      driver: {
        id: driverCheck.rows[0].id,
        name: driverCheck.rows[0].name,
        verizon_driver_id: driverCheck.rows[0].verizon_driver_id,
      },
      period_days: safeDays,
      summary: summaryResult.rows[0],
      daily_scores: scoresResult.rows,
    });
  } catch (err) {
    console.error('Get driver safety error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
