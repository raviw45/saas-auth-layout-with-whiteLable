import { createLogger } from "@platform/shared";
import { env } from "./env";

export const logger = createLogger({ service: "demo-service", production: env.NODE_ENV === "production" });
