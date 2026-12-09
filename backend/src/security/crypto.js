import crypto from "node:crypto";
import { promisify } from "node:util";
import { env } from "../config/env.js";

const scryptAsync = promisify(crypto.scrypt);

/**
 * Cryptographie moderne pour les mots de passe (utilisateurs & rooms privées) :
 * - Algorithme : scrypt (KDF memory-hard recommandé OWASP, sans limite à 72 octets contrairement à bcrypt)
 * - Paramètres : N=32768 (2^15), r=8, p=1 (~32 MiB RAM par hash, résistant GPU/ASIC)
 * - Sel aléatoire CSPRNG 16 octets par secret
 * - Pepper HMAC-SHA256 optionnel côté serveur (défense en profondeur si la BDD fuite)
 * - Comparaison temps constant (crypto.timingSafeEqual)
 * - Format versionné PHC : $scrypt$N=32768,r=8,p=1$<saltB64>$<keyB64>
 */
const SCRYPT_PARAMS = env.IS_TEST
  ? { N: 4096, r: 8, p: 1, keyLen: 64, maxmem: 16 * 1024 * 1024 }
  : { N: 32768, r: 8, p: 1, keyLen: 64, maxmem: 64 * 1024 * 1024 };

function applyPepper(secret) {
  if (!env.PASSWORD_PEPPER) return Buffer.from(secret, "utf8");
  return crypto
    .createHmac("sha256", env.PASSWORD_PEPPER)
    .update(secret, "utf8")
    .digest();
}

export async function hashPassword(plainText) {
  const salt = crypto.randomBytes(16);
  const input = applyPepper(plainText);
  const derived = await scryptAsync(input, salt, SCRYPT_PARAMS.keyLen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
    maxmem: SCRYPT_PARAMS.maxmem,
  });
  return `$scrypt$N=${SCRYPT_PARAMS.N},r=${SCRYPT_PARAMS.r},p=${SCRYPT_PARAMS.p}$${salt.toString("base64")}$${Buffer.from(derived).toString("base64")}`;
}

export async function verifyPassword(plainText, encodedHash) {
  if (typeof plainText !== "string" || typeof encodedHash !== "string") {
    return false;
  }
  const parts = encodedHash.split("$");
  // ["", "scrypt", "N=...,r=...,p=...", "<salt>", "<key>"]
  if (parts.length !== 5 || parts[1] !== "scrypt") {
    return false;
  }
  const paramMap = Object.fromEntries(
    parts[2].split(",").map((kv) => {
      const [k, v] = kv.split("=");
      return [k, Number(v)];
    })
  );
  const { N, r, p } = paramMap;
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p) || N < 1024 || N > 131072) {
    return false;
  }
  const salt = Buffer.from(parts[3], "base64");
  const expected = Buffer.from(parts[4], "base64");
  if (salt.length < 16 || expected.length < 32) {
    return false;
  }
  const input = applyPepper(plainText);
  const derived = await scryptAsync(input, salt, expected.length, {
    N,
    r,
    p,
    maxmem: Math.max(64 * 1024 * 1024, 256 * r * N),
  });
  const derivedBuf = Buffer.from(derived);
  if (derivedBuf.length !== expected.length) return false;
  return crypto.timingSafeEqual(derivedBuf, expected);
}

// Hash factice exécuté quand l'utilisateur n'existe pas pour neutraliser les attaques par timing
let dummyHashPromise = null;
export async function dummyPasswordVerify(plainText = "dummy-password-for-timing") {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword("constant-time-dummy-secret-value");
  }
  const dummyHash = await dummyHashPromise;
  await verifyPassword(plainText, dummyHash);
}

export function needsRehash(encodedHash) {
  if (typeof encodedHash !== "string") return true;
  const expectedPrefix = `$scrypt$N=${SCRYPT_PARAMS.N},r=${SCRYPT_PARAMS.r},p=${SCRYPT_PARAMS.p}$`;
  return !encodedHash.startsWith(expectedPrefix);
}

export function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString("base64url");
}

const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sans O/0/I/1/L ambigus

export function generateRoomCode(length = 6) {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)];
  }
  return out;
}
