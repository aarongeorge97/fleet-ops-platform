/**
 * Vendor Routes
 * CRUD operations for vendors and their locations.
 */
import { Router } from 'express';
import { query } from '../db.js';
import { devAuth, requireRole } from '../middleware/auth.js';

const router = Router();

// All vendor routes require authentication
router.use(devAuth);

/**
 * GET /
 * List all vendors with their location counts.
 */
router.get('/', async (req, res) => {
  try {
    const result = await query(
      `SELECT v.*,
              COUNT(vl.id)::INT AS locations_count,
              COUNT(vl.id) FILTER (WHERE vl.is_active = TRUE)::INT AS active_locations_count
       FROM vendors v
       LEFT JOIN vendor_locations vl ON v.id = vl.vendor_id
       GROUP BY v.id
       ORDER BY v.name ASC`
    );

    res.json({ vendors: result.rows });
  } catch (err) {
    console.error('List vendors error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /:id
 * Get a single vendor with its locations.
 */
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const vendorResult = await query('SELECT * FROM vendors WHERE id = $1', [id]);
    if (vendorResult.rows.length === 0) {
      return res.status(404).json({ error: 'Vendor not found' });
    }

    const locationsResult = await query(
      `SELECT id, name, address, city, state, zip, is_active,
              geofence_radius_meters, operating_hours, authorized_email_sources,
              ST_X(geo_location::geometry) AS longitude,
              ST_Y(geo_location::geometry) AS latitude,
              created_at, updated_at
       FROM vendor_locations
       WHERE vendor_id = $1
       ORDER BY name ASC`,
      [id]
    );

    res.json({
      vendor: vendorResult.rows[0],
      locations: locationsResult.rows,
    });
  } catch (err) {
    console.error('Get vendor error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /:id/locations
 * List all locations for a specific vendor.
 */
router.get('/:id/locations', async (req, res) => {
  try {
    const { id } = req.params;

    // Verify vendor exists
    const vendorCheck = await query('SELECT id FROM vendors WHERE id = $1', [id]);
    if (vendorCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Vendor not found' });
    }

    const result = await query(
      `SELECT vl.*,
              ST_X(geo_location::geometry) AS longitude,
              ST_Y(geo_location::geometry) AS latitude,
              (SELECT COUNT(*)::INT FROM customers c WHERE c.vendor_location_id = vl.id AND c.is_active = TRUE) AS customer_count,
              (SELECT COUNT(*)::INT FROM orders o WHERE o.vendor_location_id = vl.id AND o.created_at > NOW() - INTERVAL '7 days') AS orders_last_7d
       FROM vendor_locations vl
       WHERE vl.vendor_id = $1
       ORDER BY vl.name ASC`,
      [id]
    );

    res.json({ locations: result.rows });
  } catch (err) {
    console.error('List vendor locations error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /
 * Create a new vendor. Restricted to SUPER_ADMIN.
 */
router.post('/', requireRole('SUPER_ADMIN'), async (req, res) => {
  try {
    const { name, config, logo_url, primary_contact_email, primary_contact_phone } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'Vendor name is required' });
    }

    const result = await query(
      `INSERT INTO vendors (name, config, logo_url, primary_contact_email, primary_contact_phone)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [name, config ? JSON.stringify(config) : '{}', logo_url || null, primary_contact_email || null, primary_contact_phone || null]
    );

    res.status(201).json({ vendor: result.rows[0] });
  } catch (err) {
    console.error('Create vendor error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * PUT /:id
 * Update a vendor.
 */
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, config, logo_url, primary_contact_email, primary_contact_phone, is_active } = req.body;

    const existing = await query('SELECT id FROM vendors WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Vendor not found' });
    }

    const result = await query(
      `UPDATE vendors
       SET name = COALESCE($2, name),
           config = COALESCE($3, config),
           logo_url = COALESCE($4, logo_url),
           primary_contact_email = COALESCE($5, primary_contact_email),
           primary_contact_phone = COALESCE($6, primary_contact_phone),
           is_active = COALESCE($7, is_active),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, name, config ? JSON.stringify(config) : null, logo_url, primary_contact_email, primary_contact_phone, is_active]
    );

    res.json({ vendor: result.rows[0] });
  } catch (err) {
    console.error('Update vendor error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
