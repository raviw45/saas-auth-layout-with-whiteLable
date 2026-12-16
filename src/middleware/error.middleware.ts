import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { ApiError } from "../utils/api-error";
import { sendResponse } from "../utils/api-response";
import { logger } from "../utils/logger";
import { env } from "../config/env";

const isProduction = env.NODE_ENV === "production";

// Converts any thrown error into an ApiError with the right status code.
const toApiError = (error: unknown): ApiError => {
  // Our own errors, already in the right shape.
  if (error instanceof ApiError) {
    return error;
  }

  // Request didn't pass the Zod rules.
  // Sends a list like: [{ field: "email", message: "Invalid email address" }]
  if (error instanceof ZodError) {
    const fields = error.issues.map((issue) => ({
      field: issue.path.join(".") || "body",
      message: issue.message,
    }));
    return new ApiError(400, "Validation failed", fields);
  }

  if (typeof error === "object" && error !== null) {
    const err = error as { code?: unknown; type?: unknown; meta?: { target?: unknown } };

    // Prisma: unique constraint failed, for example email already exists.
    if (err.code === "P2002") {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(", ") : "field";
      return new ApiError(409, `Duplicate value for: ${target}`);
    }

    // Prisma: the record to update or delete does not exist.
    if (err.code === "P2025") {
      return new ApiError(404, "Record not found");
    }

    // Request body is not valid JSON.
    if (err.type === "entity.parse.failed") {
      return new ApiError(400, "Invalid JSON in request body");
    }

    // Request body is too large.
    if (err.type === "entity.too.large") {
      return new ApiError(413, "Request body is too large");
    }
  }

  // Anything else is an unexpected server error.
  return new ApiError(500, "Internal server error");
};

// Global error handler. Must be registered after all routes.
// Express needs all 4 parameters to know this is an error handler.
export const errorHandler = (
  error: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  // If a response was already started, let Express close the connection.
  if (res.headersSent) {
    next(error);
    return;
  }

  const apiError = toApiError(error);

  // Log real server errors with the full details (never send them to the client).
  // `err` as its own field lets pino serialize the stack trace properly.
  if (apiError.statusCode >= 500) {
    logger.error({ err: error, method: req.method, path: req.originalUrl }, "Request failed");
  }

  // In development, show the real error message for 500s to help debugging.
  const message =
    apiError.statusCode >= 500 && !isProduction && error instanceof Error
      ? error.message
      : apiError.message;

  sendResponse(req, res, apiError.statusCode, message, apiError.details);
};
