import rateLimit from "express-rate-limit";
import { env } from "../config/env.js";

function makeLimiter({ windowMs, max, message }) {
  return rateLimit({
    windowMs,
    max: env.IS_TEST ? max * 50 : max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: message },
  });
}

export const globalLimiter = makeLimiter({
  windowMs: 60 * 1000,
  max: 150,
  message: "Trop de requêtes, ralentis un peu sur l'accélérateur.",
});

export const authLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: "Trop de tentatives de connexion. Réessaie dans quelques minutes.",
});

export const roomJoinLimiter = makeLimiter({
  windowMs: 10 * 60 * 1000,
  max: 20,
  message: "Trop de tentatives d'accès aux salles. Réessaie plus tard.",
});

export const uploadLimiter = makeLimiter({
  windowMs: 5 * 60 * 1000,
  max: 30,
  message: "Trop d'uploads de photos en peu de temps.",
});

/**
 * Token-bucket léger par socket pour prévenir le flood WebSocket.
 */
export function createSocketRateLimiter({ capacity = 25, refillPerSec = 5 } = {}) {
  const buckets = new WeakMap();
  return function consume(socket, cost = 1) {
    if (env.IS_TEST) return true;
    const now = Date.now();
    let bucket = buckets.get(socket);
    if (!bucket) {
      bucket = { tokens: capacity, last: now };
      buckets.set(socket, bucket);
    }
    const elapsed = (now - bucket.last) / 1000;
    bucket.tokens = Math.min(capacity, bucket.tokens + elapsed * refillPerSec);
    bucket.last = now;
    if (bucket.tokens < cost) return false;
    bucket.tokens -= cost;
    return true;
  };
}
