import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../utils/api-error";

// Platform operations belong to the product owner only. Answers 404, not 403,
// so the existence of these endpoints is not revealed to everyone else.
export function requireSuperAdmin(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.role !== "SUPER_ADMIN") return next(new ApiError(404, "Not found"));
  next();
}
