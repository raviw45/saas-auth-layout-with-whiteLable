import type { Request, Response, NextFunction } from "express";
import { loginUser, registerUser } from "./auth.service";
import { toPublicUser, type PublicUser } from "../../types/user";
import { AppError } from "../../errors/AppError";
import { findUserById } from "./user.store";
import { createRefreshSession, rotateRefreshToken, signAccessToken, hashRefreshToken, revokeFamily } from "./token.service";
import { setAccessTokenCookie, clearAccessTokenCookie, setRefreshTokenCookie, clearRefreshTokenCookie, REFRESH_TOKEN_COOKIE } from "./cookies";
import { redis } from "../../lib/redis";
import { effectiveRole, pickLoginTarget } from "../org/authorize";
import { findMembershipsWithPath } from "../org/membership.store";
import { buildOrigin, findOrgById, resolvePrimaryHost } from "../org/org.store";
import { buildHandoffRedirect, createHandoffCode, exchangeHandoffCode } from "./handoff.service";
import type { OrgRole } from "../../types/org";
import { getSessionVersion, revokeAllUsersSessions } from "./session.service";
import { findReachableOrg, listReachableOrgs } from "./access.service";

// Both tokens are created before either cookie is set, so a failure sets neither
async function startSession(res: Response, user: PublicUser, orgId: string, orgRole: OrgRole) {
  const sv=await getSessionVersion(user.id);
  const accessToken = await signAccessToken({ sub: user.id, email: user.email, role: user.role, org: orgId, orgRole,sv });
  const { token: refreshToken } = await createRefreshSession(user.id, orgId);
  setAccessTokenCookie(res, accessToken);
  setRefreshTokenCookie(res, refreshToken);
}

// A new user belongs to no organization yet, so there is nothing to scope a session to.
// Sessions are only ever created through login -> handoff -> callback.
export async function register(req: Request, res: Response, next: NextFunction) {
  try {
    const { email, password, name } = req.body;
    const user = await registerUser(email, password, name);
    res.status(201).json(user);
  } catch (err) {
    next(err);
  }
}

// Central login: only on the auth host. Returns where to send the browser; sets no cookies.
export async function login(req: Request, res: Response, next: NextFunction) {
  try {
    if (req.tenant !== null) throw new AppError(404, "Not found");

    const { email, password } = req.body;
    const user = await loginUser(email, password);

    const target = pickLoginTarget(await findMembershipsWithPath(user.id));
    if (!target) {
      throw new AppError(403, "Your account is not linked to any organization!");
    }

    const org = await findOrgById(target.orgId);
    if (!org) throw new AppError(403, "Your account is not linked to any organization!");

    // The destination comes from the database, never from the request
    const host = await resolvePrimaryHost(org);
    const code = await createHandoffCode({ userId: user.id, orgId: org.id, targetHost: host });
    res.json({ redirectTo: `${buildOrigin(host)}/auth/callback?code=${encodeURIComponent(code)}` });
  } catch (err) {
    next(err);
  }
}

// Tenant host only: redeems the single-use code and sets the real cookies on this origin
export async function callback(req: Request, res: Response, next: NextFunction) {
  try {
    const invalid = () => new AppError(401, "This login link is invalid or has expired");

    if (!req.tenant) throw invalid();
    const code = req.query.code;
    if (typeof code !== "string" || code.length < 20 || code.length > 100) throw invalid();

    // Consumes the code and checks its target host; throws if unknown, used or for another host
    const record = await exchangeHandoffCode(code, req.hostname);
    if (record.orgId !== req.tenant.id) throw invalid();

    const user = await findUserById(record.userId);
    if (!user) throw invalid();

    // Role is recomputed from the database, never carried in the code
    const orgRole = effectiveRole(req.tenant.path, await findMembershipsWithPath(user.id));
    if (!orgRole) throw invalid();

    const publicUser = toPublicUser(user);
    await startSession(res, publicUser, req.tenant.id, orgRole);
    res.status(200).json(publicUser);
  } catch (err) {
    next(err);
  }
}

// Authenticates with the refresh cookie; the access token has usually expired by now
export async function refresh(req: Request, res: Response, next: NextFunction) {
  try {
    const oldToken = req.cookies?.[REFRESH_TOKEN_COOKIE];
    if (!oldToken || !req.tenant) {
      throw new AppError(401, "Not authenticated");
    }

    const { userId, orgId, token: newRefreshToken } = await rotateRefreshToken(oldToken);

    // Defence in depth: a host-only cookie should never arrive on the wrong host
    if (orgId !== req.tenant.id) throw new AppError(401, "Not authenticated");

    const user = await findUserById(userId);
    if (!user) {
      throw new AppError(401, "Not authenticated"); // account deleted since the token was issued
    }

    // Membership removed or downgraded since login takes effect here
    const orgRole = effectiveRole(req.tenant.path, await findMembershipsWithPath(userId));
    if (!orgRole) throw new AppError(401, "Not authenticated");


    const sv=await getSessionVersion(user.id);
    // Sign from the stored user so role and email changes take effect
    const accessToken = await signAccessToken({ sub: user.id, email: user.email, role: user.role, org: orgId, orgRole,sv });
    setAccessTokenCookie(res, accessToken);
    setRefreshTokenCookie(res, newRefreshToken);
    res.status(200).json(toPublicUser(user));
  } catch (err) {
    next(err);
  }
}

export function me(req: Request, res: Response) {
  res.json(req.user);
}

export async function logout(req: Request, res: Response) {
  const refreshToken = req.cookies?.[REFRESH_TOKEN_COOKIE];
  if (refreshToken) {
    const hash = hashRefreshToken(refreshToken);
    const raw = await redis.get(`refresh:${hash}`);
    if (raw) {
      const { familyId } = JSON.parse(raw) as { familyId: string };
      await revokeFamily(familyId);
    }
  }
  clearAccessTokenCookie(res);
  clearRefreshTokenCookie(res);
  res.status(204).send();
}


export async function logoutAll(req:Request,res:Response,next:NextFunction){
    try {
        await revokeAllUsersSessions(req.user!.sub,"User requested logout everywhere!");
        clearAccessTokenCookie(res);
        clearRefreshTokenCookie(res);
        res.status(204).send();
    } catch (error) {
        next(error);
    }
}


export async function switchOrg(req:Request,res:Response,next:NextFunction){
    try {
       const org=await findReachableOrg(req.user!.sub,req.body.orgId);
       res.json({redirectTo:await buildHandoffRedirect(req.user!.sub,org)})
    } catch (error) {
      next(error);
    }
}


export async function listMyOrgs(req:Request,res:Response,next:NextFunction){
   try {
       const orgs=await listReachableOrgs(req.user!.sub);
       res.json(orgs.map(org=>({...org,current:org.id ===req.user!.org})))
   } catch (error) {
      next(error);
   }
}
