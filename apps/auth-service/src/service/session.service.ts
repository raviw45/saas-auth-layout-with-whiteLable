import { logger } from "../utils/logger";
import { redis } from "../utils/redis";
import { revokeFamily, userSessionsKey } from "./token.service";

const sessionVersionKey = (userId: string) => `user:session-version:${userId}`;

export async function getSessionVersion(userId:string):Promise<number>{
    const value=await redis.get(sessionVersionKey(userId));
    return value ? Number(value):0;
}


export async function revokeAllUsersSessions(userId:string,reason:string){
    // Bump the version first: every access token dies immediately, before the slower family cleanup
    await redis.incr(sessionVersionKey(userId));

    const familyIds=await redis.smembers(userSessionsKey(userId));
    for(const familyId of familyIds){
        await revokeFamily(familyId);
    }

    await redis.del(userSessionsKey(userId));
    logger.info({ userId, reason, families: familyIds.length }, "all user sessions revoked");
}
