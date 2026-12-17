import { ApiError } from "../utils/api-error";
import { prisma } from "../utils/prisma";
import type { MemberScope, OrgRole } from "../types/org";
import type { MembershipGrant } from "../utils/authorize";
import { findOrgById } from "./org.model";
import { removeUserRolesAt, syncSystemRole } from "./role.model";

export async function assignMembership(
    userId: string,
    orgId: string,
    role: OrgRole,
    scope: MemberScope = "SUBTREE",
  ){
        const org=await findOrgById(orgId);
        if(!org){
            throw new ApiError(404,"Organization not found");
        }

        const existing=await prisma.membership.findFirst({
            where:{
                userId
            },
            include:{org:{select:{rootOrgId:true}}}
        })

        if(existing && existing.org.rootOrgId !== org.rootOrgId){
            throw new ApiError(409,"User already belongs to the different agency!!");

        }


        const membership=await prisma.membership.create({data:{
            userId,
            orgId,
            role,
            scope
        }})
        await syncSystemRole(userId,orgId,role);
        return membership;
    }

const byUserAndOrg = (userId: string, orgId: string) => ({ userId_orgId: { userId, orgId } });

export async function findMembership(userId: string, orgId: string) {
    return prisma.membership.findUnique({ where: byUserAndOrg(userId, orgId) });
}

    export async function findMembershipsWithPath(userId:string):
    Promise<MembershipGrant[]>
    {
        const memberships=await prisma.membership.findMany({
            where:{userId},
            include:{org:{select:{path:true,depth:true}}}
        })

        return memberships.map((m)=>({
            orgId:m.orgId,
            scope:m.scope,
            role:m.role,
            depth:m.org.depth,
            orgPath: m.org.path,
        }))
    }



export async function listMembers(orgId: string) {
    return prisma.membership.findMany({
        where: { orgId },
        include: { user: { select: { id: true, name: true, email: true } } },
        orderBy: { user: { email: "asc" } },
    });
}



export async function updateMembership(
    userId: string,
    orgId: string,
    changes: { role?: OrgRole; scope?: MemberScope },
) {
    const updated = await prisma.membership.update({ where: byUserAndOrg(userId, orgId), data: changes });
    if (changes.role) await syncSystemRole(userId, orgId, changes.role);
    return updated;
}


export async function deleteMembership(userId: string, orgId: string): Promise<void> {
    await prisma.membership.delete({ where: byUserAndOrg(userId, orgId) });
    await removeUserRolesAt(userId, orgId);
}
