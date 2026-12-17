import pino from "pino";
import pinoHttp from "pino-http";
import type { IncomingMessage } from "node:http";
import type { Request } from "express";
import { getTransactionId } from "./request-context";

// Same log shape in every service: transaction id on every line, secrets redacted.
export function createLogger(opts: { service: string; production: boolean }) {
  return pino({
    level: opts.production ? "info" : "debug",
    base: { service: opts.service },
    mixin() {
      const transactionId = getTransactionId();
      return transactionId ? { transactionId } : {};
    },
    redact: {
      paths: ["req.headers.cookie", "req.headers.authorization", "req.headers['x-internal-claims']", "req.headers['x-internal-sig']", "*.password", "*.token", "*.accessToken", "*.refreshToken"],
      censor: "[redacted]",
    },
    transport: opts.production ? undefined : { target: "pino-pretty", options: { colorize: true, translateTime: "SYS:standard", ignore: "pid,hostname" } },
  });
}

// One line per request; register AFTER transactionIdMiddleware.
export const createHttpLogger = (logger: pino.Logger) =>
  pinoHttp({
    logger,
    genReqId: (req: IncomingMessage) => (req as Request).transactionId,
    autoLogging: { ignore: (req) => req.url === "/health" },
    customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info"),
    customSuccessMessage: (req, res) => `${req.method} ${req.url} -> ${res.statusCode}`,
    customErrorMessage: (req, res, err) => `${req.method} ${req.url} -> ${res.statusCode} (${err.message})`,
  });
