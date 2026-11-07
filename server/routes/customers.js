/**
 * Customer Routes
 * CRUD + search for customers and their order history.
 */
import { Router } from 'express';
import { query } from '../db.js';
import { devAuth } from '../middleware/auth.js';

const router = Router();

// All customer routes require authentication
router.use(devAuth);

/**
 * GET /search
 * Fuzzy search customers by name using pg_trgm.
 * Query param: q (search term)
 */
router.get('/search', async (req, res) => {
  try {
    const { q, vendor_location_id, limit = 20 } = req.query;

    if (!q || q.trim().length === 0) {
      return res.status(400).json({ error: 'Search query parameter "q" is required' });
    }

    const params = [q.trim(), Math.min(parseInt(limit) || 20, 100)];
    let locationFilter = '';

    if (vendor_location_id) {
      locationFilter = 'AND c.vendor_location_id = $3';
      params.push(vendor_location_id);
    }

    const result = await query(
      `SELECT c.id, c.name, c.phone_number, c.email, c.business_type,
              c.vendor_location_id, c.is_active,
              vl.name AS vendor_location_name,
              SIMILARITY(c.name, $1) AS match_score
       FROM customers c
       JOIN vendor_locations vl ON c.vendor_location_id = vl.id
       WHERE c.name % $1 ${locationFilter}
       ORDER BY SIMILARITY(c.name, $1) DESC
       LIMIT $2`,
      params
    );

    res.json({ customers: result.rows, query: q.trim() });
  } catch (err) {
    console.error('Search customers error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /
 * List customers, optionally filtered by vendor_location_id.
 */
router.get('/', async (req, res) => {
  try {
    const { vendor_location_id, is_active, page = 1, limit = 50 } = req.query;
    const offset = (Math.max(parseInt(page) || 1, 1) - 1) * (parseInt(limit) || 50);
    const safeLimit = Math.min(parseInt(limit) || 50, 200);

    const params = [];
    const conditions = [];

    if (vendor_location_id) {
      params.push(vendor_location_id);
      conditions.push(`c.vendor_location_id = $${params.length}`);
    }

    if (is_active !== undefined) {
      params.push(is_active === 'true');
      conditions.push(`c.is_active = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';

    // Count total
    const countResult = await query(
      `SELECT COUNT(*)::INT AS total FROM customers c ${whereClause}`,
      params
    );

    // Fetch page
    params.push(safeLimit, offset);
    const result = await query(
      `SELECT c.*,
              vl.name AS vendor_location_name,
              (SELECT COUNT(*)::INT FROM customer_locations cl WHERE cl.customer_id = c.id) AS locations_count,
              (SELECT COUNT(*)::INT FROM orders o WHERE o.customer_id = c.id) AS orders_count,
              (SELECT MAX(o.created_at) FROM orders o WHERE o.customer_id = c.id) AS last_order_at
       FROM customers c
       JOIN vendor_locations vl ON c.vendor_location_id = vl.id
       ${whereClause}
       ORDER BY c.name ASC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({
      customers: result.rows,
      pagination: {
        page: parseInt(page) || 1,
        limit: safeLimit,
        total: countResult.rows[0].total,
        pages: Math.ceil(countResult.rows[0].total / safeLimit),
      },
    });
  } catch (err) {
    console.error('List customers error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /:id
 * Get a single customer with their delivery locations.
 */
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const customerResult = await query(
      `SELECT c.*,
              vl.name AS vendor_location_name,
              v.name AS vendor_name
       FROM customers c
       JOIN vendor_locations vl ON c.vendor_location_id = vl.id
       JOIN vendors v ON vl.vendor_id = v.id
       WHERE c.id = $1`,
      [id]
    );

    if (customerResult.rows.length === 0) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const locationsResult = await query(
      `SELECT cl.*,
              ST_X(geo_location::geometry) AS longitude,
              ST_Y(geo_location::geometry) AS latitude
       FROM customer_locations cl
       WHERE cl.customer_id = $1
       ORDER BY cl.label ASC`,
      [id]
    );

    res.json({
      customer: customerResult.rows[0],
      locations: locationsResult.rows,
    });
  } catch (err) {
    console.error('Get customer error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /:id/orders
 * Get a customer's order history with pagination.
 */
router.get('/:id/orders', async (req, res) => {
  try {
    const { id } = req.params;
    const { status, page = 1, limit = 25 } = req.query;
    const offset = (Math.max(parseInt(page) || 1, 1) - 1) * (parseInt(limit) || 25);
    const safeLimit = Math.min(parseInt(limit) || 25, 100);

    // Verify customer exists
    const customerCheck = await query('SELECT id, name FROM customers WHERE id = $1', [id]);
    if (customerCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const params = [id];
    let statusFilter = '';
    if (status) {
      params.push(status);
      statusFilter = `AND o.status = $${params.length}`;
    }

    params.push(safeLimit, offset);
    const result = await query(
      `SELECT o.id, o.order_number, o.po_number, o.status, o.source_type,
              o.estimated_total, o.final_total, o.delivery_address,
              o.delivery_window_start, o.delivery_window_end,
              o.special_instructions, o.created_at, o.delivered_at,
              (SELECT COUNT(*)::INT FROM order_items oi WHERE oi.order_id = o.id) AS items_count,
              vl.name AS vendor_location_name
       FROM orders o
       JOIN vendor_locations vl ON o.vendor_location_id = vl.id
       WHERE o.customer_id = $1 ${statusFilter}
       ORDER BY o.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({
      customer: customerCheck.rows[0],
      orders: result.rows,
    });
  } catch (err) {
    console.error('Get customer orders error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /
 * Create a new customer.
 */
router.post('/', async (req, res) => {
  try {
    const { vendor_location_id, name, phone_number, email, business_type, account_number, delivery_preferences, notes } = req.body;

    if (!vendor_location_id || !name) {
      return res.status(400).json({ error: 'vendor_location_id and name are required' });
    }

    // Verify vendor location exists
    const locationCheck = await query('SELECT id FROM vendor_locations WHERE id = $1', [vendor_location_id]);
    if (locationCheck.rows.length === 0) {
      return res.status(400).json({ error: 'Invalid vendor_location_id' });
    }

    const result = await query(
      `INSERT INTO customers (vendor_location_id, name, phone_number, email, business_type, account_number, delivery_preferences, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        vendor_location_id,
        name,
        phone_number || null,
        email || null,
        business_type || null,
        account_number || null,
        delivery_preferences ? JSON.stringify(delivery_preferences) : '{}',
        notes || null,
      ]
    );

    res.status(201).json({ customer: result.rows[0] });
  } catch (err) {
    console.error('Create customer error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * PUT /:id
 * Update a customer.
 */
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, phone_number, email, business_type, account_number, delivery_preferences, notes, is_active } = req.body;

    const existing = await query('SELECT id FROM customers WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const result = await query(
      `UPDATE customers
       SET name = COALESCE($2, name),
           phone_number = COALESCE($3, phone_number),
           email = COALESCE($4, email),
           business_type = COALESCE($5, business_type),
           account_number = COALESCE($6, account_number),
           delivery_preferences = COALESCE($7, delivery_preferences),
           notes = COALESCE($8, notes),
           is_active = COALESCE($9, is_active),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        name,
        phone_number,
        email,
        business_type,
        account_number,
        delivery_preferences ? JSON.stringify(delivery_preferences) : null,
        notes,
        is_active,
      ]
    );

    res.json({ customer: result.rows[0] });
  } catch (err) {
    console.error('Update customer error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
