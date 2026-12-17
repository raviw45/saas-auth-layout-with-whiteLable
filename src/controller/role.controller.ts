import type { Request, Response } from "express";
import { actorContext, param } from "../utils/actor-context";
import { sendResponse } from "../utils/api-response";
import { changeOrgRole, createOrgRole, getMemberRoles, listOrgRoles, removeOrgRole, setMemberRoles } from "../service/role.service";

// loadClaims has already run on these routes, so req.claims is set.
const claims = (req: Request) => req.claims!;

export async function getRoles(req: Request, res: Response) {
  const { actorId, tenant } = actorContext(req);
  sendResponse(req, res, 200, "Roles fetched", await listOrgRoles(actorId, tenant, param(req, "orgId")));
}
export async function postRole(req: Request, res: Response) {
  const { tenant } = actorContext(req);
  sendResponse(req, res, 201, "Role created", await createOrgRole(claims(req), tenant, param(req, "orgId"), req.body));
}
export async function patchRole(req: Request, res: Response) {
  const { tenant } = actorContext(req);
  sendResponse(req, res, 200, "Role updated", await changeOrgRole(claims(req), tenant, param(req, "orgId"), param(req, "roleId"), req.body));
}
export async function deleteRole(req: Request, res: Response) {
  const { tenant } = actorContext(req);
  await removeOrgRole(claims(req), tenant, param(req, "orgId"), param(req, "roleId"));
  res.status(204).send();
}
export async function getMemberRolesHandler(req: Request, res: Response) {
  const { actorId, tenant } = actorContext(req);
  sendResponse(req, res, 200, "Member roles fetched", await getMemberRoles(actorId, tenant, param(req, "orgId"), param(req, "userId")));
}
export async function putMemberRoles(req: Request, res: Response) {
  const { tenant } = actorContext(req);
  sendResponse(req, res, 200, "Member roles updated", await setMemberRoles(claims(req), tenant, param(req, "orgId"), param(req, "userId"), req.body.roleIds));
}
