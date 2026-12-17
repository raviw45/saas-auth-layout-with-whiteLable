import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    env: { NODE_ENV: "development", INTERNAL_SIGNING_SECRET: "s".repeat(40) },
    fileParallelism: false,
  },
});
