import { Router } from "express";
import { authRouter } from "./auth.routes";
import { orgRouter } from "./org.routes";
import { internalRouter } from "./internal.routes";
import { platformRouter } from "./platform.routes";

// Every route group is registered here; app.ts mounts this one router.
export const apiRouter = Router();

apiRouter.use("/auth", authRouter);
apiRouter.use("/orgs", orgRouter);
apiRouter.use("/platform", platformRouter);
apiRouter.use("/internal", internalRouter); // never exposed through the gateway
