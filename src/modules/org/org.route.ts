import { Router } from "express";
import { authenticate } from "../../middleware/authenticate";
import { authLimiter } from "../../middleware/rateLimit";
import { requireOrgRole } from "../../middleware/requireOrgRole";
import { validate } from "../../middleware/validate";
import { addMemberSchema, createOrgSchema, memberParams, orgIdParams, updateMemberSchema } from "./org.schema";
import { deleteOrgMember, getOrgMembers, patchOrgMember, postOrg, postOrgMember } from "./org.controller";

export const orgRouter=Router();

// Every route below needs a session that belongs to this tenant host.
// Without authenticate, req.user is never set and requireOrgRole rejects everything.
orgRouter.use(authLimiter, authenticate);

const admin=requireOrgRole("ADMIN");
const manager=requireOrgRole("MANAGER");

orgRouter.post("/",admin,validate(createOrgSchema),postOrg);

orgRouter.get("/:orgId/members",manager,validate(orgIdParams,"params"),getOrgMembers);
orgRouter.post("/:orgId/members", admin, validate(orgIdParams, "params"), validate(addMemberSchema), postOrgMember);
orgRouter.patch("/:orgId/members/:userId", admin, validate(memberParams, "params"), validate(updateMemberSchema), patchOrgMember);
orgRouter.delete("/:orgId/members/:userId", admin, validate(memberParams, "params"), deleteOrgMember);
