import { env } from "../../config/env";
import { prisma } from "../../lib/prisma";
import { Organization, OrgType } from "../../types/org";

export async function findOrgBySlug(slug:string):Promise<Organization | null>{
    return prisma.organization.findUnique({
        where:{
            slug
        }
    })
}


export async function findOrgById(id:string):Promise<Organization | null>{
    return prisma.organization.findUnique({
        where:{
            id
        }
    })
}

interface CreateOrgInput{
    type:OrgType;
    name:string;
    slug:string;
    parentId?:string;
    isWhiteLabel?:boolean;
}

export async function createOrg({type,name,slug,parentId,isWhiteLabel=false}:CreateOrgInput):Promise<Organization>{

if(!parentId){
        const id=crypto.randomUUID();
        return prisma.organization.create({
            data:{
                id,
                name,
                type,
                slug,
                parentId:null,
                path:`/${slug}`,
                depth:0,
                rootOrgId:id,
                isWhiteLabel
            }
        })
    }



    const parentOrg=await findOrgById(parentId);
    if(!parentOrg){
        throw new Error("Parent organization not found");
    }

    return prisma.organization.create({
        data:{
            type,
            name,
            slug,
            parentId,
            path:`${parentOrg.path}/${slug}`,
            depth:parentOrg.depth+1,
            rootOrgId:parentOrg.rootOrgId,
            isWhiteLabel
        }
    })


}


export async function resolvePrimaryHost(org:Organization):Promise<string>{
   const verifiedDomain=await prisma.domain.findFirst({
        where:{orgId:org.id,status:"VERIFIED"},
        orderBy:{hostname:"asc"}
    });
   return verifiedDomain?.hostname ?? `${org.slug}.${env.APP_APEX}`;
}

export function buildOrigin(host: string): string {
  const port = env.PUBLIC_PORT ? `:${env.PUBLIC_PORT}` : "";
  return `${env.PUBLIC_SCHEME}://${host}${port}`;
}

// Every org in one agency tree, parents before children
export async function findOrgsInTree(rootOrgId:string):Promise<Organization[]>{
    return prisma.organization.findMany({
        where:{rootOrgId},
        orderBy:{path:"asc"}
    })
}
