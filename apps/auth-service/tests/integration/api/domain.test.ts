import { beforeEach, describe, expect, it } from "vitest";
import { registerUser } from "../../../src/service/auth.service";
import { assignMembership } from "../../../src/models/membership.model";
import { createOrg } from "../../../src/models/org.model";
import { prisma } from "../../../src/utils/prisma";
import { del, get, hostOf, post } from "../../helpers/http";
import { signIn } from "../../helpers/session";

// setup.ts empties Postgres and Redis before each test
const PASSWORD = "correct-password-123";
const signInAs = (email: string) => signIn({ email, password: PASSWORD });

let ids: { acme: string; west: string; nova: string };

// Acme ── West
//      └─ Nova          A: ADMIN, SUBTREE at Acme     B: MANAGER, NODE at West
beforeEach(async () => {
  const acme = await createOrg({ type: "AGENCY", name: "Acme", slug: "acme" });
  const west = await createOrg({ type: "BRANCH", name: "West", slug: "acme-west", parentId: acme.id });
  const nova = await createOrg({ type: "SUBAGENCY", name: "Nova", slug: "nova", parentId: acme.id, isWhiteLabel: true });
  const a = await registerUser("a@example.com", PASSWORD, "A");
  const b = await registerUser("b@example.com", PASSWORD, "B");
  await assignMembership(a.id, acme.id, "ADMIN", "SUBTREE");
  await assignMembership(b.id, west.id, "MANAGER", "NODE");
  ids = { acme: acme.id, west: west.id, nova: nova.id };
});

describe("POST /orgs/:orgId/domains", () => {
  it("adds a pending domain, normalizes the name and returns DNS instructions", async () => {
    const { cookie, host } = await signInAs("a@example.com");
    const res = await post(`/orgs/${ids.nova}/domains`, host).set("Cookie", cookie).send({ hostname: "  Nova-Agency.TEST. " }).expect(201);

    expect(res.body.response).toMatchObject({ hostname: "nova-agency.test", status: "PENDING" });
    expect(res.body.response.dns).toMatchObject({ type: "TXT", name: "_authapp-verify.nova-agency.test" });
    expect(res.body.response.dns.value).toMatch(/^authapp-verify=/);
  });

  it.each([
    ["evil.localhost", "a platform subdomain"],
    ["localhost", "the platform apex"],
    ["auth.localhost", "the auth host"],
    ["192.168.0.1", "an IP address"],
    ["nodots", "a single label"],
    ["bad_name.com", "an invalid character"],
  ])("rejects %s (%s)", async (hostname) => {
    const { cookie, host } = await signInAs("a@example.com");
    await post(`/orgs/${ids.nova}/domains`, host).set("Cookie", cookie).send({ hostname }).expect(400);
  });

  it("rejects a hostname that is already registered, even by another org", async () => {
    const { cookie, host } = await signInAs("a@example.com");
    await post(`/orgs/${ids.nova}/domains`, host).set("Cookie", cookie).send({ hostname: "taken.test" }).expect(201);
    await post(`/orgs/${ids.west}/domains`, host).set("Cookie", cookie).send({ hostname: "TAKEN.test" }).expect(409);
  });

  it("caps the number of domains per organization", async () => {
    const { cookie, host } = await signInAs("a@example.com");
    for (let i = 0; i < 5; i++) {
      await post(`/orgs/${ids.nova}/domains`, host).set("Cookie", cookie).send({ hostname: `d${i}.test` }).expect(201);
    }
    await post(`/orgs/${ids.nova}/domains`, host).set("Cookie", cookie).send({ hostname: "d5.test" }).expect(400);
  });

  it("forbids a manager", async () => {
    const { cookie, host } = await signInAs("b@example.com");
    await post(`/orgs/${ids.west}/domains`, host).set("Cookie", cookie).send({ hostname: "west.test" }).expect(403);
  });

  it("hides an org outside the actor's reach with 404", async () => {
    const globex = await createOrg({ type: "AGENCY", name: "Globex", slug: "globex" });
    const { cookie, host } = await signInAs("a@example.com");
    await post(`/orgs/${globex.id}/domains`, host).set("Cookie", cookie).send({ hostname: "globex.test" }).expect(404);
  });

  it("requires a session", async () => {
    await post(`/orgs/${ids.nova}/domains`, hostOf("acme")).send({ hostname: "x.test" }).expect(401);
  });
});

