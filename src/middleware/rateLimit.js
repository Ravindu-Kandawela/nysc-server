'use strict';

/**
 * Lightweight zero-dependency sliding-window rate limiter.
 */
function createRateLimiter({ windowMs = 60000, max = 60, keyGenerator, message = 'Too many requests, please try again later.' } = {}) {
  const hits = new Map();

  // Periodic cleanup to avoid unbounded memory growth
  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of hits.entries()) {
      const active = timestamps.filter(ts => ts > cutoff);
      if (active.length === 0) {
        hits.delete(key);
      } else {
        hits.set(key, active);
      }
    }
  }, Math.max(windowMs, 60000));
  if (cleanupTimer.unref) cleanupTimer.unref();

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const cutoff = now - windowMs;
    const key = keyGenerator ? keyGenerator(req) : (req.ip || 'unknown');
    const existing = hits.get(key) || [];
    const active = existing.filter(ts => ts > cutoff);

    res.setHeader('X-RateLimit-Limit', String(max));

    if (active.length >= max) {
      const retryAfterSec = Math.max(1, Math.ceil((active[0] + windowMs - now) / 1000));
      res.setHeader('X-RateLimit-Remaining', '0');
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({ error: message, retry_after_seconds: retryAfterSec });
    }

    active.push(now);
    hits.set(key, active);
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - active.length)));
    next();
  };
}

module.exports = { createRateLimiter };
