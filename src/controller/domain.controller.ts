import type { NextFunction, Request, Response } from "express";
import { actorContext, param } from "../utils/actor-context";
import { sendResponse } from "../utils/api-response";
import { addDomain, getDomains, removeDomain, verifyDomain } from "../service/domain.service";

// GET /orgs/:orgId/domains
export async function getOrgDomains(req: Request, res: Response, next: NextFunction) {
  try {
    const { actorId, tenant } = actorContext(req);
    sendResponse(req, res, 200, "Domains fetched", await getDomains(actorId, tenant, param(req, "orgId")));
  } catch (error) {
    next(error);
  }
}

// POST /orgs/:orgId/domains
export async function postOrgDomain(req: Request, res: Response, next: NextFunction) {
  try {
    const { actorId, tenant } = actorContext(req);
    const domain = await addDomain(actorId, tenant, param(req, "orgId"), req.body.hostname);
    sendResponse(req, res, 201, "Domain added", domain);
  } catch (error) {
    next(error);
  }
}

// POST /orgs/:orgId/domains/:domainId/verify
export async function postVerifyDomain(req: Request, res: Response, next: NextFunction) {
  try {
    const { actorId, tenant } = actorContext(req);
    const domain = await verifyDomain(actorId, tenant, param(req, "orgId"), param(req, "domainId"));
    sendResponse(req, res, 200, "Domain verified", domain);
  } catch (error) {
    next(error);
  }
}

// DELETE /orgs/:orgId/domains/:domainId
export async function deleteOrgDomain(req: Request, res: Response, next: NextFunction) {
  try {
    const { actorId, tenant } = actorContext(req);
    await removeDomain(actorId, tenant, param(req, "orgId"), param(req, "domainId"));
    res.status(204).send();
  } catch (error) {
    next(error);
  }
}
