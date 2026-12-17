import type { Request, Response } from "express";
import { getTransactionId } from "./request-context";

// Details about the request, sent with every response.
export type ApiContext = {
  transactionId: string;
  timestamp: string;
  apiPath: string;
  statusCode: number;
  message: string;
};

// Shape of every API response. `response` holds the data, or null on errors.
export type ApiResponse<T> = { context: ApiContext; response: T | null };

export const buildResponse = <T>(req: Request, statusCode: number, message: string, data: T | null = null): ApiResponse<T> => ({
  context: {
    transactionId: getTransactionId() ?? req.transactionId,
    timestamp: new Date().toISOString(),
    apiPath: req.originalUrl,
    statusCode,
    message,
  },
  response: data,
});

export const sendResponse = <T>(req: Request, res: Response, statusCode: number, message: string, data: T | null = null): Response<ApiResponse<T>> =>
  res.status(statusCode).json(buildResponse(req, statusCode, message, data));
