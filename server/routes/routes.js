/**
 * Route Routes (Delivery Routes)
 * CRUD for delivery routes, stops, and route events.
 */
import { Router } from 'express';
import { query, getClient } from '../db.js';
import { devAuth } from '../middleware/auth.js';

const router = Router();

// All route routes require authentication
router.use(devAuth);

/**
 * GET /
 * List routes with filters: date, fleet_id, driver_id, status.
 */
router.get('/', async (req, res) => {
  try {
    const { date, fleet_id, driver_id, status, page = 1, limit = 50 } = req.query;
    const offset = (Math.max(parseInt(page) || 1, 1) - 1) * (parseInt(limit) || 50);
    const safeLimit = Math.min(parseInt(limit) || 50, 200);

    const params = [];
    const conditions = [];

    if (date) {
      params.push(date);
      conditions.push(`r.date = $${params.length}::DATE`);
    }

    if (fleet_id) {
      params.push(fleet_id);
      conditions.push(`r.fleet_id = $${params.length}`);
    }

    if (driver_id) {
      params.push(driver_id);
      conditions.push(`r.driver_id = $${params.length}`);
    }

    if (status) {
      params.push(status);
      conditions.push(`r.status = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';

    // Count total
    const countResult = await query(
      `SELECT COUNT(*)::INT AS total FROM routes r ${whereClause}`,
      params
    );

    // Fetch page
    params.push(safeLimit, offset);
    const result = await query(
      `SELECT r.*,
              u.name AS driver_name,
              u.phone_number AS driver_phone,
              f.name AS fleet_name,
              v.license_plate AS vehicle_plate,
              v.vehicle_type,
              v.make AS vehicle_make,
              v.model AS vehicle_model,
              vl.name AS vendor_location_name,
              (SELECT COUNT(*)::INT FROM route_stops rs WHERE rs.route_id = r.id) AS stops_count,
              (SELECT COUNT(*)::INT FROM route_stops rs WHERE rs.route_id = r.id AND rs.status = 'COMPLETED') AS stops_completed
       FROM routes r
       LEFT JOIN users u ON r.driver_id = u.id
       JOIN fleets f ON r.fleet_id = f.id
       LEFT JOIN vehicles v ON r.vehicle_id = v.id
       LEFT JOIN vendor_locations vl ON r.vendor_location_id = vl.id
       ${whereClause}
       ORDER BY r.date DESC, r.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({
      routes: result.rows,
      pagination: {
        page: parseInt(page) || 1,
        limit: safeLimit,
        total: countResult.rows[0].total,
        pages: Math.ceil(countResult.rows[0].total / safeLimit),
      },
    });
  } catch (err) {
    console.error('List routes error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /:id
 * Get a single route with stops, driver info, and vehicle.
 */
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const routeResult = await query(
      `SELECT r.*,
              u.name AS driver_name,
              u.phone_number AS driver_phone,
              u.email AS driver_email,
              u.avatar_url AS driver_avatar,
              f.name AS fleet_name,
              v.license_plate AS vehicle_plate,
              v.vehicle_type,
              v.make AS vehicle_make,
              v.model AS vehicle_model,
              v.has_refrigeration,
              vl.name AS vendor_location_name,
              vl.address AS vendor_location_address
       FROM routes r
       LEFT JOIN users u ON r.driver_id = u.id
       JOIN fleets f ON r.fleet_id = f.id
       LEFT JOIN vehicles v ON r.vehicle_id = v.id
       LEFT JOIN vendor_locations vl ON r.vendor_location_id = vl.id
       WHERE r.id = $1`,
      [id]
    );

    if (routeResult.rows.length === 0) {
      return res.status(404).json({ error: 'Route not found' });
    }

    // Get stops with customer and order info
    const stopsResult = await query(
      `SELECT rs.*,
              o.order_number,
              o.customer_name,
              o.delivery_address,
              o.estimated_total,
              o.status AS order_status,
              c.name AS customer_name_resolved,
              c.phone_number AS customer_phone,
              cl.label AS location_label,
              cl.address_text AS location_address,
              cl.access_instructions,
              cl.parking_instructions,
              ST_X(cl.geo_location::geometry) AS longitude,
              ST_Y(cl.geo_location::geometry) AS latitude
       FROM route_stops rs
       LEFT JOIN orders o ON rs.order_id = o.id
       LEFT JOIN customers c ON o.customer_id = c.id
       LEFT JOIN customer_locations cl ON rs.customer_location_id = cl.id
       WHERE rs.route_id = $1
       ORDER BY rs.sequence_number ASC`,
      [id]
    );

    // Get recent route events
    const eventsResult = await query(
      `SELECT re.*,
              u.name AS driver_name
       FROM route_events re
       LEFT JOIN users u ON re.driver_id = u.id
       WHERE re.route_id = $1
       ORDER BY re.created_at DESC
       LIMIT 50`,
      [id]
    );

    res.json({
      route: routeResult.rows[0],
      stops: stopsResult.rows,
      events: eventsResult.rows,
    });
  } catch (err) {
    console.error('Get route error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /
 * Create a new route with stops (transactional).
 */
router.post('/', async (req, res) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');

    const {
      driver_id,
      fleet_id,
      vehicle_id,
      vendor_location_id,
      date,
      stops,
    } = req.body;

    if (!fleet_id || !date) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'fleet_id and date are required' });
    }

    // Create the route
    const routeResult = await client.query(
      `INSERT INTO routes (driver_id, fleet_id, vehicle_id, vendor_location_id, date, total_stops, status)
       VALUES ($1, $2, $3, $4, $5::DATE, $6, 'PLANNED')
       RETURNING *`,
      [
        driver_id || null,
        fleet_id,
        vehicle_id || null,
        vendor_location_id || null,
        date,
        (stops && Array.isArray(stops)) ? stops.length : 0,
      ]
    );

    const route = routeResult.rows[0];
    const createdStops = [];

    // Insert stops if provided
    if (stops && Array.isArray(stops) && stops.length > 0) {
      for (let i = 0; i < stops.length; i++) {
        const stop = stops[i];
        const stopResult = await client.query(
          `INSERT INTO route_stops (
            route_id, order_id, customer_location_id, sequence_number,
            stop_type, eta, planned_service_minutes, status
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING')
          RETURNING *`,
          [
            route.id,
            stop.order_id || null,
            stop.customer_location_id || null,
            stop.sequence_number || i + 1,
            stop.stop_type || 'DELIVERY',
            stop.eta || null,
            stop.planned_service_minutes || 15,
          ]
        );
        createdStops.push(stopResult.rows[0]);
      }
    }

    // If driver is assigned, update vehicle status
    if (vehicle_id) {
      await client.query(
        "UPDATE vehicles SET status = 'IN_USE', updated_at = NOW() WHERE id = $1",
        [vehicle_id]
      );
    }

    await client.query('COMMIT');

    res.status(201).json({
      route,
      stops: createdStops,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Create route error:', err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

/**
 * PATCH /:id/status
 * Update a route's status.
 */
router.patch('/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!status) {
      return res.status(400).json({ error: 'status is required' });
    }

    const validStatuses = ['PLANNED', 'OPTIMIZED', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
    }

    const updateFields = ['status = $2', 'updated_at = NOW()'];
    const params = [id, status];

    if (status === 'IN_PROGRESS') {
      updateFields.push('started_at = COALESCE(started_at, NOW())');
    }

    if (status === 'COMPLETED') {
      updateFields.push('completed_at = NOW()');
    }

    const result = await query(
      `UPDATE routes SET ${updateFields.join(', ')} WHERE id = $1 RETURNING *`,
      params
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Route not found' });
    }

    // Release vehicle when route completes or is cancelled
    if ((status === 'COMPLETED' || status === 'CANCELLED') && result.rows[0].vehicle_id) {
      await query(
        "UPDATE vehicles SET status = 'AVAILABLE', updated_at = NOW() WHERE id = $1",
        [result.rows[0].vehicle_id]
      );
    }

    res.json({ route: result.rows[0] });
  } catch (err) {
    console.error('Update route status error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * PATCH /:id/stops/:stopId
 * Update a route stop (arrival, departure, temperature, signature, etc.).
 */
router.patch('/:id/stops/:stopId', async (req, res) => {
  try {
    const { id, stopId } = req.params;
    const {
      status,
      arrival_time,
      departure_time,
      pickup_start_time,
      pickup_end_time,
      delivery_start_time,
      delivery_end_time,
      cargo_temperature_celsius,
      proof_of_delivery_signature,
      proof_of_delivery_photo_url,
      delivery_notes,
      failure_reason,
    } = req.body;

    // Verify the stop belongs to this route
    const stopCheck = await query(
      'SELECT id FROM route_stops WHERE id = $1 AND route_id = $2',
      [stopId, id]
    );
    if (stopCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Route stop not found' });
    }

    const updates = [];
    const params = [stopId];
    let paramIndex = 2;

    const addUpdate = (field, value) => {
      if (value !== undefined) {
        updates.push(`${field} = $${paramIndex}`);
        params.push(value);
        paramIndex++;
      }
    };

    addUpdate('status', status);
    addUpdate('arrival_time', arrival_time);
    addUpdate('departure_time', departure_time);
    addUpdate('pickup_start_time', pickup_start_time);
    addUpdate('pickup_end_time', pickup_end_time);
    addUpdate('delivery_start_time', delivery_start_time);
    addUpdate('delivery_end_time', delivery_end_time);
    addUpdate('cargo_temperature_celsius', cargo_temperature_celsius);
    addUpdate('proof_of_delivery_signature', proof_of_delivery_signature);
    addUpdate('proof_of_delivery_photo_url', proof_of_delivery_photo_url);
    addUpdate('delivery_notes', delivery_notes);
    addUpdate('failure_reason', failure_reason);

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No fields to update' });
    }

    updates.push('updated_at = NOW()');

    const result = await query(
      `UPDATE route_stops SET ${updates.join(', ')} WHERE id = $1 RETURNING *`,
      params
    );

    res.json({ stop: result.rows[0] });
  } catch (err) {
    console.error('Update route stop error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /:id/events
 * Log a route event (arrival, departure, alert, etc.).
 */
router.post('/:id/events', async (req, res) => {
  try {
    const { id } = req.params;
    const { route_stop_id, event_type, event_data, latitude, longitude } = req.body;

    // Verify route exists
    const routeCheck = await query('SELECT id FROM routes WHERE id = $1', [id]);
    if (routeCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Route not found' });
    }

    if (!event_type) {
      return res.status(400).json({ error: 'event_type is required' });
    }

    const validEventTypes = [
      'ROUTE_STARTED', 'ROUTE_COMPLETED', 'ROUTE_CANCELLED',
      'STOP_ARRIVED', 'STOP_DEPARTED', 'STOP_SKIPPED',
      'PICKUP_STARTED', 'PICKUP_COMPLETED',
      'DELIVERY_STARTED', 'DELIVERY_COMPLETED', 'DELIVERY_FAILED',
      'GEOFENCE_ENTER', 'GEOFENCE_EXIT',
      'TEMPERATURE_ALERT', 'SPEED_ALERT', 'IDLE_ALERT',
      'DRIVER_NOTE', 'PHOTO_CAPTURED',
    ];

    if (!validEventTypes.includes(event_type)) {
      return res.status(400).json({ error: `Invalid event_type. Must be one of: ${validEventTypes.join(', ')}` });
    }

    let geoPoint = null;
    if (latitude !== undefined && longitude !== undefined) {
      geoPoint = `SRID=4326;POINT(${parseFloat(longitude)} ${parseFloat(latitude)})`;
    }

    const result = await query(
      `INSERT INTO route_events (route_id, route_stop_id, driver_id, event_type, event_data, geo_location)
       VALUES ($1, $2, $3, $4, $5, $6::geometry)
       RETURNING *`,
      [
        id,
        route_stop_id || null,
        req.user.id,
        event_type,
        event_data ? JSON.stringify(event_data) : '{}',
        geoPoint,
      ]
    );

    res.status(201).json({ event: result.rows[0] });
  } catch (err) {
    console.error('Log route event error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
