import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../utils/api-error";
import { env } from "../config/env";

export const INTERNAL_KEY_HEADER = "x-internal-key";

// /internal/* is for other services, never browsers. Answers 404 when the key is missing or wrong.
export function requireInternalKey(req: Request, _res: Response, next: NextFunction) {
  const given = Buffer.from(String(req.headers[INTERNAL_KEY_HEADER] ?? ""));
  const expected = Buffer.from(env.INTERNAL_SERVICE_KEY);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return next(new ApiError(404, "Not found"));
  next();
}
