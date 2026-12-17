import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "qa", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4020),
  DATABASE_URL: z.string().url(),
  INTERNAL_SIGNING_SECRET: z.string().min(32),
  AUTH_SERVICE_URL: z.string().url(),
  INTERNAL_SERVICE_KEY: z.string().min(32),
  PAYMENT_PROVIDER: z.string().default("mock"),
  MOCK_WEBHOOK_SECRET: z.string().min(16).optional(),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment variables", parsed.error.flatten().fieldErrors);
  process.exit(1);
}
if (parsed.data.NODE_ENV === "production" && parsed.data.PAYMENT_PROVIDER === "mock") {
  console.error("The mock payment provider must not be used in production");
  process.exit(1);
}
export const env = parsed.data;
