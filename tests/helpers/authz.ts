import { prisma } from "../../src/utils/prisma";
import { registerUser } from "../../src/service/auth.service";
import { createOrg } from "../../src/models/org.model";
import { assignMembership } from "../../src/models/membership.model";
import { createModule, createResource, listPermissionKeys } from "../../src/models/catalog.model";
import { createPlan, setPlanModules, upsertSubscription } from "../../src/models/plan.model";
import type { MemberScope, OrgRole } from "../../src/types/org";

export const PASSWORD = "correct-password-123";

export async function makeUser(email: string) {
  return registerUser(email, PASSWORD, email.split("@")[0]!);
}

export async function makeSuperAdmin(email: string, orgId: string) {
  const user = await makeUser(email);
  await prisma.user.update({ where: { id: user.id }, data: { role: "SUPER_ADMIN" } });
  await assignMembership(user.id, orgId, "OWNER", "SUBTREE");
  return user;
}

export async function makeMember(email: string, orgId: string, role: OrgRole, scope: MemberScope = "SUBTREE") {
  const user = await makeUser(email);
  await assignMembership(user.id, orgId, role, scope);
  return user;
}

// A "hotel" module with a "booking" resource, sold on plan "pro" to the given org
export async function sellHotel(orgId: string) {
  const mod = await createModule({ key: "hotel", name: "Hotel" });
  await createResource(mod.id, "booking", "Bookings");
  const plan = await createPlan({ key: "pro", name: "Pro" });
  await setPlanModules(plan.id, [{ moduleId: mod.id }]);
  await upsertSubscription(orgId, { planId: plan.id, status: "ACTIVE" });
  return { mod, plan };
}

export async function permissionId(key: string) {
  const found = (await listPermissionKeys()).find((p) => p.key === key);
  if (!found) throw new Error(`No such permission: ${key}`);
  return found.id;
}

export async function orgTree() {
  const acme = await createOrg({ type: "AGENCY", name: "Acme", slug: "acme" });
  const west = await createOrg({ type: "BRANCH", name: "West", slug: "acme-west", parentId: acme.id });
  const nova = await createOrg({ type: "SUBAGENCY", name: "Nova", slug: "nova", parentId: acme.id, isWhiteLabel: true });
  return { acme, west, nova };
}
