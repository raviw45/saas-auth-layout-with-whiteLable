import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    exclude: ["node_modules", "dist", "src/generated"],

    // Vitest sets NODE_ENV=test, which src/config/env.ts rejects.
    // Other variables still come from .env, loaded by env.ts.
    env: { NODE_ENV: "development" },

    // WARNING: wipes users and Redis before every test
    setupFiles: ["./tests/setup.ts"],

    // Test files share one Redis and Postgres, so run them one at a time
    fileParallelism: false,
    // No real isolation to lose: tests only stay independent because setup.ts
    // flushes Redis/Postgres before each one, not because of separate workers
    isolate: false,

    restoreMocks: true,
    testTimeout: 10_000,
    hookTimeout: 10_000,
  },
});
