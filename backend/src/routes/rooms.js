import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { roomJoinLimiter } from "../middleware/rateLimit.js";
import {
  addCapture,
  assertRoomMember,
  buildRoomDetail,
  contestCapture,
  createPrivateRoom,
  deleteRoom,
  getRoomMembersWithScores,
  joinPrivateRoom,
  leaveRoom,
  listRoomCaptures,
  listUserRooms,
  updateRoomRules,
  updateRoomSettings,
  voteOnCapture,
} from "../services/roomService.js";
import {
  addCaptureSchema,
  createRoomSchema,
  joinRoomSchema,
  updateRoomSettingsSchema,
  voteSchema,
} from "../validation/schemas.js";

export function createRoomsRouter(realtime) {
  const router = Router();

  function emitVoteResolved({ room, capture, rejected, reason }) {
    const online = realtime.getOnlineUserIds(room.code);
    const members = getRoomMembersWithScores(room.id, online);
    realtime.io.to(room.code).emit("capture:updated", { capture, members });
    realtime.io.to(room.code).emit("vote:resolved", {
      captureId: capture.id,
      rejected,
      reason,
    });
  }

  // Liste toutes les salles dont l'utilisateur est membre
  router.get("/", requireAuth, (req, res) => {
    const rooms = listUserRooms(req.user.id);
    res.json({ rooms });
  });

  // Créer une salle privée avec mot de passe
  router.post("/", requireAuth, async (req, res, next) => {
    try {
      const data = createRoomSchema.parse(req.body);
      const room = await createPrivateRoom(req.user, data);
      res.status(201).json({ room });
    } catch (err) {
      next(err);
    }
  });

  // Rejoindre une salle privée (code + mot de passe)
  router.post("/join", requireAuth, roomJoinLimiter, async (req, res, next) => {
    try {
      const data = joinRoomSchema.parse(req.body);
      const room = await joinPrivateRoom(req.user, data);
      const online = realtime.getOnlineUserIds(room.code);
      const members = getRoomMembersWithScores(room.id, online);
      realtime.io.to(room.code).emit("room:members", { code: room.code, members });
      res.json({ room: { ...room, members } });
    } catch (err) {
      next(err);
    }
  });

  // Détail d'une salle privée (membres, scores individuels, règles, captures récentes)
  router.get("/:code", requireAuth, (req, res, next) => {
    try {
      const { room } = assertRoomMember(req.params.code, req.user.id);
      const online = realtime.getOnlineUserIds(room.code);
      res.json({ room: buildRoomDetail(room, online) });
    } catch (err) {
      next(err);
    }
  });

  // Pagination de l'historique des captures
  router.get("/:code/captures", requireAuth, (req, res, next) => {
    try {
      const { room } = assertRoomMember(req.params.code, req.user.id);
      const captures = listRoomCaptures(room.id, {
        limit: req.query.limit,
        before: req.query.before,
      });
      res.json({ captures });
    } catch (err) {
      next(err);
    }
  });

  // Ajouter une capture (REST + broadcast delta temps réel)
  router.post("/:code/captures", requireAuth, (req, res, next) => {
    try {
      const data = addCaptureSchema.parse(req.body);
      const { room, capture } = addCapture(req.params.code, req.user.id, data);
      const online = realtime.getOnlineUserIds(room.code);
      const members = getRoomMembersWithScores(room.id, online);
      realtime.io.to(room.code).emit("capture:created", { capture, members });
      res.status(201).json({ capture, members });
    } catch (err) {
      next(err);
    }
  });

  // Contester une capture
  router.post("/:code/captures/:captureId/contest", requireAuth, (req, res, next) => {
    try {
      const result = contestCapture(
        req.params.code,
        req.user.id,
        req.params.captureId,
        emitVoteResolved
      );
      if (!result.resolved) {
        const online = realtime.getOnlineUserIds(result.room.code);
        const members = getRoomMembersWithScores(result.room.id, online);
        realtime.io.to(result.room.code).emit("capture:updated", {
          capture: result.capture,
          members,
        });
      }
      res.json({ capture: result.capture, resolved: Boolean(result.resolved) });
    } catch (err) {
      next(err);
    }
  });

  // Voter sur une capture contestée
  router.post("/:code/captures/:captureId/vote", requireAuth, (req, res, next) => {
    try {
      const { vote } = voteSchema.parse(req.body);
      const result = voteOnCapture(
        req.params.code,
        req.user.id,
        req.params.captureId,
        vote,
        emitVoteResolved
      );
      if (!result.resolved) {
        const online = realtime.getOnlineUserIds(result.room.code);
        const members = getRoomMembersWithScores(result.room.id, online);
        realtime.io.to(result.room.code).emit("capture:updated", {
          capture: result.capture,
          members,
        });
      }
      res.json({ capture: result.capture, resolved: Boolean(result.resolved) });
    } catch (err) {
      next(err);
    }
  });

  // Modifier les règles de la salle (hôte uniquement)
  router.patch("/:code/rules", requireAuth, (req, res, next) => {
    try {
      const { room, rules } = updateRoomRules(req.params.code, req.user.id, req.body?.rules);
      realtime.io.to(room.code).emit("room:rules_updated", { code: room.code, rules });
      res.json({ rules });
    } catch (err) {
      next(err);
    }
  });

  // Modifier les paramètres de la salle (nom, photo obligatoire, mot de passe — hôte uniquement)
  router.patch("/:code/settings", requireAuth, async (req, res, next) => {
    try {
      const data = updateRoomSettingsSchema.parse(req.body);
      const updated = await updateRoomSettings(req.params.code, req.user.id, data);
      realtime.io.to(updated.code).emit("room:settings_updated", {
        code: updated.code,
        name: updated.name,
        requirePhoto: Boolean(updated.require_photo),
      });
      res.json({
        name: updated.name,
        requirePhoto: Boolean(updated.require_photo),
      });
    } catch (err) {
      next(err);
    }
  });

  // Quitter une salle
  router.post("/:code/leave", requireAuth, (req, res, next) => {
    try {
      const { deleted, room } = leaveRoom(req.params.code, req.user.id);
      if (deleted) {
        realtime.io.to(room.code).emit("room:deleted", { code: room.code });
      } else {
        const online = realtime.getOnlineUserIds(room.code);
        const members = getRoomMembersWithScores(room.id, online);
        realtime.io.to(room.code).emit("room:members", { code: room.code, members });
      }
      res.json({ ok: true, deleted });
    } catch (err) {
      next(err);
    }
  });

  // Supprimer une salle (hôte uniquement)
  router.delete("/:code", requireAuth, (req, res, next) => {
    try {
      const { room } = deleteRoom(req.params.code, req.user.id);
      realtime.io.to(room.code).emit("room:deleted", { code: room.code });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
