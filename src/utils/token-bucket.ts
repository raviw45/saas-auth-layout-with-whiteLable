import { redis } from "./redis";

// Token bucket, kept in Redis as a hash: { tokens, ts }.
//
//   capacity    how many tokens the bucket holds. This is the biggest burst allowed.
//   refill      tokens added back per millisecond. This is the steady rate allowed.
//
// Every request takes one token. If the bucket is empty the request is refused,
// and the script says how long until the next token arrives.
//
// All of it runs as ONE Lua script, so two requests can never read the same
// token count at the same time. It uses Redis's own clock (TIME), so app servers
// with slightly different clocks cannot cheat each other.
const SCRIPT = `
local capacity = tonumber(ARGV[1])
local refill_per_ms = tonumber(ARGV[2])
local cost = tonumber(ARGV[3])
local ttl_ms = tonumber(ARGV[4])

local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)

local data = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local tokens = tonumber(data[1])
local ts = tonumber(data[2])

if tokens == nil or ts == nil then
  tokens = capacity          -- first request: a full bucket
  ts = now
end

-- Add the tokens earned since the last request, never above capacity
local elapsed = math.max(0, now - ts)
tokens = math.min(capacity, tokens + elapsed * refill_per_ms)

local allowed = 0
local retry_ms = 0
if tokens >= cost then
  tokens = tokens - cost
  allowed = 1
else
  retry_ms = math.ceil((cost - tokens) / refill_per_ms)
end

redis.call('HSET', KEYS[1], 'tokens', tostring(tokens), 'ts', tostring(now))
-- Once the bucket would be full again the key carries no information, so let it expire
redis.call('PEXPIRE', KEYS[1], ttl_ms)

return { allowed, tostring(tokens), retry_ms }
`;

declare module "ioredis" {
  interface RedisCommander<Context> {
    consumeTokenBucket(
      key: string,
      capacity: number,
      refillPerMs: number,
      cost: number,
      ttlMs: number,
    ): Promise<[number, string, number]>;
  }
}

// defineCommand sends the script once, then calls it by hash (EVALSHA)
redis.defineCommand("consumeTokenBucket", { numberOfKeys: 1, lua: SCRIPT });

export type BucketResult = {
  allowed: boolean;
  remaining: number; // whole tokens left
  retryAfterMs: number; // 0 when allowed
  resetMs: number; // time until the bucket is full again
};

// Takes one token from the bucket stored at `key`.
export async function consumeToken(
  key: string,
  capacity: number,
  refillPerSecond: number,
): Promise<BucketResult> {
  const refillPerMs = refillPerSecond / 1000;
  const ttlMs = Math.ceil(capacity / refillPerMs) + 1000;

  const [allowed, tokens, retryAfterMs] = await redis.consumeTokenBucket(key, capacity, refillPerMs, 1, ttlMs);
  const left = Number(tokens);

  return {
    allowed: allowed === 1,
    remaining: Math.floor(left),
    retryAfterMs,
    resetMs: Math.ceil((capacity - left) / refillPerMs),
  };
}
