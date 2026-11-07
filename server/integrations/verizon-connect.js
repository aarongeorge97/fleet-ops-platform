/**
 * Verizon Connect Fleet Telematics Integration
 *
 * Provides real-time GPS tracking, driver safety scores, trip history,
 * and geofence event monitoring via the Verizon Connect (Fleetmatics) API.
 *
 * @module integrations/verizon-connect
 */
import fetch from 'node-fetch';
import { query } from '../db.js';

const API_BASE = 'https://fim.api.us.fleetmatics.com/sta/v2';

/**
 * Client for the Verizon Connect fleet telematics API.
 */
export class VerizonConnectClient {
  /**
   * @param {string} apiKey - Verizon Connect API key (env: VERIZON_CONNECT_API_KEY)
   * @param {string} accountId - Verizon Connect account ID (env: VERIZON_CONNECT_ACCOUNT_ID)
   */
  constructor(apiKey, accountId) {
    this.apiKey = apiKey || process.env.VERIZON_CONNECT_API_KEY;
    this.accountId = accountId || process.env.VERIZON_CONNECT_ACCOUNT_ID;
    this.baseUrl = API_BASE;
    this.useMock = !this.apiKey || !this.accountId;

    if (this.useMock) {
      console.warn(
        '[VerizonConnect] API credentials not configured — using mock data. ' +
        'Set VERIZON_CONNECT_API_KEY and VERIZON_CONNECT_ACCOUNT_ID to enable live integration.'
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Internal helpers
  // ---------------------------------------------------------------------------

  /**
   * Build authorization headers for the Verizon Connect API.
   * @returns {Record<string, string>}
   * @private
   */
  _headers() {
    return {
      'Authorization': `Atmosphere atmosphere_app_id=${this.apiKey}`,
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };
  }

  /**
   * Execute an authenticated GET request against the API.
   * @param {string} path - Relative API path (e.g. '/vehicles')
   * @param {Record<string, string>} [params] - Query string parameters
   * @returns {Promise<object>}
   * @private
   */
  async _get(path, params = {}) {
    const url = new URL(`${this.baseUrl}${path}`);
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    });

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: this._headers(),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(
        `VerizonConnect API error ${response.status} on GET ${path}: ${body}`
      );
    }

    return response.json();
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Fetch all fleet vehicles from Verizon Connect.
   * @returns {Promise<object[]>} Array of vehicle objects
   */
  async getVehicles() {
    if (this.useMock) return _mockVehicles();

    try {
      const data = await this._get(`/fleets/${this.accountId}/vehicles`);
      console.log(`[VerizonConnect] Fetched ${data.length ?? 0} vehicles`);
      return data;
    } catch (err) {
      console.error('[VerizonConnect] getVehicles failed:', err.message);
      throw err;
    }
  }

  /**
   * Get real-time GPS location for a specific vehicle.
   * @param {string} deviceId - Vehicle device / asset ID
   * @returns {Promise<object>} Location object with lat, lng, speed, heading, timestamp
   */
  async getVehicleLocation(deviceId) {
    if (this.useMock) return _mockVehicleLocation(deviceId);

    try {
      const data = await this._get(
        `/fleets/${this.accountId}/vehicles/${deviceId}/location`
      );
      return {
        deviceId,
        latitude: data.Latitude,
        longitude: data.Longitude,
        speed: data.Speed,
        heading: data.Heading,
        ignitionOn: data.IgnitionOn,
        timestamp: data.Timestamp || new Date().toISOString(),
      };
    } catch (err) {
      console.error(`[VerizonConnect] getVehicleLocation(${deviceId}) failed:`, err.message);
      throw err;
    }
  }

  /**
   * Get trip history for a driver within a date range.
   * @param {string} driverId - Driver identifier in Verizon Connect
   * @param {string} startDate - ISO 8601 start date
   * @param {string} endDate - ISO 8601 end date
   * @returns {Promise<object[]>} Array of trip objects
   */
  async getDriverTrips(driverId, startDate, endDate) {
    if (this.useMock) return _mockDriverTrips(driverId, startDate, endDate);

    try {
      const data = await this._get(
        `/fleets/${this.accountId}/drivers/${driverId}/trips`,
        { startDate, endDate }
      );
      console.log(
        `[VerizonConnect] Fetched ${data.length ?? 0} trips for driver ${driverId}`
      );
      return data;
    } catch (err) {
      console.error(`[VerizonConnect] getDriverTrips(${driverId}) failed:`, err.message);
      throw err;
    }
  }

  /**
   * Get safety scorecard for a driver.
   * @param {string} driverId - Driver identifier in Verizon Connect
   * @returns {Promise<object>} Safety score object with overall score and categories
   */
  async getDriverSafetyScore(driverId) {
    if (this.useMock) return _mockDriverSafetyScore(driverId);

    try {
      const data = await this._get(
        `/fleets/${this.accountId}/drivers/${driverId}/safety`
      );
      return {
        driverId,
        overallScore: data.OverallScore,
        categories: {
          harshBraking: data.HarshBrakingScore,
          harshAcceleration: data.HarshAccelerationScore,
          speeding: data.SpeedingScore,
          idling: data.IdlingScore,
          seatbelt: data.SeatbeltScore,
        },
        totalEvents: data.TotalEvents,
        periodStart: data.PeriodStart,
        periodEnd: data.PeriodEnd,
      };
    } catch (err) {
      console.error(`[VerizonConnect] getDriverSafetyScore(${driverId}) failed:`, err.message);
      throw err;
    }
  }

  /**
   * Get geofence enter/exit events for a specific geofence.
   * @param {string} geofenceId - Geofence identifier
   * @returns {Promise<object[]>} Array of geofence events
   */
  async getGeofenceEvents(geofenceId) {
    if (this.useMock) return _mockGeofenceEvents(geofenceId);

    try {
      const data = await this._get(
        `/fleets/${this.accountId}/geofences/${geofenceId}/events`
      );
      console.log(
        `[VerizonConnect] Fetched ${data.length ?? 0} geofence events for ${geofenceId}`
      );
      return data;
    } catch (err) {
      console.error(`[VerizonConnect] getGeofenceEvents(${geofenceId}) failed:`, err.message);
      throw err;
    }
  }

  /**
   * Pull the latest telemetry for a vehicle and store it in the database.
   *
   * Inserts or updates the vehicle_telemetry table with current GPS position,
   * speed, heading, and engine status.
   *
   * @param {string} vehicleId - Internal FleetOps vehicle UUID
   * @returns {Promise<object>} The telemetry record that was stored
   */
  async syncTelemetry(vehicleId) {
    try {
      // Look up the Verizon device ID for this vehicle
      const vehicleResult = await query(
        'SELECT id, verizon_device_id, license_plate FROM vehicles WHERE id = $1',
        [vehicleId]
      );

      if (vehicleResult.rows.length === 0) {
        throw new Error(`Vehicle ${vehicleId} not found in database`);
      }

      const vehicle = vehicleResult.rows[0];
      const deviceId = vehicle.verizon_device_id;

      if (!deviceId && !this.useMock) {
        throw new Error(
          `Vehicle ${vehicleId} has no verizon_device_id configured`
        );
      }

      // Fetch live (or mock) location
      const location = await this.getVehicleLocation(deviceId || vehicleId);

      // Upsert telemetry into database
      const upsertResult = await query(
        `INSERT INTO vehicle_telemetry
           (vehicle_id, latitude, longitude, speed, heading, ignition_on, recorded_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())
         ON CONFLICT (vehicle_id)
         DO UPDATE SET
           latitude    = EXCLUDED.latitude,
           longitude   = EXCLUDED.longitude,
           speed       = EXCLUDED.speed,
           heading     = EXCLUDED.heading,
           ignition_on = EXCLUDED.ignition_on,
           recorded_at = NOW()
         RETURNING *`,
        [
          vehicleId,
          location.latitude,
          location.longitude,
          location.speed,
          location.heading,
          location.ignitionOn,
        ]
      );

      const record = upsertResult.rows[0];
      console.log(
        `[VerizonConnect] Synced telemetry for vehicle ${vehicleId} ` +
        `(${location.latitude}, ${location.longitude})`
      );
      return record;
    } catch (err) {
      console.error(`[VerizonConnect] syncTelemetry(${vehicleId}) failed:`, err.message);
      throw err;
    }
  }
}

// =============================================================================
// Mock Data Generators
// =============================================================================

/**
 * Generate mock vehicle list for development.
 * @returns {object[]}
 * @private
 */
function _mockVehicles() {
  return [
    {
      DeviceId: 'VZ-001',
      VehicleName: 'SN-VAN-001',
      VIN: '1FTFW1ET5DFA12345',
      Make: 'Ford',
      Model: 'Transit 250',
      Year: 2024,
      LicensePlate: 'SN-2401',
      Status: 'Active',
      OdometerMiles: 23450,
    },
    {
      DeviceId: 'VZ-002',
      VehicleName: 'SN-VAN-002',
      VIN: '1GCGG2E83F1234567',
      Make: 'Chevrolet',
      Model: 'Express 2500',
      Year: 2023,
      LicensePlate: 'SN-2302',
      Status: 'Active',
      OdometerMiles: 41200,
    },
    {
      DeviceId: 'VZ-003',
      VehicleName: 'SN-TRUCK-001',
      VIN: '3C6UR5CL5JG123456',
      Make: 'RAM',
      Model: 'ProMaster 2500',
      Year: 2024,
      LicensePlate: 'SN-2403',
      Status: 'Active',
      OdometerMiles: 12800,
    },
    {
      DeviceId: 'VZ-004',
      VehicleName: 'SN-VAN-003',
      VIN: 'WD3PF0CD2KP654321',
      Make: 'Mercedes-Benz',
      Model: 'Sprinter 2500',
      Year: 2025,
      LicensePlate: 'SN-2504',
      Status: 'Active',
      OdometerMiles: 5640,
    },
  ];
}

/**
 * Generate a mock vehicle location.
 * @param {string} deviceId
 * @returns {object}
 * @private
 */
function _mockVehicleLocation(deviceId) {
  // Approximate NYC metro area coordinates with slight randomization
  const baseLat = 40.7128 + (Math.random() - 0.5) * 0.1;
  const baseLng = -74.006 + (Math.random() - 0.5) * 0.1;
  return {
    deviceId,
    latitude: parseFloat(baseLat.toFixed(6)),
    longitude: parseFloat(baseLng.toFixed(6)),
    speed: Math.floor(Math.random() * 45) + 5,
    heading: Math.floor(Math.random() * 360),
    ignitionOn: Math.random() > 0.2,
    timestamp: new Date().toISOString(),
    _mock: true,
  };
}

/**
 * Generate mock trip history.
 * @param {string} driverId
 * @param {string} startDate
 * @param {string} endDate
 * @returns {object[]}
 * @private
 */
function _mockDriverTrips(driverId, startDate, endDate) {
  const trips = [];
  const start = new Date(startDate);
  const end = new Date(endDate);
  const days = Math.max(1, Math.ceil((end - start) / (1000 * 60 * 60 * 24)));

  for (let d = 0; d < days && d < 7; d++) {
    const tripDate = new Date(start);
    tripDate.setDate(tripDate.getDate() + d);

    const departureHour = 6 + Math.floor(Math.random() * 3);
    const tripDurationMinutes = 30 + Math.floor(Math.random() * 180);

    const departure = new Date(tripDate);
    departure.setHours(departureHour, 0, 0, 0);

    const arrival = new Date(departure.getTime() + tripDurationMinutes * 60000);

    trips.push({
      TripId: `TRIP-${driverId}-${d}`,
      DriverId: driverId,
      StartTime: departure.toISOString(),
      EndTime: arrival.toISOString(),
      DurationMinutes: tripDurationMinutes,
      DistanceMiles: parseFloat((tripDurationMinutes * 0.4 + Math.random() * 10).toFixed(1)),
      MaxSpeedMph: 45 + Math.floor(Math.random() * 25),
      IdleMinutes: Math.floor(Math.random() * 15),
      StartLocation: { Latitude: 40.7128, Longitude: -74.006 },
      EndLocation: { Latitude: 40.758, Longitude: -73.9855 },
      _mock: true,
    });
  }

  return trips;
}

/**
 * Generate a mock driver safety score.
 * @param {string} driverId
 * @returns {object}
 * @private
 */
function _mockDriverSafetyScore(driverId) {
  const score = (category) => Math.floor(70 + Math.random() * 30);
  const overall = Math.floor(75 + Math.random() * 25);
  return {
    driverId,
    overallScore: overall,
    categories: {
      harshBraking: score('braking'),
      harshAcceleration: score('acceleration'),
      speeding: score('speeding'),
      idling: score('idling'),
      seatbelt: score('seatbelt'),
    },
    totalEvents: Math.floor(Math.random() * 20),
    periodStart: new Date(Date.now() - 30 * 86400000).toISOString(),
    periodEnd: new Date().toISOString(),
    _mock: true,
  };
}

/**
 * Generate mock geofence events.
 * @param {string} geofenceId
 * @returns {object[]}
 * @private
 */
function _mockGeofenceEvents(geofenceId) {
  const events = [];
  for (let i = 0; i < 5; i++) {
    const ts = new Date(Date.now() - i * 3600000);
    events.push({
      EventId: `GEO-EVT-${geofenceId}-${i}`,
      GeofenceId: geofenceId,
      GeofenceName: `Warehouse Zone ${geofenceId.slice(-2)}`,
      EventType: i % 2 === 0 ? 'ENTER' : 'EXIT',
      VehicleId: `VZ-00${(i % 4) + 1}`,
      VehicleName: `SN-VAN-00${(i % 4) + 1}`,
      Timestamp: ts.toISOString(),
      Latitude: 40.7128 + (Math.random() - 0.5) * 0.01,
      Longitude: -74.006 + (Math.random() - 0.5) * 0.01,
      _mock: true,
    });
  }
  return events;
}

// =============================================================================
// Singleton factory
// =============================================================================

/** @type {VerizonConnectClient|null} */
let _instance = null;

/**
 * Get (or create) the shared VerizonConnectClient instance.
 * @returns {VerizonConnectClient}
 */
export function getVerizonClient() {
  if (!_instance) {
    _instance = new VerizonConnectClient();
  }
  return _instance;
}

export default VerizonConnectClient;
