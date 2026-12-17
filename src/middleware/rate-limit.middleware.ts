import { ipKeyGenerator } from "express-rate-limit";
import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../utils/api-error";
import { logger } from "../utils/logger";
import { consumeToken } from "../utils/token-bucket";

type BucketOptions = {
    // Redis key prefix. Every limiter needs its own, so their buckets never mix.
    prefix: string;
    // Bucket size: the most requests allowed in one burst.
    capacity: number;
    // Tokens added back every second: the steady rate allowed after a burst.
    refillPerSecond: number;
    // Who the bucket belongs to. Defaults to the client's IP address.
    key?: (req: Request) => string;
    // What to do when Redis is down: true lets the request through,
    // false refuses it with a 503. Use false for anything brute-force sensitive.
    failOpen?: boolean;
};

// The client's IP. IPv6 addresses are grouped by their /56 network, so one
// person cannot dodge the limit by rotating through addresses they own.
const ipKey = (req: Request) => ipKeyGenerator(req.ip ?? "unknown");

// Creates a middleware that takes one token from the caller's bucket per request.
// Empty bucket -> 429 with Retry-After saying when the next token arrives.
export function tokenBucket({ prefix, capacity, refillPerSecond, key = ipKey, failOpen = false }: BucketOptions) {
    if (!Number.isInteger(capacity) || capacity < 1 || !(refillPerSecond > 0)) {
        throw new Error(`Invalid token bucket settings for "${prefix}"`);
    }

    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        let result;
        try {
            result = await consumeToken(`${prefix}${key(req)}`, capacity, refillPerSecond);
        } catch (err) {
            logger.error({ err, prefix }, "rate limiter store failed");
            return failOpen ? next() : next(new ApiError(503, "Service temporarily unavailable"));
        }

        res.setHeader("RateLimit-Limit", capacity);
        res.setHeader("RateLimit-Remaining", result.remaining);
        res.setHeader("RateLimit-Reset", Math.ceil(result.resetMs / 1000));

        if (!result.allowed) {
            res.setHeader("Retry-After", Math.max(1, Math.ceil(result.retryAfterMs / 1000)));
            logger.warn({ ip: req.ip, path: req.path, prefix }, "rate limit exceeded");
            return next(new ApiError(429, "Too many requests, please try again later"));
        }

        next();
    };
}

const FIFTEEN_MINUTES = 15 * 60;

// Loose cap on the whole /auth surface — general abuse/DoS protection,
// not brute-force prevention specifically. Burst of 100, then about 7 per minute.
export const authLimiter = tokenBucket({
    prefix: "tb:auth:",
    capacity: 100,
    refillPerSecond: 100 / FIFTEEN_MINUTES,
    failOpen: true,
});

// Tight cap on login/register specifically — this is what actually slows
// down password-guessing and mass-registration bots. Burst of 10, then one
// more attempt every 90 seconds. Keyed by IP only, deliberately not by email too:
// an attacker who only knows a victim's email shouldn't be able to lock that
// victim out by sending deliberately wrong attempts under their address from a
// different IP.
export const strictAuthLimiter = tokenBucket({
    prefix: "tb:strict:",
    capacity: 10,
    refillPerSecond: 10 / FIFTEEN_MINUTES,
    failOpen: false,
});

// Verifying a domain makes a real DNS lookup, so it is cheap to abuse.
export const domainVerifyLimiter = tokenBucket({
    prefix: "tb:domain-verify:",
    capacity: 20,
    refillPerSecond: 20 / FIFTEEN_MINUTES,
    failOpen: false,
});

// Per signed-in user, for routes behind `authenticate`: one person's heavy use
// must not use up the allowance of everyone else on the same office IP.
// Burst of 120, then 2 requests per second.
export const userLimiter = tokenBucket({
    prefix: "tb:user:",
    capacity: 120,
    refillPerSecond: 2,
    key: (req) => (req.user ? `${req.user.sub}` : ipKey(req)),
    failOpen: true,
});
