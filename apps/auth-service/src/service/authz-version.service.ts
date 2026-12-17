import { redis } from "../utils/redis";

// Authorization version: a counter that only goes up. Cached claims are keyed by it, so
// bumping it makes every stale entry unreachable at once, with no scanning or deleting.
// One counter per agency tree (role/plan/grant changes) plus one global (catalog changes).
const rootKey = (rootOrgId: string) => `authz:version:root:${rootOrgId}`;
const GLOBAL_KEY = "authz:version:global";

export async function getAuthzVersion(rootOrgId: string): Promise<number> {
  const [root, global] = await redis.mget(rootKey(rootOrgId), GLOBAL_KEY);
  return Number(root ?? 0) + Number(global ?? 0); // both only grow, so the sum only grows
}

export const bumpAuthzVersion = (rootOrgId: string) => redis.incr(rootKey(rootOrgId));
export const bumpGlobalAuthzVersion = () => redis.incr(GLOBAL_KEY);
