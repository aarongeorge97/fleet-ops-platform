/**
 * Google Sheets Integration — Order Import & Reporting
 *
 * Reads orders from Google Sheets, appends new order rows, updates delivery
 * statuses, and generates daily summary reports. Uses the Google Sheets API
 * v4 REST endpoints with service account authentication.
 *
 * @module integrations/google-sheets
 */
import fetch from 'node-fetch';
import crypto from 'node:crypto';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const AUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';

/**
 * Google Sheets sync client for order management and reporting.
 */
export class GoogleSheetsSync {
  /**
   * @param {object} [credentials] - Google service account credentials JSON
   *   (env: GOOGLE_SERVICE_ACCOUNT_JSON — JSON string of the service account key)
   */
  constructor(credentials) {
    this.credentials = credentials || _loadCredentials();
    this.useMock = !this.credentials;
    this._accessToken = null;
    this._tokenExpiry = 0;

    if (this.useMock) {
      console.warn(
        '[GoogleSheets] Credentials not configured — using mock data. ' +
        'Set GOOGLE_SERVICE_ACCOUNT_JSON to enable live Google Sheets integration.'
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Authentication
  // ---------------------------------------------------------------------------

  /**
   * Get a valid OAuth2 access token using the service account credentials.
   * Caches the token and refreshes it when expired.
   *
   * @returns {Promise<string>} Access token
   * @private
   */
  async _getAccessToken() {
    const now = Date.now();

    // Return cached token if still valid (with 60s buffer)
    if (this._accessToken && this._tokenExpiry > now + 60000) {
      return this._accessToken;
    }

    const jwt = _createJWT(this.credentials);

    const response = await fetch(AUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwt,
      }),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Google OAuth token request failed: ${text}`);
    }

    const data = await response.json();
    this._accessToken = data.access_token;
    this._tokenExpiry = now + (data.expires_in || 3600) * 1000;

    return this._accessToken;
  }

  /**
   * Build authorization headers for the Google Sheets API.
   * @returns {Promise<Record<string, string>>}
   * @private
   */
  async _headers() {
    const token = await this._getAccessToken();
    return {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };
  }

  /**
   * Execute a GET request against the Sheets API.
   * @param {string} url - Full API URL
   * @returns {Promise<object>}
   * @private
   */
  async _get(url) {
    const headers = await this._headers();
    const response = await fetch(url, { method: 'GET', headers });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Google Sheets API error ${response.status}: ${text}`);
    }

    return response.json();
  }