describe("GET /orgs/:orgId/domains", () => {
  it("lists domains, showing DNS instructions only while pending", async () => {
    const { cookie, host } = await signInAs("a@example.com");
    const added = await post(`/orgs/${ids.nova}/domains`, host).set("Cookie", cookie).send({ hostname: "one.test" }).expect(201);
    await post(`/orgs/${ids.nova}/domains/${added.body.response.id}/verify`, host).set("Cookie", cookie).expect(200);
    await post(`/orgs/${ids.nova}/domains`, host).set("Cookie", cookie).send({ hostname: "two.test" }).expect(201);

    const list = await get(`/orgs/${ids.nova}/domains`, host).set("Cookie", cookie).expect(200);

    const [one, two] = list.body.response;
    expect(one).toMatchObject({ hostname: "one.test", status: "VERIFIED" });
    expect(one.dns).toBeUndefined();
    expect(two).toMatchObject({ hostname: "two.test", status: "PENDING" });
    expect(two.dns).toBeDefined();
  });
});

describe("POST /orgs/:orgId/domains/:domainId/verify", () => {
  it("verifies, then switching into the org lands on the custom domain", async () => {
    const { cookie, host } = await signInAs("a@example.com");
    const added = await post(`/orgs/${ids.nova}/domains`, host).set("Cookie", cookie).send({ hostname: "nova-agency.test" }).expect(201);

    const verified = await post(`/orgs/${ids.nova}/domains/${added.body.response.id}/verify`, host).set("Cookie", cookie).expect(200);
    expect(verified.body.response.status).toBe("VERIFIED");

    const sw = await post("/auth/switch", host).set("Cookie", cookie).send({ orgId: ids.nova }).expect(200);
    expect(new URL(sw.body.response.redirectTo).hostname).toBe("nova-agency.test");
  });

  it("is harmless to verify twice", async () => {
    const { cookie, host } = await signInAs("a@example.com");
    const added = await post(`/orgs/${ids.nova}/domains`, host).set("Cookie", cookie).send({ hostname: "twice.test" }).expect(201);
    const url = `/orgs/${ids.nova}/domains/${added.body.response.id}/verify`;
    await post(url, host).set("Cookie", cookie).expect(200);
    await post(url, host).set("Cookie", cookie).expect(200);
  });

  it("answers 400 with the DNS instructions when the record is missing", async () => {
    const { cookie, host } = await signInAs("a@example.com");
    // .test names skip DNS outside production, so use a name that can never resolve and is not .test
    const added = await post(`/orgs/${ids.nova}/domains`, host).set("Cookie", cookie).send({ hostname: "does-not-exist.invalid" }).expect(201);

    const res = await post(`/orgs/${ids.nova}/domains/${added.body.response.id}/verify`, host).set("Cookie", cookie).expect(400);

    expect(res.body.response.dns).toMatchObject({ type: "TXT", name: "_authapp-verify.does-not-exist.invalid" });
    const row = await prisma.domain.findUnique({ where: { hostname: "does-not-exist.invalid" } });
    expect(row?.status).toBe("PENDING");
  });

  it("cannot verify a domain by putting its id under a different org", async () => {
    const { cookie, host } = await signInAs("a@example.com");
    const added = await post(`/orgs/${ids.nova}/domains`, host).set("Cookie", cookie).send({ hostname: "x.test" }).expect(201);
    await post(`/orgs/${ids.west}/domains/${added.body.response.id}/verify`, host).set("Cookie", cookie).expect(404);
  });

  it("rejects a malformed domain id with 400", async () => {
    const { cookie, host } = await signInAs("a@example.com");
    await post(`/orgs/${ids.nova}/domains/not-a-uuid/verify`, host).set("Cookie", cookie).expect(400);
  });
});

describe("DELETE /orgs/:orgId/domains/:domainId", () => {
  it("removes the domain and the host stops resolving", async () => {
    const { cookie, host } = await signInAs("a@example.com");
    const added = await post(`/orgs/${ids.nova}/domains`, host).set("Cookie", cookie).send({ hostname: "gone.test" }).expect(201);
    const url = `/orgs/${ids.nova}/domains/${added.body.response.id}`;
    await post(`${url}/verify`, host).set("Cookie", cookie).expect(200);
    await get("/auth/me", "gone.test").expect(401); // resolves to Nova, just not signed in

    await del(url, host).set("Cookie", cookie).expect(204);

    await get("/auth/me", "gone.test").expect(404); // no longer a known tenant
  });

  it("returns 404 for a domain that does not exist", async () => {
    const { cookie, host } = await signInAs("a@example.com");
    await del(`/orgs/${ids.nova}/domains/123e4567-e89b-42d3-a456-426614174000`, host).set("Cookie", cookie).expect(404);
  });
});
