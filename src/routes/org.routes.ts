import { Router } from "express";
import { authenticate } from "../middleware/authenticate.middleware";
import { authLimiter, domainVerifyLimiter, userLimiter } from "../middleware/rate-limit.middleware";
import { requireOrgRole } from "../middleware/require-org-role.middleware";
import { validate } from "../middleware/validate.middleware";
import { addDomainSchema, addMemberSchema, createOrgSchema, domainParams, memberParams, orgIdParams, updateMemberSchema } from "../validations/org.validation";
import { deleteOrgMember, getOrgMembers, patchOrgMember, postOrg, postOrgMember } from "../controller/org.controller";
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
