import { MemberScope, OrgRole } from "../../types/org";

export interface MembershipGrant{
    orgId:string;
    orgPath:string;
    depth:number;
    role:OrgRole;
    scope:MemberScope
}

const RANK: Record<OrgRole, number> = { MEMBER: 0, MANAGER: 1, ADMIN: 2, OWNER: 3 };


// Is `path` the ancestor itself or somewhere beneath it?
// The trailing "/" stops "/acme" from matching "/acme-corp"
export function isWithin(path: string, ancestorPath: string): boolean {
  return path === ancestorPath || path.startsWith(ancestorPath + "/");
}

// Does this grant reach the target node?
export function covers(grant: MembershipGrant, targetPath: string): boolean {
  if (grant.scope === "NODE") return grant.orgPath === targetPath;
  return isWithin(targetPath,grant.orgPath);
}

export function hasAtLeast(role: OrgRole, min: OrgRole): boolean {
  return RANK[role] >= RANK[min];
}

export function pickLoginTarget(grants:MembershipGrant[]):MembershipGrant | null{
    const sorted = [...grants].sort((a,b)=>{
               if(a.scope !== b.scope) return a.scope==="SUBTREE" ? -1:1;
               return a.depth-b.depth;
        })
  return sorted[0] ?? null;
}


export function effectiveRole(targetPath:string,grants:MembershipGrant[]): OrgRole | null{
    let best: OrgRole | null=null;
    for(const g of grants){
        if(!covers(g,targetPath)) continue;
        if(best === null || RANK[g.role] > RANK[best]) best=g.role;
    }
    return best;
}

