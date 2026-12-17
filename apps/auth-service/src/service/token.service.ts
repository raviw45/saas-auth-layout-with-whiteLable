import { jwtVerify, SignJWT, type JWTPayload } from "jose";
import { env } from "../config/env";
import type { Role } from "../types/user";
import crypto from "crypto";
import { redis } from "../utils/redis";
import { ApiError } from "../utils/api-error";
import { logger } from "../utils/logger";
import { OrgRole } from "../types/org";
const secretkey=new TextEncoder().encode(env.JWT_ACCESS_SECRET);
const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;

// Index of every refresh family a user owns, so all of them can be revoked at once
export const userSessionsKey = (userId: string) => `user:sessions:${userId}`;
export interface AccessTokenPayload extends JWTPayload {
    sub:string;
    email:string;
    role:Role;
    org:string;
    orgRole:OrgRole;
    sv:number;
}

export async function signAccessToken(payload:AccessTokenPayload):Promise<string>{
     return new SignJWT(payload)
     .setProtectedHeader({alg:"HS256"})
     .setIssuedAt()
     .setExpirationTime("15m")
     .setIssuer("auth-app")
     .setAudience("auth-app-client")
     .sign(secretkey);
}


export async function verifyAccessToken(token:string):Promise<AccessTokenPayload>{
    return jwtVerify(token,secretkey,{
        algorithms:["HS256"],
        issuer:"auth-app",
        audience:"auth-app-client"
    }).then((result)=>result.payload as unknown as AccessTokenPayload);
}


export function generateRefreshToken():string{
     return crypto.randomBytes(32).toString("base64url");
}

export function hashRefreshToken(token:string):string{
     return crypto.createHash("sha256").update(token).digest("hex");
}


export async function createRefreshSession(userId:string,orgId:string):Promise<{token:string,familyId:string}>{
    const familyId=crypto.randomUUID();
    const token=generateRefreshToken();
    const hash=hashRefreshToken(token);

    // MULTI writes both keys together
    const results=await redis
        .multi()
        .set(`refresh:${hash}`,JSON.stringify({userId,orgId,familyId,createdAt:Date.now()}),"EX",REFRESH_TTL_SECONDS)
        .set(`family:${familyId}`,hash,"EX",REFRESH_TTL_SECONDS)
        .sadd(userSessionsKey(userId),familyId)
        .expire(userSessionsKey(userId),REFRESH_TTL_SECONDS)
        .exec();

    // exec() does not reject when a command inside the transaction fails
    if(!results || results.some(([err])=>err)){
        throw new Error("Failed to create refresh session");
    }

    // The client gets the raw token; Redis only holds its hash
    return {token,familyId};
}


// Deletes the family's live token and its pointer
export async function revokeFamily(familyId:string):Promise<void>{
    const currentHash=await redis.get(`family:${familyId}`);
    const keys=[`family:${familyId}`];
    if(currentHash) keys.push(`refresh:${currentHash}`);
    await redis.del(...keys);
}


export async function rotateRefreshToken(oldToken:string):Promise<{userId:string,orgId:string,familyId:string,token:string}>{
    // One message for replayed, expired and unknown tokens
    const sessionExpired=()=>new ApiError(401,"Session expired, please log in again");

    const hash=hashRefreshToken(oldToken);
    // Atomic get-and-delete: only one concurrent request can consume a token
    const raw=await redis.getdel(`refresh:${hash}`);

    if(!raw){
        // A tombstone means this token was already used, so this is a replay
        const reusedFamilyId=await redis.get(`refresh:used:${hash}`);
        if(reusedFamilyId){
            logger.warn({familyId:reusedFamilyId},"refresh token reuse detected — family revoked");
            await revokeFamily(reusedFamilyId);
        }
        throw sessionExpired();
    }

    const {userId,orgId,familyId,createdAt}=JSON.parse(raw) as {userId:string,orgId:string,familyId:string,createdAt:number};

    // Absolute cap: rotation never extends a session past its original login
    if(Date.now()-createdAt>REFRESH_TTL_SECONDS*1000){
        await revokeFamily(familyId);
        throw sessionExpired();
    }

    const token=generateRefreshToken();
    const newHash=hashRefreshToken(token);

    const results=await redis
        .multi()
        .set(`refresh:used:${hash}`,familyId,"EX",REFRESH_TTL_SECONDS)
        // Keep the original createdAt; the absolute cap depends on it
        .set(`refresh:${newHash}`,JSON.stringify({userId,orgId,familyId,createdAt}),"EX",REFRESH_TTL_SECONDS)
        .set(`family:${familyId}`,newHash,"EX",REFRESH_TTL_SECONDS)
        .exec();

    if(!results || results.some(([err])=>err)){
        throw new Error("Failed to rotate refresh session");
    }

    return {userId,orgId,familyId,token};
}
