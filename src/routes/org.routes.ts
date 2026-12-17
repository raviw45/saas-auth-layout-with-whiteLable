import { Router } from "express";
import { authenticate } from "../middleware/authenticate.middleware";
import { authLimiter, domainVerifyLimiter, userLimiter } from "../middleware/rate-limit.middleware";
import { loadClaims } from "../middleware/load-claims.middleware";
import { requires } from "../middleware/require-permission.middleware";
import { requireOrgRole } from "../middleware/require-org-role.middleware";
import { validate } from "../middleware/validate.middleware";
import { addDomainSchema, addMemberSchema, createOrgSchema, domainParams, memberParams, orgIdParams, updateMemberSchema } from "../validations/org.validation";
import { deleteOrgMember, getOrgMembers, patchOrgMember, postOrg, postOrgMember } from "../controller/org.controller";
import { createRoleSchema, memberParams as roleMemberParams, roleParams, setMemberRolesSchema, updateRoleSchema } from "../validations/role.validation";
import { deleteRole, getMemberRolesHandler, getRoles, patchRole, postRole, putMemberRoles } from "../controller/role.controller";
import { deleteOrgDomain, getOrgDomains, postOrgDomain, postVerifyDomain } from "../controller/domain.controller";

export const orgRouter=Router();

// Every route below needs a session that belongs to this tenant host.
// Without authenticate, req.user is never set and requireOrgRole rejects everything.
orgRouter.use(authLimiter, authenticate, userLimiter);

const admin=requireOrgRole("ADMIN");
const manager=requireOrgRole("MANAGER");

orgRouter.post("/",admin,validate({ body: createOrgSchema }),postOrg);

orgRouter.get("/:orgId/members",manager,validate({ params: orgIdParams }),getOrgMembers);
orgRouter.post("/:orgId/members", admin, validate({ params: orgIdParams, body: addMemberSchema }), postOrgMember);
orgRouter.patch("/:orgId/members/:userId", admin, validate({ params: memberParams, body: updateMemberSchema }), patchOrgMember);
orgRouter.delete("/:orgId/members/:userId", admin, validate({ params: memberParams }), deleteOrgMember);

// ---- custom domains
orgRouter.get("/:orgId/domains", admin, validate({ params: orgIdParams }), getOrgDomains);
orgRouter.post("/:orgId/domains", admin, validate({ params: orgIdParams, body: addDomainSchema }), postOrgDomain);
orgRouter.post("/:orgId/domains/:domainId/verify", admin, domainVerifyLimiter, validate({ params: domainParams }), postVerifyDomain);
orgRouter.delete("/:orgId/domains/:domainId", admin, validate({ params: domainParams }), deleteOrgDomain);

// ---- roles and role assignment
// Two gates: the permission key says the user may manage roles at all; the service then
// checks the target org is within reach and that nothing granted exceeds the actor's own rights.
orgRouter.get("/:orgId/roles", loadClaims, requires("platform.role.read"), validate({ params: orgIdParams }), getRoles);
orgRouter.post("/:orgId/roles", loadClaims, requires("platform.role.create"), validate({ params: orgIdParams, body: createRoleSchema }), postRole);
orgRouter.patch("/:orgId/roles/:roleId", loadClaims, requires("platform.role.update"), validate({ params: roleParams, body: updateRoleSchema }), patchRole);
orgRouter.delete("/:orgId/roles/:roleId", loadClaims, requires("platform.role.delete"), validate({ params: roleParams }), deleteRole);
orgRouter.get("/:orgId/members/:userId/roles", loadClaims, requires("platform.role.read"), validate({ params: roleMemberParams }), getMemberRolesHandler);
orgRouter.put("/:orgId/members/:userId/roles", loadClaims, requires("platform.role.update"), validate({ params: roleMemberParams, body: setMemberRolesSchema }), putMemberRoles);
