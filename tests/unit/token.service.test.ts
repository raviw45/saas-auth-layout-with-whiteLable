import { SignJWT } from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { signAccessToken, verifyAccessToken } from "../../src/service/token.service";

// token.service imports the Redis client; access tokens never use it
vi.mock("../../src/utils/redis", () => ({ redis: {} }));

const payload = { sub: "user-123", email: "user@example.com", role: "USER" as const, org: "org-1", orgRole: "ADMIN" as const, sv: 0 };

afterEach(() => {
  vi.useRealTimers();
});

describe("access tokens", () => {
  it("round-trips a valid token", async () => {
    const token = await signAccessToken(payload);

    await expect(verifyAccessToken(token)).resolves.toMatchObject(payload);
  });

  it("rejects a token with one signature character changed", async () => {
    const [header, body, signature] = (await signAccessToken(payload)).split(".") as [string, string, string];
    // Change the first character: the last one has unused bits, so changing it may alter nothing
    const flipped = (signature.startsWith("A") ? "B" : "A") + signature.slice(1);

    await expect(verifyAccessToken(`${header}.${body}.${flipped}`)).rejects.toMatchObject({
      code: "ERR_JWS_SIGNATURE_VERIFICATION_FAILED",
    });
  });

  it("rejects a token signed with a different secret", async () => {
    // Everything else is valid, so only the secret can cause the rejection
    const token = await new SignJWT(payload)
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("15m")
      .setIssuer("auth-app")
      .setAudience("auth-app-client")
      .sign(new TextEncoder().encode("a-completely-different-secret-of-32+chars"));

    await expect(verifyAccessToken(token)).rejects.toMatchObject({
      code: "ERR_JWS_SIGNATURE_VERIFICATION_FAILED",
    });
  });

  it("rejects an expired token", async () => {
    vi.useFakeTimers();
    const token = await signAccessToken(payload);

    vi.advanceTimersByTime(16 * 60 * 1000);

    await expect(verifyAccessToken(token)).rejects.toMatchObject({ code: "ERR_JWT_EXPIRED" });
  });
});
