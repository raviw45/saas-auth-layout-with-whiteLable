import express from "express";
import helmet from "helmet";
import { env } from "./config/env";
import cors from "cors";
import cookieParser from "cookie-parser";
import { authRouter } from "./modules/auth/auth.routes";
import { errorHandler } from "./middleware/errorHandler";
import { verifyOrigin } from "./middleware/verifyorigin";
import { resolveTenant } from "./middleware/resolvetenant";
import { orgRouter } from "./modules/org/org.route";

export function buildApp(){
    const app=express();
    app.set("trust proxy",1);


    app.use(helmet());
    app.use(cors({origin:env.CLIENT_ORIGIN,credentials:true}));
    app.use(express.json({limit:"10kb"}));

    app.use(cookieParser());

    // Health checks never depend on tenant resolution — a load balancer or
    // orchestrator hits this on the bare host with no subdomain at all.
    app.get("/health",(_req,res)=>{
        res.json({ok:true})
    })

    app.use(resolveTenant); // before verifyOrigin: tenant resolution doesn't depend on CSRF
    app.use(verifyOrigin);


    // Manual Endpoints
    app.use("/auth",authRouter);
    app.use("/orgs",orgRouter);


    if (env.NODE_ENV !== "production") { // scaffolding, delete once resolveTenant is trusted
        app.get("/debug/tenant", (req, res) => res.json({ tenant: req.tenant }));
    }

    app.use(errorHandler); // must be last

    return app;
}
