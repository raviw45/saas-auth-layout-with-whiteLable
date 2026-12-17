import { request } from "node:http";
import { createHmac } from "node:crypto";
import { GATEWAY } from "./stack";

// A browser stand-in: sends Host/Origin like a real tenant page, keeps cookies.
export interface Res {
  status: number;
  body: any;
  headers: Record<string, string | string[] | undefined>;
}

export class Browser {
  private cookies = new Map<string, string>();
  host = "";

  async send(method: string, path: string, opts: { host?: string; body?: unknown; origin?: string | null; headers?: Record<string, string> } = {}): Promise<Res> {
    const host = opts.host ?? this.host;
    const payload = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const origin = opts.origin === undefined ? `http://${host}` : opts.origin;
    const headers: Record<string, string> = { host, ...(origin ? { origin } : {}), ...(payload ? { "content-type": "application/json", "content-length": String(Buffer.byteLength(payload)) } : {}), ...opts.headers };
    const cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    if (cookie) headers.cookie = cookie;

    const [hostname, port] = GATEWAY.split(":");
    return new Promise((resolve, reject) => {
      const req = request({ hostname, port: Number(port), path, method, headers }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          for (const c of res.headers["set-cookie"] ?? []) {
            const [pair] = c.split(";");
            const [k, ...v] = pair!.split("=");
            const value = v.join("=");
            if (/;\s*expires=Thu, 01 Jan 1970/i.test(c) || value === "") this.cookies.delete(k!);
            else this.cookies.set(k!, value);
          }
          const text = Buffer.concat(chunks).toString();
          let body: unknown = text;
          try { body = JSON.parse(text); } catch { /* not JSON */ }
          resolve({ status: res.statusCode ?? 0, body, headers: res.headers });
        });
      });
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  get = (path: string, o?: Parameters<Browser["send"]>[2]) => this.send("GET", path, o);
  post = (path: string, body?: unknown, o?: Parameters<Browser["send"]>[2]) => this.send("POST", path, { ...o, body: body ?? {} });
  put = (path: string, body?: unknown, o?: Parameters<Browser["send"]>[2]) => this.send("PUT", path, { ...o, body: body ?? {} });
  patch = (path: string, body?: unknown, o?: Parameters<Browser["send"]>[2]) => this.send("PATCH", path, { ...o, body: body ?? {} });
  del = (path: string, o?: Parameters<Browser["send"]>[2]) => this.send("DELETE", path, o);

  /** Full sign-in as the browser does it: login on the auth host, follow the handoff to the tenant host. */
  async signIn(email: string, password = "correcthorse", orgId?: string) {
    const login = await this.send("POST", "/auth/login", { host: "auth.localhost", body: { email, password, ...(orgId ? { orgId } : {}) } });
    if (login.status !== 200) throw new Error(`login failed: ${login.status} ${JSON.stringify(login.body)}`);
    const url = new URL(login.body.response.redirectTo);
    this.host = url.hostname;
    const cb = await this.send("GET", url.pathname + url.search, { host: url.hostname });
    if (cb.status !== 200) throw new Error(`callback failed: ${cb.status}`);
    return this;
  }
}

export const signWebhook = (secret: string, body: string) => createHmac("sha256", secret).update(body).digest("hex");
export const webhook = (b: Browser, secret: string, payload: object, signature?: string) => {
  const raw = JSON.stringify(payload);
  return b.send("POST", "/webhooks/billing/mock", { host: "api.localhost", origin: null, body: payload, headers: { "x-mock-signature": signature ?? signWebhook(secret, raw) } });
};
