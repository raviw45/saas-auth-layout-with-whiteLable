import rateLimit from "express-rate-limit";
import { RedisStore, type RedisReply } from "rate-limit-redis";
import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../utils/api-error";
import { redis } from "../utils/redis";
import { logger } from "../utils/logger";

// Shared across limiters so counts survive a restart and work across
// multiple instances — in-memory counters reset on every deploy.
function redisStore(prefix: string) {
    return new RedisStore({
        sendCommand: (...args: string[]) =>
            redis.call(...(args as [string, ...string[]])) as Promise<RedisReply>,
        prefix,
    });
}

function rateLimitHandler(req: Request, _res: Response, next: NextFunction) {
    logger.warn({ ip: req.ip, path: req.path }, "rate limit exceeded");
    next(new ApiError(429, "Too many requests, please try again later"));
}

// Loose cap on the whole /auth surface — general abuse/DoS protection,
// not brute-force prevention specifically.
export const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: true,
    legacyHeaders: false,
    store: redisStore("rl:auth:"),
    handler: rateLimitHandler,
});

// Tight cap on login/register specifically — this is what actually slows
// down password-guessing and mass-registration bots. Keyed by IP only,
// deliberately not by email too: an attacker who only knows a victim's
// email shouldn't be able to lock that victim out by sending deliberately
// wrong attempts under their address from a different IP.
export const strictAuthLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    store: redisStore("rl:strict:"),
    handler: rateLimitHandler,
});

// Verifying a domain makes a real DNS lookup, so it is cheap to abuse.
// Its own prefix keeps these counts separate from the login limiter.
export const domainVerifyLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    store: redisStore("rl:domain-verify:"),
    handler: rateLimitHandler,
});
