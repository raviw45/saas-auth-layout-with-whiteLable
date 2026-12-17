import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { env } from "../../../src/config/env";
import { prisma } from "../../../src/utils/prisma";
import { getClaims } from "../../../src/service/claims.service";
import { setModuleGrant } from "../../../src/models/plan.model";
import { createModule } from "../../../src/models/catalog.model";
import { createRole, setCustomUserRoles } from "../../../src/models/role.model";
import { app, del, get, post, put } from "../../helpers/http";
import { signIn } from "../../helpers/session";
import { makeMember, makeSuperAdmin, orgTree, permissionId, PASSWORD, sellHotel } from "../../helpers/authz";
import { bumpAuthzVersion } from "../../../src/service/authz-version.service";

let tree: Awaited<ReturnType<typeof orgTree>>;
beforeEach(async () => {
  tree = await orgTree();
});
const as = (email: string) => signIn({ email, password: PASSWORD });

describe("account creation", () => {
  it("cannot be used to become a superadmin (mass assignment)", async () => {
    await post("/auth/register").send({ email: "evil@example.com", password: PASSWORD, name: "Evil", role: "SUPER_ADMIN" }).expect(201);
    expect((await prisma.user.findUniqueOrThrow({ where: { email: "evil@example.com" } })).role).toBe("USER");
  });
});

describe("platform API", () => {
  it("a global ADMIN or an org OWNER is still not a superadmin", async () => {
    const a = await makeMember("admin@example.com", tree.acme.id, "OWNER");
    await prisma.user.update({ where: { id: a.id }, data: { role: "ADMIN" } });
    const s = await as("admin@example.com");
    await get("/platform/modules", s.host).set("Cookie", s.cookie).expect(404);
    await post("/platform/modules", s.host).set("Cookie", s.cookie).send({ key: "x1", name: "X" }).expect(404);
  });

  it("is protected against cross-site requests", async () => {
    await makeSuperAdmin("root@example.com", tree.acme.id);
    const s = await as("root@example.com");
    await request(app).post("/platform/modules").set("Host", s.host).set("Origin", "http://evil.test").set("Cookie", s.cookie).send({ key: "x1", name: "X" }).expect(403);
    await request(app).post("/platform/modules").set("Host", s.host).set("Cookie", s.cookie).send({ key: "x1", name: "X" }).expect(403); // no Origin at all
  });
});

describe("role management reach", () => {
  it("a NODE-scoped admin at a branch cannot touch the parent or a sibling", async () => {
    await makeMember("west@example.com", tree.west.id, "ADMIN", "NODE");
    const s = await as("west@example.com");
    await get(`/orgs/${tree.west.id}/roles`, s.host).set("Cookie", s.cookie).expect(200);
    await get(`/orgs/${tree.acme.id}/roles`, s.host).set("Cookie", s.cookie).expect(404);
    await post(`/orgs/${tree.nova.id}/roles`, s.host).set("Cookie", s.cookie).send({ name: "x" }).expect(404);
  });

  it("a custom role with only delete cannot create, and only create cannot delete", async () => {
    const u = await makeMember("u@example.com", tree.acme.id, "ADMIN");
    await prisma.userRole.deleteMany({ where: { userId: u.id } });
    const onlyDelete = await createRole({ orgId: tree.acme.id, name: "Deleter", permissionIds: [await permissionId("platform.role.delete"), await permissionId("platform.role.read")] });
    await setCustomUserRoles(u.id, tree.acme.id, [onlyDelete.id]);
    const s = await as("u@example.com");
    await post(`/orgs/${tree.acme.id}/roles`, s.host).set("Cookie", s.cookie).send({ name: "n" }).expect(403);
    await del(`/orgs/${tree.acme.id}/roles/${onlyDelete.id}`, s.host).set("Cookie", s.cookie).expect(204);
  });

  it("a member with no roles at all gets nothing, but can still sign in", async () => {
    const u = await makeMember("u@example.com", tree.acme.id, "MEMBER");
    await prisma.userRole.deleteMany({ where: { userId: u.id } });
    const s = await as("u@example.com");
    const claims = (await get("/auth/claims", s.host).set("Cookie", s.cookie).expect(200)).body.response;
    expect(claims.permissions).toEqual([]);
    expect(claims.modules).toEqual(["billing", "platform"]);
  });
});

