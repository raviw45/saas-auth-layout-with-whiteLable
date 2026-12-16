import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { runWithTransactionId } from "../utils/request-context";

export const TRANSACTION_ID_HEADER = "x-transaction-id";

// Only accept a real UUID from the client or an API gateway.
// Anything else is replaced with a new one, so nobody can inject
// arbitrary text into our logs through this header.
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Gives every request a transaction id, so one request can be traced
// across logs and the response body.
//
// Must be the FIRST middleware in app.ts. Everything after it (routes,
// the logger, the error handler) can then read req.transactionId or
// call getTransactionId() from anywhere.
export const transactionIdMiddleware = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const incoming = req.header(TRANSACTION_ID_HEADER);
  const transactionId = incoming && UUID_REGEX.test(incoming) ? incoming : randomUUID();

  req.transactionId = transactionId;
  res.setHeader("X-Transaction-Id", transactionId);

  runWithTransactionId(transactionId, next);
};
