import express from "express";
import helmet from "helmet";
import { claimsVerifier, createErrorHandler, createHttpLogger, notFoundHandler, sendResponse, transactionIdMiddleware } from "@platform/shared";
import { env } from "./env";
import { logger } from "./logger";
import { billingRouter, webhookRouter } from "./billing.routes";

export function buildApp() {
  const app = express();
  app.disable("x-powered-by");

  app.use(transactionIdMiddleware);
  app.use(createHttpLogger(logger));
  app.use(helmet());

  app.get("/health", (req, res) => sendResponse(req, res, 200, "OK", { ok: true }));

  // Provider webhooks: raw body, provider signature, NO gateway claims. Before express.json on purpose.
  app.use("/webhooks", webhookRouter);

  // Everything else must carry claims signed by the gateway
  app.use(express.json({ limit: "10kb" }));
  app.use(claimsVerifier(env.INTERNAL_SIGNING_SECRET));
  app.use(billingRouter);

  app.use(notFoundHandler);
  app.use(createErrorHandler({ logger, production: env.NODE_ENV === "production" }));
  return app;
}
