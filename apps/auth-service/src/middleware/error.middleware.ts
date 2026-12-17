import { createErrorHandler } from "@platform/shared";
import { logger } from "../utils/logger";
import { env } from "../config/env";

// Global error handler; the logic is shared by every service.
export const errorHandler = createErrorHandler({ logger, production: env.NODE_ENV === "production" });
