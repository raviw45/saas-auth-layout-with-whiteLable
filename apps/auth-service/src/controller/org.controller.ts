import { NextFunction, Request, Response } from "express";
import { actorContext, param } from "../utils/actor-context";
import { sendResponse } from "../utils/api-response";
import { addMember, changeMember, createChildOrg, getMembers, removeMember } from "../service/org.service";

export async function postOrg(req:Request,res:Response,next:NextFunction){
    try {
      const {actorId,tenant}=actorContext(req);
      const org=await createChildOrg(actorId,tenant,req.body);
      sendResponse(req, res, 201, "Organization created", org);
    } catch (error) {
       next(error);
    }
}


export async function getOrgMembers(req:Request,res:Response,next:NextFunction){
    try {
       const {actorId,tenant}=actorContext(req);
       sendResponse(req, res, 200, "Members fetched", await getMembers(actorId, tenant, param(req, "orgId")));
    } catch (error) {
      next(error);
    }
}


export async function postOrgMember(req:Request,res:Response,next:NextFunction){
    try {
      const {actorId,tenant}=actorContext(req);
      const member = await addMember(actorId, tenant, param(req, "orgId"), req.body);
      sendResponse(req, res, 201, "Member added", member);
    } catch (error) {
       next(error);
    }
}


export async function patchOrgMember(req:Request,res:Response,next:NextFunction){
    try {
          const {actorId,tenant}=actorContext(req);
          const member = await changeMember(actorId, tenant, param(req, "orgId"), param(req, "userId"), req.body);
          sendResponse(req, res, 200, "Member updated", member);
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
