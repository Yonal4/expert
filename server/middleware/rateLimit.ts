import type { Request, RequestHandler } from 'express';

interface RateLimitOptions {
  windowMs: number;
  max: number;
}

interface WindowState {
  count: number;
  resetAt: number;
}

/**
 * Small per-process limiter for early hardening.
 * Production deployments must use a shared store (for example Redis) so limits
 * apply across all Cloud Run instances.
 */
export function createInMemoryRateLimiter({ windowMs, max }: RateLimitOptions): RequestHandler {
  const requests = new Map<string, WindowState>();
  let operations = 0;

  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    let state = requests.get(key);

    if (!state || state.resetAt <= now) {
      state = { count: 0, resetAt: now + windowMs };
      requests.set(key, state);
    }

    state.count += 1;

    // Periodically discard expired keys so abandoned addresses do not accumulate.
    operations += 1;
    if (operations % 64 === 0) {
      for (const [candidate, candidateState] of requests) {
        if (candidateState.resetAt <= now) requests.delete(candidate);
      }
    }

    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, max - state.count)));
    res.setHeader('RateLimit-Reset', String(Math.ceil(state.resetAt / 1000)));

    if (state.count > max) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((state.resetAt - now) / 1000))));
      res.status(429).json({ error: 'Too many requests. Please try again later.' });
      return;
    }

    next();
  };
}
