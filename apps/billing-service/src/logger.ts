import { createLogger } from "@platform/shared";
import { env } from "./env";

export const logger = createLogger({ service: "billing-service", production: env.NODE_ENV === "production" });
