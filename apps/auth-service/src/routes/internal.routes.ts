import { Router } from "express";
import { authenticate } from "../middleware/authenticate.middleware";
import { loadClaims } from "../middleware/load-claims.middleware";
import { requireInternalKey } from "../middleware/require-internal-key.middleware";
import { validate } from "../middleware/validate.middleware";
import { sendResponse } from "../utils/api-response";
import { ApiError } from "../utils/api-error";
import { param } from "../utils/actor-context";
import { findOrgById } from "../models/org.model";
import { findPlanById } from "../models/plan.model";
import { assignSubscription } from "../service/platform.service";
import { orgIdParams, planIdParams, setSubscriptionSchema } from "../validations/platform.validation";

// Service-to-service only: every route needs the internal key, none is reachable through the gateway.

// Calls between services have no tenant host, so this router is mounted BEFORE resolveTenant in app.ts.
export const internalServiceRouter = Router();
internalServiceRouter.use(requireInternalKey);

// Introspection acts on behalf of a user, so it runs AFTER resolveTenant (the Host is the user's).
export const internalRouter = Router();
internalRouter.use(requireInternalKey);

// The gateway forwards the user's Host and Cookie here and gets back the resolved claims;
// the same authenticate + loadClaims chain that guards the public routes runs.
internalRouter.get("/introspect", authenticate, loadClaims, (req, res) => {
  sendResponse(req, res, 200, "Claims", req.claims);
});

// What the billing service needs to know about an org (to check who may pay for whom)
internalServiceRouter.get("/orgs/:orgId", validate({ params: orgIdParams }), async (req, res) => {
  const org = await findOrgById(param(req, "orgId"));
  if (!org) throw new ApiError(404, "Organization not found");
  sendResponse(req, res, 200, "Organization", { id: org.id, name: org.name, type: org.type, path: org.path, rootOrgId: org.rootOrgId, isWhiteLabel: org.isWhiteLabel });
});

// Price and interval come from here, never from the caller
internalServiceRouter.get("/plans/:planId", validate({ params: planIdParams }), async (req, res) => {
  const plan = await findPlanById(param(req, "planId"));
  if (!plan) throw new ApiError(404, "Plan not found");
  sendResponse(req, res, 200, "Plan", { id: plan.id, key: plan.key, name: plan.name, priceMinor: plan.priceMinor, currency: plan.currency, interval: plan.interval, isActive: plan.isActive, isPublic: plan.isPublic });
});

// The billing service activates or changes a subscription after a verified payment
internalServiceRouter.put("/subscriptions/:orgId", validate({ params: orgIdParams, body: setSubscriptionSchema }), async (req, res) => {
  sendResponse(req, res, 200, "Subscription saved", await assignSubscription(null, param(req, "orgId"), req.body));
});