  /**
   * Execute a POST request against the Sheets API.
   * @param {string} url - Full API URL
   * @param {object} body - Request body
   * @returns {Promise<object>}
   * @private
   */
  async _post(url, body) {
    const headers = await this._headers();
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Google Sheets API error ${response.status}: ${text}`);
    }

    return response.json();
  }

  /**
   * Execute a PUT request against the Sheets API.
   * @param {string} url - Full API URL
   * @param {object} body - Request body
   * @returns {Promise<object>}
   * @private
   */
  async _put(url, body) {
    const headers = await this._headers();
    const response = await fetch(url, {
      method: 'PUT',
      headers,
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Google Sheets API error ${response.status}: ${text}`);
    }

    return response.json();
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Read orders from a Google Sheet.
   *
   * Expects column headers in row 1: Order Number, Customer, Address,
   * City, State, Zip, Items, Total, Priority, Requested Date, Notes.
   *
   * @param {string} spreadsheetId - Google Sheets spreadsheet ID
   * @param {string} [range='Orders!A1:K'] - Sheet name and cell range
   * @returns {Promise<object[]>} Array of parsed order objects
   */
  async getOrdersFromSheet(spreadsheetId, range = 'Orders!A1:K') {
    if (this.useMock) return _mockOrders();

    try {
      const encodedRange = encodeURIComponent(range);
      const url = `${SHEETS_API_BASE}/${spreadsheetId}/values/${encodedRange}`;
      const data = await this._get(url);

      const rows = data.values || [];
      if (rows.length < 2) {
        console.log('[GoogleSheets] Sheet is empty or has only headers');
        return [];
      }

      const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
      const orders = rows.slice(1).map((row) => {
        const order = {};
        headers.forEach((header, i) => {
          order[header] = row[i] || null;
        });
        return order;
      });

      console.log(
        `[GoogleSheets] Read ${orders.length} orders from sheet ${spreadsheetId}`
      );
      return orders;
    } catch (err) {
      console.error('[GoogleSheets] getOrdersFromSheet failed:', err.message);
      throw err;
    }
  }

  /**
   * Append a new order row to a Google Sheet.
   *
   * @param {string} spreadsheetId - Google Sheets spreadsheet ID
   * @param {object} orderData - Order data object
   * @param {string} [sheetName='Orders'] - Target sheet name
   * @returns {Promise<object>} Append response from the Sheets API
   */
  async appendOrderRow(spreadsheetId, orderData, sheetName = 'Orders') {
    if (this.useMock) {
      console.log(
        `[GoogleSheets] (MOCK) Would append order ${orderData.order_number} to sheet`
      );
      return {
        spreadsheetId: spreadsheetId,
        updatedRange: `${sheetName}!A2:K2`,
        updatedRows: 1,
        _mock: true,
      };
    }

    try {
      const row = [
        orderData.order_number || '',
        orderData.customer_name || '',
        orderData.delivery_address || '',
        orderData.city || '',
        orderData.state || '',
        orderData.zip || '',
        orderData.item_count || orderData.items?.length || 0,
        orderData.total_amount || 0,
        orderData.priority || 'Normal',
        orderData.requested_delivery_date || '',
        orderData.notes || '',
      ];

      const encodedRange = encodeURIComponent(`${sheetName}!A:K`);
      const url =
        `${SHEETS_API_BASE}/${spreadsheetId}/values/${encodedRange}:append` +
        `?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;

      const result = await this._post(url, {
        values: [row],
      });

      console.log(
        `[GoogleSheets] Appended order ${orderData.order_number} to sheet ${spreadsheetId}`
      );
      return result.updates || result;
    } catch (err) {
      console.error('[GoogleSheets] appendOrderRow failed:', err.message);
      throw err;
    }
  }

  /**
   * Update the delivery status of a specific order in a Google Sheet.
   *
   * Searches column A for the order ID, then updates the status column.
   *
   * @param {string} spreadsheetId - Google Sheets spreadsheet ID
   * @param {string} orderId - Order number to find
   * @param {string} status - New status value (e.g. 'DELIVERED', 'IN_TRANSIT')
   * @param {string} [sheetName='Orders'] - Target sheet name
   * @param {number} [statusColumn=11] - 1-based column index for status (default: K)
   * @returns {Promise<object>} Update response
   */
  async updateDeliveryStatus(spreadsheetId, orderId, status, sheetName = 'Orders', statusColumn = 11) {
    if (this.useMock) {
      console.log(
        `[GoogleSheets] (MOCK) Would update order ${orderId} status to '${status}'`
      );
      return { updatedCells: 1, _mock: true };
    }

    try {
      // First, read column A to find the row number for this order
      const searchRange = encodeURIComponent(`${sheetName}!A:A`);
      const searchUrl = `${SHEETS_API_BASE}/${spreadsheetId}/values/${searchRange}`;
      const searchData = await this._get(searchUrl);

      const rows = searchData.values || [];
      let targetRow = -1;

      for (let i = 0; i < rows.length; i++) {
        if (rows[i][0] === orderId) {
          targetRow = i + 1; // 1-based row number
          break;
        }
      }

      if (targetRow === -1) {
        throw new Error(`Order ${orderId} not found in sheet`);
      }

      // Convert column number to letter (1=A, 2=B, ..., 11=K)
      const colLetter = String.fromCharCode(64 + statusColumn);
      const cellRange = encodeURIComponent(`${sheetName}!${colLetter}${targetRow}`);
      const updateUrl =
        `${SHEETS_API_BASE}/${spreadsheetId}/values/${cellRange}?valueInputOption=USER_ENTERED`;

      const result = await this._put(updateUrl, {
        values: [[status]],
      });

      console.log(
        `[GoogleSheets] Updated order ${orderId} status to '${status}' at row ${targetRow}`
      );
      return result;
    } catch (err) {
      console.error('[GoogleSheets] updateDeliveryStatus failed:', err.message);
      throw err;
    }
  }

  /**
   * Generate and write a daily summary report to a Google Sheet.
   *
   * Creates a new row (or overwrites a "Daily Reports" sheet) with
   * aggregated delivery metrics for the given date.
   *
   * @param {string} spreadsheetId - Google Sheets spreadsheet ID
   * @param {string} date - ISO 8601 date string (YYYY-MM-DD)
   * @param {string} [sheetName='Daily Reports'] - Target sheet name
   * @returns {Promise<object>} Update response
   */
  async generateDailyReport(spreadsheetId, date, sheetName = 'Daily Reports') {
    if (this.useMock) {
      console.log(`[GoogleSheets] (MOCK) Would generate daily report for ${date}`);
      return {
        date,
        totalOrders: 47,
        delivered: 42,
        inTransit: 3,
        pending: 2,
        onTimeRate: '89.4%',
        totalRevenue: '$14,230.50',
        avgDeliveryTime: '34 min',
        _mock: true,
      };
    }

    try {
      // Import query to fetch daily stats from DB
      const { query: dbQuery } = await import('../db.js');

      const [orderStats, routeStats] = await Promise.all([
        dbQuery(
          `SELECT
             COUNT(*) as total_orders,
             COUNT(*) FILTER (WHERE status = 'DELIVERED') as delivered,
             COUNT(*) FILTER (WHERE status = 'IN_TRANSIT') as in_transit,
             COUNT(*) FILTER (WHERE status = 'PENDING') as pending,
             COUNT(*) FILTER (WHERE status = 'CANCELLED') as cancelled,
             COALESCE(SUM(total_amount), 0) as total_revenue
           FROM orders
           WHERE DATE(created_at) = $1`,
          [date]
        ),
        dbQuery(
          `SELECT
             COUNT(*) as total_routes,
             COUNT(*) FILTER (WHERE status = 'COMPLETED') as completed_routes,
             AVG(EXTRACT(EPOCH FROM (completed_at - started_at)) / 60)
               FILTER (WHERE completed_at IS NOT NULL) as avg_route_minutes
           FROM routes
           WHERE date = $1`,
          [date]
        ),
      ]);

      const stats = orderStats.rows[0] || {};
      const rStats = routeStats.rows[0] || {};

      const onTimeRate = stats.total_orders > 0
        ? ((parseInt(stats.delivered) / parseInt(stats.total_orders)) * 100).toFixed(1)
        : '0.0';

      const reportRow = [
        date,
        parseInt(stats.total_orders) || 0,
        parseInt(stats.delivered) || 0,
        parseInt(stats.in_transit) || 0,
        parseInt(stats.pending) || 0,
        parseInt(stats.cancelled) || 0,
        `${onTimeRate}%`,
        parseFloat(stats.total_revenue) || 0,
        parseInt(rStats.total_routes) || 0,
        parseInt(rStats.completed_routes) || 0,
        Math.round(parseFloat(rStats.avg_route_minutes) || 0),
        new Date().toISOString(),
      ];

      const encodedRange = encodeURIComponent(`${sheetName}!A:L`);
      const url =
        `${SHEETS_API_BASE}/${spreadsheetId}/values/${encodedRange}:append` +
        `?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;

      const result = await this._post(url, {
        values: [reportRow],
      });

      console.log(`[GoogleSheets] Generated daily report for ${date}`);
      return {
        date,
        totalOrders: parseInt(stats.total_orders) || 0,
        delivered: parseInt(stats.delivered) || 0,
        inTransit: parseInt(stats.in_transit) || 0,
        pending: parseInt(stats.pending) || 0,
        onTimeRate: `${onTimeRate}%`,
        totalRevenue: parseFloat(stats.total_revenue) || 0,
        result: result.updates || result,
      };
    } catch (err) {
      console.error('[GoogleSheets] generateDailyReport failed:', err.message);
      throw err;
    }
  }
}

