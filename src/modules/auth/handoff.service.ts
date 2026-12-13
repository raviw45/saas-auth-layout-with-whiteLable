import crypto from "crypto";
import { redis } from "../../lib/redis";
import { AppError } from "../../errors/AppError";
import { Organization } from "../../types/org";
import { buildOrigin, resolvePrimaryHost } from "../org/org.store";

const HANDOFF_TTL_SECONDS=60;

interface HandoffRecord{
   userId:string;
   orgId:string;
   targetHost:string
}


function hashcode(code:string){
    return crypto.createHash("sha256").update(code).digest("hex");
}


export async function createHandoffCode(record:HandoffRecord):Promise<string>{
    const code= crypto.randomBytes(32).toString("base64url");
    await redis.set(`handoff:${hashcode(code)}`,JSON.stringify(record),"EX",HANDOFF_TTL_SECONDS);
    return code;
}


export async function exchangeHandoffCode(code:string,requestHost:string):Promise<HandoffRecord>{
   const raw=await redis.getdel(`handoff:${hashcode(code)}`);
   if(!raw){
      throw new AppError(401,"Invalid or Expired login");
   }

   const record=JSON.parse(raw) as HandoffRecord;
   if(record.targetHost !== requestHost){
      throw new AppError(401,"Login not valid for this host");
   }

   return record;
}

// Login and org-switch both end here: mint a code bound to the org's real host
export async function buildHandoffRedirect(userId:string,org:Organization):Promise<string>{
   const host=await resolvePrimaryHost(org);
   const code=await createHandoffCode({userId,orgId:org.id,targetHost:host});
   return `${buildOrigin(host)}/auth/callback?code=${encodeURIComponent(code)}`;
}
