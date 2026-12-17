import { Router } from "express";
import { authenticate } from "../middleware/authenticate.middleware";
import { authLimiter, userLimiter } from "../middleware/rate-limit.middleware";
import { requireSuperAdmin } from "../middleware/require-super-admin.middleware";
import { validate } from "../middleware/validate.middleware";
import {
  createModuleSchema, createPlanSchema, createResourceSchema, createTemplateSchema, moduleIdParams, orgIdParams,
  orgModuleParams, planIdParams, setModuleGrantSchema, setPlanModulesSchema, setSubscriptionSchema, templateIdParams,
  updateModuleSchema, updatePlanSchema, updateTemplateSchema,
} from "../validations/platform.validation";
import {
  deleteOrgModule, listModulesHandler, listPlansHandler, listTemplatesHandler, patchModule, patchPlan, patchTemplate,
  postModule, postPlan, postResource, postTemplate, putOrgModule, putPlanModules, putSubscription,
} from "../controller/platform.controller";

// Product-owner surface: catalog, plans, templates, and what each org has been sold.
export const platformRouter = Router();

platformRouter.use(authLimiter, authenticate, userLimiter, requireSuperAdmin);

platformRouter.get("/modules", listModulesHandler);
platformRouter.post("/modules", validate({ body: createModuleSchema }), postModule);
platformRouter.patch("/modules/:moduleId", validate({ params: moduleIdParams, body: updateModuleSchema }), patchModule);
platformRouter.post("/modules/:moduleId/resources", validate({ params: moduleIdParams, body: createResourceSchema }), postResource);

platformRouter.get("/plans", listPlansHandler);
platformRouter.post("/plans", validate({ body: createPlanSchema }), postPlan);
platformRouter.patch("/plans/:planId", validate({ params: planIdParams, body: updatePlanSchema }), patchPlan);
platformRouter.put("/plans/:planId/modules", validate({ params: planIdParams, body: setPlanModulesSchema }), putPlanModules);

platformRouter.put("/orgs/:orgId/subscription", validate({ params: orgIdParams, body: setSubscriptionSchema }), putSubscription);
platformRouter.put("/orgs/:orgId/modules/:moduleId", validate({ params: orgModuleParams, body: setModuleGrantSchema }), putOrgModule);
platformRouter.delete("/orgs/:orgId/modules/:moduleId", validate({ params: orgModuleParams }), deleteOrgModule);

platformRouter.get("/templates", listTemplatesHandler);
platformRouter.post("/templates", validate({ body: createTemplateSchema }), postTemplate);
platformRouter.patch("/templates/:templateId", validate({ params: templateIdParams, body: updateTemplateSchema }), patchTemplate);
