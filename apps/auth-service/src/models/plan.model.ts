import type { Prisma } from "../generated/prisma/client";
import { prisma } from "../utils/prisma";
import type { SubscriptionStatus } from "../types/authz";

export const findPlanById = (id: string) => prisma.plan.findUnique({ where: { id } });

export function createPlan(data: Prisma.PlanCreateInput) {
  return prisma.plan.create({ data });
}

export function updatePlan(id: string, data: Prisma.PlanUpdateInput) {
  return prisma.plan.update({ where: { id }, data });
}

export function listPlans() {
  return prisma.plan.findMany({
    orderBy: { key: "asc" },
    include: { modules: { include: { module: { select: { key: true } } } } },
  });
}

// Replace the plan's module list in one transaction
export function setPlanModules(planId: string, modules: { moduleId: string; limits?: Prisma.InputJsonValue }[]) {
  return prisma.$transaction([
    prisma.planModule.deleteMany({ where: { planId } }),
    prisma.planModule.createMany({ data: modules.map((m) => ({ planId, moduleId: m.moduleId, limits: m.limits })) }),
  ]);
}

export function upsertSubscription(
  orgId: string,
  data: { planId: string; status: SubscriptionStatus; currentPeriodEnd?: Date | null; billedToOrgId?: string | null; provider?: string | null },
) {
  return prisma.subscription.upsert({ where: { orgId }, create: { orgId, ...data }, update: data });
}

export const findSubscriptionsForOrgs = (orgIds: string[]) =>
  prisma.subscription.findMany({
    where: { orgId: { in: orgIds } },
    include: { plan: { include: { modules: { include: { module: { select: { key: true, isActive: true } } } } } } },
  });

export const findSubscription = (orgId: string) => prisma.subscription.findUnique({ where: { orgId } });

export const setModuleGrant = (orgId: string, moduleId: string, enabled: boolean) =>
  prisma.orgModuleGrant.upsert({
    where: { orgId_moduleId: { orgId, moduleId } },
    create: { orgId, moduleId, enabled },
    update: { enabled },
  });

export const clearModuleGrant = (orgId: string, moduleId: string) =>
  prisma.orgModuleGrant.deleteMany({ where: { orgId, moduleId } });

export const findGrantsForOrgs = (orgIds: string[]) =>
  prisma.orgModuleGrant.findMany({ where: { orgId: { in: orgIds } }, include: { module: { select: { key: true } } } });

export const listCoreModuleKeys = () =>
  prisma.module.findMany({ where: { isCore: true, isActive: true }, select: { key: true } });
