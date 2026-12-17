import pino from "pino";
import { env } from "../config/env";
import { getTransactionId } from "./request-context";
export const logger=pino({
   level: env.NODE_ENV==="production"?"info":"debug",

   // Adds the current request's transaction id to every log line automatically,
   // even logs written deep inside a controller, not only the HTTP access log.
   mixin(){
        const transactionId=getTransactionId();
        return transactionId ? {transactionId} : {};
   },
   redact:{
        paths:[
            "req.headers.cookie",
            "req.headers.authorization",
            "*.password",
            "*.token",
            "*.accessToken",
            "*.refreshToken",
        ],
        censor:"[redacted]"
   },
   transport:
     env.NODE_ENV==="production"?undefined:{
        target:"pino-pretty",
        options:{
            colorize:true,
            translateTime:"SYS:standard",
            ignore:"pid,hostname"
        }
     }
})
