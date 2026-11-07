/**
 * FleetOps API Server
 * AI-First Fleet Management System
 */
import 'dotenv/config';
import http from 'http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import compression from 'compression';
import { WebSocketServer } from 'ws';

// Routes
import vendorsRouter from './routes/vendors.js';
import customersRouter from './routes/customers.js';
import ordersRouter from './routes/orders.js';
import routesRouter from './routes/routes.js';
import driversRouter from './routes/drivers.js';
import analyticsRouter from './routes/analytics.js';
import integrationsRouter from './routes/integrations.js';
import authRouter from './routes/auth.js';

const app = express();
const PORT = process.env.PORT || 3001;

// ---- Middleware ----
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({
  origin: process.env.CORS_ORIGIN || '*',
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
app.use(compression());
app.use(morgan('dev'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// ---- Static Files ----
// Serve ONLY ./public. Serving the project root would expose .env and source at /.env etc.
import path from 'path';
import { fileURLToPath } from 'url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.use(express.static(path.join(__dirname, '..', 'public')));

// ---- API Routes ----
app.use('/api/auth', authRouter);
app.use('/api/vendors', vendorsRouter);
app.use('/api/customers', customersRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/routes', routesRouter);
app.use('/api/drivers', driversRouter);
app.use('/api/analytics', analyticsRouter);
app.use('/api/integrations', integrationsRouter);

// ---- API Documentation ----
app.get('/api/docs', (req, res) => {
  res.json({
    name: 'Fleet Ops Platform API',
    version: '5.0.0',
    description: 'AI-First Fleet Management System — RESTful API',
    baseUrl: '/api',
    authentication: {
      type: 'Bearer JWT',
      header: 'Authorization: Bearer <token>',
      endpoints: {
        login: 'POST /api/auth/login',
        register: 'POST /api/auth/register',
      },
    },
    endpoints: [
      { method: 'GET', path: '/api/health', description: 'System health check with database status', auth: false },
      { method: 'GET', path: '/api/dashboard', description: 'Aggregated dashboard data (locations, vehicles, drivers, orders, routes)', auth: false },
      { method: 'GET', path: '/api/docs', description: 'This API documentation', auth: false },
      // Auth
      { method: 'POST', path: '/api/auth/login', description: 'Authenticate user and receive JWT token', auth: false },
      { method: 'POST', path: '/api/auth/register', description: 'Register new user account', auth: false },
      { method: 'GET', path: '/api/auth/profile', description: 'Get current user profile', auth: true },
      // Vendors
      { method: 'GET', path: '/api/vendors', description: 'List all vendors with locations', auth: true },
      { method: 'GET', path: '/api/vendors/:id', description: 'Get vendor by ID with locations', auth: true },
      { method: 'POST', path: '/api/vendors', description: 'Create new vendor', auth: true, roles: ['SUPER_ADMIN'] },
      // Customers
      { method: 'GET', path: '/api/customers', description: 'List customers (supports ?search= fuzzy search)', auth: true },
      { method: 'GET', path: '/api/customers/:id', description: 'Get customer with locations and order history', auth: true },
      { method: 'POST', path: '/api/customers', description: 'Create new customer', auth: true },
      { method: 'PUT', path: '/api/customers/:id', description: 'Update customer', auth: true },
      // Orders
      { method: 'GET', path: '/api/orders', description: 'List orders (supports ?status= and ?vendor_location_id= filters)', auth: true },
      { method: 'GET', path: '/api/orders/:id', description: 'Get order with items and fulfillment records', auth: true },
      { method: 'POST', path: '/api/orders', description: 'Create new order with items (transactional)', auth: true },
      { method: 'PATCH', path: '/api/orders/:id/status', description: 'Update order status', auth: true },
      { method: 'POST', path: '/api/orders/:id/fulfill', description: 'Record fulfillment for order items', auth: true },
      // Routes
      { method: 'GET', path: '/api/routes', description: 'List routes (supports ?date= and ?status= filters)', auth: true },
      { method: 'GET', path: '/api/routes/:id', description: 'Get route with stops and events', auth: true },
      { method: 'POST', path: '/api/routes', description: 'Create new route', auth: true },
      { method: 'PATCH', path: '/api/routes/:id/status', description: 'Update route status', auth: true },
      { method: 'POST', path: '/api/routes/:id/stops', description: 'Add stops to route', auth: true },
      { method: 'PATCH', path: '/api/routes/:routeId/stops/:stopId', description: 'Update stop status/times', auth: true },
      { method: 'POST', path: '/api/routes/:id/events', description: 'Log route event', auth: true },
      // Drivers
      { method: 'GET', path: '/api/drivers/profile', description: 'Get driver profile and stats', auth: true, roles: ['DRIVER'] },
      { method: 'GET', path: '/api/drivers/performance', description: 'Get driver performance metrics', auth: true, roles: ['DRIVER'] },
      { method: 'GET', path: '/api/drivers/routes', description: 'Get driver assigned routes', auth: true, roles: ['DRIVER'] },
      { method: 'GET', path: '/api/drivers/earnings', description: 'Get driver earnings history', auth: true, roles: ['DRIVER'] },
      { method: 'GET', path: '/api/drivers/safety', description: 'Get driver safety score', auth: true, roles: ['DRIVER'] },
      // Analytics
      { method: 'GET', path: '/api/analytics/fleet', description: 'Fleet overview from materialized views', auth: true },
      { method: 'GET', path: '/api/analytics/drivers', description: 'Driver performance rankings', auth: true },
      { method: 'GET', path: '/api/analytics/vendors', description: 'Vendor financial summaries', auth: true },
      { method: 'GET', path: '/api/analytics/customers', description: 'Customer health / 360 data', auth: true },
      { method: 'GET', path: '/api/analytics/oos-report', description: 'Out-of-stock report', auth: true },
      { method: 'GET', path: '/api/analytics/daily-summary', description: 'Daily operational summary', auth: true },
      // Integrations
      { method: 'POST', path: '/api/integrations/verizon/sync', description: 'Trigger Verizon Connect telemetry sync', auth: true },
      { method: 'POST', path: '/api/integrations/routific/optimize', description: 'Trigger Routific route optimization', auth: true },
      { method: 'POST', path: '/api/integrations/airtable/sync', description: 'Trigger Airtable product/customer sync', auth: true },
      { method: 'POST', path: '/api/integrations/sheets/import', description: 'Trigger Google Sheets order import', auth: true },
    ],
    database: {
      engine: 'PostgreSQL 16+',
      extensions: ['pgvector', 'postgis', 'pg_cron', 'uuid-ossp', 'pg_trgm'],
      tables: 20,
      materializedViews: 4,
      rlsPolicies: 14,
    },
    integrations: [
      { name: 'Verizon Connect', purpose: 'Fleet telematics, GPS tracking, safety scoring' },
      { name: 'Routific', purpose: 'Vehicle routing problem (VRP) optimization' },
      { name: 'Airtable', purpose: 'Product catalog sync, customer data management' },
      { name: 'Google Sheets', purpose: 'Order import, daily reporting, status updates' },
      { name: 'OpenAI', purpose: 'Vector embeddings for semantic product/customer search' },
    ],
  });
});

// ---- Health Check ----
app.get('/api/health', async (req, res) => {
  try {
    const { query } = await import('./db.js');
    const dbResult = await query('SELECT NOW() as time, current_database() as db');
    res.json({
      status: 'healthy',
      version: '5.0.0',
      platform: 'Fleet Ops Platform',
      database: {
        connected: true,
        name: dbResult.rows[0]?.db,
        time: dbResult.rows[0]?.time,
      },
      uptime: process.uptime(),
    });
  } catch (err) {
    res.status(503).json({
      status: 'degraded',
      database: { connected: false, error: err.message },
    });
  }
});

// ---- Dashboard API (aggregated data for ops-cop frontend) ----
app.get('/api/dashboard', async (req, res) => {
  try {
    const { query } = await import('./db.js');
    const [vendors, vehicles, drivers, orders, routes] = await Promise.all([
      query('SELECT COUNT(*) as count FROM vendor_locations WHERE is_active = TRUE'),
      query('SELECT status, COUNT(*) as count FROM vehicles GROUP BY status'),
      query("SELECT COUNT(*) as count FROM users WHERE role = 'DRIVER' AND is_active = TRUE"),
      query("SELECT status, COUNT(*) as count FROM orders WHERE created_at > NOW() - INTERVAL '7 days' GROUP BY status"),
      query("SELECT status, COUNT(*) as count FROM routes WHERE date = CURRENT_DATE GROUP BY status"),
    ]);

    res.json({
      locations: parseInt(vendors.rows[0]?.count || 0),
      vehicles: vehicles.rows.reduce((acc, r) => { acc[r.status] = parseInt(r.count); return acc; }, {}),
      activeDrivers: parseInt(drivers.rows[0]?.count || 0),
      ordersThisWeek: orders.rows.reduce((acc, r) => { acc[r.status] = parseInt(r.count); return acc; }, {}),
      routesToday: routes.rows.reduce((acc, r) => { acc[r.status] = parseInt(r.count); return acc; }, {}),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- Error Handler ----
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error', message: err.message });
});

// ---- Create HTTP Server ----
const server = http.createServer(app);

// ---- WebSocket Server ----
const wss = new WebSocketServer({ server });

/**
 * Broadcast a message to all connected WebSocket clients.
 * @param {object} data - The event payload to broadcast.
 */
function broadcast(data) {
  const message = JSON.stringify(data);
  for (const client of wss.clients) {
    if (client.readyState === client.OPEN) {
      client.send(message);
    }
  }
}

// Handle new WebSocket connections
wss.on('connection', (ws) => {
  console.log('[WS] Client connected — total:', wss.clients.size);

  // Send a welcome message to the newly connected client
  ws.send(JSON.stringify({
    type: 'welcome',
    timestamp: new Date().toISOString(),
    data: {
      message: 'Connected to Fleet Ops Platform real-time stream',
      version: '5.0.0',
    },
  }));

  ws.on('close', () => {
    console.log('[WS] Client disconnected — total:', wss.clients.size);
  });
});

// ---- Simulated Fleet Event Broadcasting ----

/** Generate a random number between min and max (inclusive). */
function rand(min, max) {
  return Math.random() * (max - min) + min;
}

/** Pick a random element from an array. */
function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

const vehicleIds = ['VH-001', 'VH-002', 'VH-003', 'VH-004', 'VH-005', 'VH-006'];
const driverNames = ['Marcus Cole', 'Priya Sharma', 'DeShawn Williams', 'Lena Kowalski', 'James Ortega', 'Fatima Al-Rashid'];
const orderStatuses = ['picked_up', 'in_transit', 'out_for_delivery', 'arrived'];
const customerNames = ['Retail Club #4421', 'Green Grocer Market', 'Anchor Wholesale', 'Regional Foodservice', 'National Foods Hub', 'Grocery DC-12'];

function generateEvent() {
  const eventType = pick(['vehicle_position', 'order_status', 'delivery_complete', 'temp_alert']);
  const timestamp = new Date().toISOString();

  switch (eventType) {
    case 'vehicle_position': {
      const idx = Math.floor(Math.random() * vehicleIds.length);
      return {
        type: 'vehicle_position',
        timestamp,
        data: {
          vehicleId: vehicleIds[idx],
          driver: driverNames[idx],
          lat: rand(40.0, 42.0),
          lng: rand(-82.0, -80.0),
          speed: Math.round(rand(0, 65)),
          heading: Math.round(rand(0, 360)),
        },
      };
    }
    case 'order_status': {
      return {
        type: 'order_status',
        timestamp,
        data: {
          orderId: `ORD-${Math.floor(rand(10000, 99999))}`,
          status: pick(orderStatuses),
          vehicleId: pick(vehicleIds),
          customer: pick(customerNames),
          eta: new Date(Date.now() + rand(5, 90) * 60000).toISOString(),
        },
      };
    }
    case 'delivery_complete': {
      return {
        type: 'delivery_complete',
        timestamp,
        data: {
          orderId: `ORD-${Math.floor(rand(10000, 99999))}`,
          vehicleId: pick(vehicleIds),
          customer: pick(customerNames),
          itemsDelivered: Math.floor(rand(5, 120)),
          signedBy: pick(driverNames),
          durationMinutes: Math.round(rand(8, 45)),
        },
      };
    }
    case 'temp_alert': {
      const temp = rand(28, 55);
      return {
        type: 'temp_alert',
        timestamp,
        data: {
          vehicleId: pick(vehicleIds),
          zone: pick(['frozen', 'refrigerated', 'ambient']),
          currentTemp: Math.round(temp * 10) / 10,
          threshold: temp > 40 ? 40 : 32,
          severity: temp > 45 ? 'critical' : 'warning',
        },
      };
    }
  }
}

// Broadcast a simulated fleet event every 5 seconds
const eventInterval = setInterval(() => {
  if (wss.clients.size > 0) {
    const event = generateEvent();
    broadcast(event);
  }
}, 5000);

// Clean up interval on server close
server.on('close', () => {
  clearInterval(eventInterval);
});

// ---- Start Server ----
server.listen(PORT, () => {
  console.log(`
  ╔══════════════════════════════════════════════╗
  ║  Fleet Ops Platform — API v5.0   ║
  ║  Port: ${PORT}                                  ║
  ║  Environment: ${process.env.NODE_ENV || 'development'}                 ║
  ║  WebSocket: ws://localhost:${PORT}               ║
  ╚══════════════════════════════════════════════╝
  `);
});

export default app;
