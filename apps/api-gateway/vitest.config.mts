import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    env: { NODE_ENV: "development", AUTH_SERVICE_URL: "http://127.0.0.1:47001", INTERNAL_SERVICE_KEY: "k".repeat(40), INTERNAL_SIGNING_SECRET: "s".repeat(40), SERVICE_ROUTES: "demo=http://127.0.0.1:47002", BILLING_URL: "http://127.0.0.1:47002", CLIENT_ORIGIN: "http://localhost:3000" },
  },
});
