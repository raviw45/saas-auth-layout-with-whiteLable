import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { request } from "node:http";
import { resolve } from "node:path";

// Starts the real services (separate processes, separate ports) against the local dev databases.
const ROOT = resolve(__dirname, "../../..");
// Container names come from docker-compose.yml; override when running the stack elsewhere
export const PG = process.env.PG_CONTAINER ?? "saas-wl-postgres";
export const REDIS = process.env.REDIS_CONTAINER ?? "saas-wl-redis";
export const PORTS = { gateway: 18080, auth: 18000, demo: 18010, billing: 18020 };
export const GATEWAY = `127.0.0.1:${PORTS.gateway}`;

function dotenv(app: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of readFileSync(resolve(ROOT, "apps", app, ".env"), "utf8").split("\n")) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) out[m[1]!] = m[2]!;
  }
  return out;
}

export const secrets = () => ({ webhook: dotenv("billing-service").MOCK_WEBHOOK_SECRET! });

const children: ChildProcess[] = [];

function start(app: string, env: Record<string, string>) {
  const child = spawn("pnpm", ["exec", "tsx", "src/server.ts"], { cwd: resolve(ROOT, "apps", app), env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let log = "";
  child.stdout?.on("data", (d) => (log += d));
  child.stderr?.on("data", (d) => (log += d));
  child.on("exit", (code) => {
    if (code && code !== 0 && code !== 143) console.error(`[${app}] exited ${code}\n${log.slice(-1500)}`);
  });
  children.push(child);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitForHealth(port: number) {
  for (let i = 0; i < 80; i++) {
    const ok = await new Promise<boolean>((res) => {
      const r = request({ host: "127.0.0.1", port, path: "/health", headers: { host: "health.localhost" }, timeout: 1000 }, (x) => { x.resume(); res(x.statusCode === 200); });
      r.on("error", () => res(false));
      r.on("timeout", () => { r.destroy(); res(false); });
      r.end();
    });
    if (ok) return;
    await sleep(500);
  }
  throw new Error(`service on :${port} did not become healthy`);
}

export async function startStack() {
  // Fresh data: the same seed a developer runs (wipes the local tables)
  execFileSync("pnpm", ["--filter", "@platform/auth-service", "db:seed"], { cwd: ROOT, stdio: "ignore" });
  execFileSync("docker", ["exec", REDIS, "redis-cli", "flushall"], { stdio: "ignore" });
  execFileSync("docker", ["exec", PG, "psql", "-U", "authapp", "-d", "billing_service", "-qc", "delete from payments"], { stdio: "ignore" });
  execFileSync("docker", ["exec", PG, "psql", "-U", "authapp", "-d", "demo_service", "-qc", "delete from items"], { stdio: "ignore" });

  const url = (p: number) => `http://127.0.0.1:${p}`;
  start("auth-service", { PORT: String(PORTS.auth), PUBLIC_PORT: String(PORTS.gateway) });
  start("demo-service", { PORT: String(PORTS.demo) });
  start("billing-service", { PORT: String(PORTS.billing), AUTH_SERVICE_URL: url(PORTS.auth) });
  start("api-gateway", { PORT: String(PORTS.gateway), AUTH_SERVICE_URL: url(PORTS.auth), SERVICE_ROUTES: `demo=${url(PORTS.demo)}`, BILLING_URL: url(PORTS.billing) });
  await Promise.all(Object.values(PORTS).map(waitForHealth));
}

export function stopStack() {
  for (const c of children) {
    try {
      if (c.pid) process.kill(-c.pid, "SIGTERM"); // the whole process group: pnpm + tsx + node
    } catch {
      /* already gone */
    }
  }
  children.length = 0;
}
