/**
 * Auth Routes
 * POST /login — email + password login, returns JWT
 * POST /register — create new user (SUPER_ADMIN only)
 * GET /me — get current user profile
 */
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query } from '../db.js';
import { authenticate, requireRole, generateToken } from '../middleware/auth.js';

const router = Router();

/**
 * POST /login
 * Authenticate with email + password, receive a JWT token.
 */
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const result = await query(
      `SELECT id, email, password_hash, role, name, phone_number, avatar_url,
              vendor_id, vendor_location_id, fleet_id, is_active
       FROM users
       WHERE email = $1`,
      [email.toLowerCase().trim()]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const user = result.rows[0];

    if (!user.is_active) {
      return res.status(403).json({ error: 'Account is deactivated. Contact an administrator.' });
    }

    if (!user.password_hash) {
      return res.status(401).json({ error: 'Password login not configured for this account. Use SSO.' });
    }

    const passwordValid = await bcrypt.compare(password, user.password_hash);
    if (!passwordValid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    // Update last login timestamp
    await query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);

    const token = generateToken(user);

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        phone_number: user.phone_number,
        avatar_url: user.avatar_url,
        vendor_id: user.vendor_id,
        vendor_location_id: user.vendor_location_id,
        fleet_id: user.fleet_id,
      },
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /register
 * Create a new user. Restricted to SUPER_ADMIN role.
 */
router.post('/register', authenticate, requireRole('SUPER_ADMIN'), async (req, res) => {
  try {
    const { email, password, name, role, phone_number, vendor_id, vendor_location_id, fleet_id } = req.body;

    if (!email || !password || !name || !role) {
      return res.status(400).json({ error: 'Email, password, name, and role are required' });
    }

    const validRoles = ['SUPER_ADMIN', 'VENDOR_ADMIN', 'FLEET_OWNER', 'DISPATCHER', 'DRIVER'];
    if (!validRoles.includes(role)) {
      return res.status(400).json({ error: `Invalid role. Must be one of: ${validRoles.join(', ')}` });
    }

    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }

    // Check for existing user
    const existing = await query('SELECT id FROM users WHERE email = $1', [email.toLowerCase().trim()]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'A user with this email already exists' });
    }

    const salt = await bcrypt.genSalt(12);
    const password_hash = await bcrypt.hash(password, salt);

    const result = await query(
      `INSERT INTO users (email, password_hash, name, role, phone_number, vendor_id, vendor_location_id, fleet_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, email, name, role, phone_number, vendor_id, vendor_location_id, fleet_id, created_at`,
      [email.toLowerCase().trim(), password_hash, name, role, phone_number || null, vendor_id || null, vendor_location_id || null, fleet_id || null]
    );

    res.status(201).json({ user: result.rows[0] });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /me
 * Return the current authenticated user's profile.
 */
router.get('/me', authenticate, async (req, res) => {
  try {
    const result = await query(
      `SELECT u.id, u.email, u.name, u.role, u.phone_number, u.avatar_url,
              u.vendor_id, u.vendor_location_id, u.fleet_id,
              u.driver_license_number, u.driver_license_expiry,
              u.assigned_vehicle_id, u.is_active, u.last_login_at,
              u.created_at, u.updated_at,
              v.name AS vendor_name,
              vl.name AS vendor_location_name,
              f.name AS fleet_name
       FROM users u
       LEFT JOIN vendors v ON u.vendor_id = v.id
       LEFT JOIN vendor_locations vl ON u.vendor_location_id = vl.id
       LEFT JOIN fleets f ON u.fleet_id = f.id
       WHERE u.id = $1`,
      [req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ user: result.rows[0] });
  } catch (err) {
    console.error('Get profile error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