// =============================================================================
// Authentication Helpers
// =============================================================================

/**
 * Load Google service account credentials from environment.
 * @returns {object|null} Parsed credentials or null
 * @private
 */
function _loadCredentials() {
  const json = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!json) return null;

  try {
    return JSON.parse(json);
  } catch (err) {
    console.error('[GoogleSheets] Failed to parse GOOGLE_SERVICE_ACCOUNT_JSON:', err.message);
    return null;
  }
}

/**
 * Create a signed JWT for Google service account authentication.
 *
 * Uses the Node.js built-in crypto module for RS256 signing.
 * In production, consider using the `google-auth-library` package
 * for more robust token management.
 *
 * @param {object} credentials - Service account credentials
 * @returns {string} Signed JWT string
 * @private
 */
function _createJWT(credentials) {
  const now = Math.floor(Date.now() / 1000);

  const header = {
    alg: 'RS256',
    typ: 'JWT',
    kid: credentials.private_key_id,
  };

  const payload = {
    iss: credentials.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: AUTH_TOKEN_URL,
    iat: now,
    exp: now + 3600,
  };

  const encodedHeader = _base64url(JSON.stringify(header));
  const encodedPayload = _base64url(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const sign = crypto.createSign('RSA-SHA256');
  sign.update(signingInput);
  const signature = sign.sign(credentials.private_key, 'base64url');

  return `${signingInput}.${signature}`;
}

/**
 * Base64url encode a string.
 * @param {string} str
 * @returns {string}
 * @private
 */
function _base64url(str) {
  return Buffer.from(str, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

// =============================================================================
// Mock Data
// =============================================================================

/**
 * Generate mock orders for development.
 * @returns {object[]}
 * @private
 */
function _mockOrders() {
  return [
    {
      order_number: 'SN-20260313-001',
      customer_name: 'The Golden Fork',
      delivery_address: '123 Broadway, New York, NY 10006',
      city: 'New York',
      state: 'NY',
      zip: '10006',
      item_count: 8,
      total_amount: 342.5,
      priority: 'High',
      requested_delivery_date: '2026-03-14',
      notes: 'Call on arrival',
      _mock: true,
    },
    {
      order_number: 'SN-20260313-002',
      customer_name: 'Brooklyn Bites Diner',
      delivery_address: '456 Flatbush Ave, Brooklyn, NY 11225',
      city: 'Brooklyn',
      state: 'NY',
      zip: '11225',
      item_count: 12,
      total_amount: 567.0,
      priority: 'Normal',
      requested_delivery_date: '2026-03-14',
      notes: '',
      _mock: true,
    },
    {
      order_number: 'SN-20260313-003',
      customer_name: 'Harlem Soul Kitchen',
      delivery_address: '789 Malcolm X Blvd, New York, NY 10027',
      city: 'New York',
      state: 'NY',
      zip: '10027',
      item_count: 5,
      total_amount: 198.25,
      priority: 'Normal',
      requested_delivery_date: '2026-03-14',
      notes: 'Leave at loading dock',
      _mock: true,
    },
    {
      order_number: 'SN-20260313-004',
      customer_name: 'Queens Comfort Eats',
      delivery_address: '321 Queens Blvd, Queens, NY 11101',
      city: 'Queens',
      state: 'NY',
      zip: '11101',
      item_count: 15,
      total_amount: 890.0,
      priority: 'High',
      requested_delivery_date: '2026-03-14',
      notes: 'Temperature-sensitive items',
      _mock: true,
    },
  ];
}

// =============================================================================
// Singleton factory
// =============================================================================

/** @type {GoogleSheetsSync|null} */
let _instance = null;

/**
 * Get (or create) the shared GoogleSheetsSync instance.
 * @returns {GoogleSheetsSync}
 */
export function getGoogleSheetsClient() {
  if (!_instance) {
    _instance = new GoogleSheetsSync();
  }
  return _instance;
}

export default GoogleSheetsSync;
