import type { Request, Response } from "express";
import type { ApiResponse } from "../types/api-response";
import { getTransactionId } from "./request-context";

// Builds the response body in our standard format.
export const buildResponse = <T>(
  req: Request,
  statusCode: number,
  message: string,
  data: T | null = null,
): ApiResponse<T> => ({
  context: {
    // Falls back to req.transactionId in case this ever runs outside the
    // transactionIdMiddleware's context (it shouldn't, but better than "undefined").
    transactionId: getTransactionId() ?? req.transactionId,
    timestamp: new Date().toISOString(),
    apiPath: req.originalUrl,
    statusCode,
    message,
  },
  response: data,
});

// Sends a response in our standard format.
// Example: sendResponse(req, res, 200, "User fetched", user);
export const sendResponse = <T>(
  req: Request,
  res: Response,
  statusCode: number,
  message: string,
  data: T | null = null,
): Response<ApiResponse<T>> =>
  res.status(statusCode).json(buildResponse(req, statusCode, message, data));
