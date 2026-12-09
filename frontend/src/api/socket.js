import { io } from "socket.io-client";

const SOCKET_URL = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "") || undefined;

export function createAuthenticatedSocket() {
  return io(SOCKET_URL, {
    withCredentials: true,
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 8000,
  });
}
