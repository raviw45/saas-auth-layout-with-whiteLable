import request from "supertest";
import { buildApp } from "../../src/app";
import { env } from "../../src/config/env";

// One app instance shared by every API test.
export const app = buildApp();

// ---- hosts
export const AUTH = env.AUTH_HOST;
export const hostOf = (slug: string) => `${slug}.${env.APP_APEX}`;

// ---- requests
// verifyOrigin: the page making a state-changing request must be served from the
// host being called, so every helper sends Host and Origin for the same host.
const originOf = (host: string) => `http://${host}`;

export const post = (path: string, host = AUTH) => request(app).post(path).set("Host", host).set("Origin", originOf(host));
export const patch = (path: string, host: string) => request(app).patch(path).set("Host", host).set("Origin", originOf(host));
export const del = (path: string, host: string) => request(app).delete(path).set("Host", host).set("Origin", originOf(host));
export const get = (path: string, host: string) => request(app).get(path).set("Host", host);

// ---- cookies
// "name=value" pair of every cookie a response set
export function setCookies(res: request.Response): string[] {
  return ((res.headers["set-cookie"] ?? []) as unknown as string[]).map((c) => c.split(";")[0] as string);
}

// All cookies from a response, ready to send back in a Cookie header
export const cookieHeader = (res: request.Response) => setCookies(res).join("; ");

/** Returns the "refresh_token=..." pair from a response's Set-Cookie headers */
export function refreshCookie(res: request.Response): string {
  const cookie = setCookies(res).find((c) => c.startsWith("refresh_token="));
  if (!cookie) throw new Error("Response did not set a refresh token cookie");
  return cookie;
}
export const put = (path: string, host: string) => request(app).put(path).set("Host", host).set("Origin", originOf(host));
