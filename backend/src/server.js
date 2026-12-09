import os from "node:os";
import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { cleanupExpiredData, closeDatabase } from "./db/database.js";
import { clearAllVoteTimers } from "./services/roomService.js";

const { httpServer, io } = createApp();

// Nettoyage périodique des sessions expirées et photos orphelines (toutes les 10 min)
const cleanupInterval = setInterval(cleanupExpiredData, 10 * 60 * 1000);
cleanupInterval.unref?.();

function localIps() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal)
    .map((i) => i.address);
}

httpServer.listen(env.PORT, env.HOST, () => {
  console.log(`Compteur Twingo API — démarré (${env.NODE_ENV}) sur le port ${env.PORT}`);
  for (const ip of localIps()) {
    console.log(`  → http://${ip}:${env.PORT}/api/health`);
  }
});

function shutdown(signal) {
  console.log(`\nArrêt gracieux (${signal})...`);
  clearInterval(cleanupInterval);
  clearAllVoteTimers();
  io.close(() => {
    httpServer.close(() => {
      closeDatabase();
      process.exit(0);
    });
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
