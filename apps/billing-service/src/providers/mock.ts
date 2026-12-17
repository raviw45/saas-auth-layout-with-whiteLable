import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { ApiError } from "@platform/shared";
import type { PaymentProvider } from "./types";

export const MOCK_SIGNATURE_HEADER = "x-mock-signature";
export const signMockBody = (secret: string, body: string | Buffer) => createHmac("sha256", secret).update(body).digest("hex");

// Development and test provider. "Pays" when someone POSTs a correctly signed webhook, exactly the
// shape a real provider's webhook has: raw body + HMAC signature header.
export const createMockProvider = (secret: string): PaymentProvider => ({
  key: "mock",

  async createCheckout({ paymentId }) {
    const providerRef = `mock_${randomUUID()}`;
    return { providerRef, checkoutUrl: `https://mock-pay.invalid/checkout/${providerRef}?payment=${paymentId}` };
  },

  parseWebhook(rawBody, headers) {
    const given = Buffer.from(String(headers[MOCK_SIGNATURE_HEADER] ?? ""));
    const expected = Buffer.from(signMockBody(secret, rawBody));
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new ApiError(401, "Invalid signature");

    let body: { type?: string; ref?: string; amountMinor?: number; currency?: string };
    try {
      body = JSON.parse(rawBody.toString());
    } catch {
      throw new ApiError(400, "Invalid payload"); // authentic but unreadable: not a retry-able server error
    }
    if ((body.type !== "payment.succeeded" && body.type !== "payment.failed") || !body.ref) return null;
    return { type: body.type, providerRef: body.ref, amountMinor: body.amountMinor, currency: body.currency };
  },
});
