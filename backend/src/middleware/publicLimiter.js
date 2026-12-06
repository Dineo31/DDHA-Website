export function makeLimiter(max, windowMs = 60000) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, r] of hits) if (now > r.reset) hits.delete(k);
  }, 300000).unref();

  return (req, res, next) => {
    const now = Date.now();
    const rec = hits.get(req.ip) || { count: 0, reset: now + windowMs };
    if (now > rec.reset) { rec.count = 0; rec.reset = now + windowMs; }
    rec.count++;
    hits.set(req.ip, rec);
    if (rec.count > max) {
      return res.status(429).json({ error: 'Too many attempts. Please wait a minute.' });
    }
    next();
  };
}
