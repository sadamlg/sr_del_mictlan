const WINDOW_MS = 60_000;
const MAX_WRITES_PER_WINDOW = 300;

export function createVisitsWriteRateLimit({
  limit = MAX_WRITES_PER_WINDOW,
  windowMs = WINDOW_MS,
  now = Date.now,
} = {}) {
  const acceptedAt = [];
  let firstActiveIndex = 0;
  let lastTimestamp = 0;

  return (_request, response, next) => {
    const timestamp = Math.max(now(), lastTimestamp);
    lastTimestamp = timestamp;
    const cutoff = timestamp - windowMs;
    while (firstActiveIndex < acceptedAt.length && acceptedAt[firstActiveIndex] <= cutoff) firstActiveIndex += 1;

    if (firstActiveIndex > 0 && firstActiveIndex * 2 >= acceptedAt.length) {
      acceptedAt.splice(0, firstActiveIndex);
      firstActiveIndex = 0;
    }

    if (acceptedAt.length - firstActiveIndex >= limit) {
      const retryAfterMs = acceptedAt[firstActiveIndex] + windowMs - timestamp;
      response.set('Cache-Control', 'no-store');
      response.set('Retry-After', String(Math.max(1, Math.ceil(retryAfterMs / 1000))));
      return response.status(429).json({
        error: { code: 'RATE_LIMITED', message: 'El contador recibió demasiadas solicitudes. Inténtalo más tarde.' },
      });
    }

    acceptedAt.push(timestamp);
    return next();
  };
}
