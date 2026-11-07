/**
 * Database Connection Pool
 * PostgreSQL with RLS session variable injection
 */
import pg from 'pg';

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://localhost:5432/fleetops',
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  console.error('Unexpected pool error:', err);
});

/**
 * Execute a query with RLS context.
 * Injects app.current_* session variables before running the query.
 */
export async function queryWithRLS(sql, params = [], user = null) {
  const client = await pool.connect();
  try {
    if (user) {
      await client.query(`SET LOCAL app.current_user_id = '${user.id}'`);
      await client.query(`SET LOCAL app.current_role = '${user.role}'`);
      if (user.fleet_id) await client.query(`SET LOCAL app.current_fleet_id = '${user.fleet_id}'`);
      if (user.vendor_id) await client.query(`SET LOCAL app.current_vendor_id = '${user.vendor_id}'`);
    }
    const result = await client.query(sql, params);
    return result;
  } finally {
    client.release();
  }
}

/**
 * Execute a simple query without RLS context.
 */
export async function query(sql, params = []) {
  return pool.query(sql, params);
}

/**
 * Get a client for transactions.
 */
export async function getClient() {
  return pool.connect();
}

export default pool;
