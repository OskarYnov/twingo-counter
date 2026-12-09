import { env } from "../config/env.js";

function patternToRegex(pattern) {
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, "[^/]+");
  return new RegExp(`^${escaped}$`, "i");
}

function isValidHttpOrigin(origin) {
  try {
    const url = new URL(origin);
    return (url.protocol === "http:" || url.protocol === "https:") && Boolean(url.hostname);
  } catch {
    return false;
  }
}

/**
 * Vérifie si un en-tête Origin est autorisé pour CORS / CSRF / Socket.io.
 * Supporte :
 * - "*" (autorise toutes les origines http/https valides, réfléchi dynamiquement pour credentials: true)
 * - Origines exactes (ex: "https://twingo.mondomaine.fr")
 * - Wildcards (ex: "https://*.trycloudflare.com", "https://*.ngrok-free.app", "http://192.168.*:*")
 */
export function isOriginAllowed(origin, req = null) {
  if (!origin) return true;
  if (!isValidHttpOrigin(origin)) return false;

  if (env.CORS_ORIGINS.includes("*")) {
    return true;
  }

  for (const allowed of env.CORS_ORIGINS) {
    if (allowed === origin) return true;
    if (allowed.includes("*") && patternToRegex(allowed).test(origin)) {
      return true;
    }
  }

  // Même origine derrière un reverse proxy (Nginx, Caddy, Cloudflare, ngrok)
  if (req) {
    const host = req.headers?.["x-forwarded-host"] || req.headers?.host;
    const proto = (req.headers?.["x-forwarded-proto"] || req.protocol || "http").split(",")[0].trim();
    if (host && origin === `${proto}://${host}`) {
      return true;
    }
  }

  return false;
}
