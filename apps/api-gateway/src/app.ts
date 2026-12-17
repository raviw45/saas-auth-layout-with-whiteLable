import cors from "cors";
import express from "express";
import helmet from "helmet";
import { createErrorHandler, createHttpLogger, notFoundHandler, requiresModule, sendResponse, transactionIdMiddleware, verifyOrigin } from "@platform/shared";
import { env } from "./env";
import { logger } from "./logger";
import { introspect } from "./introspect";
import { toAuthService, toDomainService } from "./proxy";

// The only public entry point. Deliberately has NO body parser: request bodies stream straight
// through to the upstream service untouched.
export function buildApp() {
  const app = express();
  app.disable("x-powered-by");

  app.use(transactionIdMiddleware);
  app.use(createHttpLogger(logger));
  app.use(helmet());
  app.use(cors({ origin: env.CLIENT_ORIGIN, credentials: true }));

  app.get("/health", (req, res) => sendResponse(req, res, 200, "OK", { ok: true }));

  // Auth surface: login, sessions, org/role management, platform admin. /internal is never routed.
  app.use(toAuthService);

  // Domain services: /api/<module>/* -> that service's /*
  for (const [module, target] of env.serviceRoutes) {
    app.use(
      `/api/${module}`,
      verifyOrigin, // CSRF check for state-changing calls
      introspect, // who is this, what may they do (resolved by the auth service)
      requiresModule(module), // coarse gate: has this org bought the module?
      toDomainService(target),
    );
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler({ logger, production: env.NODE_ENV === "production" }));
  return app;
}
