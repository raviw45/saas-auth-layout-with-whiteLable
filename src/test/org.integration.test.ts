import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { env } from "../config/env";
import { registerUser } from "../modules/auth/auth.service";
import { assignMembership } from "../modules/org/membership.store";
import { createOrg } from "../modules/org/org.store";

// setup.ts empties Postgres and Redis before each test
const app = buildApp();
const AUTH = env.AUTH_HOST;
const PASSWORD = "correct-password-123";

const post = (path: string, h = AUTH) => request(app).post(path).set("Host", h).set("Origin", `http://${h}`);
const patch = (path: string, h: string) => request(app).patch(path).set("Host", h).set("Origin", `http://${h}`);
const del = (path: string, h: string) => request(app).delete(path).set("Host", h).set("Origin", `http://${h}`);
const get = (path: string, h: string) => request(app).get(path).set("Host", h);

const cookiesOf = (res: request.Response) =>
  ((res.headers["set-cookie"] ?? []) as unknown as string[]).map((c) => c.split(";")[0]).join("; ");

/** login on the auth host, follow the handoff, return the cookie header for that tenant */
async function signIn(email: string) {
  const login = await post("/auth/login").send({ email, password: PASSWORD }).expect(200);
  const url = new URL(login.body.redirectTo);
  const cb = await get(url.pathname + url.search, url.hostname).expect(200);
  return { cookie: cookiesOf(cb), host: url.hostname };
}

let ids: { acme: string; west: string; nova: string; a: string; b: string; c: string };

// Acme (agency) ── West (branch)
//              └─ Nova (sub-agency)
// A: ADMIN, SUBTREE at Acme    B: MANAGER, NODE at West    C: no membership
beforeEach(async () => {
  const acme = await createOrg({ type: "AGENCY", name: "Acme", slug: "acme" });
  const west = await createOrg({ type: "BRANCH", name: "West", slug: "acme-west", parentId: acme.id });
  const nova = await createOrg({ type: "SUBAGENCY", name: "Nova", slug: "nova", parentId: acme.id, isWhiteLabel: true });
  const a = await registerUser("a@example.com", PASSWORD, "A");
  const b = await registerUser("b@example.com", PASSWORD, "B");
  const c = await registerUser("c@example.com", PASSWORD, "C");
  await assignMembership(a.id, acme.id, "ADMIN", "SUBTREE");
  await assignMembership(b.id, west.id, "MANAGER", "NODE");
  ids = { acme: acme.id, west: west.id, nova: nova.id, a: a.id, b: b.id, c: c.id };
});

describe("POST /orgs", () => {
  it("creates a sub-agency under a branch", async () => {
    const { cookie, host } = await signIn("a@example.com");
    const res = await post("/orgs", host)
      .set("Cookie", cookie)
      .send({ type: "SUBAGENCY", name: "Peak", slug: "peak", parentId: ids.west, isWhiteLabel: true })
      .expect(201);
    expect(res.body.path).toBe("/acme/acme-west/peak");
  });

  it("rejects a reserved slug and a branch under a branch", async () => {
    const { cookie, host } = await signIn("a@example.com");
    await post("/orgs", host).set("Cookie", cookie).send({ type: "SUBAGENCY", name: "x", slug: "auth", parentId: ids.acme }).expect(400);
    await post("/orgs", host).set("Cookie", cookie).send({ type: "BRANCH", name: "x", slug: "east", parentId: ids.west }).expect(400);
  });

  it("forbids a manager from creating orgs", async () => {
    const { cookie, host } = await signIn("b@example.com");
    await post("/orgs", host).set("Cookie", cookie).send({ type: "SUBAGENCY", name: "x", slug: "xyz", parentId: ids.west }).expect(403);
  });

  it("requires a session", async () => {
    await post("/orgs", "acme.localhost").send({ type: "SUBAGENCY", name: "x", slug: "xyz", parentId: ids.west }).expect(401);
  });
});

