import "dotenv/config";
import app from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { disconnectPrisma } from "./lib/prisma.js";

const server = app.listen(env.PORT, () => {
  logger.info(`Garments CRM API running at http://localhost:${env.PORT}`);
});

server.on("error", (error) => {
  logger.error({ err: error }, "Server failed to start");
  process.exitCode = 1;
});

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, "Shutting down server");
  server.close(async () => {
    await disconnectPrisma();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
