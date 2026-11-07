/**
 * Routific Route Optimization Integration
 *
 * Submits orders and vehicles to the Routific VRP solver to produce
 * optimized delivery routes. Handles job submission, polling, and
 * result transformation back into FleetOps route_stops format.
 *
 * @module integrations/routific
 */
import fetch from 'node-fetch';

const API_BASE = 'https://api.routific.com/v1';

/**
 * Client for the Routific route optimization API.
 */
export class RoutificClient {
  /**
   * @param {string} apiKey - Routific API key (env: ROUTIFIC_API_KEY)
   */
  constructor(apiKey) {
    this.apiKey = apiKey || process.env.ROUTIFIC_API_KEY;
    this.baseUrl = API_BASE;
    this.useMock = !this.apiKey;

    if (this.useMock) {
      console.warn(
        '[Routific] API key not configured — using mock optimization. ' +
        'Set ROUTIFIC_API_KEY to enable live route optimization.'
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Internal helpers
  // ---------------------------------------------------------------------------

  /**
   * Build authorization headers for the Routific API.
   * @returns {Record<string, string>}
   * @private
   */
  _headers() {
    return {
      'Authorization': `bearer ${this.apiKey}`,
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };
  }

  /**
   * Execute an HTTP request against the Routific API.
   * @param {string} method - HTTP method
   * @param {string} path - Relative API path
   * @param {object} [body] - Request body for POST/PUT
   * @returns {Promise<object>}
   * @private
   */
  async _request(method, path, body) {
    const url = `${this.baseUrl}${path}`;
    const options = {
      method,
      headers: this._headers(),
    };

    if (body) {
      options.body = JSON.stringify(body);
    }

    const response = await fetch(url, options);

    if (!response.ok) {
      const text = await response.text();
      throw new Error(
        `Routific API error ${response.status} on ${method} ${path}: ${text}`
      );
    }

    return response.json();
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Submit an optimization job to the Routific VRP solver.
   *
   * @param {object[]} orders - Array of order objects from our database
   * @param {object[]} vehicles - Array of vehicle / driver objects
   * @param {object} [options] - Additional optimization options
   * @param {object} [options.depot] - Depot location { lat, lng, address }
   * @param {number} [options.maxTravelTimeMinutes] - Maximum travel time per vehicle
   * @param {string} [options.traffic] - Traffic model: 'fast' | 'normal' | 'slow'
   * @param {boolean} [options.polylines] - Whether to return route polylines
   * @returns {Promise<object>} Job submission response with job_id and status
   */
  async optimizeRoute(orders, vehicles, options = {}) {
    if (this.useMock) {
      return _mockOptimizeRoute(orders, vehicles, options);
    }

    try {
      const visits = convertOrdersToRoutificFormat(orders, options.depot);
      const fleet = _buildFleet(vehicles, options);

      const payload = {
        visits,
        fleet,
        options: {
          traffic: options.traffic || 'normal',
          polylines: options.polylines ?? false,
        },
      };

      console.log(
        `[Routific] Submitting optimization: ${Object.keys(visits).length} visits, ` +
        `${Object.keys(fleet).length} vehicles`
      );

      const result = await this._request('POST', '/vrp-long', payload);

      console.log(`[Routific] Job submitted: ${result.job_id}`);
      return result;
    } catch (err) {
      console.error('[Routific] optimizeRoute failed:', err.message);
      throw err;
    }
  }

  /**
   * Check the status of an optimization job.
   * @param {string} jobId - Job ID from optimizeRoute response
   * @returns {Promise<object>} Job status object
   */
  async getJob(jobId) {
    if (this.useMock) {
      return {
        job_id: jobId,
        status: 'finished',
        processing_time: 2.3,
        _mock: true,
      };
    }

    try {
      const data = await this._request('GET', `/jobs/${jobId}`);
      console.log(`[Routific] Job ${jobId} status: ${data.status}`);
      return data;
    } catch (err) {
      console.error(`[Routific] getJob(${jobId}) failed:`, err.message);
      throw err;
    }
  }

  /**
   * Get the optimized route solution for a completed job.
   * @param {string} jobId - Job ID from optimizeRoute response
   * @returns {Promise<object>} Solution with routes per vehicle
   */
  async getSolution(jobId) {
    if (this.useMock) {
      return _mockSolution(jobId);
    }

    try {
      const data = await this._request('GET', `/jobs/${jobId}`);

      if (data.status !== 'finished') {
        throw new Error(
          `Job ${jobId} is not finished yet (status: ${data.status})`
        );
      }

      console.log(
        `[Routific] Retrieved solution for job ${jobId}: ` +
        `${Object.keys(data.solution || {}).length} vehicles routed`
      );
      return data;
    } catch (err) {
      console.error(`[Routific] getSolution(${jobId}) failed:`, err.message);
      throw err;
    }
  }
}

// =============================================================================
// Data Transformation Helpers
// =============================================================================

/**
 * Convert FleetOps order objects into Routific visits format.
 *
 * Each visit needs a unique key, a location (lat/lng), and optional
 * time windows, duration, and load.
 *
 * @param {object[]} orders - FleetOps order objects from the database
 * @param {object} [depot] - Depot location { lat, lng, address }
 * @returns {Record<string, object>} Visits object keyed by order ID
 */
export function convertOrdersToRoutificFormat(orders, depot) {
  const visits = {};

  for (const order of orders) {
    const key = order.id || order.order_number || `order-${Math.random().toString(36).slice(2, 8)}`;

    visits[key] = {
      location: {
        name: order.delivery_address || order.customer_name || key,
        lat: parseFloat(order.delivery_lat || order.latitude || 40.7128),
        lng: parseFloat(order.delivery_lng || order.longitude || -74.006),
      },
      // Estimated service time at the stop (minutes)
      duration: order.estimated_service_minutes || 15,
    };

    // Add time window if delivery window is specified
    if (order.delivery_window_start && order.delivery_window_end) {
      visits[key].start = order.delivery_window_start; // "08:00"
      visits[key].end = order.delivery_window_end;       // "17:00"
    }

    // Add load (number of items/cases)
    if (order.total_cases || order.item_count) {
      visits[key].load = order.total_cases || order.item_count;
    }

    // Custom data for reconstruction
    visits[key].customNotes = {
      orderId: order.id,
      orderNumber: order.order_number,
      customerName: order.customer_name,
      priority: order.priority || 'normal',
    };
  }

  return visits;
}

/**
 * Convert a Routific solution back into FleetOps route_stops format.
 *
 * @param {object} solution - Routific solution object (from getSolution)
 * @returns {object[]} Array of route stop objects ready for DB insertion
 */
export function convertSolutionToStops(solution) {
  const stops = [];

  if (!solution || !solution.solution) {
    console.warn('[Routific] No solution data to convert');
    return stops;
  }

  for (const [vehicleKey, vehicleStops] of Object.entries(solution.solution)) {
    let sequence = 1;

    for (const stop of vehicleStops) {
      // Skip depot stops (they have no custom notes)
      if (stop.location_id === 'depot' || !stop.location_id) continue;

      stops.push({
        vehicle_key: vehicleKey,
        sequence,
        order_id: stop.customNotes?.orderId || stop.location_id,
        order_number: stop.customNotes?.orderNumber || null,
        customer_name: stop.customNotes?.customerName || stop.location_name || null,
        arrival_time: stop.arrival_time || null,
        finish_time: stop.finish_time || null,
        latitude: stop.location?.lat || null,
        longitude: stop.location?.lng || null,
        status: 'PENDING',
      });

      sequence++;
    }
  }

  console.log(
    `[Routific] Converted solution: ${stops.length} stops across ` +
    `${new Set(stops.map((s) => s.vehicle_key)).size} vehicles`
  );

  return stops;
}

// =============================================================================
// Internal Helpers
// =============================================================================

/**
 * Build the fleet object for the Routific API.
 * @param {object[]} vehicles
 * @param {object} options
 * @returns {Record<string, object>}
 * @private
 */
function _buildFleet(vehicles, options = {}) {
  const fleet = {};

  for (const v of vehicles) {
    const key = v.id || v.license_plate || `vehicle-${Math.random().toString(36).slice(2, 8)}`;

    fleet[key] = {
      start_location: {
        id: 'depot',
        name: options.depot?.address || 'FleetOps Warehouse',
        lat: options.depot?.lat || 40.7128,
        lng: options.depot?.lng || -74.006,
      },
      end_location: {
        id: 'depot',
        name: options.depot?.address || 'FleetOps Warehouse',
        lat: options.depot?.lat || 40.7128,
        lng: options.depot?.lng || -74.006,
      },
    };

    // Set shift start/end if available
    if (v.shift_start) fleet[key].shift_start = v.shift_start;
    if (v.shift_end) fleet[key].shift_end = v.shift_end;

    // Set capacity if the vehicle has a load limit
    if (v.capacity || v.max_cases) {
      fleet[key].capacity = v.capacity || v.max_cases;
    }

    if (options.maxTravelTimeMinutes) {
      fleet[key].max_travel_time = options.maxTravelTimeMinutes;
    }
  }

  return fleet;
}

// =============================================================================
// Mock Data Generators
// =============================================================================

/**
 * Generate a mock optimization response.
 * @param {object[]} orders
 * @param {object[]} vehicles
 * @param {object} options
 * @returns {object}
 * @private
 */
function _mockOptimizeRoute(orders, vehicles, options) {
  const jobId = `mock-job-${Date.now()}`;
  console.log(
    `[Routific] (MOCK) Optimization submitted: ${orders.length} orders, ` +
    `${vehicles.length} vehicles => job ${jobId}`
  );

  return {
    job_id: jobId,
    status: 'finished',
    processing_time: 1.5,
    solution: _generateMockSolution(orders, vehicles, options),
    _mock: true,
  };
}

/**
 * Generate a mock solution splitting orders across vehicles.
 * @param {string} jobId
 * @returns {object}
 * @private
 */
function _mockSolution(jobId) {
  // Generate a small default mock solution
  return {
    job_id: jobId,
    status: 'finished',
    total_travel_time: 185,
    total_idle_time: 25,
    num_unserved: 0,
    solution: {
      'vehicle-1': [
        {
          location_id: 'order-001',
          location_name: 'Anchor Wholesale - Springfield',
          arrival_time: '08:30',
          finish_time: '08:45',
          location: { lat: 40.8176, lng: -73.9209 },
          customNotes: { orderId: 'order-001', orderNumber: 'SN-20260313-001', customerName: 'Anchor Wholesale' },
        },
        {
          location_id: 'order-002',
          location_name: 'Fresh Direct Kitchen',
          arrival_time: '09:10',
          finish_time: '09:25',
          location: { lat: 40.7961, lng: -73.9325 },
          customNotes: { orderId: 'order-002', orderNumber: 'SN-20260313-002', customerName: 'Fresh Direct Kitchen' },
        },
      ],
      'vehicle-2': [
        {
          location_id: 'order-003',
          location_name: 'Costco Wholesale - Brooklyn',
          arrival_time: '08:45',
          finish_time: '09:00',
          location: { lat: 40.6782, lng: -73.9442 },
          customNotes: { orderId: 'order-003', orderNumber: 'SN-20260313-003', customerName: 'Costco Wholesale' },
        },
      ],
    },
    _mock: true,
  };
}

/**
 * Generate a mock solution distributing given orders across vehicles.
 * @param {object[]} orders
 * @param {object[]} vehicles
 * @param {object} options
 * @returns {Record<string, object[]>}
 * @private
 */
function _generateMockSolution(orders, vehicles, options) {
  const solution = {};
  const vehicleKeys = vehicles.map(
    (v, i) => v.id || v.license_plate || `vehicle-${i + 1}`
  );

  // Initialize empty arrays for each vehicle
  for (const key of vehicleKeys) {
    solution[key] = [];
  }

  // Round-robin assign orders to vehicles
  orders.forEach((order, idx) => {
    const vehicleKey = vehicleKeys[idx % vehicleKeys.length];
    const stopIndex = solution[vehicleKey].length;
    const hour = 8 + Math.floor(stopIndex * 0.5);
    const minute = (stopIndex % 2) * 30;

    solution[vehicleKey].push({
      location_id: order.id || `order-${idx}`,
      location_name: order.delivery_address || order.customer_name || `Stop ${idx + 1}`,
      arrival_time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
      finish_time: `${String(hour).padStart(2, '0')}:${String(minute + 15).padStart(2, '0')}`,
      location: {
        lat: parseFloat(order.delivery_lat || 40.7128 + (Math.random() - 0.5) * 0.1),
        lng: parseFloat(order.delivery_lng || -74.006 + (Math.random() - 0.5) * 0.1),
      },
      customNotes: {
        orderId: order.id,
        orderNumber: order.order_number,
        customerName: order.customer_name,
        priority: order.priority || 'normal',
      },
    });
  });

  return solution;
}

// =============================================================================
// Singleton factory
// =============================================================================

/** @type {RoutificClient|null} */
let _instance = null;

/**
 * Get (or create) the shared RoutificClient instance.
 * @returns {RoutificClient}
 */
export function getRoutificClient() {
  if (!_instance) {
    _instance = new RoutificClient();
  }
  return _instance;
}

export default RoutificClient;
