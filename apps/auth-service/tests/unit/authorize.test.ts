import { describe, it, expect } from "vitest";
import { covers, effectiveRole, pickLoginTarget, type MembershipGrant } from "../../src/utils/authorize";

// The seeded tree:
//   /acme
//   ├── /acme/acme-west
//   │   └── /acme/acme-west/peak
//   └── /acme/nova
//   /globex
const ACME = "/acme";
const WEST = "/acme/acme-west";
const PEAK = "/acme/acme-west/peak";
const NOVA = "/acme/nova";
const GLOBEX = "/globex";

// User A: ADMIN at Acme, SUBTREE
const userA: MembershipGrant = { orgId: "acme", orgPath: ACME, depth: 0, role: "ADMIN", scope: "SUBTREE" };
// User B: MANAGER at West, NODE
const userB: MembershipGrant = { orgId: "west", orgPath: WEST, depth: 1, role: "MANAGER", scope: "NODE" };

describe("covers: SUBTREE", () => {
  it.each([
    [ACME, true],
    [WEST, true],
    [PEAK, true],
    [NOVA, true],
    [GLOBEX, false],
  ])("User A reaches %s -> %s", (target, expected) => {
    expect(covers(userA, target)).toBe(expected);
  });

  it("does not leak into a sibling whose slug merely starts with the same text", () => {
    expect(covers(userA, "/acme-corp")).toBe(false);
    expect(covers(userA, "/acme-corp/branch")).toBe(false);
  });
});

describe("covers: NODE", () => {
  it.each([
    [WEST, true],
    [PEAK, false], // a child of West, but NODE does not flow down
    [ACME, false], // the parent, and it does not flow up either
    [NOVA, false],
  ])("User B reaches %s -> %s", (target, expected) => {
    expect(covers(userB, target)).toBe(expected);
  });
});

describe("effectiveRole", () => {
  it("returns null with no grants at all", () => {
    expect(effectiveRole(ACME, [])).toBeNull();
  });

  it("returns null when no grant reaches the target", () => {
    expect(effectiveRole(GLOBEX, [userA, userB])).toBeNull();
  });

  it("returns the role of the single grant that reaches it", () => {
    expect(effectiveRole(NOVA, [userA, userB])).toBe("ADMIN");
  });

  it("takes the highest role when several grants overlap, in any order", () => {
    expect(effectiveRole(WEST, [userB, userA])).toBe("ADMIN");
    expect(effectiveRole(WEST, [userA, userB])).toBe("ADMIN");
  });

  it("a NODE grant alone does not give a role at the child", () => {
    expect(effectiveRole(PEAK, [userB])).toBeNull();
  });

  it("a second NODE grant at the child does", () => {
    const peakNode: MembershipGrant = { orgId: "peak", orgPath: PEAK, depth: 2, role: "MEMBER", scope: "NODE" };
    expect(effectiveRole(PEAK, [userB, peakNode])).toBe("MEMBER");
  });
});

describe("pickLoginTarget", () => {
  it("returns null with no memberships", () => {
    expect(pickLoginTarget([])).toBeNull();
  });

  it("prefers a SUBTREE grant over a NODE grant, even a shallower one", () => {
    const shallowNode: MembershipGrant = { orgId: "acme", orgPath: ACME, depth: 0, role: "MEMBER", scope: "NODE" };
    const deepSubtree: MembershipGrant = { orgId: "west", orgPath: WEST, depth: 1, role: "ADMIN", scope: "SUBTREE" };
    expect(pickLoginTarget([shallowNode, deepSubtree])?.orgId).toBe("west");
  });

  it("among equal scopes, picks the shallowest node", () => {
    const west: MembershipGrant = { ...userA, orgId: "west", orgPath: WEST, depth: 1 };
    expect(pickLoginTarget([west, userA])?.orgId).toBe("acme");
  });

  it("does not mutate the input array", () => {
    const input = [userB, userA];
    pickLoginTarget(input);
    expect(input).toEqual([userB, userA]);
  });
});
