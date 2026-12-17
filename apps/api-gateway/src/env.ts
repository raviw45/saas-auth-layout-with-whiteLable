import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "qa", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(8080),
  CLIENT_ORIGIN: z.string().url(),
  AUTH_SERVICE_URL: z.string().url(),
  INTERNAL_SERVICE_KEY: z.string().min(32),
  INTERNAL_SIGNING_SECRET: z.string().min(32),
  SERVICE_ROUTES: z.string().default(""),
  BILLING_URL: z.string().url().optional(), // billing-service; enables /api/billing and /webhooks/billing
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment variables", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

// "demo=http://a:1,hotel=http://b:2" -> Map { demo => url, hotel => url }
function parseRoutes(raw: string): Map<string, string> {
  const routes = new Map<string, string>();
  for (const part of raw.split(",").map((s) => s.trim()).filter(Boolean)) {
    const [key, url] = part.split("=");
    if (!key || !url || !/^[a-z][a-z0-9_]{1,31}$/.test(key)) throw new Error(`Bad SERVICE_ROUTES entry: ${part}`);
    routes.set(key, url.replace(/\/$/, ""));
  }
  return routes;
}

export const env = { ...parsed.data, serviceRoutes: parseRoutes(parsed.data.SERVICE_ROUTES) };
