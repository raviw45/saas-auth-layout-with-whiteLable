import { Request } from "express";
import { ApiError } from "./api-error";
import { Organization } from "../types/org";

export function actorContext(req:Request):{actorId:string,tenant:Organization}{
    if(!req.user || !req.tenant) throw new ApiError(401,"Not Authenticated!");
    return {actorId:req.user.sub,tenant:req.tenant}
}


export function param(req:Request,name:string){
    return req.params[name] as string;
}
