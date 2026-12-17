import express from "express";
import helmet from "helmet";
import { env } from "./config/env";
import cors from "cors";
import cookieParser from "cookie-parser";
import { errorHandler } from "./middleware/error.middleware";
import { verifyOrigin } from "./middleware/verify-origin.middleware";
import { resolveTenant } from "./middleware/resolve-tenant.middleware";
import { transactionIdMiddleware } from "./middleware/transaction-id.middleware";
import { httpLogger } from "./middleware/http-logger.middleware";
import { notFoundHandler } from "./middleware/not-found.middleware";
import { sendResponse } from "./utils/api-response";
import { apiRouter } from "./routes";
import { internalServiceRouter } from "./routes/internal.routes";

export function buildApp(){
    const app=express();
    app.set("trust proxy",1);


    // Must be first: everything after it (logger, routes, error handler)
    // relies on req.transactionId being set already.
    app.use(transactionIdMiddleware);
    app.use(httpLogger);

    app.use(helmet());
    app.use(cors({origin:env.CLIENT_ORIGIN,credentials:true}));
    app.use(express.json({limit:"10kb"}));

    app.use(cookieParser());

    // Health checks never depend on tenant resolution — a load balancer or
    // orchestrator hits this on the bare host with no subdomain at all.
    app.get("/health",(req,res)=>{
        sendResponse(req,res,200,"OK",{ok:true});
    })

    // Service-to-service calls (billing -> auth) carry no tenant host and are guarded by the internal key
    app.use("/internal", internalServiceRouter);

    app.use(resolveTenant); // before verifyOrigin: tenant resolution doesn't depend on CSRF
    app.use(verifyOrigin);


    app.use(apiRouter); // /auth/* and /orgs/*


    // These two must stay at the end, after all routes.
    app.use(notFoundHandler);
    app.use(errorHandler);

    return app;
}
