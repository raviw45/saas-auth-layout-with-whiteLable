import { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { findOrgById, findOrgBySlug } from "../models/org.model";
import { prisma } from "../utils/prisma";
import { ApiError } from "../utils/api-error";

export async function resolveTenant(req:Request,_res:Response,next:NextFunction){
   const host=req.hostname;

   if(host===env.AUTH_HOST){
    req.tenant=null;
    return next();
   }

    if(host.endsWith(`.${env.APP_APEX}`)){
        const slug=host.slice(0,-(env.APP_APEX.length+1));
        const org=await findOrgBySlug(slug);
        if(!org){
            return next(new ApiError(404,"Unknown tenant"));
        }
        req.tenant=org;
        return next();
    }

    const domain=await prisma.domain.findFirst({
        where:{hostname:host,status:"VERIFIED"}
    })

    const org= domain ? await findOrgById(domain.orgId) : null;

     if (!org) {
        return next(new ApiError(404,"Unknown tenant"));
    }
    req.tenant = org;
    next();

}
