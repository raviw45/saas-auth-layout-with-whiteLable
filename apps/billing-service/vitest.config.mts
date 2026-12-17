import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    env: {
      NODE_ENV: "development",
      INTERNAL_SIGNING_SECRET: "s".repeat(40),
      INTERNAL_SERVICE_KEY: "k".repeat(40),
      AUTH_SERVICE_URL: "http://127.0.0.1:47011",
      PAYMENT_PROVIDER: "mock",
      MOCK_WEBHOOK_SECRET: "w".repeat(32),
    },
    fileParallelism: false,
  },
});
