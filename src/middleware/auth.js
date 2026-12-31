'use strict';
const jwt = require('jsonwebtoken');

function getAdminEmails() {
  const raw = process.env.ADMIN_EMAILS || 'ravindukandawela@gmail.com';
  return new Set(
    raw
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

function getRoleForEmail(email) {
  const norm = String(email || '').trim().toLowerCase();
  return getAdminEmails().has(norm) ? 'admin' : 'standard';
}

function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.split(' ')[1];
  }
  if (req.query && req.query.token) {
    return req.query.token;
  }
  return null;
}

function optionalAuth(req, res, next) {
  const token = extractToken(req);
  if (token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'nysc_teacher_records_secret_key_2026_super_secure');
      req.user = decoded;
    } catch (err) {
      // Ignored for print / public views
    }
  }
  next();
}

function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'nysc_teacher_records_secret_key_2026_super_secure');
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const role = req.user.role || getRoleForEmail(req.user.email);
  if (role !== 'admin') {
    return res.status(403).json({ error: 'Administrator privileges required' });
  }
  next();
}

module.exports = {
  requireAuth,
  optionalAuth,
  requireAdmin,
  getRoleForEmail,
  getAdminEmails
};
