import { NextFunction, Request, Response } from "express";
import { actorContext, param } from "../../lib/request-context";
import { addMember, changeMember, createChildOrg, getMembers, removeMember } from "./org.service";

export async function postOrg(req:Request,res:Response,next:NextFunction){
    try {
      const {actorId,tenant}=actorContext(req);
      const org=await createChildOrg(actorId,tenant,req.body);
      res.status(201).json(org);
    } catch (error) {
       next(error);
    }
}


export async function getOrgMembers(req:Request,res:Response,next:NextFunction){
    try {
       const {actorId,tenant}=actorContext(req);
       res.json(await getMembers(actorId, tenant, param(req, "orgId")));
    } catch (error) {
      next(error);
    }
}


export async function postOrgMember(req:Request,res:Response,next:NextFunction){
    try {
      const {actorId,tenant}=actorContext(req);
      const member = await addMember(actorId, tenant, param(req, "orgId"), req.body);
      res.status(201).json(member);
    } catch (error) {
       next(error);
    }
}


export async function patchOrgMember(req:Request,res:Response,next:NextFunction){
    try {
          const {actorId,tenant}=actorContext(req);
          res.json(await changeMember(actorId, tenant, param(req, "orgId"), param(req, "userId"), req.body));
    } catch (error) {
      next(error);
    }
}


export async function deleteOrgMember(req:Request,res:Response,next:NextFunction){
    try {
      const {actorId,tenant}=actorContext(req);
      await removeMember(actorId, tenant, param(req, "orgId"), param(req, "userId"));
      res.status(204).send();
    } catch (error) {
      next(error);
    }
}
