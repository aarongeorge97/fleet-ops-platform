-- =============================================
-- Migration 001: PostgreSQL Extensions
-- FleetOps AI-First Fleet Management System
-- =============================================

-- pgvector: Vector embeddings for AI product matching & semantic search
CREATE EXTENSION IF NOT EXISTS vector;

-- PostGIS: Geospatial routing, geofencing, location tracking
CREATE EXTENSION IF NOT EXISTS postgis;

-- pg_cron: Scheduled jobs (route optimization at 5 PM, materialized view refresh)
-- Optional: only needed if you enable the schedules at the bottom of migration 010.
-- Skipped (with a notice) where the extension is not installed.
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron not available (%): continuing without scheduled jobs', SQLERRM;
END $$;

-- uuid-ossp: UUID generation (fallback for gen_random_uuid)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- pg_trgm: Fuzzy text matching for customer name resolution
CREATE EXTENSION IF NOT EXISTS pg_trgm;
