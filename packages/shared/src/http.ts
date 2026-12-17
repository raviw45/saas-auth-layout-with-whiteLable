import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import type { Logger } from "pino";
import { ApiError } from "./api-error";
import { sendResponse } from "./api-response";
import { runWithTransactionId } from "./request-context";

export const TRANSACTION_ID_HEADER = "x-transaction-id";
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// FIRST middleware in every service. Accepts a UUID from the caller (the gateway forwards its own)
// and replaces anything else, so nobody can inject text into logs through this header.
export const transactionIdMiddleware = (req: Request, res: Response, next: NextFunction): void => {
  const incoming = req.header(TRANSACTION_ID_HEADER);
  const transactionId = incoming && UUID_REGEX.test(incoming) ? incoming : randomUUID();
  req.transactionId = transactionId;
  res.setHeader("X-Transaction-Id", transactionId);
  runWithTransactionId(transactionId, next);
};

export const notFoundHandler = (req: Request, _res: Response, next: NextFunction): void => {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
};

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// Multi-tenant CSRF check: a state-changing request must come from a page served by the very host called.
export function verifyOrigin(req: Request, _res: Response, next: NextFunction) {
  if (SAFE_METHODS.has(req.method)) return next();
  const source = req.headers.origin ?? req.headers.referer;
  if (!source) return next(new ApiError(403, "Invalid origin"));
  let sourceHost: string;
  try {
    sourceHost = new URL(source).hostname;
  } catch {
    return next(new ApiError(403, "Invalid origin"));
  }
  if (sourceHost !== req.hostname) return next(new ApiError(403, "Invalid origin"));
  next();
}

const toApiError = (error: unknown): ApiError => {
  if (error instanceof ApiError) return error;
  if (error instanceof ZodError) {
    const fields = error.issues.map((issue) => ({ field: issue.path.join(".") || "body", message: issue.message }));
    return new ApiError(400, "Validation failed", fields);
  }
  if (typeof error === "object" && error !== null) {
    const err = error as { code?: unknown; type?: unknown; meta?: { target?: unknown } };
    if (err.code === "P2002") {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(", ") : "field";
      return new ApiError(409, `Duplicate value for: ${target}`);
    }
    if (err.code === "P2025") return new ApiError(404, "Record not found");
    if (err.type === "entity.parse.failed") return new ApiError(400, "Invalid JSON in request body");
    if (err.type === "entity.too.large") return new ApiError(413, "Request body is too large");
  }
  return new ApiError(500, "Internal server error");
};

// Global error handler; register after all routes. Never leaks internals in production.
export const createErrorHandler =
  (opts: { logger: Logger; production: boolean }) =>
  (error: unknown, req: Request, res: Response, next: NextFunction): void => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const apiError = toApiError(error);
    if (apiError.statusCode >= 500) {
      opts.logger.error({ err: error, method: req.method, path: req.originalUrl }, "Request failed");
    }
    const message = apiError.statusCode >= 500 && !opts.production && error instanceof Error ? error.message : apiError.message;
    sendResponse(req, res, apiError.statusCode, message, apiError.details);
  };
