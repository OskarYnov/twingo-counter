import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { env } from "../config/env.js";
import { getDb } from "../db/database.js";
import {
  cloneDefaultRules,
  computeRulePoints,
  sanitizeRoomRules,
  TWINGO_COLORS,
} from "../rules/catalog.js";
import { generateRoomCode, hashPassword, verifyPassword } from "../security/crypto.js";

const COLOR_IDS = TWINGO_COLORS.map((c) => c.id);
const activeVoteTimers = new Map();

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  err.expose = true;
  return err;
}

function pickMemberColor(roomId, preferredColor) {
  const db = getDb();
  const used = new Set(
    db.prepare("SELECT color FROM room_members WHERE room_id = ?").all(roomId).map((r) => r.color)
  );
  if (preferredColor && COLOR_IDS.includes(preferredColor) && !used.has(preferredColor)) {
    return preferredColor;
  }
  return COLOR_IDS.find((c) => !used.has(c)) || COLOR_IDS[used.size % COLOR_IDS.length];
}

export function getRoomMembersWithScores(roomId, onlineUserIds = new Set()) {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT
         rm.user_id AS id,
         u.username,
         rm.color,
         rm.role,
         rm.joined_at AS joinedAt,
         COALESCE(SUM(CASE WHEN c.status != 'rejected' THEN c.points ELSE 0 END), 0) AS score,
         COUNT(CASE WHEN c.status != 'rejected' THEN 1 END) AS captureCount
       FROM room_members rm
       JOIN users u ON u.id = rm.user_id
       LEFT JOIN captures c ON c.room_id = rm.room_id AND c.user_id = rm.user_id
       WHERE rm.room_id = ?
       GROUP BY rm.user_id
       ORDER BY score DESC, rm.joined_at ASC`
    )
    .all(roomId);

  return rows.map((r) => ({
    id: r.id,
    username: r.username,
    color: r.color,
    role: r.role,
    isHost: r.role === "host",
    joinedAt: r.joinedAt,
    score: Math.round(Number(r.score) * 100) / 100,
    captureCount: Number(r.captureCount),
    online: onlineUserIds.has(r.id),
  }));
}

export function formatCaptureRow(row) {
  const db = getDb();
  let votes = null;
  let eligibleVoters = null;
  if (row.status === "contested") {
    const voteRows = db
      .prepare("SELECT user_id, vote FROM capture_votes WHERE capture_id = ?")
      .all(row.id);
    votes = Object.fromEntries(voteRows.map((v) => [v.user_id, v.vote]));
    eligibleVoters = row.eligible_voters_json ? JSON.parse(row.eligible_voters_json) : [];
  }
  return {
    id: row.id,
    roomId: row.room_id,
    userId: row.user_id,
    username: row.username,
    playerColor: row.player_color,
    ruleId: row.rule_id,
    ruleLabel: row.rule_label,
    streakCount: row.streak_count,
    points: Math.round(Number(row.points) * 100) / 100,
    photoUrl: row.photo_filename ? `/api/uploads/${row.photo_filename}` : null,
    note: row.note,
    status: row.status,
    contestedBy: row.contested_by,
    votes,
    eligibleVoters,
    voteDeadline: row.vote_deadline,
    createdAt: row.created_at,
  };
}

export function listRoomCaptures(roomId, { limit = 40, before = null } = {}) {
  const db = getDb();
  const safeLimit = Math.min(Math.max(Number(limit) || 40, 1), 100);
  const rows = before
    ? db
        .prepare(
          `SELECT c.*, u.username, COALESCE(rm.color, u.favorite_color) AS player_color
           FROM captures c
           JOIN users u ON u.id = c.user_id
           LEFT JOIN room_members rm ON rm.room_id = c.room_id AND rm.user_id = c.user_id
           WHERE c.room_id = ? AND c.created_at < ?
           ORDER BY c.created_at DESC
           LIMIT ?`
        )
        .all(roomId, Number(before), safeLimit)
    : db
        .prepare(
          `SELECT c.*, u.username, COALESCE(rm.color, u.favorite_color) AS player_color
           FROM captures c
           JOIN users u ON u.id = c.user_id
           LEFT JOIN room_members rm ON rm.room_id = c.room_id AND rm.user_id = c.user_id
           WHERE c.room_id = ?
           ORDER BY c.created_at DESC
           LIMIT ?`
        )
        .all(roomId, safeLimit);

  return rows.map(formatCaptureRow);
}

export function buildRoomDetail(roomRow, onlineUserIds = new Set()) {
  const members = getRoomMembersWithScores(roomRow.id, onlineUserIds);
  const captures = listRoomCaptures(roomRow.id, { limit: 40 });
  const totalPoints =
    Math.round(members.reduce((sum, m) => sum + m.score, 0) * 100) / 100;

  return {
    id: roomRow.id,
    code: roomRow.code,
    name: roomRow.name,
    ownerId: roomRow.owner_id,
    isPrivate: true,
    requirePhoto: Boolean(roomRow.require_photo),
    rules: JSON.parse(roomRow.rules_json),
    totalPoints,
    members,
    captures,
    createdAt: roomRow.created_at,
    updatedAt: roomRow.updated_at,
  };
}

export function assertRoomMember(code, userId) {
  const db = getDb();
  const cleanCode = String(code || "").trim().toUpperCase();
  const room = db.prepare("SELECT * FROM rooms WHERE code = ?").get(cleanCode);
  if (!room) throw httpError(404, "Salle introuvable");
  const membership = db
    .prepare("SELECT * FROM room_members WHERE room_id = ? AND user_id = ?")
    .get(room.id, userId);
  if (!membership) throw httpError(403, "Tu n'es pas membre de cette salle privée");
  return { room, membership };
}

export function listUserRooms(userId) {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT
         r.id, r.code, r.name, r.owner_id, r.require_photo, r.created_at, r.updated_at,
         rm.role, rm.color,
         (SELECT COUNT(*) FROM room_members m WHERE m.room_id = r.id) AS memberCount,
         COALESCE((SELECT SUM(CASE WHEN c.status != 'rejected' THEN c.points ELSE 0 END)
                   FROM captures c WHERE c.room_id = r.id), 0) AS totalPoints,
         COALESCE((SELECT SUM(CASE WHEN c.status != 'rejected' THEN c.points ELSE 0 END)
                   FROM captures c WHERE c.room_id = r.id AND c.user_id = ?), 0) AS myScore
       FROM room_members rm
       JOIN rooms r ON r.id = rm.room_id
       WHERE rm.user_id = ?
       ORDER BY r.updated_at DESC`
    )
    .all(userId, userId);

  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    isHost: r.role === "host",
    myColor: r.color,
    requirePhoto: Boolean(r.require_photo),
    memberCount: Number(r.memberCount),
    totalPoints: Math.round(Number(r.totalPoints) * 100) / 100,
    myScore: Math.round(Number(r.myScore) * 100) / 100,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function createPrivateRoom(user, { name, password, requirePhoto }) {
  const db = getDb();
  let code;
  do {
    code = generateRoomCode(6);
  } while (db.prepare("SELECT 1 FROM rooms WHERE code = ?").get(code));

  const passwordHash = await hashPassword(password);
  const roomId = crypto.randomUUID();
  const now = Date.now();
  const defaultRules = cloneDefaultRules();

  db.prepare(
    `INSERT INTO rooms (id, code, name, owner_id, password_hash, require_photo, rules_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    roomId,
    code,
    name,
    user.id,
    passwordHash,
    requirePhoto ? 1 : 0,
    JSON.stringify(defaultRules),
    now,
    now
  );

  const color = pickMemberColor(roomId, user.favorite_color);
  db.prepare(
    `INSERT INTO room_members (room_id, user_id, color, role, joined_at)
     VALUES (?, ?, ?, 'host', ?)`
  ).run(roomId, user.id, color, now);

  const room = db.prepare("SELECT * FROM rooms WHERE id = ?").get(roomId);
  return buildRoomDetail(room);
}

export async function joinPrivateRoom(user, { code, password }) {
  const db = getDb();
  const cleanCode = String(code || "").trim().toUpperCase();
  const room = db.prepare("SELECT * FROM rooms WHERE code = ?").get(cleanCode);

  if (!room) {
    throw httpError(404, "Salle introuvable ou mot de passe incorrect");
  }

  const alreadyMember = db
    .prepare("SELECT * FROM room_members WHERE room_id = ? AND user_id = ?")
    .get(room.id, user.id);

  if (!alreadyMember) {
    const validPwd = await verifyPassword(password, room.password_hash);
    if (!validPwd) {
      throw httpError(403, "Salle introuvable ou mot de passe incorrect");
    }
    const color = pickMemberColor(room.id, user.favorite_color);
    db.prepare(
      `INSERT INTO room_members (room_id, user_id, color, role, joined_at)
       VALUES (?, ?, ?, 'member', ?)`
    ).run(room.id, user.id, color, Date.now());
  }

  return buildRoomDetail(room);
}

export async function updateRoomSettings(code, userId, { name, requirePhoto, newPassword }) {
  const db = getDb();
  const { room, membership } = assertRoomMember(code, userId);
  if (membership.role !== "host") {
    throw httpError(403, "Seul l'hôte peut modifier les paramètres de la salle");
  }
  const nextName = name ?? room.name;
  const nextRequirePhoto = requirePhoto !== undefined ? (requirePhoto ? 1 : 0) : room.require_photo;
  const nextPasswordHash = newPassword ? await hashPassword(newPassword) : room.password_hash;
  const now = Date.now();

  db.prepare(
    `UPDATE rooms SET name = ?, require_photo = ?, password_hash = ?, updated_at = ? WHERE id = ?`
  ).run(nextName, nextRequirePhoto, nextPasswordHash, now, room.id);

  return db.prepare("SELECT * FROM rooms WHERE id = ?").get(room.id);
}

export function updateRoomRules(code, userId, rawRules) {
  const db = getDb();
  const { room, membership } = assertRoomMember(code, userId);
  if (membership.role !== "host") {
    throw httpError(403, "Seul l'hôte peut modifier les règles de la salle");
  }
  let sanitized;
  try {
    sanitized = sanitizeRoomRules(rawRules);
  } catch (e) {
    throw httpError(400, e.message);
  }
  db.prepare("UPDATE rooms SET rules_json = ?, updated_at = ? WHERE id = ?").run(
    JSON.stringify(sanitized),
    Date.now(),
    room.id
  );
  return { room: db.prepare("SELECT * FROM rooms WHERE id = ?").get(room.id), rules: sanitized };
}

export function addCapture(code, userId, { ruleId, streakCount, photoFilename, note }) {
  const db = getDb();
  const { room } = assertRoomMember(code, userId);
  const rules = JSON.parse(room.rules_json);
  const rule = rules.find((r) => r.id === ruleId);
  if (!rule || !rule.enabled) {
    throw httpError(400, "Règle inconnue ou désactivée dans cette salle");
  }

  let points;
  try {
    points = computeRulePoints(rule, streakCount);
  } catch (e) {
    throw httpError(400, e.message);
  }

  let verifiedPhoto = null;
  if (photoFilename) {
    // Vérifie que la photo a bien été uploadée par cet utilisateur pour cette salle
    const pending = db
      .prepare("SELECT * FROM pending_uploads WHERE filename = ? AND user_id = ? AND room_id = ?")
      .get(photoFilename, userId, room.id);
    if (!pending) {
      throw httpError(400, "Photo introuvable ou non autorisée pour cette salle");
    }
    verifiedPhoto = pending.filename;
    db.prepare("DELETE FROM pending_uploads WHERE filename = ?").run(verifiedPhoto);
  } else if (room.require_photo) {
    throw httpError(400, "Photo obligatoire dans cette salle : pas de preuve, pas de point !");
  }

  const captureId = crypto.randomUUID();
  const now = Date.now();

  db.prepare(
    `INSERT INTO captures (id, room_id, user_id, rule_id, rule_label, streak_count, points, photo_filename, note, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'valid', ?)`
  ).run(
    captureId,
    room.id,
    userId,
    rule.id,
    rule.label,
    rule.type === "exponential" ? Number(streakCount) : null,
    points,
    verifiedPhoto,
    note || null,
    now
  );

  db.prepare("UPDATE rooms SET updated_at = ? WHERE id = ?").run(now, room.id);

  const row = db
    .prepare(
      `SELECT c.*, u.username, COALESCE(rm.color, u.favorite_color) AS player_color
       FROM captures c
       JOIN users u ON u.id = c.user_id
       LEFT JOIN room_members rm ON rm.room_id = c.room_id AND rm.user_id = c.user_id
       WHERE c.id = ?`
    )
    .get(captureId);

  return { room, capture: formatCaptureRow(row) };
}

export function resolveCaptureVote(captureId, reason = "votes", onResolved = null) {
  const db = getDb();
  const capture = db.prepare("SELECT * FROM captures WHERE id = ?").get(captureId);
  if (!capture || capture.status !== "contested") return null;

  const timer = activeVoteTimers.get(captureId);
  if (timer) {
    clearTimeout(timer);
    activeVoteTimers.delete(captureId);
  }

  const votes = db.prepare("SELECT vote FROM capture_votes WHERE capture_id = ?").all(captureId);
  const rejects = votes.filter((v) => v.vote === "reject").length;
  const keeps = votes.filter((v) => v.vote === "keep").length;
  const rejected = rejects > keeps; // égalité => capture gardée

  const nextStatus = rejected ? "rejected" : "valid";
  db.prepare(
    `UPDATE captures
     SET status = ?, contested_by = NULL, eligible_voters_json = NULL, vote_deadline = NULL
     WHERE id = ?`
  ).run(nextStatus, captureId);
  db.prepare("DELETE FROM capture_votes WHERE capture_id = ?").run(captureId);

  const room = db.prepare("SELECT * FROM rooms WHERE id = ?").get(capture.room_id);
  const row = db
    .prepare(
      `SELECT c.*, u.username, COALESCE(rm.color, u.favorite_color) AS player_color
       FROM captures c
       JOIN users u ON u.id = c.user_id
       LEFT JOIN room_members rm ON rm.room_id = c.room_id AND rm.user_id = c.user_id
       WHERE c.id = ?`
    )
    .get(captureId);

  const formatted = formatCaptureRow(row);
  if (onResolved && room) {
    onResolved({ room, capture: formatted, rejected, reason });
  }
  return { room, capture: formatted, rejected, reason };
}

function maybeResolveVote(captureId, onResolved) {
  const db = getDb();
  const capture = db.prepare("SELECT * FROM captures WHERE id = ?").get(captureId);
  if (!capture || capture.status !== "contested") return null;

  const eligible = JSON.parse(capture.eligible_voters_json || "[]");
  const votes = db.prepare("SELECT vote FROM capture_votes WHERE capture_id = ?").all(captureId);
  const rejects = votes.filter((v) => v.vote === "reject").length;
  const keeps = votes.filter((v) => v.vote === "keep").length;
  const remaining = Math.max(0, eligible.length - votes.length);

  if (rejects > keeps + remaining || keeps >= rejects + remaining || remaining === 0) {
    return resolveCaptureVote(captureId, "votes", onResolved);
  }
  return null;
}

export function contestCapture(code, userId, captureId, onResolved = null) {
  const db = getDb();
  const { room } = assertRoomMember(code, userId);
  const capture = db
    .prepare("SELECT * FROM captures WHERE id = ? AND room_id = ?")
    .get(captureId, room.id);
  if (!capture) throw httpError(404, "Capture introuvable");
  if (capture.status !== "valid") throw httpError(400, "Cette capture a déjà été contestée ou jugée");
  if (capture.user_id === userId) {
    throw httpError(400, "Tu ne peux pas contester ta propre capture");
  }

  const eligible = db
    .prepare("SELECT user_id FROM room_members WHERE room_id = ? AND user_id != ?")
    .all(room.id, capture.user_id)
    .map((r) => r.user_id);

  if (eligible.length === 0) {
    throw httpError(400, "Aucun autre joueur pour voter");
  }

  const deadline = Date.now() + env.VOTE_TIMEOUT_MS;
  db.prepare(
    `UPDATE captures
     SET status = 'contested', contested_by = ?, eligible_voters_json = ?, vote_deadline = ?
     WHERE id = ?`
  ).run(userId, JSON.stringify(eligible), deadline, capture.id);

  db.prepare(
    `INSERT OR REPLACE INTO capture_votes (capture_id, user_id, vote, created_at)
     VALUES (?, ?, 'reject', ?)`
  ).run(capture.id, userId, Date.now());

  const timer = setTimeout(() => {
    resolveCaptureVote(capture.id, "timeout", onResolved);
  }, env.VOTE_TIMEOUT_MS);
  timer.unref?.();
  activeVoteTimers.set(capture.id, timer);

  const resolved = maybeResolveVote(capture.id, onResolved);
  if (resolved) {
    return { room, capture: resolved.capture, resolved };
  }

  const row = db
    .prepare(
      `SELECT c.*, u.username, COALESCE(rm.color, u.favorite_color) AS player_color
       FROM captures c
       JOIN users u ON u.id = c.user_id
       LEFT JOIN room_members rm ON rm.room_id = c.room_id AND rm.user_id = c.user_id
       WHERE c.id = ?`
    )
    .get(capture.id);

  return { room, capture: formatCaptureRow(row), resolved: null };
}

export function voteOnCapture(code, userId, captureId, vote, onResolved = null) {
  const db = getDb();
  const { room } = assertRoomMember(code, userId);
  const capture = db
    .prepare("SELECT * FROM captures WHERE id = ? AND room_id = ?")
    .get(captureId, room.id);
  if (!capture || capture.status !== "contested") {
    throw httpError(400, "Le vote est terminé ou introuvable");
  }
  const eligible = JSON.parse(capture.eligible_voters_json || "[]");
  if (!eligible.includes(userId)) {
    throw httpError(403, "Tu n'es pas autorisé à voter sur cette capture");
  }

  db.prepare(
    `INSERT OR REPLACE INTO capture_votes (capture_id, user_id, vote, created_at)
     VALUES (?, ?, ?, ?)`
  ).run(capture.id, userId, vote, Date.now());

  const resolved = maybeResolveVote(capture.id, onResolved);
  if (resolved) {
    return { room, capture: resolved.capture, resolved };
  }

  const row = db
    .prepare(
      `SELECT c.*, u.username, COALESCE(rm.color, u.favorite_color) AS player_color
       FROM captures c
       JOIN users u ON u.id = c.user_id
       LEFT JOIN room_members rm ON rm.room_id = c.room_id AND rm.user_id = c.user_id
       WHERE c.id = ?`
    )
    .get(capture.id);

  return { room, capture: formatCaptureRow(row), resolved: null };
}

export function leaveRoom(code, userId) {
  const db = getDb();
  const { room, membership } = assertRoomMember(code, userId);

  db.prepare("DELETE FROM room_members WHERE room_id = ? AND user_id = ?").run(room.id, userId);

  const remaining = db
    .prepare("SELECT user_id FROM room_members WHERE room_id = ? ORDER BY joined_at ASC")
    .all(room.id);

  if (remaining.length === 0) {
    deleteRoomFiles(room.id);
    db.prepare("DELETE FROM rooms WHERE id = ?").run(room.id);
    return { deleted: true, room };
  }

  // Transfert automatique du rôle hôte si l'hôte quitte
  if (membership.role === "host") {
    const newHostId = remaining[0].user_id;
    db.prepare("UPDATE room_members SET role = 'host' WHERE room_id = ? AND user_id = ?").run(
      room.id,
      newHostId
    );
    db.prepare("UPDATE rooms SET owner_id = ?, updated_at = ? WHERE id = ?").run(
      newHostId,
      Date.now(),
      room.id
    );
  }

  return { deleted: false, room };
}

export function deleteRoom(code, userId) {
  const db = getDb();
  const { room, membership } = assertRoomMember(code, userId);
  if (membership.role !== "host") {
    throw httpError(403, "Seul l'hôte peut supprimer la salle");
  }
  deleteRoomFiles(room.id);
  db.prepare("DELETE FROM rooms WHERE id = ?").run(room.id);
  return { room };
}

function deleteRoomFiles(roomId) {
  const db = getDb();
  const files = [
    ...db
      .prepare("SELECT photo_filename AS f FROM captures WHERE room_id = ? AND photo_filename IS NOT NULL")
      .all(roomId),
    ...db.prepare("SELECT filename AS f FROM pending_uploads WHERE room_id = ?").all(roomId),
  ];
  for (const { f } of files) {
    const safeName = path.basename(f);
    fs.unlink(path.join(env.UPLOAD_DIR, safeName), () => {});
  }
}

export function clearAllVoteTimers() {
  for (const timer of activeVoteTimers.values()) {
    clearTimeout(timer);
  }
  activeVoteTimers.clear();
}
