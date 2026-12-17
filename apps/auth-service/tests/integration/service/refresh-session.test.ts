import { describe, it, expect } from "vitest";
import { redis } from "../../../src/utils/redis";
import { createRefreshSession, hashRefreshToken, revokeFamily, rotateRefreshToken } from "../../../src/service/token.service";

// Real Redis (token.service.test.ts mocks it because access tokens never touch it).
// setup.ts flushes Redis before each test.

describe("refresh sessions carry their organization", () => {
  it("stores the org id in the Redis record, keyed by the token's hash", async () => {
    const { token } = await createRefreshSession("user-1", "org-1");

    const raw = await redis.get(`refresh:${hashRefreshToken(token)}`);
    expect(JSON.parse(raw as string)).toMatchObject({ userId: "user-1", orgId: "org-1" });
  });

  it("keeps the org id through a rotation", async () => {
    const { token } = await createRefreshSession("user-1", "org-1");

    const rotated = await rotateRefreshToken(token);

    expect(rotated).toMatchObject({ userId: "user-1", orgId: "org-1" });
    expect(rotated.token).not.toBe(token);
  });

  it("keeps the same org id through a second rotation", async () => {
    const { token } = await createRefreshSession("user-1", "org-1");
    const first = await rotateRefreshToken(token);

    await expect(rotateRefreshToken(first.token)).resolves.toMatchObject({ orgId: "org-1" });
  });
});

describe("rotation safety", () => {
  it("rejects a replayed token and revokes the family", async () => {
    const { token } = await createRefreshSession("user-1", "org-1");
    const rotated = await rotateRefreshToken(token);

    await expect(rotateRefreshToken(token)).rejects.toMatchObject({ statusCode: 401 });
    await expect(rotateRefreshToken(rotated.token)).rejects.toMatchObject({ statusCode: 401 });
  });

  it("rejects an unknown token", async () => {
    await expect(rotateRefreshToken("nope")).rejects.toMatchObject({ statusCode: 401 });
  });

  it("rejects a token whose family was revoked", async () => {
    const { token, familyId } = await createRefreshSession("user-1", "org-1");

    await revokeFamily(familyId);

    await expect(rotateRefreshToken(token)).rejects.toMatchObject({ statusCode: 401 });
  });
});