describe("members", () => {
  it("lists members with their user ids", async () => {
    const { cookie, host } = await signIn("a@example.com");
    const res = await get(`/orgs/${ids.west}/members`, host).set("Cookie", cookie).expect(200);
    expect(res.body).toEqual([{ userId: ids.b, name: "B", email: "b@example.com", role: "MANAGER", scope: "NODE" }]);
  });

  it("adds a member, but never above the actor's own role", async () => {
    const { cookie, host } = await signIn("a@example.com");
    await post(`/orgs/${ids.nova}/members`, host).set("Cookie", cookie).send({ email: "c@example.com", role: "OWNER" }).expect(403);
    await post(`/orgs/${ids.nova}/members`, host).set("Cookie", cookie).send({ email: "c@example.com", role: "MEMBER" }).expect(201);
  });

  it("hides orgs outside the actor's reach with 404", async () => {
    const globex = await createOrg({ type: "AGENCY", name: "Globex", slug: "globex" });
    const { cookie, host } = await signIn("a@example.com");
    await get(`/orgs/${globex.id}/members`, host).set("Cookie", cookie).expect(404);
  });

  it("changing a role revokes the member's session", async () => {
    const admin = await signIn("a@example.com");
    const member = await signIn("b@example.com");
    const res = await patch(`/orgs/${ids.west}/members/${ids.b}`, admin.host).set("Cookie", admin.cookie).send({ role: "MEMBER" }).expect(200);
    expect(res.body).toEqual({ userId: ids.b, role: "MEMBER", scope: "NODE" });
    await get("/auth/me", member.host).set("Cookie", member.cookie).expect(401);
  });

  it("blocks changing your own membership", async () => {
    const { cookie, host } = await signIn("a@example.com");
    await patch(`/orgs/${ids.acme}/members/${ids.a}`, host).set("Cookie", cookie).send({ role: "MEMBER" }).expect(400);
  });
});

describe("DELETE /orgs/:orgId/members/:userId", () => {
  it("removes the member and ends their live session immediately", async () => {
    const admin = await signIn("a@example.com");
    const member = await signIn("b@example.com");
    await get("/auth/me", member.host).set("Cookie", member.cookie).expect(200);

    await del(`/orgs/${ids.west}/members/${ids.b}`, admin.host).set("Cookie", admin.cookie).expect(204);

    await get("/auth/me", member.host).set("Cookie", member.cookie).expect(401);
    await post("/auth/refresh", member.host).set("Cookie", member.cookie).expect(401);
    const list = await get(`/orgs/${ids.west}/members`, admin.host).set("Cookie", admin.cookie).expect(200);
    expect(list.body).toEqual([]);
  });

  it("returns 404 for someone who is not a member there", async () => {
    const { cookie, host } = await signIn("a@example.com");
    await del(`/orgs/${ids.west}/members/${ids.c}`, host).set("Cookie", cookie).expect(404);
  });

  it("blocks removing yourself", async () => {
    const { cookie, host } = await signIn("a@example.com");
    await del(`/orgs/${ids.acme}/members/${ids.a}`, host).set("Cookie", cookie).expect(400);
  });

  it("blocks removing someone ranked above you", async () => {
    await assignMembership(ids.c, ids.west, "OWNER", "NODE");
    const { cookie, host } = await signIn("a@example.com"); // ADMIN at West via SUBTREE
    await del(`/orgs/${ids.west}/members/${ids.c}`, host).set("Cookie", cookie).expect(403);
  });

  it("forbids a manager from removing members", async () => {
    await assignMembership(ids.c, ids.west, "MEMBER", "NODE");
    const { cookie, host } = await signIn("b@example.com");
    await del(`/orgs/${ids.west}/members/${ids.c}`, host).set("Cookie", cookie).expect(403);
  });

  it("rejects a malformed user id with 400", async () => {
    const { cookie, host } = await signIn("a@example.com");
    await del(`/orgs/${ids.west}/members/not-a-uuid`, host).set("Cookie", cookie).expect(400);
  });
});
