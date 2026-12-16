import { get, post, cookieHeader } from "./http";

export type Credentials = { email: string; password: string };

/** Logs in on the auth host and returns the handoff URL the browser would be sent to */
export async function startLogin(credentials: Credentials) {
  const login = await post("/auth/login").send(credentials).expect(200);
  return new URL(login.body.response.redirectTo);
}

/** Opens a handoff URL, as the browser does. `host` overrides where it is opened. */
export function followHandoff(url: URL, host = url.hostname) {
  return get(url.pathname + url.search, host);
}

/** Full sign-in: login on the auth host, then redeem the code on the tenant host. */
export async function signIn(credentials: Credentials) {
  const url = await startLogin(credentials);
  const callback = await followHandoff(url).expect(200);
  return { callback, cookie: cookieHeader(callback), host: url.hostname };
}
