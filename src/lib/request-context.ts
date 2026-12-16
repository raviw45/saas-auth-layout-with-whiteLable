import { Request } from "express";
import { AppError } from "../errors/AppError";
import { Organization } from "../types/org";

export function actorContext(req:Request):{actorId:string,tenant:Organization}{
    if(!req.user || !req.tenant) throw new AppError(401,"Not Authenticated!");
    return {actorId:req.user.sub,tenant:req.tenant}
}


export function param(req:Request,name:string){
    return req.params[name] as string;
}
