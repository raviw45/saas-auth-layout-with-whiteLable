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
let seen: { url?: string; method?: string; headers: IncomingHttpHeaders } | null;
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
      const c = claims(session === "nomodule" ? ["platform"] : ["platform", "demo"]);
      return void res.end(JSON.stringify({ context: {}, response: c }));
    }
    res.end(JSON.stringify({ from: "auth-stub", url: req.url }));
  });
  upstream = createServer((req, res) => {
    seen = { url: req.url, method: req.method, headers: req.headers };
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ ok: true }));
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
