import express from "express";
import helmet from "helmet";
import { claimsVerifier, createErrorHandler, createHttpLogger, notFoundHandler, sendResponse, transactionIdMiddleware } from "@platform/shared";
import { env } from "./env";
import { logger } from "./logger";
import { itemRouter } from "./item.routes";

export function buildApp() {
  const app = express();
  app.disable("x-powered-by");

  app.use(transactionIdMiddleware);
  app.use(createHttpLogger(logger));
  app.use(helmet());
  app.use(express.json({ limit: "10kb" }));

  app.get("/health", (req, res) => sendResponse(req, res, 200, "OK", { ok: true }));

  // Everything below must carry claims signed by the gateway; direct calls are rejected with 401
  app.use(claimsVerifier(env.INTERNAL_SIGNING_SECRET));
  app.use(itemRouter);

  app.use(notFoundHandler);
  app.use(createErrorHandler({ logger, production: env.NODE_ENV === "production" }));
  return app;
}
