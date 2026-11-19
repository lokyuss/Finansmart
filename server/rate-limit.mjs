// Proteção local por processo. Não confia em X-Forwarded-For enviado pelo cliente.
export function authRateLimit({ limit = 20, windowMs = 15 * 60 * 1000, now = Date.now } = {}) {
  const clients = new Map();
  return (req, res, next) => {
    const time = now();
    for (const [key, value] of clients) {
      if (value.until <= time) clients.delete(key);
    }
    const key = req.ip;
    let bucket = clients.get(key);
    if (!bucket && clients.size < 10000) {
      bucket = { count: 0, until: time + windowMs };
      clients.set(key, bucket);
    }
    if (!bucket || bucket.count >= limit) {
      res.set('Retry-After', String(Math.max(1, Math.ceil(((bucket?.until ?? time + windowMs) - time) / 1000))));
      return res.status(429).json({ error: 'Muitas tentativas de acesso. Aguarde alguns minutos e tente novamente.' });
    }
    bucket.count += 1;
    next();
  };
}
