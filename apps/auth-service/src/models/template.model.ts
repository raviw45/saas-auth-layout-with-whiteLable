import { prisma } from "../utils/prisma";

export const findTemplateById = (id: string) =>
  prisma.roleTemplate.findUnique({ where: { id }, include: { permissions: { select: { permissionId: true } } } });

export function createTemplate(data: { key: string; name: string; description?: string; moduleId?: string; isWildcard?: boolean; autoSeed?: boolean }) {
  return prisma.roleTemplate.create({ data });
}

export function updateTemplate(id: string, data: { name?: string; description?: string | null }) {
  return prisma.roleTemplate.update({ where: { id }, data });
}

export const listTemplates = () =>
  prisma.roleTemplate.findMany({ orderBy: { key: "asc" }, include: { permissions: { select: { permissionId: true } } } });

export function setTemplatePermissions(templateId: string, permissionIds: string[]) {
  return prisma.$transaction([
    prisma.templatePermission.deleteMany({ where: { templateId } }),
    prisma.templatePermission.createMany({ data: permissionIds.map((permissionId) => ({ templateId, permissionId })) }),
  ]);
}

export const findAutoSeedTemplates = () =>
  prisma.roleTemplate.findMany({ where: { autoSeed: true }, include: { permissions: { select: { permissionId: true } } } });
