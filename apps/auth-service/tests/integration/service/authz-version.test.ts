import { describe, expect, it } from "vitest";
import { bumpAuthzVersion, bumpGlobalAuthzVersion, getAuthzVersion } from "../../../src/service/authz-version.service";

describe("authorization version", () => {
  it("starts at 0 and only goes up", async () => {
    expect(await getAuthzVersion("root-1")).toBe(0);
    await bumpAuthzVersion("root-1");
    await bumpAuthzVersion("root-1");
    expect(await getAuthzVersion("root-1")).toBe(2);
  });

  it("an agency bump does not affect another agency, a global bump affects all", async () => {
    await bumpAuthzVersion("root-1");
    expect(await getAuthzVersion("root-2")).toBe(0);
    await bumpGlobalAuthzVersion();
    expect(await getAuthzVersion("root-1")).toBe(2);
    expect(await getAuthzVersion("root-2")).toBe(1);
  });
});
