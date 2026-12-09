import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");

const NODE_ENV = process.env.NODE_ENV || "development";
const IS_PROD = NODE_ENV === "production";
const IS_TEST = NODE_ENV === "test";

function resolveSecret(envKey, minLen = 32) {
  const val = process.env[envKey];
  if (val && val.length >= minLen) return val;
  if (IS_PROD) {
    throw new Error(
      `[SECURITY] Variable d'environnement ${envKey} obligatoire en production (min ${minLen} caractères).`
    );
  }
  // En dev/test, on dérive un secret déterministe ou aléatoire éphémère
  if (IS_TEST) {
    return crypto.createHash("sha256").update(`test-secret-${envKey}`).digest("hex");
  }
  const ephemeral = crypto.randomBytes(32).toString("hex");
  console.warn(
    `[WARN] ${envKey} non défini : secret éphémère généré pour le dev (les sessions expireront au redémarrage).`
  );
  return ephemeral;
}

// Par défaut "*" autorise aussi les IP LAN, tunnels (ngrok, cloudflared...) et domaines externes.
// Pour restreindre en prod : CORS_ORIGINS=https://twingo.mondomaine.fr,https://*.vercel.app
const rawOrigins = process.env.CORS_ORIGINS || "*";
const CORS_ORIGINS = rawOrigins
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

export const env = {
  NODE_ENV,
  IS_PROD,
  IS_TEST,
  PORT: Number(process.env.PORT || 4000),
  HOST: process.env.HOST || "0.0.0.0",
  DATA_DIR: path.resolve(process.env.DATA_DIR || path.join(ROOT_DIR, "data")),
  DB_PATH: process.env.DB_PATH || path.join(path.resolve(process.env.DATA_DIR || path.join(ROOT_DIR, "data")), "twingo.db"),
  UPLOAD_DIR: path.resolve(process.env.UPLOAD_DIR || path.join(ROOT_DIR, "uploads")),
  JWT_SECRET: resolveSecret("JWT_SECRET"),
  PASSWORD_PEPPER: process.env.PASSWORD_PEPPER || "",
  CORS_ORIGINS,
  ACCESS_TOKEN_TTL_SEC: Number(process.env.ACCESS_TOKEN_TTL_SEC || 15 * 60), // 15 min
  REFRESH_TOKEN_TTL_SEC: Number(process.env.REFRESH_TOKEN_TTL_SEC || 14 * 24 * 60 * 60), // 14 jours
  VOTE_TIMEOUT_MS: Number(process.env.VOTE_TIMEOUT_MS || 2 * 60 * 1000),
  MAX_UPLOAD_BYTES: Number(process.env.MAX_UPLOAD_BYTES || 5 * 1024 * 1024), // 5 Mo
  TRUST_PROXY: process.env.TRUST_PROXY === "true" || IS_PROD,
  COOKIE_SECURE: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === "true" : IS_PROD,
  COOKIE_SAME_SITE: process.env.COOKIE_SAME_SITE || "lax",
};
