import { prisma } from "../utils/prisma";
import type { OrgRole } from "../types/org";

const withPermissionIds = { permissions: { select: { permissionId: true } } } as const;

export const findRoleById = (id: string) => prisma.accessRole.findUnique({ where: { id }, include: withPermissionIds });
export const findRoleByName = (orgId: string, name: string) => prisma.accessRole.findUnique({ where: { orgId_name: { orgId, name } } });

export const listRoles = (orgId: string) =>
  prisma.accessRole.findMany({ where: { orgId }, orderBy: { name: "asc" }, include: withPermissionIds });

export function createRole(data: { orgId: string; name: string; description?: string; basedOnTemplateId?: string; isSystem?: boolean; isWildcard?: boolean; permissionIds?: string[] }) {
  const { permissionIds = [], ...rest } = data;
  return prisma.accessRole.create({
    data: { ...rest, permissions: { create: permissionIds.map((permissionId) => ({ permissionId })) } },
    include: withPermissionIds,
  });
}

export const updateRole = (id: string, data: { name?: string; description?: string | null }) =>
  prisma.accessRole.update({ where: { id }, data, include: withPermissionIds });

export const deleteRole = (id: string) => prisma.accessRole.delete({ where: { id } });

export function setRolePermissions(roleId: string, permissionIds: string[]) {
  return prisma.$transaction([
    prisma.rolePermission.deleteMany({ where: { roleId } }),
    prisma.rolePermission.createMany({ data: permissionIds.map((permissionId) => ({ roleId, permissionId })) }),
  ]);
}

// Users who currently hold a role: their claims go stale when the role changes
export async function userIdsWithRole(roleId: string): Promise<string[]> {
  const rows = await prisma.userRole.findMany({ where: { roleId }, select: { userId: true } });
  return rows.map((r) => r.userId);
}

// ---- assignments (user <-> role at one org)

export const listUserRoles = (userId: string, orgId: string) =>
  prisma.userRole.findMany({ where: { userId, orgId }, include: { role: { select: { id: true, name: true } } } });

// Replaces the user's custom roles at one org. System roles are owned by the membership
// (see syncSystemRole) and are never touched here.
export function setCustomUserRoles(userId: string, orgId: string, roleIds: string[]) {
  return prisma.$transaction([
    prisma.userRole.deleteMany({ where: { userId, orgId, role: { isSystem: false } } }),
    prisma.userRole.createMany({ data: roleIds.map((roleId) => ({ userId, orgId, roleId })) }),
  ]);
}

export const removeUserRolesAt = (userId: string, orgId: string) => prisma.userRole.deleteMany({ where: { userId, orgId } });

// Roles that apply to a user at one org: held at that org, or at an ancestor
// the user's membership reaches (the caller passes those org ids).
export const findUserRolesAtOrgs = (userId: string, orgIds: string[]) =>
  prisma.userRole.findMany({
    where: { userId, orgId: { in: orgIds } },
    include: { role: { include: withPermissionIds } },
  });

// ---- system roles (Owner/Admin/Manager/Member), copied from templates into each org

export async function seedSystemRoles(orgId: string): Promise<void> {
  const templates = await prisma.roleTemplate.findMany({ where: { autoSeed: true }, include: withPermissionIds });
  for (const t of templates) {
    await prisma.accessRole.create({
      data: {
        orgId,
        name: t.name,
        description: t.description,
        basedOnTemplateId: t.id,
        isSystem: true,
        isWildcard: t.isWildcard,
        baseActions: t.baseActions,
        permissions: { create: t.permissions.map((p) => ({ permissionId: p.permissionId })) },
      },
    });
  }
}

// The system role that mirrors a membership role (OWNER -> "Owner" role)
const systemRoleFor = (orgId: string, orgRole: OrgRole) =>
  prisma.accessRole.findFirst({ where: { orgId, isSystem: true, template: { key: orgRole } }, select: { id: true } });

// Keeps UserRole in step with Membership.role: replace any system role with the matching one,
// leave custom roles alone.
export async function syncSystemRole(userId: string, orgId: string, orgRole: OrgRole): Promise<void> {
  await prisma.userRole.deleteMany({ where: { userId, orgId, role: { isSystem: true } } });
  const role = await systemRoleFor(orgId, orgRole);
  if (role) await prisma.userRole.create({ data: { userId, orgId, roleId: role.id } });
}
