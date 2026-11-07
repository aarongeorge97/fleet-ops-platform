/**
 * Integration API Routes
 *
 * Exposes endpoints for triggering fleet telematics sync, route optimization,
 * Airtable product/customer sync, and Google Sheets order import. All
 * endpoints require authentication (devAuth in development mode).
 *
 * @module routes/integrations
 */
import { Router } from 'express';
import { devAuth } from '../middleware/auth.js';
import { getVerizonClient } from '../integrations/verizon-connect.js';
import { getRoutificClient, convertSolutionToStops } from '../integrations/routific.js';
import { getAirtableClient } from '../integrations/airtable.js';
import { getGoogleSheetsClient } from '../integrations/google-sheets.js';
import { query } from '../db.js';

const router = Router();

// All integration routes require authentication
router.use(devAuth);

// =============================================================================
// Verizon Connect — Fleet Telematics
// =============================================================================

/**
 * POST /api/integrations/verizon/sync-telemetry
 *
 * Trigger a telemetry sync for one or all vehicles. Pulls the latest GPS
 * position, speed, and engine status from Verizon Connect.
 *
 * Body:
 *   - vehicleId (string, optional) — Specific vehicle UUID. If omitted,
 *     syncs all active vehicles.
 */
router.post('/verizon/sync-telemetry', async (req, res) => {
  try {
    const client = getVerizonClient();
    const { vehicleId } = req.body;

    if (vehicleId) {
      // Sync a single vehicle
      const telemetry = await client.syncTelemetry(vehicleId);
      return res.json({
        success: true,
        synced: 1,
        telemetry,
        mock: client.useMock,
      });
    }

    // Sync all active vehicles
    const vehiclesResult = await query(
      "SELECT id FROM vehicles WHERE status = 'ACTIVE'"
    );

    const results = [];
    const errors = [];

    for (const row of vehiclesResult.rows) {
      try {
        const telemetry = await client.syncTelemetry(row.id);
        results.push(telemetry);
      } catch (err) {
        errors.push({ vehicleId: row.id, error: err.message });
        console.error(`[Integrations] Telemetry sync failed for ${row.id}:`, err.message);
      }
    }

    res.json({
      success: true,
      synced: results.length,
      failed: errors.length,
      errors: errors.length > 0 ? errors : undefined,
      mock: client.useMock,
    });
  } catch (err) {
    console.error('[Integrations] POST /verizon/sync-telemetry error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// =============================================================================
// Routific — Route Optimization
// =============================================================================

/**
 * POST /api/integrations/routific/optimize
 *
 * Trigger route optimization for a given date. Pulls pending orders and
 * available vehicles, submits them to Routific, and stores the resulting
 * optimized stops.
 *
 * Body:
 *   - date (string, required) — Date to optimize routes for (YYYY-MM-DD)
 *   - vendorLocationId (string, optional) — Filter orders by vendor location
 *   - depot (object, optional) — { lat, lng, address } for the depot
 *   - maxTravelTimeMinutes (number, optional)
 *   - traffic (string, optional) — 'fast' | 'normal' | 'slow'
 */
router.post('/routific/optimize', async (req, res) => {
  try {
    const client = getRoutificClient();
    const { date, vendorLocationId, depot, maxTravelTimeMinutes, traffic } = req.body;

    if (!date) {
      return res.status(400).json({ error: 'date is required (YYYY-MM-DD)' });
    }

    // Fetch pending orders for the date
    let ordersQuery = `
      SELECT o.*, c.business_name as customer_name,
             c.address as delivery_address,
             c.latitude as delivery_lat, c.longitude as delivery_lng,
             c.delivery_window_start, c.delivery_window_end
      FROM orders o
      LEFT JOIN customers c ON o.customer_id = c.id
      WHERE o.status IN ('PENDING', 'CONFIRMED')
        AND DATE(o.requested_delivery_date) = $1
    `;
    const params = [date];

    if (vendorLocationId) {
      ordersQuery += ` AND o.vendor_location_id = $${params.length + 1}`;
      params.push(vendorLocationId);
    }

    const ordersResult = await query(ordersQuery, params);
    const orders = ordersResult.rows;

    if (orders.length === 0) {
      return res.json({
        success: true,
        message: `No pending orders found for ${date}`,
        optimized: 0,
      });
    }

    // Fetch available vehicles
    const vehiclesResult = await query(
      "SELECT * FROM vehicles WHERE status = 'ACTIVE'"
    );
    const vehicles = vehiclesResult.rows;

    if (vehicles.length === 0) {
      return res.status(400).json({
        error: 'No active vehicles available for route optimization',
      });
    }

    // Submit optimization
    const result = await client.optimizeRoute(orders, vehicles, {
      depot,
      maxTravelTimeMinutes,
      traffic,
    });

    // If optimization completed immediately (mock or sync response), convert stops
    let stops = [];
    if (result.solution || result.status === 'finished') {
      stops = convertSolutionToStops(result);
    }

    res.json({
      success: true,
      jobId: result.job_id,
      status: result.status,
      ordersOptimized: orders.length,
      vehiclesUsed: vehicles.length,
      stopsGenerated: stops.length,
      stops: stops.length > 0 ? stops : undefined,
      mock: client.useMock,
    });
  } catch (err) {
    console.error('[Integrations] POST /routific/optimize error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// =============================================================================
// Airtable — Product & Customer Sync
// =============================================================================

/**
 * POST /api/integrations/airtable/sync-products
 *
 * Sync products from an Airtable table into the local products table.
 *
 * Body:
 *   - vendorId (string, required) — Vendor UUID to associate products with
 *   - tableName (string, optional) — Airtable table name (default: 'Products')
 */
router.post('/airtable/sync-products', async (req, res) => {
  try {
    const client = getAirtableClient();
    const { vendorId, tableName } = req.body;

    if (!vendorId) {
      return res.status(400).json({ error: 'vendorId is required' });
    }

    const result = await client.syncProducts(vendorId, tableName);

    res.json({
      success: true,
      synced: result.synced,
      errors: result.errors.length > 0 ? result.errors : undefined,
      mock: client.useMock,
    });
  } catch (err) {
    console.error('[Integrations] POST /airtable/sync-products error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/integrations/airtable/sync-customers
 *
 * Sync customers from an Airtable table into the local customers table.
 *
 * Body:
 *   - vendorLocationId (string, required) — Vendor location UUID
 *   - tableName (string, optional) — Airtable table name (default: 'Customers')
 */
router.post('/airtable/sync-customers', async (req, res) => {
  try {
    const client = getAirtableClient();
    const { vendorLocationId, tableName } = req.body;

    if (!vendorLocationId) {
      return res.status(400).json({ error: 'vendorLocationId is required' });
    }

    const result = await client.syncCustomers(vendorLocationId, tableName);

    res.json({
      success: true,
      synced: result.synced,
      errors: result.errors.length > 0 ? result.errors : undefined,
      mock: client.useMock,
    });
  } catch (err) {
    console.error('[Integrations] POST /airtable/sync-customers error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// =============================================================================
// Google Sheets — Order Import
// =============================================================================

/**
 * POST /api/integrations/sheets/import-orders
 *
 * Import orders from a Google Sheet into the orders table.
 *
 * Body:
 *   - spreadsheetId (string, required) — Google Sheets spreadsheet ID
 *   - range (string, optional) — Sheet range (default: 'Orders!A1:K')
 *   - vendorLocationId (string, optional) — Vendor location to assign orders to
 */
router.post('/sheets/import-orders', async (req, res) => {
  try {
    const client = getGoogleSheetsClient();
    const { spreadsheetId, range, vendorLocationId } = req.body;

    if (!spreadsheetId) {
      return res.status(400).json({ error: 'spreadsheetId is required' });
    }

    const orders = await client.getOrdersFromSheet(spreadsheetId, range);

    if (orders.length === 0) {
      return res.json({
        success: true,
        message: 'No orders found in sheet',
        imported: 0,
      });
    }

    // Insert orders into the database
    let imported = 0;
    const errors = [];

    for (const order of orders) {
      try {
        await query(
          `INSERT INTO orders
             (order_number, customer_name, delivery_address,
              city, state, zip, item_count, total_amount,
              priority, requested_delivery_date, notes,
              vendor_location_id, status, source)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'PENDING', 'google_sheets')
           ON CONFLICT (order_number) DO NOTHING`,
          [
            order.order_number,
            order.customer_name || order.customer,
            order.delivery_address || order.address,
            order.city,
            order.state,
            order.zip,
            parseInt(order.item_count || order.items || 0, 10),
            parseFloat(order.total_amount || order.total || 0),
            order.priority || 'Normal',
            order.requested_delivery_date || order.requested_date || null,
            order.notes || null,
            vendorLocationId || null,
          ]
        );
        imported++;
      } catch (err) {
        errors.push({
          orderNumber: order.order_number,
          error: err.message,
        });
        console.error(`[Integrations] Order import error:`, err.message);
      }
    }

    res.json({
      success: true,
      total: orders.length,
      imported,
      skipped: orders.length - imported - errors.length,
      errors: errors.length > 0 ? errors : undefined,
      mock: client.useMock,
    });
  } catch (err) {
    console.error('[Integrations] POST /sheets/import-orders error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// =============================================================================
// Integration Status
// =============================================================================

/**
 * GET /api/integrations/status
 *
 * Check the connection status of all configured integrations.
 * Returns which integrations are live vs. using mock data.
 */
router.get('/status', async (req, res) => {
  try {
    const verizon = getVerizonClient();
    const routific = getRoutificClient();
    const airtable = getAirtableClient();
    const sheets = getGoogleSheetsClient();

    const integrations = {
      verizon_connect: {
        configured: !verizon.useMock,
        status: verizon.useMock ? 'mock' : 'live',
        description: 'Fleet telematics — GPS tracking, driver safety, trip history',
      },
      routific: {
        configured: !routific.useMock,
        status: routific.useMock ? 'mock' : 'live',
        description: 'Route optimization — VRP solver for delivery routes',
      },
      airtable: {
        configured: !airtable.useMock,
        status: airtable.useMock ? 'mock' : 'live',
        description: 'Product catalog & customer sync',
      },
      google_sheets: {
        configured: !sheets.useMock,
        status: sheets.useMock ? 'mock' : 'live',
        description: 'Order import & daily reporting',
      },
    };

    const configuredCount = Object.values(integrations).filter((i) => i.configured).length;
    const totalCount = Object.keys(integrations).length;

    res.json({
      summary: `${configuredCount}/${totalCount} integrations configured for live use`,
      allMock: configuredCount === 0,
      integrations,
    });
  } catch (err) {
    console.error('[Integrations] GET /status error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
