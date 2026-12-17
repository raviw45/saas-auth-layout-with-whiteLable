import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { claimsVerifier, createErrorHandler, hasPermission, requires, requiresModule, signClaims, transactionIdMiddleware, verifyClaims, type Claims } from "../src";

const SECRET = "s".repeat(40);
const base: Claims = { sub: "u1", org: "o1", orgPath: "/acme", orgRole: "ADMIN", permissions: ["hotel.booking.read", "hotel.booking.update"], modules: ["hotel"], sv: 0, av: 1 };

const app = express();
app.use(transactionIdMiddleware);
app.use(claimsVerifier(SECRET));
app.get("/read", requires("hotel.booking.read"), (req, res) => void res.json({ who: req.claims!.sub }));
app.delete("/delete", requires("hotel.booking.delete"), (_q, res) => void res.json({}));
app.get("/hotel", requiresModule("hotel"), (_q, res) => void res.json({}));
app.get("/flight", requiresModule("flight"), (_q, res) => void res.json({}));
app.use(createErrorHandler({ logger: { error() {} } as never, production: true }));

const as = (method: "get" | "delete", path: string, claims = base) => request(app)[method](path).set(signClaims(claims, SECRET, method.toUpperCase()));

describe("claimsVerifier", () => {
  it("accepts gateway-signed claims and exposes them on req.claims", async () => {
    expect((await as("get", "/read")).body).toEqual({ who: "u1" });
  });

  it("rejects no headers, a wrong secret, a tampered body, another verb and an old timestamp with the same 401", async () => {
    const results = await Promise.all([
      request(app).get("/read"),
      request(app).get("/read").set(signClaims(base, "x".repeat(40), "GET")),
      request(app).get("/read").set({ ...signClaims(base, SECRET, "GET"), "x-internal-claims": Buffer.from(JSON.stringify({ ...base, sub: "admin" })).toString("base64url") }),
      request(app).get("/read").set(signClaims(base, SECRET, "DELETE")),
      request(app).get("/read").set(signClaims(base, SECRET, "GET", Date.now() - 5 * 60_000)),
    ]);
    for (const r of results) {
      expect(r.status).toBe(401);
      expect(r.body.context.message).toBe("Not authenticated");
    }
  });

  it("rejects correctly signed but malformed claims", () => {
    const bad = signClaims({ ...base, permissions: "all" as never }, SECRET, "GET");
    expect(() => verifyClaims(bad, SECRET, "GET")).toThrow();
  });

  it("accepts header values delivered as arrays", () => {
    const h = signClaims(base, SECRET, "GET");
    const arrays = Object.fromEntries(Object.entries(h).map(([k, v]) => [k, [v]]));
    expect(verifyClaims(arrays, SECRET, "GET").sub).toBe("u1");
  });
});

describe("requires / requiresModule", () => {
  it("checks the exact permission key", async () => {
    await as("get", "/read").expect(200);
    await as("delete", "/delete").expect(403);
    await as("get", "/read", { ...base, permissions: ["hotel.booking.readonly"] }).expect(403);
  });

  it("checks the module list", async () => {
    await as("get", "/hotel").expect(200);
    await as("get", "/flight").expect(403);
  });

  it("hasPermission is an exact match", () => {
    expect(hasPermission(["a.b.c"], "a.b.c")).toBe(true);
    expect(hasPermission(["a.b.c"], "a.b")).toBe(false);
    expect(hasPermission([], "a.b.c")).toBe(false);
  });
});
