import { ApiError, type ApiResponse } from "@platform/shared";
import { env } from "./env";

// Calls to auth-service's /internal/* API. Everything this service needs from the auth database
// goes through here, so the two services never share tables.
async function call<T>(method: "GET" | "PUT", path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(new URL(`/internal${path}`, env.AUTH_SERVICE_URL), {
      method,
      headers: { "x-internal-key": env.INTERNAL_SERVICE_KEY, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new ApiError(502, "Auth service unavailable");
  }
  if (res.status === 404) throw new ApiError(404, "Not found");
  if (!res.ok) throw new ApiError(502, "Auth service rejected the request");
  return ((await res.json()) as ApiResponse<T>).response as T;
}

export interface OrgInfo { id: string; name: string; type: string; path: string; rootOrgId: string; isWhiteLabel: boolean }
export interface PlanInfo { id: string; key: string; name: string; priceMinor: number; currency: string; interval: "MONTH" | "YEAR"; isActive: boolean; isPublic: boolean }

export const getOrg = (orgId: string) => call<OrgInfo>("GET", `/orgs/${orgId}`);
export const getPlan = (planId: string) => call<PlanInfo>("GET", `/plans/${planId}`);
export const activateSubscription = (orgId: string, body: { planId: string; status: "ACTIVE"; currentPeriodEnd: string; billedToOrgId: string; provider: string }) =>
  call("PUT", `/subscriptions/${orgId}`, body);
