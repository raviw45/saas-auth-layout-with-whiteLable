import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { verifyClaims, type Claims } from "@platform/shared";
import { buildApp } from "../src/app";

// Two stand-ins: the auth service (answers /internal/introspect from the cookie) and a domain service
// (records exactly what the gateway forwarded).
const SIGNING = "s".repeat(40);
const KEY = "k".repeat(40);

const claims = (modules: string[]): Claims => ({ sub: "u1", org: "o1", orgPath: "/acme", orgRole: "ADMIN", permissions: ["demo.item.read"], modules, sv: 0, av: 1 });

let authStub: Server;
let upstream: Server;
let seen: { url?: string; method?: string; headers: IncomingHttpHeaders; body?: string } | null;
let authSeen: { url?: string; headers: IncomingHttpHeaders } | null;

const listen = (server: Server, port: number) => new Promise<void>((r) => server.listen(port, "127.0.0.1", r));

beforeAll(async () => {
  authStub = createServer((req, res) => {
    authSeen = { url: req.url, headers: req.headers };
    res.setHeader("content-type", "application/json");
    if (req.url === "/internal/introspect") {
      if (req.headers["x-internal-key"] !== KEY) return void res.writeHead(404).end("{}");
      const session = /session=(\w+)/.exec(req.headers.cookie ?? "")?.[1];
      if (!session) return void res.writeHead(401).end("{}");
      if (session === "boom") return void res.writeHead(500).end("oops");
      if (session === "empty") return void res.end(JSON.stringify({ context: {}, response: null }));
      if (session === "junk") return void res.end("<html>not json</html>");
      if (session === "other") return void res.end(JSON.stringify({ context: {}, response: { ...claims(["demo"]), sub: "u2", org: "o2" } }));
      const c = claims(session === "nomodule" ? ["platform"] : ["platform", "demo"]);
      return void res.end(JSON.stringify({ context: {}, response: c }));
    }
    res.end(JSON.stringify({ from: "auth-stub", url: req.url }));
  });
  upstream = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      seen = { url: req.url, method: req.method, headers: req.headers, body: Buffer.concat(chunks).toString() };
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await listen(authStub, 47001);
  await listen(upstream, 47002);
});
afterAll(() => {
  authStub.close();
  upstream.close();
});
beforeEach(() => {
  seen = null;
  authSeen = null;
});

const app = buildApp();
const get = (path: string) => request(app).get(path).set("Host", "acme.localhost");
const post = (path: string) => request(app).post(path).set("Host", "acme.localhost").set("Origin", "http://acme.localhost");

describe("domain service routing", () => {
  it("rejects a caller with no session and never reaches the service", async () => {
    await get("/api/demo/items").expect(401);
    expect(seen).toBeNull();
  });

  it("forwards signed claims, strips cookies and spoofed internal headers, and rewrites the path", async () => {
    const forged = Buffer.from(JSON.stringify({ ...claims(["demo"]), permissions: ["demo.item.delete"] })).toString("base64url");
    await get("/api/demo/items?limit=5").set("Cookie", "session=abc").set("x-internal-claims", forged).set("x-internal-key", "evil").expect(200);

    expect(seen?.url).toBe("/items?limit=5");
    expect(seen?.headers.cookie).toBeUndefined();
    expect(seen?.headers["x-internal-key"]).toBeUndefined();
    const verified = verifyClaims(seen!.headers, SIGNING, "GET");
    expect(verified.permissions).toEqual(["demo.item.read"]); // the real claims, not the forged ones
    expect(seen?.headers["x-transaction-id"]).toBeTruthy();
  });

  it("introspection sends the user's Host and cookie plus the internal key", async () => {
    await get("/api/demo/items").set("Cookie", "session=abc").expect(200);
    expect(authSeen?.headers.host).toBe("acme.localhost");
    expect(authSeen?.headers.cookie).toBe("session=abc");
  });

  it("refuses an org whose plan does not include the module", async () => {
    await get("/api/demo/items").set("Cookie", "session=nomodule").expect(403);
    expect(seen).toBeNull();
  });

  it("applies the CSRF origin check to state-changing calls", async () => {
    await request(app).post("/api/demo/items").set("Host", "acme.localhost").set("Origin", "http://evil.test").set("Cookie", "session=abc").send({}).expect(403);
    await post("/api/demo/items").set("Cookie", "session=abc").send({ name: "x" }).expect(200);
    expect(seen?.method).toBe("POST");
  });

  it("answers 404 for an unknown module", async () => {
    await get("/api/hotel/items").set("Cookie", "session=abc").expect(404);
  });
});

