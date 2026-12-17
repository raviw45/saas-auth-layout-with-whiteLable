import { buildApp } from "./app";
import { env } from "./env";
import { logger } from "./logger";

const server = buildApp().listen(env.PORT, () => {
  logger.info({ routes: [...env.serviceRoutes.keys()] }, `Gateway listening on :${env.PORT}`);
});

const shutdown = (signal: string) => {
  logger.info(`${signal} received, shutting down`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
