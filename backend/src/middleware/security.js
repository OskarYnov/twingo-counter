import cors from "cors";
import helmet from "helmet";
import { env } from "../config/env.js";
import { isOriginAllowed } from "../security/origin.js";

export function securityHeaders() {
  return helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: "cross-origin" },
    referrerPolicy: { policy: "no-referrer" },
    frameguard: { action: "deny" },
    hsts: env.IS_PROD
      ? { maxAge: 31536000, includeSubDomains: true, preload: true }
      : false,
  });
}

export function corsMiddleware() {
  return cors({
    origin(origin, callback) {
      if (isOriginAllowed(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Origine CORS non autorisée"));
    },
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
    maxAge: 600,
  });
}

/**
 * Protection CSRF défense en profondeur pour les mutations authentifiées par cookie :
 * 1) Exige l'en-tête custom `X-Requested-With: TwingoApp` (un formulaire HTML cross-site ne peut pas l'ajouter)
 * 2) Vérifie `Origin` s'il est présent contre la liste blanche CORS_ORIGINS
 */
export function csrfProtection(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    return next();
  }
  const hasAuthHeader = typeof req.headers.authorization === "string" && req.headers.authorization.startsWith("Bearer ");
  if (hasAuthHeader) {
    return next();
  }
  const requestedWith = req.headers["x-requested-with"];
  if (requestedWith !== "TwingoApp") {
    return res.status(403).json({ error: "Requête bloquée par la protection CSRF" });
  }
  const origin = req.headers.origin;
  if (origin && !isOriginAllowed(origin, req)) {
    return res.status(403).json({ error: "Origine non autorisée" });
  }
  next();
}

export function errorHandler(err, _req, res, _next) {
  if (err?.message === "Origine CORS non autorisée") {
    return res.status(403).json({ error: "Origine non autorisée" });
  }
  if (err?.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "Image trop volumineuse (max 5 Mo)" });
  }
  if (err?.type === "entity.too.large") {
    return res.status(413).json({ error: "Requête trop volumineuse" });
  }
  if (err?.name === "ZodError") {
    const first = err.issues?.[0]?.message || "Données invalides";
    return res.status(400).json({ error: first });
  }
  if (!env.IS_TEST) {
    console.error("[API ERROR]", err);
  }
  res.status(err?.status || 500).json({
    error: err?.expose ? err.message : "Erreur interne du serveur",
  });
}
