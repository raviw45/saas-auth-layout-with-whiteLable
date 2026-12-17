import { prisma } from "../utils/prisma";
import { ACTIONS, permissionKey } from "../utils/permissions";

export const findModuleById = (id: string) => prisma.module.findUnique({ where: { id } });
export const findModuleByKey = (key: string) => prisma.module.findUnique({ where: { key } });

export function createModule(data: { key: string; name: string; description?: string; isCore?: boolean }) {
  return prisma.module.create({ data });
}

export function updateModule(id: string, data: { name?: string; description?: string | null; isActive?: boolean }) {
  return prisma.module.update({ where: { id }, data });
}

export function listModules() {
  return prisma.module.findMany({
    orderBy: { key: "asc" },
    include: { resources: { orderBy: { key: "asc" }, include: { permissions: true } } },
  });
}

// A resource always comes with its five permissions (create/read/update/delete/manage)
export function createResource(moduleId: string, key: string, name: string) {
  return prisma.resource.create({
    data: { moduleId, key, name, permissions: { create: ACTIONS.map((action) => ({ action })) } },
    include: { permissions: true },
  });
}

export const findResource = (moduleId: string, key: string) =>
  prisma.resource.findUnique({ where: { moduleId_key: { moduleId, key } } });

// Every permission in the system with its dotted key, e.g. "hotel.booking.create"
export async function listPermissionKeys() {
  const rows = await prisma.permission.findMany({
    include: { resource: { include: { module: { select: { id: true, key: true, isActive: true } } } } },
  });
  return rows.map((p) => ({
    id: p.id,
    moduleId: p.resource.module.id,
    moduleKey: p.resource.module.key,
    moduleActive: p.resource.module.isActive,
    resourceId: p.resourceId,
    action: p.action,
    key: permissionKey(p.resource.module.key, p.resource.key, p.action),
  }));
}

export const findPermissionsByIds = (ids: string[]) =>
  prisma.permission.findMany({ where: { id: { in: ids } }, select: { id: true } });
