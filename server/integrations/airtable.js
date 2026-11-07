/**
 * Airtable Integration — Product Catalog & Customer Sync
 *
 * Bi-directional sync between the Airtable product catalog / customer
 * reference sheets and the FleetOps PostgreSQL database. Also pushes
 * order and fulfillment records back to Airtable for field-team visibility.
 *
 * @module integrations/airtable
 */
import Airtable from 'airtable';
import { query, getClient } from '../db.js';

/**
 * Airtable sync client for product catalog and customer data.
 */
export class AirtableSync {
  /**
   * @param {string} apiKey - Airtable personal access token (env: AIRTABLE_API_KEY)
   * @param {string} baseId - Airtable base ID (env: AIRTABLE_BASE_ID)
   */
  constructor(apiKey, baseId) {
    this.apiKey = apiKey || process.env.AIRTABLE_API_KEY;
    this.baseId = baseId || process.env.AIRTABLE_BASE_ID;
    this.useMock = !this.apiKey || !this.baseId;

    if (this.useMock) {
      console.warn(
        '[Airtable] Credentials not configured — using mock data. ' +
        'Set AIRTABLE_API_KEY and AIRTABLE_BASE_ID to enable live sync.'
      );
      this.base = null;
    } else {
      Airtable.configure({ apiKey: this.apiKey });
      this.base = Airtable.base(this.baseId);
    }
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Pull products from an Airtable table and upsert them into the products table.
   *
   * Expected Airtable columns: SKU, Name, Category, Unit, Price, Case Size,
   * Description, Image URL, Is Active.
   *
   * @param {string} vendorId - FleetOps vendor UUID to associate products with
   * @param {string} [tableName='Products'] - Airtable table name
   * @returns {Promise<{ synced: number, errors: string[] }>}
   */
  async syncProducts(vendorId, tableName = 'Products') {
    const records = await this.getProductCatalog(tableName);

    const client = await getClient();
    let synced = 0;
    const errors = [];

    try {
      await client.query('BEGIN');

      for (const record of records) {
        const fields = record.fields || record;
        try {
          await client.query(
            `INSERT INTO products
               (sku, name, category, unit, price_cents, case_size,
                description, image_url, vendor_id, is_active, airtable_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
             ON CONFLICT (sku, vendor_id)
             DO UPDATE SET
               name        = EXCLUDED.name,
               category    = EXCLUDED.category,
               unit        = EXCLUDED.unit,
               price_cents = EXCLUDED.price_cents,
               case_size   = EXCLUDED.case_size,
               description = EXCLUDED.description,
               image_url   = EXCLUDED.image_url,
               is_active   = EXCLUDED.is_active,
               airtable_id = EXCLUDED.airtable_id,
               updated_at  = NOW()`,
            [
              fields.SKU || fields.sku,
              fields.Name || fields.name,
              fields.Category || fields.category || 'General',
              fields.Unit || fields.unit || 'each',
              Math.round(parseFloat(fields.Price || fields.price || 0) * 100),
              parseInt(fields['Case Size'] || fields.case_size || 1, 10),
              fields.Description || fields.description || null,
              fields['Image URL'] || fields.image_url || null,
              vendorId,
              fields['Is Active'] !== false && fields.is_active !== false,
              record.id || null,
            ]
          );
          synced++;
        } catch (err) {
          errors.push(`SKU ${fields.SKU || fields.sku}: ${err.message}`);
          console.error(`[Airtable] Product sync error:`, err.message);
        }
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    console.log(
      `[Airtable] Product sync complete: ${synced}/${records.length} synced` +
      (errors.length ? `, ${errors.length} errors` : '')
    );

    return { synced, errors };
  }

  /**
   * Pull customers from an Airtable table and upsert them into the customers table.
   *
   * Expected Airtable columns: Business Name, Contact Name, Email, Phone,
   * Address, City, State, Zip, Latitude, Longitude, Delivery Window Start,
   * Delivery Window End, Notes.
   *
   * @param {string} vendorLocationId - FleetOps vendor location UUID
   * @param {string} [tableName='Customers'] - Airtable table name
   * @returns {Promise<{ synced: number, errors: string[] }>}
   */
  async syncCustomers(vendorLocationId, tableName = 'Customers') {
    const records = await this.getProductCatalog(tableName); // reuse generic fetcher

    const client = await getClient();
    let synced = 0;
    const errors = [];

    try {
      await client.query('BEGIN');

      for (const record of records) {
        const f = record.fields || record;
        try {
          await client.query(
            `INSERT INTO customers
               (business_name, contact_name, email, phone,
                address, city, state, zip, latitude, longitude,
                delivery_window_start, delivery_window_end,
                notes, vendor_location_id, airtable_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
             ON CONFLICT (email, vendor_location_id)
             DO UPDATE SET
               business_name          = EXCLUDED.business_name,
               contact_name           = EXCLUDED.contact_name,
               phone                  = EXCLUDED.phone,
               address                = EXCLUDED.address,
               city                   = EXCLUDED.city,
               state                  = EXCLUDED.state,
               zip                    = EXCLUDED.zip,
               latitude               = EXCLUDED.latitude,
               longitude              = EXCLUDED.longitude,
               delivery_window_start  = EXCLUDED.delivery_window_start,
               delivery_window_end    = EXCLUDED.delivery_window_end,
               notes                  = EXCLUDED.notes,
               airtable_id            = EXCLUDED.airtable_id,
               updated_at             = NOW()`,
            [
              f['Business Name'] || f.business_name,
              f['Contact Name'] || f.contact_name || null,
              f.Email || f.email,
              f.Phone || f.phone || null,
              f.Address || f.address || null,
              f.City || f.city || null,
              f.State || f.state || null,
              f.Zip || f.zip || null,
              parseFloat(f.Latitude || f.latitude || 0) || null,
              parseFloat(f.Longitude || f.longitude || 0) || null,
              f['Delivery Window Start'] || f.delivery_window_start || '08:00',
              f['Delivery Window End'] || f.delivery_window_end || '17:00',
              f.Notes || f.notes || null,
              vendorLocationId,
              record.id || null,
            ]
          );
          synced++;
        } catch (err) {
          errors.push(`Customer ${f['Business Name'] || f.business_name}: ${err.message}`);
          console.error('[Airtable] Customer sync error:', err.message);
        }
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    console.log(
      `[Airtable] Customer sync complete: ${synced}/${records.length} synced` +
      (errors.length ? `, ${errors.length} errors` : '')
    );

    return { synced, errors };
  }

  /**
   * Push a new order record to Airtable for field-team visibility.
   *
   * @param {object} order - FleetOps order object
   * @param {string} [tableName='Orders'] - Destination Airtable table
   * @returns {Promise<object>} Created Airtable record
   */
  async pushOrderToAirtable(order, tableName = 'Orders') {
    if (this.useMock) {
      console.log(`[Airtable] (MOCK) Would push order ${order.order_number} to Airtable`);
      return {
        id: `rec_mock_${Date.now()}`,
        fields: {
          'Order Number': order.order_number,
          'Customer': order.customer_name,
          'Status': order.status,
          'Total': order.total_amount,
          'Created': new Date().toISOString(),
        },
        _mock: true,
      };
    }

    try {
      const record = await this.base(tableName).create({
        'Order Number': order.order_number,
        'Customer': order.customer_name,
        'Status': order.status || 'PENDING',
        'Delivery Address': order.delivery_address,
        'Total': parseFloat(order.total_amount || 0),
        'Items Count': order.items?.length || order.item_count || 0,
        'Priority': order.priority || 'Normal',
        'Requested Date': order.requested_delivery_date || null,
        'Notes': order.notes || '',
        'Created': new Date().toISOString(),
      });

      console.log(`[Airtable] Pushed order ${order.order_number} => ${record.id}`);
      return record;
    } catch (err) {
      console.error(`[Airtable] pushOrderToAirtable failed:`, err.message);
      throw err;
    }
  }

  /**
   * Push a fulfillment record to Airtable.
   *
   * @param {object} fulfillment - Fulfillment data object
   * @param {string} [tableName='Fulfillments'] - Destination Airtable table
   * @returns {Promise<object>} Created Airtable record
   */
  async pushFulfillmentToAirtable(fulfillment, tableName = 'Fulfillments') {
    if (this.useMock) {
      console.log(
        `[Airtable] (MOCK) Would push fulfillment for order ${fulfillment.order_number} to Airtable`
      );
      return {
        id: `rec_mock_${Date.now()}`,
        fields: {
          'Order Number': fulfillment.order_number,
          'Driver': fulfillment.driver_name,
          'Status': fulfillment.status,
          'Delivered At': fulfillment.delivered_at,
        },
        _mock: true,
      };
    }

    try {
      const record = await this.base(tableName).create({
        'Order Number': fulfillment.order_number,
        'Route ID': fulfillment.route_id || null,
        'Driver': fulfillment.driver_name || null,
        'Vehicle': fulfillment.vehicle_plate || null,
        'Status': fulfillment.status || 'DELIVERED',
        'Delivered At': fulfillment.delivered_at || new Date().toISOString(),
        'Signature Captured': fulfillment.signature_url ? true : false,
        'Photo URL': fulfillment.photo_url || null,
        'Notes': fulfillment.notes || '',
      });

      console.log(
        `[Airtable] Pushed fulfillment for ${fulfillment.order_number} => ${record.id}`
      );
      return record;
    } catch (err) {
      console.error('[Airtable] pushFulfillmentToAirtable failed:', err.message);
      throw err;
    }
  }

  /**
   * Fetch all records from an Airtable table. Handles pagination automatically.
   *
   * @param {string} tableName - Airtable table name
   * @returns {Promise<object[]>} Array of Airtable record objects
   */
  async getProductCatalog(tableName) {
    if (this.useMock) return _mockCatalogRecords(tableName);

    try {
      const records = [];
      await this.base(tableName)
        .select({ pageSize: 100 })
        .eachPage((pageRecords, fetchNextPage) => {
          records.push(...pageRecords);
          fetchNextPage();
        });

      console.log(`[Airtable] Fetched ${records.length} records from '${tableName}'`);
      return records;
    } catch (err) {
      console.error(`[Airtable] getProductCatalog('${tableName}') failed:`, err.message);
      throw err;
    }
  }
}

// =============================================================================
// Mock Data Generators
// =============================================================================

/**
 * Generate mock catalog records for development.
 * @param {string} tableName
 * @returns {object[]}
 * @private
 */
function _mockCatalogRecords(tableName) {
  if (tableName === 'Customers' || tableName === 'customers') {
    return [
      {
        id: 'rec_mock_cust_001',
        fields: {
          'Business Name': 'The Golden Fork',
          'Contact Name': 'Maria Santos',
          'Email': 'maria@goldenfork.com',
          'Phone': '212-555-0101',
          'Address': '123 Broadway',
          'City': 'New York',
          'State': 'NY',
          'Zip': '10006',
          'Latitude': 40.7089,
          'Longitude': -74.0131,
          'Delivery Window Start': '07:00',
          'Delivery Window End': '11:00',
          'Notes': 'Side entrance for deliveries',
        },
      },
      {
        id: 'rec_mock_cust_002',
        fields: {
          'Business Name': 'Brooklyn Bites Diner',
          'Contact Name': 'James Chen',
          'Email': 'james@brooklynbites.com',
          'Phone': '718-555-0202',
          'Address': '456 Flatbush Ave',
          'City': 'Brooklyn',
          'State': 'NY',
          'Zip': '11225',
          'Latitude': 40.6591,
          'Longitude': -73.9626,
          'Delivery Window Start': '06:00',
          'Delivery Window End': '10:00',
          'Notes': 'Loading dock in rear',
        },
      },
      {
        id: 'rec_mock_cust_003',
        fields: {
          'Business Name': 'Harlem Soul Kitchen',
          'Contact Name': 'Deshawn Williams',
          'Email': 'deshawn@harlemsoul.com',
          'Phone': '212-555-0303',
          'Address': '789 Malcolm X Blvd',
          'City': 'New York',
          'State': 'NY',
          'Zip': '10027',
          'Latitude': 40.8089,
          'Longitude': -73.9482,
          'Delivery Window Start': '08:00',
          'Delivery Window End': '14:00',
          'Notes': '',
        },
      },
    ];
  }

  // Default: Products table
  return [
    {
      id: 'rec_mock_prod_001',
      fields: {
        'SKU': 'SN-CHKN-BRST-10',
        'Name': 'Chicken Breast (10 lb case)',
        'Category': 'Poultry',
        'Unit': 'case',
        'Price': 42.99,
        'Case Size': 10,
        'Description': 'Boneless skinless chicken breast, individually frozen',
        'Image URL': null,
        'Is Active': true,
      },
    },
    {
      id: 'rec_mock_prod_002',
      fields: {
        'SKU': 'SN-BEEF-GRND-5',
        'Name': 'Ground Beef 80/20 (5 lb roll)',
        'Category': 'Beef',
        'Unit': 'case',
        'Price': 34.5,
        'Case Size': 5,
        'Description': 'Fresh ground beef 80% lean 20% fat',
        'Image URL': null,
        'Is Active': true,
      },
    },
    {
      id: 'rec_mock_prod_003',
      fields: {
        'SKU': 'SN-OIL-FRY-35',
        'Name': 'Frying Oil (35 lb jug)',
        'Category': 'Oils & Fats',
        'Unit': 'jug',
        'Price': 28.75,
        'Case Size': 1,
        'Description': 'High-heat canola frying oil',
        'Image URL': null,
        'Is Active': true,
      },
    },
    {
      id: 'rec_mock_prod_004',
      fields: {
        'SKU': 'SN-RICE-JSMN-25',
        'Name': 'Jasmine Rice (25 lb bag)',
        'Category': 'Grains',
        'Unit': 'bag',
        'Price': 22.0,
        'Case Size': 1,
        'Description': 'Premium Thai jasmine rice',
        'Image URL': null,
        'Is Active': true,
      },
    },
    {
      id: 'rec_mock_prod_005',
      fields: {
        'SKU': 'SN-GLVS-NITR-M',
        'Name': 'Nitrile Gloves Medium (100 ct)',
        'Category': 'Supplies',
        'Unit': 'box',
        'Price': 12.99,
        'Case Size': 10,
        'Description': 'Powder-free nitrile disposable gloves',
        'Image URL': null,
        'Is Active': true,
      },
    },
  ];
}

// =============================================================================
// Singleton factory
// =============================================================================

/** @type {AirtableSync|null} */
let _instance = null;

/**
 * Get (or create) the shared AirtableSync instance.
 * @returns {AirtableSync}
 */
export function getAirtableClient() {
  if (!_instance) {
    _instance = new AirtableSync();
  }
  return _instance;
}

export default AirtableSync;
