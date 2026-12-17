import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { errorHandler } from "../../../src/middleware/error.middleware";
import { tokenBucket } from "../../../src/middleware/rate-limit.middleware";
import { transactionIdMiddleware } from "../../../src/middleware/transaction-id.middleware";
import { consumeToken } from "../../../src/utils/token-bucket";
import { redis } from "../../../src/utils/redis";

// setup.ts empties Redis before each test, so every bucket starts full.
// The Lua script reads Redis's own clock, so refill tests use real (short) waits.
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("consumeToken (the bucket itself)", () => {
  it("allows a burst up to the capacity, then refuses", async () => {
    const results = [];
    for (let i = 0; i < 5; i++) results.push((await consumeToken("tb:test:burst", 3, 0.001)).allowed);

    expect(results).toEqual([true, true, true, false, false]);
  });

  it("reports how many whole tokens are left", async () => {
    const left = [];
    for (let i = 0; i < 3; i++) left.push((await consumeToken("tb:test:left", 3, 0.001)).remaining);

    expect(left).toEqual([2, 1, 0]);
  });

  it("says how long until the next token when empty", async () => {
    await consumeToken("tb:test:retry", 1, 1); // 1 token per second
    const refused = await consumeToken("tb:test:retry", 1, 1);

    expect(refused.allowed).toBe(false);
    expect(refused.retryAfterMs).toBeGreaterThan(0);
    expect(refused.retryAfterMs).toBeLessThanOrEqual(1000);
  });

  it("gives tokens back over time, one at a time", async () => {
    // capacity 2, refill 20 per second = one token every 50 ms
    await consumeToken("tb:test:refill", 2, 20);
    await consumeToken("tb:test:refill", 2, 20);
    expect((await consumeToken("tb:test:refill", 2, 20)).allowed).toBe(false);

    await sleep(120); // earns about two tokens

    expect((await consumeToken("tb:test:refill", 2, 20)).allowed).toBe(true);
  });

  it("never holds more than the capacity, however long it sits idle", async () => {
    // 10 tokens/s: one token takes 100ms, so the three calls below stay well inside one refill
    // interval even on a loaded machine, and the idle time still earns more than the capacity
    await consumeToken("tb:test:cap", 2, 10);
    await consumeToken("tb:test:cap", 2, 10);

    await sleep(350); // would earn about 3.5 tokens, capacity is 2

    const results = [];
    for (let i = 0; i < 3; i++) results.push((await consumeToken("tb:test:cap", 2, 10)).allowed);
    expect(results).toEqual([true, true, false]);
  });

  it("keeps separate buckets for separate keys", async () => {
    await consumeToken("tb:test:a", 1, 0.001);

    expect((await consumeToken("tb:test:a", 1, 0.001)).allowed).toBe(false);
    expect((await consumeToken("tb:test:b", 1, 0.001)).allowed).toBe(true);
  });

  it("lets exactly `capacity` of many simultaneous requests through", async () => {
    const results = await Promise.all(Array.from({ length: 40 }, () => consumeToken("tb:test:race", 5, 0.001)));

    expect(results.filter((r) => r.allowed)).toHaveLength(5);
  });

  it("sets an expiry so idle buckets disappear", async () => {
    await consumeToken("tb:test:ttl", 10, 1); // full again after 10 s

    const ttl = await redis.pttl("tb:test:ttl");
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(11_000);
  });
});

// A tiny app with one limited route, so the middleware is tested on its own.
function appWith(limiter: ReturnType<typeof tokenBucket>) {
  const app = express();
  app.use(transactionIdMiddleware);
  app.get("/limited", limiter, (_req, res) => {
    res.json({ ok: true });
  });
  app.use(errorHandler);
  return app;
}

describe("tokenBucket middleware", () => {
  it("answers 429 in the standard envelope, with Retry-After and rate-limit headers", async () => {
    const app = appWith(tokenBucket({ prefix: "tb:mw:a:", capacity: 2, refillPerSecond: 0.1 }));

    const first = await request(app).get("/limited").expect(200);
    expect(first.headers["ratelimit-limit"]).toBe("2");
    expect(first.headers["ratelimit-remaining"]).toBe("1");

    await request(app).get("/limited").expect(200);
    const refused = await request(app).get("/limited").expect(429);

    expect(refused.body.context.message).toBe("Too many requests, please try again later");
    expect(Number(refused.headers["retry-after"])).toBeGreaterThanOrEqual(1);
    expect(refused.headers["ratelimit-remaining"]).toBe("0");
  });

  it("gives each caller their own bucket", async () => {
    const app = appWith(
      tokenBucket({ prefix: "tb:mw:b:", capacity: 1, refillPerSecond: 0.001, key: (req) => req.get("x-caller") ?? "none" }),
    );

    await request(app).get("/limited").set("x-caller", "alice").expect(200);
    await request(app).get("/limited").set("x-caller", "alice").expect(429);
    await request(app).get("/limited").set("x-caller", "bob").expect(200);
  });

  it("refuses with 503 when Redis fails and failOpen is off", async () => {
    vi.spyOn(redis, "consumeTokenBucket").mockRejectedValue(new Error("redis down"));
    const app = appWith(tokenBucket({ prefix: "tb:mw:c:", capacity: 5, refillPerSecond: 1, failOpen: false }));

    await request(app).get("/limited").expect(503);
  });

  it("lets the request through when Redis fails and failOpen is on", async () => {
    vi.spyOn(redis, "consumeTokenBucket").mockRejectedValue(new Error("redis down"));
    const app = appWith(tokenBucket({ prefix: "tb:mw:d:", capacity: 5, refillPerSecond: 1, failOpen: true }));

    await request(app).get("/limited").expect(200);
  });

  it("rejects nonsense settings when it is created", () => {
    expect(() => tokenBucket({ prefix: "x", capacity: 0, refillPerSecond: 1 })).toThrow();
    expect(() => tokenBucket({ prefix: "x", capacity: 5, refillPerSecond: 0 })).toThrow();
    expect(() => tokenBucket({ prefix: "x", capacity: 1.5, refillPerSecond: 1 })).toThrow();
  });
});
