import crypto from "node:crypto";
import { env } from "../config/env.js";

const JWT_HEADER_B64 = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
const ISSUER = "compteur-twingo-api";
const AUDIENCE = "compteur-twingo-web";

function signInput(data) {
  return crypto.createHmac("sha256", env.JWT_SECRET).update(data).digest("base64url");
}

export function signAccessToken(user) {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: user.id,
    usr: user.username,
    iss: ISSUER,
    aud: AUDIENCE,
    iat: now,
    exp: now + env.ACCESS_TOKEN_TTL_SEC,
    jti: crypto.randomUUID(),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signingInput = `${JWT_HEADER_B64}.${payloadB64}`;
  const signature = signInput(signingInput);
  return `${signingInput}.${signature}`;
}

export function verifyAccessToken(token) {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;

  // Vérification stricte de l'en-tête (prévient alg:none et confusion d'algorithme)
  let header;
  try {
    header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (header?.alg !== "HS256" || header?.typ !== "JWT") return null;

  const expectedSig = signInput(`${headerB64}.${payloadB64}`);
  const actualBuf = Buffer.from(sigB64);
  const expectedBuf = Buffer.from(expectedSig);
  if (actualBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(actualBuf, expectedBuf)) return null;

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  const now = Math.floor(Date.now() / 1000);
  if (
    payload.iss !== ISSUER ||
    payload.aud !== AUDIENCE ||
    typeof payload.sub !== "string" ||
    typeof payload.exp !== "number" ||
    payload.exp <= now
  ) {
    return null;
  }
  return payload;
}

export const COOKIE_NAMES = {
  access: "twingo_access",
  refresh: "twingo_refresh",
};

export function setAuthCookies(res, accessToken, refreshToken) {
  const base = {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: "/",
  };
  res.cookie(COOKIE_NAMES.access, accessToken, {
    ...base,
    maxAge: env.ACCESS_TOKEN_TTL_SEC * 1000,
  });
  res.cookie(COOKIE_NAMES.refresh, refreshToken, {
    ...base,
    path: "/api/auth",
    maxAge: env.REFRESH_TOKEN_TTL_SEC * 1000,
  });
}

export function clearAuthCookies(res) {
  const base = {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
  };
  res.clearCookie(COOKIE_NAMES.access, { ...base, path: "/" });
  res.clearCookie(COOKIE_NAMES.refresh, { ...base, path: "/api/auth" });
}
