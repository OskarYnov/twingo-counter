import { getDb } from "../db/database.js";
import { COOKIE_NAMES, verifyAccessToken } from "../security/tokens.js";

export function extractAccessTokenFromReq(req) {
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.startsWith("Bearer ")) {
    return auth.slice(7).trim();
  }
  return req.cookies?.[COOKIE_NAMES.access] || null;
}

export function parseCookiesHeader(cookieHeader = "") {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function authenticateUserFromToken(token) {
  const payload = verifyAccessToken(token);
  if (!payload) return null;
  const user = getDb()
    .prepare("SELECT id, username, email, favorite_color, created_at, updated_at FROM users WHERE id = ?")
    .get(payload.sub);
  return user || null;
}

export function requireAuth(req, res, next) {
  const token = extractAccessTokenFromReq(req);
  if (!token) {
    return res.status(401).json({ error: "Authentification requise" });
  }
  const user = authenticateUserFromToken(token);
  if (!user) {
    return res.status(401).json({ error: "Session expirée ou invalide" });
  }
  req.user = user;
  next();
}
