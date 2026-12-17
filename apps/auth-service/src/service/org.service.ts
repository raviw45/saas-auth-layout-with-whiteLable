import { ApiError } from "../utils/api-error";
import { Organization, OrgRole, OrgType } from "../types/org";
import { findByEmail } from "../models/user.model";
import { effectiveRole, hasAtLeast, isWithin } from "../utils/authorize";
import { assignMembership, deleteMembership, findMembership, findMembershipsWithPath, listMembers, updateMembership } from "../models/membership.model";
import { revokeAllUsersSessions } from "./session.service";
import { AddMemberBody, CreateOrgBody, UpdateMemberBody } from "../validations/org.validation";
import { createOrg, findOrgById, findOrgBySlug } from "../models/org.model";


const notFound = () => new ApiError(404, "Organization not found");
const forbidden = () => new ApiError(403, "You do not have permission to do this");
const tooHigh = () => new ApiError(403, "You cannot grant a role higher than your own");

export async function loadManagedOrg(actorId:string,tenant:Organization,orgId:string,min:OrgRole){
    const org=await findOrgById(orgId);
    if(!org || !isWithin(org.path,tenant.path)) throw notFound();


    const actorRole=effectiveRole(org.path,await findMembershipsWithPath(actorId));
    if(!actorRole) throw notFound();
    if(!hasAtLeast(actorRole,min)) throw forbidden();
    return {org,actorRole};
}


const ALLOWED_PARENTS: Record<CreateOrgBody["type"], OrgType[]> = {
  BRANCH: ["AGENCY"],
  SUBAGENCY: ["AGENCY", "BRANCH"],
};

export async function createChildOrg(actorId:string,tenant:Organization,input:CreateOrgBody){
     const {org:parent}=await loadManagedOrg(actorId,tenant,input.parentId,'ADMIN');
     if(!ALLOWED_PARENTS[input.type].includes(parent.type)){
        throw new ApiError(400, `A ${input.type.toLowerCase()} cannot be created under a ${parent.type.toLowerCase()}`);
     }

     if(await findOrgBySlug(input.slug)) {
        throw new ApiError(409, "That name is already taken");
     }

     return createOrg({...input,parentId:parent.id});
}


export async function getMembers(actorId:string,tenant:Organization,orgId:string){
    const {org}=await loadManagedOrg(actorId,tenant,orgId,"MANAGER");
    const rows=await listMembers(org.id);
    return rows.map(m=>({
      userId:m.user.id,
      name:m.user.name,
      email:m.user.email,
      role:m.role,
      scope:m.scope
    }))
}


export async function addMember(actorId:string,tenant:Organization,orgId:string,input:AddMemberBody){
    const {org,actorRole}=await loadManagedOrg(actorId,tenant,orgId,"ADMIN");
    if(!hasAtLeast(actorRole,input.role)) throw tooHigh();

    const user=await findByEmail(input.email);
    if(!user) throw new ApiError(404,"No account exists with that email");
    if(await findMembership(user.id,org.id)) throw new ApiError(409, "This person is already a member here");

    await assignMembership(user.id,org.id,input.role,input.scope);
    return {userId:user.id,name:user.name,email:user.email,role:input.role,scope:input.scope};
}

async function loadTargetMembership(actorId:string,tenant:Organization,orgId:string,targetUserId:string){
    if(actorId===targetUserId) throw new ApiError(400,"You cannot change your own membership");

    const {org,actorRole}=await loadManagedOrg(actorId,tenant,orgId,"ADMIN");
    const membership=await findMembership(targetUserId,org.id);
    if(!membership) throw new ApiError(404,"member not found");
    if(!hasAtLeast(actorRole,membership.role)) throw forbidden();
    return {org,actorRole};
}


export async function changeMember(actorId:string,tenant:Organization,orgId:string,targetUserId:string,changes:UpdateMemberBody){
    const { org, actorRole } = await loadTargetMembership(actorId, tenant, orgId, targetUserId);
    if (changes.role && !hasAtLeast(actorRole, changes.role)) throw tooHigh();

  const updated = await updateMembership(targetUserId, org.id, changes);
  await revokeAllUsersSessions(targetUserId, "membership changed"); // stage 1 pays off here
  return { userId: targetUserId, role: updated.role, scope: updated.scope };
}


// DELETE /orgs/:orgId/members/:userId
// Same guard as changeMember (not yourself, not someone above you), then the row goes
// and every session the user has ends at once, so the removal takes effect immediately.
export async function removeMember(actorId:string,tenant:Organization,orgId:string,targetUserId:string){
    const { org } = await loadTargetMembership(actorId, tenant, orgId, targetUserId);
    await deleteMembership(targetUserId, org.id);
    await revokeAllUsersSessions(targetUserId, "membership removed");
}
