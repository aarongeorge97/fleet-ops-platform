#!/usr/bin/env node
/**
 * FleetOps Database Migration Runner
 * Usage:
 *   node database/migrate.js up      — Run all pending migrations
 *   node database/migrate.js seed    — Run seed data
 *   node database/migrate.js reset   — Drop all tables and re-run
 *   node database/migrate.js status  — Show migration status
 */

import pg from 'pg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://localhost:5432/fleetops';

const pool = new pg.Pool({ connectionString: DATABASE_URL });

async function ensureMigrationsTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id SERIAL PRIMARY KEY,
      filename TEXT NOT NULL UNIQUE,
      executed_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

async function getExecutedMigrations() {
  const { rows } = await pool.query('SELECT filename FROM _migrations ORDER BY id');
  return new Set(rows.map(r => r.filename));
}

function getMigrationFiles() {
  const dir = path.join(__dirname, 'migrations');
  return fs.readdirSync(dir)
    .filter(f => f.endsWith('.sql'))
    .sort();
}

async function runMigrations() {
  await ensureMigrationsTable();
  const executed = await getExecutedMigrations();
  const files = getMigrationFiles();
  let count = 0;

  for (const file of files) {
    if (executed.has(file)) {
      console.log(`  [SKIP] ${file} (already executed)`);
      continue;
    }

    const sql = fs.readFileSync(path.join(__dirname, 'migrations', file), 'utf-8');
    console.log(`  [RUN]  ${file}...`);
    try {
      await pool.query(sql);
      await pool.query('INSERT INTO _migrations (filename) VALUES ($1)', [file]);
      console.log(`  [OK]   ${file}`);
      count++;
    } catch (err) {
      console.error(`  [FAIL] ${file}: ${err.message}`);
      throw err;
    }
  }

  console.log(`\n${count} migration(s) applied.`);
}

async function runSeed() {
  const seedFile = path.join(__dirname, 'seeds', 'seed_data.sql');
  if (!fs.existsSync(seedFile)) {
    console.log('No seed file found.');
    return;
  }
  const sql = fs.readFileSync(seedFile, 'utf-8');
  console.log('  [SEED] Running seed data...');
  try {
    await pool.query(sql);
    console.log('  [OK]   Seed data applied.');
  } catch (err) {
    console.error(`  [FAIL] Seed: ${err.message}`);
    throw err;
  }
}

async function resetDatabase() {
  console.log('  [WARN] Dropping all tables...');
  await pool.query(`
    DO $$ DECLARE
      r RECORD;
    BEGIN
      FOR r IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public') LOOP
        EXECUTE 'DROP TABLE IF EXISTS public.' || quote_ident(r.tablename) || ' CASCADE';
      END LOOP;
      FOR r IN (SELECT matviewname FROM pg_matviews WHERE schemaname = 'public') LOOP
        EXECUTE 'DROP MATERIALIZED VIEW IF EXISTS public.' || quote_ident(r.matviewname) || ' CASCADE';
      END LOOP;
    END $$;
  `);
  console.log('  [OK]   All tables dropped.');
  await runMigrations();
  await runSeed();
}

async function showStatus() {
  await ensureMigrationsTable();
  const executed = await getExecutedMigrations();
  const files = getMigrationFiles();
  console.log('\nMigration Status:');
  for (const file of files) {
    const status = executed.has(file) ? '[DONE]' : '[PENDING]';
    console.log(`  ${status} ${file}`);
  }
}

async function main() {
  const command = process.argv[2] || 'up';
  console.log(`\nFleetOps Database Migration — ${command.toUpperCase()}`);
  console.log(`Database: ${DATABASE_URL.replace(/:[^:]*@/, ':***@')}\n`);

  try {
    switch (command) {
      case 'up':     await runMigrations(); break;
      case 'seed':   await runSeed(); break;
      case 'reset':  await resetDatabase(); break;
      case 'status': await showStatus(); break;
      default:
        console.log('Usage: node migrate.js [up|seed|reset|status]');
    }
  } catch (err) {
    console.error('\nMigration failed:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

main();
