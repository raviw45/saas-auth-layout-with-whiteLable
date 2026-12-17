import { env } from "../env";
import { createMockProvider } from "./mock";
import type { PaymentProvider } from "./types";

// Register a provider here, then select it with PAYMENT_PROVIDER. One active provider per deployment.
function build(): PaymentProvider {
  switch (env.PAYMENT_PROVIDER) {
    case "mock":
      if (!env.MOCK_WEBHOOK_SECRET) throw new Error("MOCK_WEBHOOK_SECRET is required for the mock provider");
      return createMockProvider(env.MOCK_WEBHOOK_SECRET);
    default:
      throw new Error(`Unknown PAYMENT_PROVIDER "${env.PAYMENT_PROVIDER}". Add an adapter in src/providers/.`);
  }
}

export const provider = build();
