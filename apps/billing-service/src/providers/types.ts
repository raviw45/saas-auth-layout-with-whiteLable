// The only thing the rest of the service knows about a payment provider.
// Razorpay, Stripe, PayPal... each become one file implementing this; nothing else changes.

export interface CheckoutInput {
  paymentId: string; // our id: send it to the provider as a reference/metadata
  amountMinor: number;
  currency: string;
  description: string;
}

export interface CheckoutResult {
  providerRef: string; // the provider's id for this payment/order/session
  checkoutUrl: string; // where to send the buyer
}

// What a provider webhook means, in our terms. Only the reference and outcome are trusted for
// lookup; WHAT was bought always comes from our own Payment row.
export interface PaymentEvent {
  type: "payment.succeeded" | "payment.failed";
  providerRef: string;
  amountMinor?: number; // when the provider reports it, it must match what we asked for
  currency?: string;
}

export interface PaymentProvider {
  readonly key: string;
  createCheckout(input: CheckoutInput): Promise<CheckoutResult>;
  // Verify the signature over the RAW body and translate it. Throw ApiError(401) if it is not authentic.
  // Return null for events we do not care about (they are acknowledged and ignored).
  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): PaymentEvent | null;
}
