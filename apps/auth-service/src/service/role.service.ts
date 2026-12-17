import { ApiError } from "../utils/api-error";
import type { Organization } from "../types/org";
import type { Claims } from "../types/authz";
import { loadManagedOrg } from "./org.service";
import { enabledModulesFor, permissionsFromRoles } from "./claims.service";
import { bumpAuthzVersion } from "./authz-version.service";
import { listPermissionKeys, findPermissionsByIds } from "../models/catalog.model";
import { findTemplateById } from "../models/template.model";
import { findMembership } from "../models/membership.model";
import { recordAudit } from "../models/audit.model";
import {
  createRole, deleteRole, findRoleById, findRoleByName, listRoles, listUserRoles,
  setCustomUserRoles, setRolePermissions, updateRole,
} from "../models/role.model";
import type { CreateRoleBody, UpdateRoleBody } from "../validations/role.validation";

const roleNotFound = () => new ApiError(404, "Role not found");
const escalation = () => new ApiError(403, "You cannot grant permissions you do not have yourself");

// Permission ids -> keys, so they can be compared with the actor's claims
async function keysOf(permissionIds: string[]): Promise<string[]> {
  const all = await listPermissionKeys();
  return all.filter((p) => permissionIds.includes(p.id)).map((p) => p.key);
}

// A role may only carry permissions the actor holds, and only inside modules the target org has
async function assertGrantable(actor: Claims, target: Organization, permissionIds: string[]) {
  if (permissionIds.length === 0) return;
  const found = await findPermissionsByIds(permissionIds);
  if (found.length !== new Set(permissionIds).size) throw new ApiError(400, "Unknown permission");

  const modules = await enabledModulesFor(target);
  const all = (await listPermissionKeys()).filter((p) => permissionIds.includes(p.id));
  if (all.some((p) => !modules.includes(p.moduleKey))) {
    throw new ApiError(400, "That organization does not have access to one of those modules");
  }
  const keys = await keysOf(permissionIds);
  const held = new Set(actor.permissions);
  // MANAGE on a resource is only grantable by someone who holds it (expanded: all four + manage)
  if (keys.some((k) => !held.has(k))) throw escalation();
}

const present = (r: NonNullable<Awaited<ReturnType<typeof findRoleById>>>) => ({
  id: r.id,
  name: r.name,
  description: r.description,
  isSystem: r.isSystem,
  isWildcard: r.isWildcard,
  permissionIds: r.permissions.map((p) => p.permissionId),
});

async function loadRole(orgId: string, roleId: string) {
  const role = await findRoleById(roleId);
  if (!role || role.orgId !== orgId) throw roleNotFound();
  return role;
}

const audit = (actorId: string, orgId: string, action: string, targetId: string, after?: object) =>
  recordAudit({ actorId, orgId, action, targetType: "role", targetId, after });

export async function listOrgRoles(actorId: string, tenant: Organization, orgId: string) {
  const { org } = await loadManagedOrg(actorId, tenant, orgId, "MANAGER");
  return (await listRoles(org.id)).map(present);
}

export async function createOrgRole(actor: Claims, tenant: Organization, orgId: string, input: CreateRoleBody) {
  const { org } = await loadManagedOrg(actor.sub, tenant, orgId, "ADMIN");
  if (await findRoleByName(org.id, input.name)) throw new ApiError(409, "A role with that name already exists here");

  let permissionIds = input.permissionIds;
  let basedOnTemplateId: string | undefined;
  if (input.fromTemplateId) {
    const tpl = await findTemplateById(input.fromTemplateId);
    if (!tpl) throw new ApiError(404, "Template not found");
    basedOnTemplateId = tpl.id;
    // Copy what the template grants today, limited to what this org can use
    const modules = await enabledModulesFor(org);
    const granted = new Set(await permissionsFromRoles([{ isWildcard: tpl.isWildcard, baseActions: tpl.baseActions, permissions: tpl.permissions }], modules));
    permissionIds = (await listPermissionKeys()).filter((p) => granted.has(p.key)).map((p) => p.id);
  }
  await assertGrantable(actor, org, permissionIds);

  const role = await createRole({ orgId: org.id, name: input.name, description: input.description, basedOnTemplateId, permissionIds });
  await audit(actor.sub, org.id, "role.create", role.id, { name: role.name, permissionIds });
  return present(role);
}

export async function changeOrgRole(actor: Claims, tenant: Organization, orgId: string, roleId: string, input: UpdateRoleBody) {
  const { org } = await loadManagedOrg(actor.sub, tenant, orgId, "ADMIN");
  const role = await loadRole(org.id, roleId);
  if (role.isSystem) throw new ApiError(409, "Built-in roles cannot be edited; copy one to customize it");

  if (input.name && input.name !== role.name && (await findRoleByName(org.id, input.name))) {
    throw new ApiError(409, "A role with that name already exists here");
  }
  if (input.permissionIds) {
    await assertGrantable(actor, org, input.permissionIds);
    await setRolePermissions(role.id, input.permissionIds);
  }
  if (input.name !== undefined || input.description !== undefined) {
    await updateRole(role.id, { name: input.name, description: input.description });
  }

  await bumpAuthzVersion(org.rootOrgId);
  await audit(actor.sub, org.id, "role.update", role.id, input);
  return present((await findRoleById(role.id))!);
}

export async function removeOrgRole(actor: Claims, tenant: Organization, orgId: string, roleId: string) {
  const { org } = await loadManagedOrg(actor.sub, tenant, orgId, "ADMIN");
  const role = await loadRole(org.id, roleId);
  if (role.isSystem) throw new ApiError(409, "Built-in roles cannot be deleted");

  await deleteRole(role.id);
  await bumpAuthzVersion(org.rootOrgId);
  await audit(actor.sub, org.id, "role.delete", role.id, { name: role.name });
}

export async function getMemberRoles(actorId: string, tenant: Organization, orgId: string, userId: string) {
  const { org } = await loadManagedOrg(actorId, tenant, orgId, "MANAGER");
  if (!(await findMembership(userId, org.id))) throw new ApiError(404, "member not found");
  return (await listUserRoles(userId, org.id)).map((ur) => ({ id: ur.role.id, name: ur.role.name }));
}

// Replaces the member's custom roles. Built-in roles follow their membership role and are left as is.
export async function setMemberRoles(actor: Claims, tenant: Organization, orgId: string, userId: string, roleIds: string[]) {
  if (actor.sub === userId) throw new ApiError(400, "You cannot change your own roles");
  const { org } = await loadManagedOrg(actor.sub, tenant, orgId, "ADMIN");
  if (!(await findMembership(userId, org.id))) throw new ApiError(404, "member not found");

  const unique = [...new Set(roleIds)];
  const roles = await Promise.all(unique.map((id) => findRoleById(id)));
  for (const role of roles) {
    if (!role || role.orgId !== org.id) throw new ApiError(400, "Unknown role");
    if (role.isSystem) throw new ApiError(400, "Built-in roles come from the member's membership role");
    await assertGrantable(actor, org, role.permissions.map((p) => p.permissionId));
  }

  await setCustomUserRoles(userId, org.id, unique);
  await bumpAuthzVersion(org.rootOrgId);
  await audit(actor.sub, org.id, "member.roles.set", userId, { roleIds: unique });
  return (await listUserRoles(userId, org.id)).map((ur) => ({ id: ur.role.id, name: ur.role.name }));
}

