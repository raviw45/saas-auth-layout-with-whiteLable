import { prisma } from "../utils/prisma";
import { CORE_MODULES, SYSTEM_TEMPLATES } from "../config/catalog.defaults";
import { ACTIONS } from "../utils/permissions";

// Idempotent: safe to run on every boot, in the seed script and before each test.
// Creates the core module with its permissions and the four built-in role templates.
export async function seedCatalog(): Promise<void> {
  for (const core of CORE_MODULES) {
    const mod = await prisma.module.upsert({
      where: { key: core.key },
      create: { key: core.key, name: core.name, description: core.description, isCore: true },
      update: {},
    });

    for (const r of core.resources) {
      const resource = await prisma.resource.upsert({
        where: { moduleId_key: { moduleId: mod.id, key: r.key } },
        create: { moduleId: mod.id, key: r.key, name: r.name },
        update: {},
      });
      await prisma.permission.createMany({ data: ACTIONS.map((action) => ({ resourceId: resource.id, action })), skipDuplicates: true });
    }

  }

  for (const t of SYSTEM_TEMPLATES) {
    await prisma.roleTemplate.upsert({
      where: { key: t.key },
      create: { key: t.key, name: t.name, description: t.description, isWildcard: t.isWildcard, baseActions: t.baseActions, autoSeed: true },
      update: { isWildcard: t.isWildcard, baseActions: t.baseActions },
    });
  }
}
