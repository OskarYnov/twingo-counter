import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import { env } from "../config/env.js";
import { getDb } from "../db/database.js";
import { requireAuth } from "../middleware/auth.js";
import { authLimiter } from "../middleware/rateLimit.js";
import { hashPassword, verifyPassword } from "../security/crypto.js";
import { clearAuthCookies } from "../security/tokens.js";
import { publicUser, revokeAllUserSessions } from "../services/authService.js";
import {
  changePasswordSchema,
  deleteAccountSchema,
  updateProfileSchema,
} from "../validation/schemas.js";

const router = Router();

// READ : profil courant + statistiques globales de l'utilisateur
router.get("/me", requireAuth, (req, res) => {
  const db = getDb();
  const stats = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM room_members WHERE user_id = ?) AS roomsCount,
         COUNT(CASE WHEN status != 'rejected' THEN 1 END) AS totalCaptures,
         COALESCE(SUM(CASE WHEN status != 'rejected' THEN points ELSE 0 END), 0) AS totalPoints
       FROM captures
       WHERE user_id = ?`
    )
    .get(req.user.id, req.user.id);

  res.json({
    user: publicUser(req.user),
    stats: {
      roomsCount: Number(stats.roomsCount || 0),
      totalCaptures: Number(stats.totalCaptures || 0),
      totalPoints: Math.round(Number(stats.totalPoints || 0) * 100) / 100,
    },
  });
});

// UPDATE : mise à jour du profil (pseudo, email, couleur Twingo préférée)
router.patch("/me", requireAuth, (req, res, next) => {
  try {
    const data = updateProfileSchema.parse(req.body);
    const db = getDb();

    if (data.email && data.email.toLowerCase() !== req.user.email.toLowerCase()) {
      const taken = db
        .prepare("SELECT id FROM users WHERE email = ? AND id != ?")
        .get(data.email, req.user.id);
      if (taken) {
        return res.status(409).json({ error: "Cet email est déjà utilisé" });
      }
    }
    if (data.username && data.username.toLowerCase() !== req.user.username.toLowerCase()) {
      const taken = db
        .prepare("SELECT id FROM users WHERE username = ? AND id != ?")
        .get(data.username, req.user.id);
      if (taken) {
        return res.status(409).json({ error: "Ce pseudo est déjà utilisé" });
      }
    }

    const now = Date.now();
    db.prepare(
      `UPDATE users
       SET username = ?, email = ?, favorite_color = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      data.username ?? req.user.username,
      data.email ?? req.user.email,
      data.favoriteColor ?? req.user.favorite_color,
      now,
      req.user.id
    );

    const updated = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
    res.json({ user: publicUser(updated) });
  } catch (err) {
    next(err);
  }
});

// UPDATE PASSWORD : exige l'ancien mot de passe + révoque les autres sessions
router.patch("/me/password", requireAuth, authLimiter, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    const db = getDb();
    const row = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(req.user.id);
    const valid = await verifyPassword(currentPassword, row.password_hash);
    if (!valid) {
      return res.status(403).json({ error: "Mot de passe actuel incorrect" });
    }
    if (currentPassword === newPassword) {
      return res.status(400).json({ error: "Le nouveau mot de passe doit être différent" });
    }
    const newHash = await hashPassword(newPassword);
    db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(
      newHash,
      Date.now(),
      req.user.id
    );
    revokeAllUserSessions(req.user.id);
    clearAuthCookies(res);
    res.json({ ok: true, message: "Mot de passe modifié. Reconnecte-toi." });
  } catch (err) {
    next(err);
  }
});

// DELETE : suppression du compte (avec confirmation mot de passe + nettoyage fichiers)
router.delete("/me", requireAuth, authLimiter, async (req, res, next) => {
  try {
    const { password } = deleteAccountSchema.parse(req.body);
    const db = getDb();
    const row = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(req.user.id);
    const valid = await verifyPassword(password, row.password_hash);
    if (!valid) {
      return res.status(403).json({ error: "Mot de passe incorrect" });
    }

    // Nettoie les photos uploadées par cet utilisateur
    const userFiles = [
      ...db
        .prepare("SELECT photo_filename AS f FROM captures WHERE user_id = ? AND photo_filename IS NOT NULL")
        .all(req.user.id),
      ...db.prepare("SELECT filename AS f FROM pending_uploads WHERE user_id = ?").all(req.user.id),
    ];
    for (const { f } of userFiles) {
      fs.unlink(path.join(env.UPLOAD_DIR, path.basename(f)), () => {});
    }

    // Supprime l'utilisateur (CASCADE nettoie sessions, memberships, captures, rooms possédées)
    db.prepare("DELETE FROM users WHERE id = ?").run(req.user.id);
    clearAuthCookies(res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