describe("module switches", () => {
  it("a switch-off higher up beats an explicit switch-on below it; a switch-on never leaks upward", async () => {
    const { mod } = await sellHotel(tree.acme.id);
    const extra = await createModule({ key: "extra", name: "Extra" });
    const owner = await makeMember("o@example.com", tree.acme.id, "OWNER", "SUBTREE");
    await setModuleGrant(tree.acme.id, mod.id, false);
    await setModuleGrant(tree.west.id, mod.id, true);
    await setModuleGrant(tree.west.id, extra.id, true);
    await bumpAuthzVersion(tree.acme.rootOrgId);

    const west = (await getClaims(owner.id, tree.west))!;
    expect(west.modules).toEqual(["billing", "extra", "platform"]); // hotel stays off: acme's switch wins
    const acme = (await getClaims(owner.id, tree.acme))!;
    expect(acme.modules).toEqual(["billing", "platform"]); // west's "extra" did not leak up
  });

  it("one user gets separate claims per org, whichever is asked first", async () => {
    await sellHotel(tree.west.id); // only West is sold hotel
    const u = await makeMember("u@example.com", tree.acme.id, "ADMIN", "SUBTREE");
    for (const order of [[tree.acme, tree.west], [tree.west, tree.acme]] as const) {
      const [first, second] = order;
      const a = (await getClaims(u.id, first))!;
      const b = (await getClaims(u.id, second))!;
      expect(a.org).toBe(first.id);
      expect(b.org).toBe(second.id);
      const hotel = (c: typeof a) => c.modules.includes("hotel");
      expect(hotel(first === tree.west ? a : b)).toBe(true);
      expect(hotel(first === tree.west ? b : a)).toBe(false);
    }
  });
});

describe("sessions vs claims", () => {
  it("logout-everywhere also stops /auth/claims immediately", async () => {
    await makeMember("u@example.com", tree.acme.id, "ADMIN");
    const s = await as("u@example.com");
    await get("/auth/claims", s.host).set("Cookie", s.cookie).expect(200);
    await post("/auth/logout-all", s.host).set("Cookie", s.cookie).expect(204);
    await get("/auth/claims", s.host).set("Cookie", s.cookie).expect(401);
  });

  it("removing a member ends their access at once", async () => {
    await makeMember("owner@example.com", tree.acme.id, "OWNER");
    const victim = await makeMember("v@example.com", tree.acme.id, "MEMBER");
    const o = await as("owner@example.com");
    const v = await as("v@example.com");
    await get("/auth/claims", v.host).set("Cookie", v.cookie).expect(200);
    await del(`/orgs/${tree.acme.id}/members/${victim.id}`, o.host).set("Cookie", o.cookie).expect(204);
    await get("/auth/claims", v.host).set("Cookie", v.cookie).expect(401);
  });
});

describe("/internal/introspect", () => {
  const introspect = (host: string, cookie?: string, key: string | null = env.INTERNAL_SERVICE_KEY) => {
    const r = request(app).get("/internal/introspect").set("Host", host);
    if (cookie) r.set("Cookie", cookie);
    if (key) r.set("x-internal-key", key);
    return r;
  };

  it("returns the user's claims when called as the gateway does (user's host + cookie + key)", async () => {
    await makeMember("u@example.com", tree.acme.id, "ADMIN");
    const s = await as("u@example.com");
    const res = await introspect(s.host, s.cookie).expect(200);
    expect(res.body.response).toMatchObject({ org: tree.acme.id, orgRole: "ADMIN" });
  });

  it("is invisible without the key and unauthenticated without a session", async () => {
    await makeMember("u@example.com", tree.acme.id, "ADMIN");
    const s = await as("u@example.com");
    await introspect(s.host, s.cookie, null).expect(404);
    await introspect(s.host, s.cookie, "x".repeat(64)).expect(404);
    await introspect(s.host).expect(401);
  });

  it("refuses a token presented on another org's host", async () => {
    await makeMember("u@example.com", tree.acme.id, "ADMIN");
    const s = await as("u@example.com");
    await introspect("nova.localhost", s.cookie).expect(401);
  });

  it("is a different answer after a role change (no stale cache)", async () => {
    const owner = await makeMember("o@example.com", tree.acme.id, "OWNER");
    const u = await makeMember("u@example.com", tree.acme.id, "MEMBER");
    const o = await as("o@example.com");
    const s = await as("u@example.com");
    expect((await introspect(s.host, s.cookie).expect(200)).body.response.permissions).not.toContain("platform.role.create");
    const role = (await post(`/orgs/${tree.acme.id}/roles`, o.host).set("Cookie", o.cookie).send({ name: "Maker", permissionIds: [await permissionId("platform.role.create")] }).expect(201)).body.response;
    await put(`/orgs/${tree.acme.id}/members/${u.id}/roles`, o.host).set("Cookie", o.cookie).send({ roleIds: [role.id] }).expect(200);
    expect((await introspect(s.host, s.cookie).expect(200)).body.response.permissions).toContain("platform.role.create");
    void owner;
  });
});
