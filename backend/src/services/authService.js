import crypto from "node:crypto";
import { env } from "../config/env.js";
import { getDb } from "../db/database.js";
import {
  dummyPasswordVerify,
  hashPassword,
  needsRehash,
  randomToken,
  sha256Hex,
  verifyPassword,
} from "../security/crypto.js";
import { signAccessToken } from "../security/tokens.js";

const MAX_FAILED_LOGINS = 6;
const LOCKOUT_MS = 10 * 60 * 1000; // 10 minutes

export function publicUser(row) {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    favoriteColor: row.favorite_color,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function createSession(user, userAgent = "", familyId = null) {
  const db = getDb();
  const refreshToken = randomToken(48);
  const now = Date.now();
  const sessionId = crypto.randomUUID();
  const fam = familyId || crypto.randomUUID();

  db.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, family_id, user_agent, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    sessionId,
    user.id,
    sha256Hex(refreshToken),
    fam,
    String(userAgent || "").slice(0, 180),
    now + env.REFRESH_TOKEN_TTL_SEC * 1000,
    now
  );

  const accessToken = signAccessToken(user);
  return { accessToken, refreshToken };
}

export async function registerUser({ username, email, password, favoriteColor }, userAgent) {
  const db = getDb();
  const existing = db
    .prepare("SELECT id, username, email FROM users WHERE email = ? OR username = ?")
    .get(email, username);

  if (existing) {
    const field = existing.email.toLowerCase() === email.toLowerCase() ? "email" : "pseudo";
    const err = new Error(`Ce ${field} est déjà utilisé`);
    err.status = 409;
    err.expose = true;
    throw err;
  }

  const passwordHash = await hashPassword(password);
  const now = Date.now();
  const id = crypto.randomUUID();

  db.prepare(
    `INSERT INTO users (id, username, email, password_hash, favorite_color, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, username, email, passwordHash, favoriteColor || "indien", now, now);

  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  const tokens = createSession(user, userAgent);
  return { user: publicUser(user), ...tokens };
}

export async function loginUser({ identifier, password }, userAgent) {
  const db = getDb();
  const normalized = identifier.trim();
  const user = db
    .prepare("SELECT * FROM users WHERE email = ? OR username = ?")
    .get(normalized.toLowerCase(), normalized);

  if (!user) {
    await dummyPasswordVerify(password);
    const err = new Error("Identifiants incorrects");
    err.status = 401;
    err.expose = true;
    throw err;
  }

  const now = Date.now();
  if (user.locked_until && user.locked_until > now) {
    await dummyPasswordVerify(password);
    const mins = Math.ceil((user.locked_until - now) / 60000);
    const err = new Error(`Compte temporairement verrouillé. Réessaie dans ${mins} min.`);
    err.status = 423;
    err.expose = true;
    throw err;
  }

  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) {
    const attempts = (user.failed_login_attempts || 0) + 1;
    const lockedUntil = attempts >= MAX_FAILED_LOGINS ? now + LOCKOUT_MS : null;
    db.prepare(
      "UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?"
    ).run(lockedUntil ? 0 : attempts, lockedUntil, user.id);

    const err = new Error("Identifiants incorrects");
    err.status = 401;
    err.expose = true;
    throw err;
  }

  // Réinitialise le compteur d'échecs et met à jour le hash si les paramètres crypto ont évolué
  if (needsRehash(user.password_hash)) {
    const upgraded = await hashPassword(password);
    db.prepare(
      "UPDATE users SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?"
    ).run(upgraded, now, user.id);
  } else if (user.failed_login_attempts > 0 || user.locked_until) {
    db.prepare(
      "UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?"
    ).run(user.id);
  }

  const tokens = createSession(user, userAgent);
  return { user: publicUser(user), ...tokens };
}

/**
 * Rotation sécurisée de refresh token avec détection de réutilisation (voleur de token).
 */
export function refreshUserSession(refreshToken, userAgent) {
  if (!refreshToken || typeof refreshToken !== "string") {
    const err = new Error("Refresh token manquant");
    err.status = 401;
    err.expose = true;
    throw err;
  }

  const db = getDb();
  const hash = sha256Hex(refreshToken);
  const session = db.prepare("SELECT * FROM sessions WHERE token_hash = ?").get(hash);
  const now = Date.now();

  if (!session) {
    const err = new Error("Session invalide");
    err.status = 401;
    err.expose = true;
    throw err;
  }

  // Si un token déjà révoqué est représenté : compromission probable -> révoque toute la famille !
  if (session.revoked_at) {
    db.prepare("UPDATE sessions SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL").run(
      now,
      session.family_id
    );
    const err = new Error("Session révoquée par sécurité. Reconnecte-toi.");
    err.status = 401;
    err.expose = true;
    throw err;
  }

  if (session.expires_at <= now) {
    const err = new Error("Session expirée");
    err.status = 401;
    err.expose = true;
    throw err;
  }

  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(session.user_id);
  if (!user) {
    const err = new Error("Utilisateur introuvable");
    err.status = 401;
    err.expose = true;
    throw err;
  }

  db.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ?").run(now, session.id);
  const tokens = createSession(user, userAgent, session.family_id);
  return { user: publicUser(user), ...tokens };
}

export function revokeSessionByRefreshToken(refreshToken) {
  if (!refreshToken || typeof refreshToken !== "string") return;
  const db = getDb();
  db.prepare("UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL").run(
    Date.now(),
    sha256Hex(refreshToken)
  );
}

export function revokeAllUserSessions(userId) {
  const db = getDb();
  db.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").run(
    Date.now(),
    userId
  );
}
