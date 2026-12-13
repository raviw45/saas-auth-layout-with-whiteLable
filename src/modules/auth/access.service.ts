import { AppError } from "../../errors/AppError";
import { Organization, OrgRole, OrgType } from "../../types/org";
import { effectiveRole } from "../org/authorize";
import { findMembershipsWithPath } from "../org/membership.store";
import { findOrgById, findOrgsInTree } from "../org/org.store";

export interface ReachableOrg{
    id:string;
    name:string;
    slug:string;
    type:OrgType;
    role:OrgRole
}



export async function listReachableOrgs(userId:string):Promise<ReachableOrg[]>{
    const grants=await findMembershipsWithPath(userId);
    const first=grants[0];
    if(!first) return [];

    const anchor=await findOrgById(first.orgId);
    if(!anchor) return [];


    const orgs=await findOrgsInTree(anchor.rootOrgId);
    return orgs.flatMap((org)=>{
        const role=effectiveRole(org.path,grants);
        return role ? [{id:org.id,name:org.name,slug:org.slug,type:org.type,role}]:[]
    })
}

// The org a user asked for, if they may enter it. "Doesn't exist" and "not yours" look the same.
export async function findReachableOrg(userId:string,orgId:string):Promise<Organization>{
   const org=await findOrgById(orgId);
   if(!org || !effectiveRole(org.path,await findMembershipsWithPath(userId))){
      throw new AppError(404,"Organization not found!")
   }

   return org;
}


