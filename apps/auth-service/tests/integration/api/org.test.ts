import { beforeEach, describe, expect, it } from "vitest";
import { registerUser } from "../../../src/service/auth.service";
import { assignMembership } from "../../../src/models/membership.model";
import { createOrg } from "../../../src/models/org.model";
import { del, get, patch, post } from "../../helpers/http";
import { signIn } from "../../helpers/session";

// setup.ts empties Postgres and Redis before each test
const PASSWORD = "correct-password-123";

const signInAs = (email: string) => signIn({ email, password: PASSWORD });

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
    const { cookie, host } = await signInAs("a@example.com");
    const res = await post("/orgs", host)
      .set("Cookie", cookie)
      .send({ type: "SUBAGENCY", name: "Peak", slug: "peak", parentId: ids.west, isWhiteLabel: true })
      .expect(201);
    expect(res.body.response.path).toBe("/acme/acme-west/peak");
  });

  it("rejects a reserved slug and a branch under a branch", async () => {
    const { cookie, host } = await signInAs("a@example.com");
    await post("/orgs", host).set("Cookie", cookie).send({ type: "SUBAGENCY", name: "x", slug: "auth", parentId: ids.acme }).expect(400);
    await post("/orgs", host).set("Cookie", cookie).send({ type: "BRANCH", name: "x", slug: "east", parentId: ids.west }).expect(400);
  });

  it("forbids a manager from creating orgs", async () => {
    const { cookie, host } = await signInAs("b@example.com");
    await post("/orgs", host).set("Cookie", cookie).send({ type: "SUBAGENCY", name: "x", slug: "xyz", parentId: ids.west }).expect(403);
  });

  it("requires a session", async () => {
    await post("/orgs", "acme.localhost").send({ type: "SUBAGENCY", name: "x", slug: "xyz", parentId: ids.west }).expect(401);
  });
});

describe("members", () => {
  it("lists members with their user ids", async () => {
    const { cookie, host } = await signInAs("a@example.com");
    const res = await get(`/orgs/${ids.west}/members`, host).set("Cookie", cookie).expect(200);
    expect(res.body.response).toEqual([{ userId: ids.b, name: "B", email: "b@example.com", role: "MANAGER", scope: "NODE" }]);
  });

  it("adds a member, but never above the actor's own role", async () => {
    const { cookie, host } = await signInAs("a@example.com");
    await post(`/orgs/${ids.nova}/members`, host).set("Cookie", cookie).send({ email: "c@example.com", role: "OWNER" }).expect(403);
    await post(`/orgs/${ids.nova}/members`, host).set("Cookie", cookie).send({ email: "c@example.com", role: "MEMBER" }).expect(201);
  });

  it("hides orgs outside the actor's reach with 404", async () => {
    const globex = await createOrg({ type: "AGENCY", name: "Globex", slug: "globex" });
    const { cookie, host } = await signInAs("a@example.com");
    await get(`/orgs/${globex.id}/members`, host).set("Cookie", cookie).expect(404);
  });

  it("changing a role revokes the member's session", async () => {
    const admin = await signInAs("a@example.com");
    const member = await signInAs("b@example.com");
    const res = await patch(`/orgs/${ids.west}/members/${ids.b}`, admin.host).set("Cookie", admin.cookie).send({ role: "MEMBER" }).expect(200);
    expect(res.body.response).toEqual({ userId: ids.b, role: "MEMBER", scope: "NODE" });
    await get("/auth/me", member.host).set("Cookie", member.cookie).expect(401);
  });

  it("blocks changing your own membership", async () => {
    const { cookie, host } = await signInAs("a@example.com");
    await patch(`/orgs/${ids.acme}/members/${ids.a}`, host).set("Cookie", cookie).send({ role: "MEMBER" }).expect(400);
  });
});

describe("DELETE /orgs/:orgId/members/:userId", () => {
  it("removes the member and ends their live session immediately", async () => {
    const admin = await signInAs("a@example.com");
    const member = await signInAs("b@example.com");
    await get("/auth/me", member.host).set("Cookie", member.cookie).expect(200);

    await del(`/orgs/${ids.west}/members/${ids.b}`, admin.host).set("Cookie", admin.cookie).expect(204);

    await get("/auth/me", member.host).set("Cookie", member.cookie).expect(401);
    await post("/auth/refresh", member.host).set("Cookie", member.cookie).expect(401);
    const list = await get(`/orgs/${ids.west}/members`, admin.host).set("Cookie", admin.cookie).expect(200);
    expect(list.body.response).toEqual([]);
  });

  it("returns 404 for someone who is not a member there", async () => {
    const { cookie, host } = await signInAs("a@example.com");
    await del(`/orgs/${ids.west}/members/${ids.c}`, host).set("Cookie", cookie).expect(404);
  });

  it("blocks removing yourself", async () => {
    const { cookie, host } = await signInAs("a@example.com");
    await del(`/orgs/${ids.acme}/members/${ids.a}`, host).set("Cookie", cookie).expect(400);
  });

  it("blocks removing someone ranked above you", async () => {
    await assignMembership(ids.c, ids.west, "OWNER", "NODE");
    const { cookie, host } = await signInAs("a@example.com"); // ADMIN at West via SUBTREE
    await del(`/orgs/${ids.west}/members/${ids.c}`, host).set("Cookie", cookie).expect(403);
  });

  it("forbids a manager from removing members", async () => {
    await assignMembership(ids.c, ids.west, "MEMBER", "NODE");
    const { cookie, host } = await signInAs("b@example.com");
    await del(`/orgs/${ids.west}/members/${ids.c}`, host).set("Cookie", cookie).expect(403);
  });

  it("rejects a malformed user id with 400", async () => {
    const { cookie, host } = await signInAs("a@example.com");
    await del(`/orgs/${ids.west}/members/not-a-uuid`, host).set("Cookie", cookie).expect(400);
  });
});

describe("login with a chosen orgId", () => {
  it("lets an agency admin pick a child org, and a node-scoped manager only their own", async () => {
    const asA = await post("/auth/login").send({ email: "a@example.com", password: PASSWORD, orgId: ids.nova }).expect(200);
    expect(new URL(asA.body.response.redirectTo).hostname).toBe("nova.localhost");

    // B is MANAGER at West with NODE scope: Acme and Nova are out of reach
    await post("/auth/login").send({ email: "b@example.com", password: PASSWORD, orgId: ids.acme }).expect(404);
    await post("/auth/login").send({ email: "b@example.com", password: PASSWORD, orgId: ids.nova }).expect(404);
    await post("/auth/login").send({ email: "b@example.com", password: PASSWORD, orgId: ids.west }).expect(200);
  });
});
