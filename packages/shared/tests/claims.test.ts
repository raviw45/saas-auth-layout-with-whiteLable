import { describe, expect, it } from "vitest";
import { ApiError, signClaims, verifyClaims, type Claims } from "../src";

const SECRET = "x".repeat(40);
const claims: Claims = { sub: "u1", org: "o1", orgPath: "/acme", orgRole: "ADMIN", permissions: ["demo.item.read"], modules: ["demo"], sv: 0, av: 1 };

describe("signed claims", () => {
  it("round-trips", () => {
    const headers = signClaims(claims, SECRET, "GET");
    expect(verifyClaims(headers, SECRET, "GET")).toEqual(claims);
  });

  it("rejects a wrong secret, a tampered body, a different method and a stale timestamp", () => {
    const headers = signClaims(claims, SECRET, "GET");
    expect(() => verifyClaims(headers, "y".repeat(40), "GET")).toThrow(ApiError);
    const evil = Buffer.from(JSON.stringify({ ...claims, permissions: ["demo.item.delete"] })).toString("base64url");
    expect(() => verifyClaims({ ...headers, "x-internal-claims": evil }, SECRET, "GET")).toThrow(ApiError);
    expect(() => verifyClaims(headers, SECRET, "DELETE")).toThrow(ApiError);
    expect(() => verifyClaims(headers, SECRET, "GET", Date.now() + 120_000)).toThrow(ApiError);
  });

  it("rejects missing headers", () => {
    expect(() => verifyClaims({}, SECRET, "GET")).toThrow(ApiError);
  });
});
