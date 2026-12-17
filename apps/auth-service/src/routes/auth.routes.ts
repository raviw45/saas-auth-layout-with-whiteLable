import { Router } from "express";
import { validate } from "../middleware/validate.middleware";
import { authenticate } from "../middleware/authenticate.middleware";
import { loadClaims } from "../middleware/load-claims.middleware";
import { authLimiter, strictAuthLimiter, userLimiter } from "../middleware/rate-limit.middleware";
import { registerSchema, loginSchema, switchOrgSchema } from "../validations/auth.validation";
import { claimsHandler, register, login, me, logout, refresh, callback, logoutAll, switchOrg, listMyOrgs } from "../controller/auth.controller";

export const authRouter = Router();

authRouter.use(authLimiter); // loose cap on the whole /auth surface

authRouter.post("/register", strictAuthLimiter, validate({ body: registerSchema }), register);
authRouter.post("/login", strictAuthLimiter, validate({ body: loginSchema }), login);
authRouter.get("/callback", callback); // tenant hosts only: redeems the login handoff code
authRouter.post("/refresh", refresh); // no authenticate: uses the refresh cookie
authRouter.get("/me", authenticate, userLimiter, me);
authRouter.post("/logout", logout);
authRouter.post("/logout-all", authenticate, userLimiter, logoutAll);
authRouter.get("/orgs", authenticate, userLimiter, listMyOrgs);
authRouter.post("/switch", authenticate, userLimiter, validate({ body: switchOrgSchema }), switchOrg);
authRouter.get("/claims", authenticate, userLimiter, loadClaims, claimsHandler); // what this user may do at this tenant
