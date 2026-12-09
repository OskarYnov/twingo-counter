import http from "node:http";
import compression from "compression";
import cookieParser from "cookie-parser";
import express from "express";
import { env } from "./config/env.js";
import { initDatabase } from "./db/database.js";
import { globalLimiter } from "./middleware/rateLimit.js";
import {
  corsMiddleware,
  csrfProtection,
  errorHandler,
  securityHeaders,
} from "./middleware/security.js";
import { DEFAULT_RULES, TWINGO_COLORS } from "./rules/catalog.js";
import authRouter from "./routes/auth.js";
import { createRoomsRouter } from "./routes/rooms.js";
import uploadsRouter from "./routes/uploads.js";
import usersRouter from "./routes/users.js";
import { attachSocketServer } from "./sockets/index.js";

export function createApp({ dbPath = env.DB_PATH } = {}) {
  initDatabase(dbPath);

  const app = express();
  app.disable("x-powered-by");
  if (env.TRUST_PROXY) {
    app.set("trust proxy", 1);
  }

  // 1. En-têtes sécurité, compression Gzip/Brotli, CORS strict, limite de taille JSON
  app.use(securityHeaders());
  app.use(compression());
  app.use(corsMiddleware());
  app.use(cookieParser());
  app.use(express.json({ limit: "64kb" }));

  // 2. Rate limiting global & protection CSRF sur les endpoints API
  app.use("/api", globalLimiter);
  app.use("/api", csrfProtection);

  // 3. Socket.io authentifié
  const httpServer = http.createServer(app);
  const realtime = attachSocketServer(httpServer);

  // 4. Health check & métadonnées publiques (catalogue des règles par défaut)
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "compteur-twingo-api", timestamp: Date.now() });
  });

  app.get("/api/rules/catalog", (_req, res) => {
    res.json({ rules: DEFAULT_RULES, colors: TWINGO_COLORS });
  });

  // 5. Routes métier
  app.use("/api/auth", authRouter);
  app.use("/api/users", usersRouter);
  app.use("/api/rooms", createRoomsRouter(realtime));
  app.use("/api/uploads", uploadsRouter);

  // 6. 404 & gestionnaire d'erreurs centralisé
  app.use((_req, res) => {
    res.status(404).json({ error: "Route introuvable" });
  });
  app.use(errorHandler);

  return { app, httpServer, io: realtime.io };
}
