'use strict';
const crypto = require('crypto');
const db = require('../db');

function hashApiKey(rawKey) {
  return crypto.createHash('sha256').update(String(rawKey || '')).digest('hex');
}

function generateApiKey() {
  const raw = 'fpk_' + crypto.randomBytes(32).toString('hex');
  return {
    rawKey: raw,
    keyHash: hashApiKey(raw),
    keyPrefix: raw.slice(0, 12)
  };
}

function timingSafeHexEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

/**
 * Authenticates the local fingerprint-sync-service using:
 *   - HTTPS check in production (unless ALLOW_INSECURE_FINGERPRINT_HTTP=true)
 *   - X-Device-Id (or req.body.device_id)
 *   - Authorization: Bearer <api_key> or X-Api-Key: <api_key>
 */
async function requireDeviceAuth(req, res, next) {
  try {
    const isProd = process.env.NODE_ENV === 'production';
    const allowHttp = process.env.ALLOW_INSECURE_FINGERPRINT_HTTP === 'true';
    if (isProd && !allowHttp) {
      const proto = req.headers['x-forwarded-proto'];
      const isHttps = req.secure || (typeof proto === 'string' && proto.split(',')[0].trim() === 'https');
      if (!isHttps) {
        return res.status(403).json({ error: 'HTTPS is required for fingerprint synchronization' });
      }
    }

    const deviceCode = String(
      req.headers['x-device-id'] ||
      (req.body && req.body.device_id) ||
      (req.query && req.query.device_id) ||
      ''
    ).trim();

    let rawKey = '';
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      rawKey = authHeader.slice(7).trim();
    } else if (req.headers['x-api-key']) {
      rawKey = String(req.headers['x-api-key']).trim();
    }

    if (!deviceCode || !rawKey) {
      return res.status(401).json({ error: 'Device ID and API key are required' });
    }

    const [rows] = await db.query(
      'SELECT * FROM fingerprint_devices WHERE device_code = ? LIMIT 1',
      [deviceCode]
    );
    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid device credentials' });
    }

    const device = rows[0];
    if (!device.is_active) {
      return res.status(403).json({ error: 'Fingerprint device is disabled' });
    }

    const providedHash = hashApiKey(rawKey);
    if (!timingSafeHexEqual(providedHash, device.api_key_hash)) {
      return res.status(401).json({ error: 'Invalid device credentials' });
    }

    req.device = device;
    next();
  } catch (err) {
    console.error('Device auth error:', err);
    res.status(500).json({ error: 'Device authentication failed' });
  }
}

module.exports = {
  hashApiKey,
  generateApiKey,
  requireDeviceAuth
};