describe("billing", () => {
  it("/api/billing needs a session but not a purchased module", async () => {
    await get("/api/billing/payments").expect(401);
    await get("/api/billing/payments").set("Cookie", "session=nomodule").expect(200);
    expect(seen?.url).toBe("/payments");
    expect(verifyClaims(seen!.headers, SIGNING, "GET").org).toBe("o1");
  });

  it("webhooks pass through with no session, the raw body intact, and no cookie or claims", async () => {
    const body = JSON.stringify({ type: "payment.succeeded", ref: "r1" });
    await request(app).post("/webhooks/billing/mock").set("Host", "api.example.com").set("x-mock-signature", "sig").set("x-internal-claims", "forged").set("content-type", "application/json").send(body).expect(200);
    expect(authSeen).toBeNull(); // never introspected
    expect(seen?.url).toBe("/webhooks/mock");
    expect(seen?.headers["x-mock-signature"]).toBe("sig");
    expect(seen?.headers["x-internal-claims"]).toBeUndefined();
  });
});

describe("auth surface", () => {
  it("proxies /auth to the auth service as-is", async () => {
    const res = await get("/auth/me").set("Cookie", "session=abc").expect(200);
    expect(res.body.from).toBe("auth-stub");
    expect(res.body.url).toBe("/auth/me"); // prefix must survive the hop
    expect(authSeen?.headers.cookie).toBe("session=abc");
  });

  it("keeps the full path and query for every auth-surface prefix", async () => {
    await get("/orgs/abc/members?x=1").set("Cookie", "session=abc").expect(200);
    expect(authSeen?.url).toBe("/orgs/abc/members?x=1");
    await get("/platform/modules").set("Cookie", "session=abc").expect(200);
    expect(authSeen?.url).toBe("/platform/modules");
  });

  it("never exposes /internal", async () => {
    await get("/internal/introspect").set("x-internal-key", KEY).expect(404);
    expect(authSeen).toBeNull();
  });
});

describe("introspection failures", () => {
  it("an auth-service error is a 502, never a pass-through", async () => {
    await get("/api/demo/items").set("Cookie", "session=boom").expect(502);
    expect(seen).toBeNull();
  });

  it("an unreadable or empty answer is refused without reaching the service", async () => {
    await get("/api/demo/items").set("Cookie", "session=empty").expect(401);
    await get("/api/demo/items").set("Cookie", "session=junk").expect(502);
    expect(seen).toBeNull();
  });

  it("an unreachable auth service is a 502", async () => {
    await new Promise((r) => authStub.close(r));
    try {
      await get("/api/demo/items").set("Cookie", "session=abc").expect(502);
      expect(seen).toBeNull();
    } finally {
      await listen(authStub, 47001);
    }
  });

  it("each request is introspected on its own: no claims leak between users", async () => {
    await get("/api/demo/items").set("Cookie", "session=abc").expect(200);
    expect(verifyClaims(seen!.headers, SIGNING, "GET").sub).toBe("u1");
    await get("/api/demo/items").set("Cookie", "session=other").expect(200);
    expect(verifyClaims(seen!.headers, SIGNING, "GET")).toMatchObject({ sub: "u2", org: "o2" });
  });
});

describe("what reaches the domain service", () => {
  it("streams the request body through untouched", async () => {
    const body = JSON.stringify({ name: "x".repeat(5000), unicode: "ñ✓" });
    await post("/api/demo/items").set("Cookie", "session=abc").set("content-type", "application/json").send(body).expect(200);
    expect(seen?.body).toBe(body);
  });

  it("removes client-supplied forwarding headers and sets its own transaction id", async () => {
    await get("/api/demo/items").set("Cookie", "session=abc").set("X-Forwarded-Host", "evil.test").set("X-Forwarded-Proto", "https").set("X-Transaction-Id", "not-a-uuid").expect(200);
    expect(seen?.headers["x-forwarded-host"]).toBeUndefined();
    expect(seen?.headers["x-transaction-id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(seen?.headers["x-transaction-id"]).not.toBe("not-a-uuid");
  });

  it("a signature cannot be reused for a different verb", async () => {
    await get("/api/demo/items").set("Cookie", "session=abc").expect(200);
    const headers = seen!.headers;
    expect(() => verifyClaims(headers, SIGNING, "DELETE")).toThrow();
  });

  it("passes the upstream's status and body back to the caller", async () => {
    const res = await get("/api/demo/items").set("Cookie", "session=abc").expect(200);
    expect(res.body).toEqual({ ok: true });
  });
});

describe("gateway basics", () => {
  it("serves /health without touching any service", async () => {
    const res = await request(app).get("/health").expect(200);
    expect(res.body.response).toEqual({ ok: true });
    expect(authSeen).toBeNull();
    expect(seen).toBeNull();
  });

  it("answers an unknown path in the standard envelope, with security headers and a transaction id", async () => {
    const res = await request(app).get("/nothing/here").expect(404);
    expect(res.body.context).toMatchObject({ statusCode: 404 });
    expect(res.headers["x-transaction-id"]).toBeTruthy();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("only answers CORS for the configured client origin", async () => {
    const ok = await request(app).get("/health").set("Origin", "http://localhost:3000");
    expect(ok.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
    expect(ok.headers["access-control-allow-credentials"]).toBe("true");
    const bad = await request(app).get("/health").set("Origin", "http://evil.test");
    expect(bad.headers["access-control-allow-origin"]).not.toBe("http://evil.test");
  });
});
