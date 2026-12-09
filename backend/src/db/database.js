import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { env } from "../config/env.js";

let dbInstance = null;

export function initDatabase(dbPath = env.DB_PATH) {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  fs.mkdirSync(env.UPLOAD_DIR, { recursive: true });

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      favorite_color TEXT NOT NULL DEFAULT 'indien',
      failed_login_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      family_id TEXT NOT NULL,
      user_agent TEXT,
      expires_at INTEGER NOT NULL,
      revoked_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_family ON sessions(family_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      password_hash TEXT NOT NULL,
      require_photo INTEGER NOT NULL DEFAULT 0,
      rules_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rooms_code ON rooms(code);
    CREATE INDEX IF NOT EXISTS idx_rooms_owner ON rooms(owner_id);

    CREATE TABLE IF NOT EXISTS room_members (
      room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      color TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (room_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_room_members_user ON room_members(user_id);

    CREATE TABLE IF NOT EXISTS captures (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rule_id TEXT NOT NULL,
      rule_label TEXT NOT NULL,
      streak_count INTEGER,
      points REAL NOT NULL,
      photo_filename TEXT,
      note TEXT,
      status TEXT NOT NULL DEFAULT 'valid',
      contested_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      eligible_voters_json TEXT,
      vote_deadline INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_captures_room_created ON captures(room_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_captures_room_user_status ON captures(room_id, user_id, status);

    CREATE TABLE IF NOT EXISTS capture_votes (
      capture_id TEXT NOT NULL REFERENCES captures(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      vote TEXT NOT NULL CHECK (vote IN ('keep', 'reject')),
      created_at INTEGER NOT NULL,
      PRIMARY KEY (capture_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS pending_uploads (
      filename TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      mime_type TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pending_uploads_created ON pending_uploads(created_at);
  `);

  dbInstance = db;
  return db;
}

export function getDb() {
  if (!dbInstance) {
    throw new Error("Base de données non initialisée");
  }
  return dbInstance;
}

export function closeDatabase() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function cleanupExpiredData() {
  if (!dbInstance) return;
  const now = Date.now();
  // Supprime les sessions expirées depuis plus de 24h
  dbInstance.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now - 24 * 60 * 60 * 1000);

  // Supprime les uploads orphelins (> 20 min non rattachés à une capture)
  const cutoff = now - 20 * 60 * 1000;
  const orphans = dbInstance
    .prepare("SELECT filename FROM pending_uploads WHERE created_at < ?")
    .all(cutoff);
  if (orphans.length > 0) {
    const delStmt = dbInstance.prepare("DELETE FROM pending_uploads WHERE filename = ?");
    for (const row of orphans) {
      delStmt.run(row.filename);
      const safeName = path.basename(row.filename);
      fs.unlink(path.join(env.UPLOAD_DIR, safeName), () => {});
    }
  }
}
