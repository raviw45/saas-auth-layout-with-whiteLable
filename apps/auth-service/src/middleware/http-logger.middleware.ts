import pinoHttp from "pino-http";
import type { IncomingMessage } from "node:http";
import type { Request } from "express";
import { logger } from "../utils/logger";

// Logs one line per request: method, path, status code and how long it took.
// Register this AFTER transactionIdMiddleware, so req.transactionId already exists.
export const httpLogger = pinoHttp({
  logger,

  // Ties this request's HTTP log line to the same id used everywhere else
  // (response body, other logs), instead of pino-http generating its own.
  genReqId: (req: IncomingMessage) => (req as Request).transactionId,

  // Skip noisy health checks.
  autoLogging: {
    ignore: (req) => req.url === "/health",
  },

  // 5xx -> error, 4xx -> warn, everything else -> info.
  customLogLevel: (_req, res, err) => {
    if (err || res.statusCode >= 500) return "error";
    if (res.statusCode >= 400) return "warn";
    return "info";
  },

  customSuccessMessage: (req, res) => `${req.method} ${req.url} -> ${res.statusCode}`,
  customErrorMessage: (req, res, err) =>
    `${req.method} ${req.url} -> ${res.statusCode} (${err.message})`,
});
