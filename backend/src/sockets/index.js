import { Server } from "socket.io";
import { authenticateUserFromToken, parseCookiesHeader } from "../middleware/auth.js";
import { createSocketRateLimiter } from "../middleware/rateLimit.js";
import { isOriginAllowed } from "../security/origin.js";
import { COOKIE_NAMES } from "../security/tokens.js";
import { assertRoomMember, getRoomMembersWithScores } from "../services/roomService.js";

export function attachSocketServer(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin(origin, callback) {
        if (isOriginAllowed(origin)) return callback(null, true);
        return callback(new Error("Origine WebSocket non autorisée"));
      },
      credentials: true,
    },
    maxHttpBufferSize: 128 * 1024, // 128 Ko max pour les payloads JSON temps réel
    pingTimeout: 20000,
    pingInterval: 25000,
  });

  // Presence map : roomCode -> Map<userId, Set<socketId>>
  const roomPresence = new Map();
  const consumeRateLimit = createSocketRateLimiter({ capacity: 30, refillPerSec: 6 });

  function getOnlineUserIds(roomCode) {
    const users = roomPresence.get(roomCode);
    return users ? new Set(users.keys()) : new Set();
  }

  function addPresence(roomCode, userId, socketId) {
    let users = roomPresence.get(roomCode);
    if (!users) {
      users = new Map();
      roomPresence.set(roomCode, users);
    }
    let sockets = users.get(userId);
    if (!sockets) {
      sockets = new Set();
      users.set(userId, sockets);
    }
    sockets.add(socketId);
  }

  function removePresence(roomCode, userId, socketId) {
    const users = roomPresence.get(roomCode);
    if (!users) return;
    const sockets = users.get(userId);
    if (!sockets) return;
    sockets.delete(socketId);
    if (sockets.size === 0) users.delete(userId);
    if (users.size === 0) roomPresence.delete(roomCode);
  }

  // Authentification obligatoire dès le handshake WebSocket
  io.use((socket, next) => {
    const cookies = parseCookiesHeader(socket.handshake.headers?.cookie || "");
    const token = socket.handshake.auth?.token || cookies[COOKIE_NAMES.access];
    const user = authenticateUserFromToken(token);
    if (!user) {
      return next(new Error("Authentification WebSocket requise"));
    }
    socket.data.user = user;
    socket.data.subscribedRooms = new Set();
    next();
  });

  io.on("connection", (socket) => {
    const user = socket.data.user;

    socket.on("room:subscribe", (payload, cb) => {
      if (!consumeRateLimit(socket)) {
        return cb?.({ error: "Trop de requêtes temps réel" });
      }
      try {
        const code = String(payload?.code || "").trim().toUpperCase();
        const { room } = assertRoomMember(code, user.id);

        socket.join(room.code);
        socket.data.subscribedRooms.add(room.code);
        addPresence(room.code, user.id, socket.id);

        const members = getRoomMembersWithScores(room.id, getOnlineUserIds(room.code));
        io.to(room.code).emit("room:members", { code: room.code, members });
        cb?.({ ok: true, members });
      } catch (err) {
        cb?.({ error: err.expose ? err.message : "Accès refusé à la salle" });
      }
    });

    socket.on("room:unsubscribe", (payload) => {
      const code = String(payload?.code || "").trim().toUpperCase();
      if (!code || !socket.data.subscribedRooms.has(code)) return;
      socket.leave(code);
      socket.data.subscribedRooms.delete(code);
      removePresence(code, user.id, socket.id);
      try {
        const { room } = assertRoomMember(code, user.id);
        const members = getRoomMembersWithScores(room.id, getOnlineUserIds(room.code));
        io.to(room.code).emit("room:members", { code: room.code, members });
      } catch {
        // Salle supprimée ou utilisateur parti
      }
    });

    socket.on("disconnect", () => {
      for (const code of socket.data.subscribedRooms) {
        removePresence(code, user.id, socket.id);
        try {
          const { room } = assertRoomMember(code, user.id);
          const members = getRoomMembersWithScores(room.id, getOnlineUserIds(room.code));
          io.to(room.code).emit("room:members", { code: room.code, members });
        } catch {
          // Ignore si la salle n'existe plus
        }
      }
      socket.data.subscribedRooms.clear();
    });
  });

  return { io, getOnlineUserIds };
}
