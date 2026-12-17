import { createLogger } from "@platform/shared";
import { env } from "./env";

export const logger = createLogger({ service: "api-gateway", production: env.NODE_ENV === "production" });
