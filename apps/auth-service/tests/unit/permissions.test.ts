import { describe, expect, it } from "vitest";
import { ancestorPaths, hasPermission, permissionKey } from "../../src/utils/permissions";

describe("permissions utils", () => {
  it("builds dotted keys with a lowercase action", () => {
    expect(permissionKey("hotel", "booking", "CREATE")).toBe("hotel.booking.create");
  });

  it("lists ancestor paths root first", () => {
    expect(ancestorPaths("/acme/west/peak")).toEqual(["/acme", "/acme/west", "/acme/west/peak"]);
    expect(ancestorPaths("/acme")).toEqual(["/acme"]);
  });

  it("checks an exact key, not a prefix", () => {
    expect(hasPermission(["hotel.booking.read"], "hotel.booking.read")).toBe(true);
    expect(hasPermission(["hotel.booking.read"], "hotel.booking")).toBe(false);
  });
});
