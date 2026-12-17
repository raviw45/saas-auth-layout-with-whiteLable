import { prisma } from "../utils/prisma";
import { CORE_MODULE, SYSTEM_TEMPLATES } from "../config/catalog.defaults";
import { ACTIONS } from "../utils/permissions";

// Idempotent: safe to run on every boot, in the seed script and before each test.
// Creates the core module with its permissions and the four built-in role templates.
export async function seedCatalog(): Promise<void> {
  const mod = await prisma.module.upsert({
    where: { key: CORE_MODULE.key },
    create: { key: CORE_MODULE.key, name: CORE_MODULE.name, description: CORE_MODULE.description, isCore: true },
    update: {},
  });

  for (const r of CORE_MODULE.resources) {
    const resource = await prisma.resource.upsert({
      where: { moduleId_key: { moduleId: mod.id, key: r.key } },
      create: { moduleId: mod.id, key: r.key, name: r.name },
      update: {},
    });
    await prisma.permission.createMany({ data: ACTIONS.map((action) => ({ resourceId: resource.id, action })), skipDuplicates: true });
  }

  const permissions = await prisma.permission.findMany({ select: { id: true, action: true } });
  for (const t of SYSTEM_TEMPLATES) {
    const tpl = await prisma.roleTemplate.upsert({
      where: { key: t.key },
      create: { key: t.key, name: t.name, description: t.description, isWildcard: t.isWildcard, autoSeed: true },
      update: {},
    });
    const wanted = permissions.filter((p) => t.actions.includes(p.action));
    await prisma.templatePermission.createMany({ data: wanted.map((p) => ({ templateId: tpl.id, permissionId: p.id })), skipDuplicates: true });
  }
}
