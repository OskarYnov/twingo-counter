import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { Router } from "express";
import { env } from "../config/env.js";
import { getDb } from "../db/database.js";
import { requireAuth } from "../middleware/auth.js";
import { uploadLimiter } from "../middleware/rateLimit.js";
import { detectImageType } from "../security/magicBytes.js";
import { assertRoomMember } from "../services/roomService.js";

const router = Router();

// Stockage en mémoire temporaire pour inspecter les magic bytes AVANT toute écriture disque
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_UPLOAD_BYTES,
    files: 1,
  },
});

const SAFE_FILENAME_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/i;
const MIME_BY_EXT = {
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

// POST /api/uploads/:roomCode — upload authentifié, réservé aux membres de la salle
router.post("/:roomCode", requireAuth, uploadLimiter, upload.single("photo"), (req, res, next) => {
  try {
    const { room } = assertRoomMember(req.params.roomCode, req.user.id);
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: "Aucune image reçue" });
    }

    const detected = detectImageType(req.file.buffer);
    if (!detected) {
      return res.status(415).json({
        error: "Format d'image non supporté (uniquement JPEG, PNG ou WebP valides)",
      });
    }

    const filename = `${crypto.randomUUID()}${detected.ext}`;
    const targetPath = path.join(env.UPLOAD_DIR, filename);
    fs.writeFileSync(targetPath, req.file.buffer, { mode: 0o640 });

    getDb()
      .prepare(
        `INSERT INTO pending_uploads (filename, user_id, room_id, mime_type, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(filename, req.user.id, room.id, detected.mime, Date.now());

    res.status(201).json({
      filename,
      url: `/api/uploads/${filename}`,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/uploads/:filename — sert la photo UNIQUEMENT aux membres de la salle propriétaire (anti-IDOR)
router.get("/:filename", requireAuth, (req, res) => {
  const filename = String(req.params.filename || "");
  if (!SAFE_FILENAME_RE.test(filename)) {
    return res.status(400).json({ error: "Nom de fichier invalide" });
  }

  const db = getDb();
  const access = db
    .prepare(
      `SELECT 1 FROM captures c
       JOIN room_members rm ON rm.room_id = c.room_id
       WHERE c.photo_filename = ? AND rm.user_id = ?
       UNION
       SELECT 1 FROM pending_uploads pu
       JOIN room_members rm ON rm.room_id = pu.room_id
       WHERE pu.filename = ? AND rm.user_id = ?
       LIMIT 1`
    )
    .get(filename, req.user.id, filename, req.user.id);

  if (!access) {
    return res.status(404).json({ error: "Photo introuvable" });
  }

  const fullPath = path.join(env.UPLOAD_DIR, path.basename(filename));
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ error: "Photo introuvable" });
  }

  const ext = path.extname(filename).toLowerCase();
  res.setHeader("Content-Type", MIME_BY_EXT[ext] || "application/octet-stream");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'");
  res.setHeader("Cache-Control", "private, max-age=86400, immutable");
  fs.createReadStream(fullPath).pipe(res);
});

export default router;
