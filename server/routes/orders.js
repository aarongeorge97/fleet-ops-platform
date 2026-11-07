/**
 * Order Routes
 * CRUD for orders, line items, and fulfillment recording.
 */
import { Router } from 'express';
import { query, getClient } from '../db.js';
import { devAuth } from '../middleware/auth.js';

const router = Router();

// All order routes require authentication
router.use(devAuth);

/**
 * GET /
 * List orders with filters: status, vendor_location_id, customer_id, date range.
 */
router.get('/', async (req, res) => {
  try {
    const {
      status,
      vendor_location_id,
      customer_id,
      date_from,
      date_to,
      page = 1,
      limit = 50,
    } = req.query;

    const offset = (Math.max(parseInt(page) || 1, 1) - 1) * (parseInt(limit) || 50);
    const safeLimit = Math.min(parseInt(limit) || 50, 200);

    const params = [];
    const conditions = [];

    if (status) {
      params.push(status);
      conditions.push(`o.status = $${params.length}`);
    }

    if (vendor_location_id) {
      params.push(vendor_location_id);
      conditions.push(`o.vendor_location_id = $${params.length}`);
    }

    if (customer_id) {
      params.push(customer_id);
      conditions.push(`o.customer_id = $${params.length}`);
    }

    if (date_from) {
      params.push(date_from);
      conditions.push(`o.created_at >= $${params.length}::TIMESTAMPTZ`);
    }

    if (date_to) {
      params.push(date_to);
      conditions.push(`o.created_at <= $${params.length}::TIMESTAMPTZ`);
    }

    const whereClause = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';

    // Count total
    const countResult = await query(
      `SELECT COUNT(*)::INT AS total FROM orders o ${whereClause}`,
      params
    );

    // Fetch page
    params.push(safeLimit, offset);
    const result = await query(
      `SELECT o.id, o.order_number, o.po_number, o.status, o.source_type,
              o.customer_name, o.delivery_address, o.estimated_total, o.final_total,
              o.delivery_window_start, o.delivery_window_end,
              o.ai_parse_confidence, o.requires_human_review,
              o.created_at, o.delivered_at,
              c.name AS customer_name_resolved,
              vl.name AS vendor_location_name,
              (SELECT COUNT(*)::INT FROM order_items oi WHERE oi.order_id = o.id) AS items_count
       FROM orders o
       LEFT JOIN customers c ON o.customer_id = c.id
       JOIN vendor_locations vl ON o.vendor_location_id = vl.id
       ${whereClause}
       ORDER BY o.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({
      orders: result.rows,
      pagination: {
        page: parseInt(page) || 1,
        limit: safeLimit,
        total: countResult.rows[0].total,
        pages: Math.ceil(countResult.rows[0].total / safeLimit),
      },
    });
  } catch (err) {
    console.error('List orders error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /:id
 * Get a single order with its items and fulfillment records.
 */
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const orderResult = await query(
      `SELECT o.*,
              c.name AS customer_name_resolved,
              c.phone_number AS customer_phone,
              c.email AS customer_email,
              vl.name AS vendor_location_name,
              v.name AS vendor_name,
              u.name AS reviewed_by_name
       FROM orders o
       LEFT JOIN customers c ON o.customer_id = c.id
       JOIN vendor_locations vl ON o.vendor_location_id = vl.id
       JOIN vendors v ON vl.vendor_id = v.id
       LEFT JOIN users u ON o.reviewed_by = u.id
       WHERE o.id = $1`,
      [id]
    );

    if (orderResult.rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }

    // Get order items with fulfillment records
    const itemsResult = await query(
      `SELECT oi.*,
              p.name AS product_name,
              p.sku AS product_sku,
              fr.id AS fulfillment_id,
              fr.status AS fulfillment_status,
              fr.final_quantity,
              fr.final_product_name,
              fr.final_unit_price,
              fr.final_line_total,
              fr.receipt_image_url,
              fr.driver_notes AS fulfillment_notes,
              fr.fulfilled_at,
              fu.name AS fulfilled_by_name
       FROM order_items oi
       LEFT JOIN products p ON oi.detected_product_id = p.id
       LEFT JOIN fulfillment_records fr ON oi.id = fr.order_item_id
       LEFT JOIN users fu ON fr.fulfilled_by = fu.id
       WHERE oi.order_id = $1
       ORDER BY oi.created_at ASC`,
      [id]
    );

    res.json({
      order: orderResult.rows[0],
      items: itemsResult.rows,
    });
  } catch (err) {
    console.error('Get order error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /
 * Create a new order with line items (transactional).
 */
router.post('/', async (req, res) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');

    const {
      vendor_location_id,
      customer_id,
      customer_location_id,
      po_number,
      source_type,
      customer_name,
      delivery_address,
      delivery_window_start,
      delivery_window_end,
      special_instructions,
      items,
    } = req.body;

    if (!vendor_location_id) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'vendor_location_id is required' });
    }

    // Create the order
    const orderResult = await client.query(
      `INSERT INTO orders (
        vendor_location_id, customer_id, customer_location_id, po_number,
        source_type, customer_name, delivery_address,
        delivery_window_start, delivery_window_end, special_instructions,
        status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'PENDING_REVIEW')
      RETURNING *`,
      [
        vendor_location_id,
        customer_id || null,
        customer_location_id || null,
        po_number || null,
        source_type || 'MANUAL',
        customer_name || null,
        delivery_address || null,
        delivery_window_start || null,
        delivery_window_end || null,
        special_instructions || null,
      ]
    );

    const order = orderResult.rows[0];
    const createdItems = [];

    // Insert line items if provided
    if (items && Array.isArray(items) && items.length > 0) {
      for (const item of items) {
        const itemResult = await client.query(
          `INSERT INTO order_items (
            order_id, raw_product_name, detected_sku, detected_product_id,
            quantity_requested, unit_of_measure, unit_price_estimated
          ) VALUES ($1, $2, $3, $4, $5, $6, $7)
          RETURNING *`,
          [
            order.id,
            item.raw_product_name || item.name,
            item.detected_sku || item.sku || null,
            item.detected_product_id || item.product_id || null,
            item.quantity_requested || item.quantity || 1,
            item.unit_of_measure || item.unit || 'EA',
            item.unit_price_estimated || item.unit_price || null,
          ]
        );
        createdItems.push(itemResult.rows[0]);
      }

      // Update estimated total
      await client.query(
        `UPDATE orders
         SET estimated_total = (SELECT SUM(line_total_estimated) FROM order_items WHERE order_id = $1)
         WHERE id = $1`,
        [order.id]
      );
    }

    await client.query('COMMIT');

    // Re-fetch the order with updated estimated_total
    const finalOrder = await query('SELECT * FROM orders WHERE id = $1', [order.id]);

    res.status(201).json({
      order: finalOrder.rows[0],
      items: createdItems,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Create order error:', err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

/**
 * PATCH /:id/status
 * Update an order's status.
 */
router.patch('/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!status) {
      return res.status(400).json({ error: 'status is required' });
    }

    const validStatuses = [
      'DRAFT', 'PENDING_REVIEW', 'CONFIRMED', 'OPTIMIZED', 'ASSIGNED',
      'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED', 'CANCELLED', 'DISPUTED',
    ];

    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
    }

    const updateFields = ['status = $2', 'updated_at = NOW()'];
    const params = [id, status];

    if (status === 'DELIVERED') {
      updateFields.push('delivered_at = NOW()');
    }

    if (status === 'COMPLETED') {
      updateFields.push('completed_at = NOW()');
      // Calculate final total from fulfillment records
      updateFields.push(
        `final_total = (
          SELECT COALESCE(SUM(fr.final_line_total), 0)
          FROM order_items oi
          JOIN fulfillment_records fr ON oi.id = fr.order_item_id
          WHERE oi.order_id = $1
        )`
      );
    }

    const result = await query(
      `UPDATE orders SET ${updateFields.join(', ')} WHERE id = $1 RETURNING *`,
      params
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }

    res.json({ order: result.rows[0] });
  } catch (err) {
    console.error('Update order status error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /:id/items
 * Add a line item to an existing order.
 */
router.post('/:id/items', async (req, res) => {
  try {
    const { id } = req.params;
    const { raw_product_name, detected_sku, detected_product_id, quantity_requested, unit_of_measure, unit_price_estimated } = req.body;

    // Verify order exists and is editable
    const orderCheck = await query('SELECT id, status FROM orders WHERE id = $1', [id]);
    if (orderCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const editableStatuses = ['DRAFT', 'PENDING_REVIEW', 'CONFIRMED'];
    if (!editableStatuses.includes(orderCheck.rows[0].status)) {
      return res.status(400).json({ error: `Cannot add items to an order with status: ${orderCheck.rows[0].status}` });
    }

    if (!raw_product_name) {
      return res.status(400).json({ error: 'raw_product_name is required' });
    }

    const result = await query(
      `INSERT INTO order_items (order_id, raw_product_name, detected_sku, detected_product_id, quantity_requested, unit_of_measure, unit_price_estimated)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        id,
        raw_product_name,
        detected_sku || null,
        detected_product_id || null,
        quantity_requested || 1,
        unit_of_measure || 'EA',
        unit_price_estimated || null,
      ]
    );

    // Update order estimated total
    await query(
      `UPDATE orders
       SET estimated_total = (SELECT SUM(line_total_estimated) FROM order_items WHERE order_id = $1),
           updated_at = NOW()
       WHERE id = $1`,
      [id]
    );

    res.status(201).json({ item: result.rows[0] });
  } catch (err) {
    console.error('Add order item error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /:id/fulfill
 * Record fulfillment for order items. Accepts an array of fulfillment entries.
 */
router.post('/:id/fulfill', async (req, res) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');

    const { id } = req.params;
    const { fulfillments } = req.body;

    // Verify order exists
    const orderCheck = await client.query('SELECT id, status FROM orders WHERE id = $1', [id]);
    if (orderCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Order not found' });
    }

    if (!fulfillments || !Array.isArray(fulfillments) || fulfillments.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'fulfillments array is required with at least one entry' });
    }

    const records = [];

    for (const f of fulfillments) {
      if (!f.order_item_id || !f.status) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Each fulfillment entry requires order_item_id and status' });
      }

      // Verify the order item belongs to this order
      const itemCheck = await client.query(
        'SELECT id FROM order_items WHERE id = $1 AND order_id = $2',
        [f.order_item_id, id]
      );
      if (itemCheck.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: `Order item ${f.order_item_id} does not belong to this order` });
      }

      const result = await client.query(
        `INSERT INTO fulfillment_records (
          order_item_id, status, final_quantity, final_product_name,
          final_product_id, final_unit_price,
          receipt_image_url, product_image_url, driver_notes, fulfilled_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        RETURNING *`,
        [
          f.order_item_id,
          f.status,
          f.final_quantity || null,
          f.final_product_name || null,
          f.final_product_id || null,
          f.final_unit_price || null,
          f.receipt_image_url || null,
          f.product_image_url || null,
          f.driver_notes || null,
          req.user.id,
        ]
      );

      records.push(result.rows[0]);
    }

    // Update order final_total from fulfillment
    await client.query(
      `UPDATE orders
       SET final_total = (
         SELECT COALESCE(SUM(fr.final_line_total), 0)
         FROM order_items oi
         JOIN fulfillment_records fr ON oi.id = fr.order_item_id
         WHERE oi.order_id = $1
       ),
       updated_at = NOW()
       WHERE id = $1`,
      [id]
    );

    await client.query('COMMIT');

    res.status(201).json({ fulfillment_records: records });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Record fulfillment error:', err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

export default router;
