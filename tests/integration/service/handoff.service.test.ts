import { describe, it, expect } from "vitest";
import { redis } from "../../../src/utils/redis";
import { createHandoffCode, exchangeHandoffCode } from "../../../src/service/handoff.service";

// setup.ts flushes Redis before each test
const record = { userId: "user-1", orgId: "org-1", targetHost: "acme.localhost" };

describe("handoff codes", () => {
  it("round-trips the record for the host it was minted for", async () => {
    const code = await createHandoffCode(record);

    await expect(exchangeHandoffCode(code, "acme.localhost")).resolves.toEqual(record);
  });

  it("is single-use", async () => {
    const code = await createHandoffCode(record);

    await exchangeHandoffCode(code, "acme.localhost");

    await expect(exchangeHandoffCode(code, "acme.localhost")).rejects.toMatchObject({ statusCode: 401 });
  });

  it("rejects an unknown code", async () => {
    await expect(exchangeHandoffCode("not-a-real-code", "acme.localhost")).rejects.toMatchObject({ statusCode: 401 });
  });

  it("rejects a code presented on another host, and burns it", async () => {
    const code = await createHandoffCode(record);

    await expect(exchangeHandoffCode(code, "nova.localhost")).rejects.toMatchObject({ statusCode: 401 });
    // The wrong-host attempt consumed it, so the right host cannot use it afterwards either
    await expect(exchangeHandoffCode(code, "acme.localhost")).rejects.toMatchObject({ statusCode: 401 });
  });

  it("stores only a hash of the code in Redis, with a short expiry", async () => {
    const code = await createHandoffCode(record);

    const keys = await redis.keys("handoff:*");
    expect(keys).toHaveLength(1);
    expect(keys[0]).not.toContain(code);

    const ttl = await redis.ttl(keys[0] as string);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(60);
  });

  it("mints a different code each time", async () => {
    expect(await createHandoffCode(record)).not.toBe(await createHandoffCode(record));
  });
});
