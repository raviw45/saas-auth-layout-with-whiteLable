import "dotenv/config";
import {z} from "zod";

const schema=z.object({
    NODE_ENV:z.enum(["development","test","qa","production"]).default("development"),
    PORT:z.coerce.number().int().positive().default(8080),
    REDIS_URL:z.string().url(),
    DATABASE_URL:z.string().url(),
    INTERNAL_SERVICE_KEY:z.string().min(32), // shared with the gateway; guards /internal/*
    JWT_ACCESS_SECRET:z.string().min(32),
    COOKIE_SECURE:z.enum(["true","false"]).transform((val)=>val==="true").default(false),
    CLIENT_ORIGIN:z.string().url(),
    APP_APEX: z.string().min(1),   // e.g. "localhost" — no port; req.hostname strips it already
    AUTH_HOST: z.string().min(1),  // e.g. "auth.localhost"
    PUBLIC_SCHEME: z.enum(["http", "https"]).default("http"),
    PUBLIC_PORT: z.string().default(""),
})

const parsed=schema.safeParse(process.env);
if(!parsed.success){
    console.error("❌ Invalid environment variables",parsed.error.flatten().fieldErrors);
    process.exit(1);
}


// Production must never run with insecure cookies
if(parsed.data.NODE_ENV ==="production" && !parsed.data.COOKIE_SECURE){
    console.error("❌ In production, COOKIE_SECURE must be set to true");
    process.exit(1);
}

export const env=parsed.data;
