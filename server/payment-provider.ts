import Stripe from "stripe";
import { DomainError, type PaymentExecutionInput, type PaymentExecutionResult } from "./domain.js";

export interface PaymentProviderStatus {
  provider: "stripe" | "simulator";
  mode: "stripe_test" | "simulator";
  ready: boolean;
  message: string;
  payment_method: string | null;
}

function stripePaymentMethod(): string {
  return process.env.STRIPE_TEST_PAYMENT_METHOD?.trim() || "pm_card_visa";
}

function stripeSecretKey(): string | null {
  const value = process.env.STRIPE_SECRET_KEY?.trim();
  return value ? value : null;
}

function stripeClient(): Stripe {
  const secret = stripeSecretKey();
  if (!secret) throw new DomainError("STRIPE_NOT_CONFIGURED", 503, "Stripe test mode is not configured.");
  if (!secret.startsWith("sk_test_")) throw new DomainError("STRIPE_TEST_MODE_REQUIRED", 503, "Tessyr only accepts a Stripe test secret key for this local integration.");
  return new Stripe(secret, {
    appInfo: {
      name: "Tessyr",
      version: "0.1.0",
      url: "https://tessyr.local"
    }
  });
}

export function paymentProviderStatus(): PaymentProviderStatus {
  const secret = stripeSecretKey();
  if (!secret) {
    return {
      provider: "simulator",
      mode: "simulator",
      ready: true,
      message: "Using the built-in simulator. Set STRIPE_SECRET_KEY=sk_test_... to execute Stripe test PaymentIntents.",
      payment_method: null
    };
  }
  if (!secret.startsWith("sk_test_")) {
    return {
      provider: "stripe",
      mode: "simulator",
      ready: false,
      message: "A Stripe key is present, but Tessyr requires a sk_test_ key. Live keys are refused.",
      payment_method: null
    };
  }
  return {
    provider: "stripe",
    mode: "stripe_test",
    ready: true,
    message: "Stripe test mode is configured. Approved payments create and confirm test PaymentIntents.",
    payment_method: stripePaymentMethod()
  };
}

export async function executeProtectedPayment(input: PaymentExecutionInput): Promise<PaymentExecutionResult> {
  const status = paymentProviderStatus();
  if (status.provider === "simulator") {
    return {
      status: "completed",
      provider_reference: `pay_sbx_${input.actionId.slice(-4)}_${Date.now().toString(36)}`,
      provider: "Tessyr simulator",
      mode: "simulator",
      summary: `Simulated payment completed for ${(input.amountMinor / 100).toLocaleString("en-US", { style: "currency", currency: input.currency })}. No funds moved.`
    };
  }
  if (!status.ready) throw new DomainError("STRIPE_TEST_MODE_REQUIRED", 503, status.message);

  try {
    const stripe = stripeClient();
    const intent = await stripe.paymentIntents.create({
      amount: input.amountMinor,
      currency: input.currency.toLowerCase(),
      confirm: true,
      payment_method: stripePaymentMethod(),
      description: input.reason,
      metadata: {
        tessyr_action_id: input.actionId,
        tessyr_action_hash: input.actionHash,
        tessyr_merchant_id: input.merchantId,
        tessyr_merchant_name: input.merchantName,
        tessyr_idempotency_key: input.idempotencyKey
      }
    }, {
      idempotencyKey: input.idempotencyKey
    });

    if (intent.status !== "succeeded") {
      return {
        status: "failed",
        provider_reference: intent.id,
        provider: "Stripe",
        mode: "stripe_test",
        summary: `Stripe test PaymentIntent ${intent.id} ended with status ${intent.status}.`
      };
    }

    return {
      status: "completed",
      provider_reference: intent.id,
      provider: "Stripe",
      mode: "stripe_test",
      summary: `Stripe test PaymentIntent ${intent.id} succeeded for ${(input.amountMinor / 100).toLocaleString("en-US", { style: "currency", currency: input.currency })}.`
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Stripe could not complete the test payment.";
    throw new DomainError("PAYMENT_PROVIDER_FAILED", 502, `Stripe test mode failed: ${message}`);
  }
}
