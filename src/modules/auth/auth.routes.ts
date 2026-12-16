import { Router } from "express";
import { validate } from "../../middleware/validate";
import { authenticate } from "../../middleware/authenticate";
import { authLimiter, strictAuthLimiter } from "../../middleware/rateLimit";
import { registerSchema, loginSchema, switchOrgSchema } from "./auth.schema";
import { register, login, me, logout, refresh, callback, logoutAll, switchOrg, listMyOrgs } from "./auth.controller";

export const authRouter = Router();

authRouter.use(authLimiter); // loose cap on the whole /auth surface

authRouter.post("/register", strictAuthLimiter, validate(registerSchema), register);
authRouter.post("/login", strictAuthLimiter, validate(loginSchema), login);
authRouter.get("/callback", callback); // tenant hosts only: redeems the login handoff code
authRouter.post("/refresh", refresh); // no authenticate: uses the refresh cookie
authRouter.get("/me", authenticate, me);
authRouter.post("/logout", logout);
authRouter.post("/logout-all", authenticate, logoutAll);
authRouter.get("/orgs", authenticate, listMyOrgs);
authRouter.post("/switch", authenticate, validate(switchOrgSchema), switchOrg);
