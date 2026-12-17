import { ApiError } from "../utils/api-error";
import type { Prisma } from "../generated/prisma/client";
import { bumpAuthzVersion, bumpGlobalAuthzVersion } from "./authz-version.service";
import { createModule, createResource, findModuleById, findModuleByKey, findPermissionsByIds, findResource, listModules, updateModule } from "../models/catalog.model";
import { clearModuleGrant, createPlan, findPlanById, listPlans, setModuleGrant, setPlanModules, updatePlan, upsertSubscription } from "../models/plan.model";
import { createTemplate, findTemplateById, listTemplates, setTemplatePermissions, updateTemplate } from "../models/template.model";
import { findOrgById } from "../models/org.model";
import { recordAudit } from "../models/audit.model";
import type { CreateModuleBody, CreatePlanBody, CreateTemplateBody, SetSubscriptionBody, UpdateModuleBody, UpdatePlanBody, UpdateTemplateBody } from "../validations/platform.validation";

// Superadmin-only operations: the catalog, plans, templates, and what each org has been sold.
// Callers are already known to be SUPER_ADMIN (requireSuperAdmin on the router).

const audit = (actorId: string | null, action: string, targetType: string, targetId: string, after?: Prisma.InputJsonValue, orgId?: string) =>
  recordAudit({ actorId, orgId, action, targetType, targetId, after });

async function mustFindOrg(orgId: string) {
  const org = await findOrgById(orgId);
  if (!org) throw new ApiError(404, "Organization not found");
  return org;
}

async function mustFindPermissions(ids: string[]) {
  if (ids.length && (await findPermissionsByIds(ids)).length !== new Set(ids).size) throw new ApiError(400, "Unknown permission");
}

// ---- modules and resources

export const getModules = () => listModules();

export async function addModule(actorId: string, input: CreateModuleBody) {
  if (await findModuleByKey(input.key)) throw new ApiError(409, "A module with that key already exists");
  const mod = await createModule(input);
  await audit(actorId, "module.create", "module", mod.id, input);
  return mod;
}

export async function changeModule(actorId: string, moduleId: string, input: UpdateModuleBody) {
  const mod = await findModuleById(moduleId);
  if (!mod) throw new ApiError(404, "Module not found");
  if (mod.isCore && input.isActive === false) throw new ApiError(409, "A core module cannot be deactivated");
  const updated = await updateModule(moduleId, input);
  if (input.isActive !== undefined) await bumpGlobalAuthzVersion();
  await audit(actorId, "module.update", "module", moduleId, input);
  return updated;
}

export async function addResource(actorId: string, moduleId: string, input: { key: string; name: string }) {
  if (!(await findModuleById(moduleId))) throw new ApiError(404, "Module not found");
  if (await findResource(moduleId, input.key)) throw new ApiError(409, "A resource with that key already exists in this module");
  const resource = await createResource(moduleId, input.key, input.name);
  await bumpGlobalAuthzVersion(); // wildcard roles now cover the new permissions
  await audit(actorId, "resource.create", "resource", resource.id, input);
  return resource;
}

// ---- plans

export const getPlans = () => listPlans();

export async function addPlan(actorId: string, input: CreatePlanBody) {
  const plan = await createPlan(input).catch((e: { code?: string }) => {
    if (e.code === "P2002") throw new ApiError(409, "A plan with that key already exists");
    throw e;
  });
  await audit(actorId, "plan.create", "plan", plan.id, input);
  return plan;
}

export async function changePlan(actorId: string, planId: string, input: UpdatePlanBody) {
  if (!(await findPlanById(planId))) throw new ApiError(404, "Plan not found");
  const plan = await updatePlan(planId, input);
  await bumpGlobalAuthzVersion();
  await audit(actorId, "plan.update", "plan", planId, input);
  return plan;
}

export async function replacePlanModules(actorId: string, planId: string, modules: { moduleId: string; limits?: Record<string, number> }[]) {
  if (!(await findPlanById(planId))) throw new ApiError(404, "Plan not found");
  const found = await Promise.all(modules.map((m) => findModuleById(m.moduleId)));
  if (found.some((m) => !m)) throw new ApiError(400, "Unknown module");
  await setPlanModules(planId, modules);
  await bumpGlobalAuthzVersion();
  await audit(actorId, "plan.modules.set", "plan", planId, { moduleIds: modules.map((m) => m.moduleId) });
}

// ---- what an org has been sold

export async function assignSubscription(actorId: string | null, orgId: string, input: SetSubscriptionBody) {
  const org = await mustFindOrg(orgId);
  if (!(await findPlanById(input.planId))) throw new ApiError(404, "Plan not found");
  if (input.billedToOrgId) {
    const payer = await mustFindOrg(input.billedToOrgId);
    if (payer.rootOrgId !== org.rootOrgId) throw new ApiError(400, "The paying organization must be in the same agency");
  }
  const sub = await upsertSubscription(orgId, input);
  await bumpAuthzVersion(org.rootOrgId);
  await audit(actorId, "subscription.set", "subscription", sub.id, { planId: input.planId, status: input.status }, orgId);
  return sub;
}

export async function setOrgModule(actorId: string, orgId: string, moduleId: string, enabled: boolean) {
  const org = await mustFindOrg(orgId);
  if (!(await findModuleById(moduleId))) throw new ApiError(404, "Module not found");
  await setModuleGrant(orgId, moduleId, enabled);
  await bumpAuthzVersion(org.rootOrgId);
  await audit(actorId, "module.grant.set", "org", orgId, { moduleId, enabled }, orgId);
}

export async function clearOrgModule(actorId: string, orgId: string, moduleId: string) {
  const org = await mustFindOrg(orgId);
  await clearModuleGrant(orgId, moduleId);
  await bumpAuthzVersion(org.rootOrgId);
  await audit(actorId, "module.grant.clear", "org", orgId, { moduleId }, orgId);
}

// ---- role templates

export async function getTemplates() {
  return (await listTemplates()).map((t) => ({ ...t, permissionIds: t.permissions.map((p) => p.permissionId), permissions: undefined }));
}

export async function addTemplate(actorId: string, input: CreateTemplateBody) {
  if (input.moduleId && !(await findModuleById(input.moduleId))) throw new ApiError(400, "Unknown module");
  await mustFindPermissions(input.permissionIds);
  const { permissionIds, ...rest } = input;
  const tpl = await createTemplate(rest).catch((e: { code?: string }) => {
    if (e.code === "P2002") throw new ApiError(409, "A template with that key already exists");
    throw e;
  });
  await setTemplatePermissions(tpl.id, permissionIds);
  await audit(actorId, "template.create", "template", tpl.id, input);
  return { ...tpl, permissionIds };
}

export async function changeTemplate(actorId: string, templateId: string, input: UpdateTemplateBody) {
  const tpl = await findTemplateById(templateId);
  if (!tpl) throw new ApiError(404, "Template not found");
  if (tpl.autoSeed) throw new ApiError(409, "Built-in templates cannot be edited");
  if (input.permissionIds) {
    await mustFindPermissions(input.permissionIds);
    await setTemplatePermissions(templateId, input.permissionIds);
  }
  if (input.name !== undefined || input.description !== undefined) {
    await updateTemplate(templateId, { name: input.name, description: input.description });
  }
  // Orgs hold copies, so existing roles are unaffected: no version bump needed
  await audit(actorId, "template.update", "template", templateId, input);
  const fresh = (await findTemplateById(templateId))!;
  return { id: fresh.id, key: fresh.key, name: fresh.name, description: fresh.description, permissionIds: fresh.permissions.map((p) => p.permissionId) };
}
