import { resolveTxt } from "node:dns/promises";
import { env } from "../config/env";

export const txtRecordName = (hostname: string) => `_authapp-verify.${hostname}`;
export const txtRecordValue = (token: string) => `authapp-verify=${token}`;

// Proves the org controls the domain: only its owner can publish this TXT record
// `resolve` is a parameter so tests can supply answers without touching the network
export async function hasVerificationRecord(hostname: string, token: string, resolve: (name: string) => Promise<string[][]> = resolveTxt): Promise<boolean> {
  // .test is reserved (RFC 6761) and can never resolve on the public internet,
  // so skipping DNS for it locally cannot hand anyone a real domain
  if (env.NODE_ENV !== "production" && hostname.endsWith(".test")) return true;

  try {
    const records = await resolve(txtRecordName(hostname));
    // A long TXT value can arrive split into chunks; join each record before comparing
    return records.some((chunks) => chunks.join("") === txtRecordValue(token));
  } catch {
    return false; // ENOTFOUND / ENODATA: not published yet
  }
}
