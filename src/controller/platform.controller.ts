import type { Request, Response } from "express";
import { param } from "../utils/actor-context";
import { sendResponse } from "../utils/api-response";
import {
  addModule, addPlan, addResource, addTemplate, assignSubscription, changeModule, changePlan, changeTemplate,
  clearOrgModule, getModules, getPlans, getTemplates, replacePlanModules, setOrgModule,
} from "../service/platform.service";

// Express 5 forwards a rejected promise to the error handler, so no try/catch is needed here.
// requireSuperAdmin has already run, so req.user is set.
const actor = (req: Request) => req.user!.sub;

export async function listModulesHandler(req: Request, res: Response) {
  sendResponse(req, res, 200, "Modules fetched", await getModules());
}
export async function postModule(req: Request, res: Response) {
  sendResponse(req, res, 201, "Module created", await addModule(actor(req), req.body));
}
export async function patchModule(req: Request, res: Response) {
  sendResponse(req, res, 200, "Module updated", await changeModule(actor(req), param(req, "moduleId"), req.body));
}
export async function postResource(req: Request, res: Response) {
  sendResponse(req, res, 201, "Resource created", await addResource(actor(req), param(req, "moduleId"), req.body));
}

export async function listPlansHandler(req: Request, res: Response) {
  sendResponse(req, res, 200, "Plans fetched", await getPlans());
}
export async function postPlan(req: Request, res: Response) {
  sendResponse(req, res, 201, "Plan created", await addPlan(actor(req), req.body));
}
export async function patchPlan(req: Request, res: Response) {
  sendResponse(req, res, 200, "Plan updated", await changePlan(actor(req), param(req, "planId"), req.body));
}
export async function putPlanModules(req: Request, res: Response) {
  await replacePlanModules(actor(req), param(req, "planId"), req.body.modules);
  res.status(204).send();
}

export async function putSubscription(req: Request, res: Response) {
  sendResponse(req, res, 200, "Subscription saved", await assignSubscription(actor(req), param(req, "orgId"), req.body));
}
export async function putOrgModule(req: Request, res: Response) {
  await setOrgModule(actor(req), param(req, "orgId"), param(req, "moduleId"), req.body.enabled);
  res.status(204).send();
}
export async function deleteOrgModule(req: Request, res: Response) {
  await clearOrgModule(actor(req), param(req, "orgId"), param(req, "moduleId"));
  res.status(204).send();
}

export async function listTemplatesHandler(req: Request, res: Response) {
  sendResponse(req, res, 200, "Templates fetched", await getTemplates());
}
export async function postTemplate(req: Request, res: Response) {
  sendResponse(req, res, 201, "Template created", await addTemplate(actor(req), req.body));
}
export async function patchTemplate(req: Request, res: Response) {
  sendResponse(req, res, 200, "Template updated", await changeTemplate(actor(req), param(req, "templateId"), req.body));
}
