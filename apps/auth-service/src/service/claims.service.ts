import { redis } from "../utils/redis";
import type { Organization } from "../types/org";
import type { Claims, PermissionAction } from "../types/authz";
import { covers, effectiveRole } from "../utils/authorize";
import { ancestorPaths } from "../utils/permissions";
import { findMembershipsWithPath } from "../models/membership.model";
import { findOrgsByPaths } from "../models/org.model";
import { findGrantsForOrgs, findSubscriptionsForOrgs, listCoreModuleKeys } from "../models/plan.model";
import { listPermissionKeys } from "../models/catalog.model";
import { findUserRolesAtOrgs } from "../models/role.model";
import { getAuthzVersion } from "./authz-version.service";
import { getSessionVersion } from "./session.service";

const CLAIMS_TTL_SECONDS = 60;
const LIVE_STATUSES = new Set(["TRIALING", "ACTIVE", "PAST_DUE"]); // past_due = grace period

// Module keys this org may use right now:
//   core modules
//   + modules of the nearest subscription (own, else the closest ancestor's) if it is live
//   + modules a superadmin switched on for this org
//   - modules a superadmin switched off here or on any ancestor
export async function enabledModulesFor(org: Organization): Promise<string[]> {
  const chain = await findOrgsByPaths(ancestorPaths(org.path)); // root first, org last
  const ids = chain.map((o) => o.id);

  const enabled = new Set((await listCoreModuleKeys()).map((m) => m.key));

  const subs = await findSubscriptionsForOrgs(ids);
  const nearest = [...chain].reverse().map((o) => subs.find((s) => s.orgId === o.id)).find(Boolean);
  if (nearest && LIVE_STATUSES.has(nearest.status)) {
    for (const pm of nearest.plan.modules) if (pm.module.isActive) enabled.add(pm.module.key);
  }

  const grants = await findGrantsForOrgs(ids);
  for (const g of grants) if (g.enabled && g.orgId === org.id) enabled.add(g.module.key);
  for (const g of grants) if (!g.enabled) enabled.delete(g.module.key);

  return [...enabled].sort();
}

// All permission keys a set of roles grants, limited to the given modules, MANAGE expanded
export async function permissionsFromRoles(
  roles: { isWildcard: boolean; baseActions: PermissionAction[]; permissions: { permissionId: string }[] }[],
  modules: string[],
): Promise<string[]> {
  const all = (await listPermissionKeys()).filter((p) => p.moduleActive && modules.includes(p.moduleKey));
  const wildcard = roles.some((r) => r.isWildcard);
  const grantedIds = new Set(roles.flatMap((r) => r.permissions.map((p) => p.permissionId)));
  const baseActions = new Set<PermissionAction>(roles.flatMap((r) => r.baseActions));

  const result = new Set<string>();
  for (const p of all) {
    if (!wildcard && !grantedIds.has(p.id) && !baseActions.has(p.action)) continue;
    // a MANAGE grant means every action on that resource
    const sameResource = all.filter((q) => q.resourceId === p.resourceId);
    if (p.action === "MANAGE") {
      for (const q of sameResource) result.add(q.key);
    } else {
      result.add(p.key);
    }
  }
  // wildcard grants MANAGE too, so expansion above already covered the resource's other actions
  return [...result].sort();
}

export async function computeClaims(userId: string, org: Organization, sv: number, av: number): Promise<Claims | null> {
  const grants = await findMembershipsWithPath(userId);
  const orgRole = effectiveRole(org.path, grants);
  if (!orgRole) return null; // no membership reaches this org

  // Roles held at any org whose membership reaches this one apply here
  const reaching = grants.filter((g) => covers(g, org.path)).map((g) => g.orgId);
  const userRoles = await findUserRolesAtOrgs(userId, reaching);
  const modules = await enabledModulesFor(org);
  const permissions = await permissionsFromRoles(
    userRoles.map((ur) => ur.role),
    modules,
  );

  return { sub: userId, org: org.id, orgPath: org.path, orgRole, permissions, modules, sv, av };
}

// Cached by (user, org, sv, av): any session or authorization change moves the key,
// so a stale entry is simply never read again and expires by TTL.
export async function getClaims(userId: string, org: Organization): Promise<Claims | null> {
  const [sv, av] = await Promise.all([getSessionVersion(userId), getAuthzVersion(org.rootOrgId)]);
  const key = `claims:${userId}:${org.id}:${sv}:${av}`;

  const cached = await redis.get(key);
  if (cached) return JSON.parse(cached) as Claims;

  const claims = await computeClaims(userId, org, sv, av);
  if (claims) await redis.set(key, JSON.stringify(claims), "EX", CLAIMS_TTL_SECONDS);
  return claims;
}

