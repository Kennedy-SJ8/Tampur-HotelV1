// SRP: Utilidades compartidas de infraestructura Node.js para Vercel Serverless Functions.

function getClientIp(req) {
  const fwd = req.headers && req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function createRateLimiter({ windowMs = 60_000, max = 25 } = {}) {
  const buckets = new Map();
  return {
    allow(ip) {
      const key = ip || 'unknown';
      const now = Date.now();
      const entry = buckets.get(key);
      if (!entry || now > entry.resetAt) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        if (buckets.size > 1000) {
          for (const [k, v] of buckets.entries()) {
            if (now > v.resetAt) buckets.delete(k);
          }
        }
        return true;
      }
      if (entry.count >= max) return false;
      entry.count += 1;
      return true;
    },
    reset() {
      buckets.clear();
    }
  };
}

function createTtlCache({ ttlMs = 24 * 60 * 60 * 1000, max = 500 } = {}) {
  const store = new Map();
  return {
    get(key) {
      const item = store.get(key);
      if (!item) return null;
      if (Date.now() > item.expiresAt) {
        store.delete(key);
        return null;
      }
      return item.data;
    },
    set(key, data) {
      if (store.size >= max) {
        const oldest = store.keys().next().value;
        if (oldest !== undefined) store.delete(oldest);
      }
      store.set(key, { data, expiresAt: Date.now() + ttlMs });
    },
    clear() {
      store.clear();
    }
  };
}

function applyApiHeaders(res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

module.exports = {
  getClientIp,
  createRateLimiter,
  createTtlCache,
  applyApiHeaders
};
