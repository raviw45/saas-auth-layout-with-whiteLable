import { beforeEach, describe, expect, it } from "vitest";
import { redis } from "../../../src/utils/redis";
import { prisma } from "../../../src/utils/prisma";
import { get, post, refreshCookie, cookieHeader } from "../../helpers/http";
import { followHandoff, signIn, startLogin } from "../../helpers/session";
import { makeMember, orgTree, PASSWORD } from "../../helpers/authz";

let tree: Awaited<ReturnType<typeof orgTree>>;
let admin: { id: string };
beforeEach(async () => {
  tree = await orgTree();
  admin = await makeMember("a@example.com", tree.acme.id, "ADMIN", "SUBTREE");
});
const creds = { email: "a@example.com", password: PASSWORD };

describe("GET /auth/orgs", () => {
  it("lists reachable orgs and marks the current one", async () => {
    const { cookie, host } = await signIn(creds);
    const res = await get("/auth/orgs", host).set("Cookie", cookie).expect(200);
    expect(res.body.response.map((o: { slug: string; current: boolean }) => [o.slug, o.current])).toEqual([["acme", true], ["acme-west", false], ["nova", false]]);
  });

  it("requires a session", async () => {
    await get("/auth/orgs", "acme.localhost").expect(401);
  });
});

describe("POST /auth/switch", () => {
  it("returns a handoff URL for another org that completes into a session there", async () => {
    const { cookie, host } = await signIn(creds);
    const res = await post("/auth/switch", host).set("Cookie", cookie).send({ orgId: tree.nova.id }).expect(200);
    const url = new URL(res.body.response.redirectTo);
    expect(url.hostname).toBe("nova.localhost");
    const callback = await followHandoff(url).expect(200);
    const me = await get("/auth/me", url.hostname).set("Cookie", cookieHeader(callback)).expect(200);
    expect(me.body.response.org).toBe(tree.nova.id);
  });

  it("refuses an org outside the user's reach with 404, and validates the id", async () => {
    const { createOrg } = await import("../../../src/models/org.model");
    const globex = await createOrg({ type: "AGENCY", name: "Globex", slug: "globex" });
    const { cookie, host } = await signIn(creds);
    await post("/auth/switch", host).set("Cookie", cookie).send({ orgId: globex.id }).expect(404);
    await post("/auth/switch", host).set("Cookie", cookie).send({ orgId: "nope" }).expect(400);
    await post("/auth/switch", host).set("Cookie", cookie).send({}).expect(400);
  });
});

describe("POST /auth/logout", () => {
  it("ends this session: the refresh token stops working and cookies are cleared", async () => {
    const { callback, host } = await signIn(creds);
    const refresh = refreshCookie(callback);
    const res = await post("/auth/logout", host).set("Cookie", refresh).expect(204);
    expect(((res.headers["set-cookie"] ?? []) as unknown as string[]).join(";")).toMatch(/access_token=;/);
    await post("/auth/refresh", host).set("Cookie", refresh).expect(401);
  });

  it("is harmless without a session or with garbage", async () => {
    await post("/auth/logout", "acme.localhost").expect(204);
    await post("/auth/logout", "acme.localhost").set("Cookie", "refresh_token=garbage").expect(204);
  });
});

describe("POST /auth/refresh", () => {
  it("rotates and returns a working session", async () => {
    const { callback, host } = await signIn(creds);
    const res = await post("/auth/refresh", host).set("Cookie", refreshCookie(callback)).expect(200);
    expect(res.body.response.email).toBe("a@example.com");
    expect(res.body.response).not.toHaveProperty("passwordHash");
    await get("/auth/me", host).set("Cookie", cookieHeader(res)).expect(200);
  });

  it("needs a refresh cookie", async () => {
    await post("/auth/refresh", "acme.localhost").expect(401);
  });

  it("refuses once the account is deleted", async () => {
    const { callback, host } = await signIn(creds);
    await prisma.user.delete({ where: { id: admin.id } });
    await post("/auth/refresh", host).set("Cookie", refreshCookie(callback)).expect(401);
  });

  it("refuses a session older than the absolute cap, and revokes its family", async () => {
    const { callback, host } = await signIn(creds);
    const token = refreshCookie(callback).split("=")[1]!;
    const { hashRefreshToken } = await import("../../../src/service/token.service");
    const key = `refresh:${hashRefreshToken(token)}`;
    const record = JSON.parse((await redis.get(key))!);
    record.createdAt = Date.now() - 8 * 24 * 3600 * 1000; // 8 days: past the 7 day cap
    await redis.set(key, JSON.stringify(record), "EX", 600);

    await post("/auth/refresh", host).set("Cookie", `refresh_token=${token}`).expect(401);
    expect(await redis.get(`family:${record.familyId}`)).toBeNull();
  });
});

describe("GET /auth/claims", () => {
  it("returns the caller's claims with org, role, modules and permissions", async () => {
    const { cookie, host } = await signIn(creds);
    const res = await get("/auth/claims", host).set("Cookie", cookie).expect(200);
    expect(res.body.response).toMatchObject({ sub: admin.id, org: tree.acme.id, orgPath: "/acme", orgRole: "ADMIN", modules: ["billing", "platform"] });
    expect(res.body.response.permissions).toContain("platform.role.create");
  });

  it("is a 401 without a session", async () => {
    await get("/auth/claims", "acme.localhost").expect(401);
  });
});

describe("login target", () => {
  it("startLogin lands on the default org", async () => {
    expect((await startLogin(creds)).hostname).toBe("acme.localhost");
  });
});
