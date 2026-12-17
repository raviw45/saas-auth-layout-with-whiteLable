import { ApiError, type Claims } from "@platform/shared";
import { activateSubscription, getOrg, getPlan } from "./auth-client";
import { createPayment, findByProviderRef, setProviderRef, settle } from "./payment.model";
import { provider } from "./providers";
import { logger } from "./logger";
import { addInterval } from "./period";

// "/acme" covers "/acme" and "/acme/west", not "/acme-corp"
const isWithin = (path: string, ancestor: string) => path === ancestor || path.startsWith(ancestor + "/");

// Gives the org the plan it paid for. Safe to run twice: the period is computed from paidAt, not "now".
async function activate(p: { orgId: string; payerOrgId: string; planId: string; interval: string; provider: string; paidAt: Date | null }) {
  const paidAt = p.paidAt ?? new Date();
  await activateSubscription(p.orgId, {
    planId: p.planId,
    status: "ACTIVE",
    currentPeriodEnd: addInterval(paidAt, p.interval).toISOString(),
    billedToOrgId: p.payerOrgId,
    provider: p.provider,
  });
}

// The payer is always the org the user is signed in to (claims.org). They may buy for themselves or
// for any org beneath them, which is how an agency pays for its branches and white-label sub-agencies.
export async function startCheckout(claims: Claims, input: { planId: string; orgId?: string }) {
  const targetId = input.orgId ?? claims.org;
  if (targetId !== claims.org) {
    const target = await getOrg(targetId).catch((e: ApiError) => {
      throw e.statusCode === 404 ? new ApiError(404, "Organization not found") : e;
    });
    if (!isWithin(target.path, claims.orgPath)) throw new ApiError(404, "Organization not found"); // outside your tree: indistinguishable from missing
  }

  const plan = await getPlan(input.planId).catch((e: ApiError) => {
    throw e.statusCode === 404 ? new ApiError(404, "Plan not found") : e;
  });
  if (!plan.isActive || !plan.isPublic) throw new ApiError(400, "That plan is not available for purchase");

  const base = { orgId: targetId, payerOrgId: claims.org, planId: plan.id, planKey: plan.key, interval: plan.interval, amountMinor: plan.priceMinor, currency: plan.currency, createdBy: claims.sub };

  // Free plan: nothing to collect, activate right away
  if (plan.priceMinor === 0) {
    const paidAt = new Date();
    const payment = await createPayment({ ...base, provider: "none", status: "SUCCEEDED", paidAt });
    await activate({ ...base, provider: "none", paidAt });
    return { paymentId: payment.id, status: payment.status, checkoutUrl: null };
  }

  const payment = await createPayment({ ...base, provider: provider.key });
  const checkout = await provider
    .createCheckout({ paymentId: payment.id, amountMinor: plan.priceMinor, currency: plan.currency, description: `${plan.name} (${plan.interval.toLowerCase()})` })
    .catch(async (err: unknown) => {
      await settle(payment.id, "FAILED"); // do not leave an unpayable PENDING row behind
      logger.error({ err, paymentId: payment.id }, "provider checkout failed");
      throw new ApiError(502, "Payment provider unavailable");
    });
  await setProviderRef(payment.id, checkout.providerRef);
  return { paymentId: payment.id, status: payment.status, checkoutUrl: checkout.checkoutUrl };
}

// Provider webhook. Throws 401 on a bad signature (nothing is touched); a 5xx makes the provider retry.
export async function handleWebhook(providerKey: string, rawBody: Buffer, headers: Record<string, string | string[] | undefined>) {
  if (providerKey !== provider.key) throw new ApiError(404, "Unknown provider");
  const event = provider.parseWebhook(rawBody, headers);
  if (!event) return { handled: false };

  const payment = await findByProviderRef(provider.key, event.providerRef);
  if (!payment) {
    logger.warn({ providerRef: event.providerRef }, "webhook for an unknown payment");
    return { handled: false };
  }

  if (event.type === "payment.failed") {
    await settle(payment.id, "FAILED");
    return { handled: true };
  }

  // A success must be for the amount we asked for, otherwise do not give the plan away
  if ((event.amountMinor !== undefined && event.amountMinor !== payment.amountMinor) || (event.currency !== undefined && event.currency !== payment.currency)) {
    logger.error({ paymentId: payment.id, event }, "webhook amount does not match the payment");
    await settle(payment.id, "FAILED");
    return { handled: true };
  }

  const paidAt = new Date();
  await settle(payment.id, "SUCCEEDED", paidAt);
  const fresh = (await findByProviderRef(provider.key, event.providerRef))!;
  if (fresh.status === "SUCCEEDED") await activate({ ...fresh, paidAt: fresh.paidAt }); // also on replay: repairs a failed activation
  return { handled: true };
}
