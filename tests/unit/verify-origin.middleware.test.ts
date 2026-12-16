import type { Request, Response } from "express";
import { describe, it, expect, vi } from "vitest";
import { verifyOrigin } from "../../src/middleware/verify-origin.middleware";

function run(req: { method: string; hostname: string; headers: Record<string, string> }) {
  const next = vi.fn();
  verifyOrigin(req as unknown as Request, {} as Response, next);
  return next.mock.calls[0]?.[0] as { statusCode?: number } | undefined;
}

describe("verifyOrigin", () => {
  it("lets safe methods through without any header", () => {
    expect(run({ method: "GET", hostname: "acme.localhost", headers: {} })).toBeUndefined();
  });

  it("accepts an Origin whose host equals the request host", () => {
    const err = run({ method: "POST", hostname: "acme.localhost", headers: { origin: "http://acme.localhost:8080" } });
    expect(err).toBeUndefined();
  });

  it("falls back to Referer when Origin is absent", () => {
    const err = run({ method: "POST", hostname: "acme.localhost", headers: { referer: "http://acme.localhost/page" } });
    expect(err).toBeUndefined();
  });

  it("rejects a different host", () => {
    const err = run({ method: "POST", hostname: "acme.localhost", headers: { origin: "http://evil.example" } });
    expect(err?.statusCode).toBe(403);
  });

  it("rejects a sibling tenant's origin", () => {
    const err = run({ method: "POST", hostname: "acme.localhost", headers: { origin: "http://nova.localhost" } });
    expect(err?.statusCode).toBe(403);
  });

  it("rejects when both Origin and Referer are missing", () => {
    expect(run({ method: "POST", hostname: "acme.localhost", headers: {} })?.statusCode).toBe(403);
  });

  it("rejects a malformed Origin", () => {
    expect(run({ method: "DELETE", hostname: "acme.localhost", headers: { origin: "not a url" } })?.statusCode).toBe(403);
  });
});
