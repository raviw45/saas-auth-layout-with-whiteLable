import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../utils/api-error";

// Runs when no route matched the request.
// Passes a 404 error to the global error handler.
export const notFoundHandler = (
  req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
};
