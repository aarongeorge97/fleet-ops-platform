/**
 * Authentication Middleware
 * JWT-based auth with RLS context extraction
 */
import jwt from 'jsonwebtoken';
import { query } from '../db.js';

// No hardcoded fallback: a known default secret lets anyone mint valid tokens.
// In development an ephemeral per-process secret is generated instead.
import { randomBytes } from 'node:crypto';
const JWT_SECRET = process.env.JWT_SECRET || (() => {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be set in production');
  }
  return randomBytes(32).toString('hex');
})();

/**
 * Verify JWT token and attach user to request
 */
export function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const token = authHeader.substring(7);
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload; // { id, email, role, fleet_id, vendor_id, vendor_location_id }
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

/**
 * Require specific role(s)
 */
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: `Required role: ${roles.join(' or ')}` });
    }
    next();
  };
}

/**
 * Generate JWT token for a user
 */
export function generateToken(user) {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      fleet_id: user.fleet_id,
      vendor_id: user.vendor_id,
      vendor_location_id: user.vendor_location_id,
    },
    JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRY || '24h' }
  );
}

/**
 * Dev-only: bypass auth and use a default super admin user
 */
export function devAuth(req, res, next) {
  // Requires BOTH NODE_ENV=development and an explicit opt-in, so a mis-set
  // NODE_ENV alone can never turn this into an open admin door.
  if (process.env.NODE_ENV === 'development' && process.env.ALLOW_DEV_AUTH === 'true' && !req.headers.authorization) {
    req.user = {
      id: 'e1000000-0000-0000-0000-000000000001',
      email: 'admin@fleetops.example',
      role: 'SUPER_ADMIN',
      fleet_id: null,
      vendor_id: 'a1000000-0000-0000-0000-000000000002',
      vendor_location_id: null,
    };
    return next();
  }
  authenticate(req, res, next);
}
