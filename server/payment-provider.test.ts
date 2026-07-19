import assert from "node:assert/strict";
import test from "node:test";
import { paymentProviderStatus } from "./payment-provider.js";

const paymentEnvironment = ["STRIPE_SECRET_KEY", "STRIPE_TEST_PAYMENT_METHOD"] as const;

function restoreEnvironment(initial: Record<(typeof paymentEnvironment)[number], string | undefined>): void {
  for (const name of paymentEnvironment) {
    const value = initial[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

test("payment provider accepts only Stripe test credentials", () => {
  const initial = Object.fromEntries(paymentEnvironment.map((name) => [name, process.env[name]])) as Record<(typeof paymentEnvironment)[number], string | undefined>;
  try {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_TEST_PAYMENT_METHOD;
    assert.deepEqual(paymentProviderStatus(), {
      provider: "simulator",
      mode: "simulator",
      ready: true,
      message: "Using the built-in simulator. Set STRIPE_SECRET_KEY=sk_test_... to execute Stripe test PaymentIntents.",
      payment_method: null
    });

    process.env.STRIPE_SECRET_KEY = "sk_live_must_not_be_accepted";
    const liveKey = paymentProviderStatus();
    assert.equal(liveKey.ready, false);
    assert.equal(liveKey.mode, "simulator");

    process.env.STRIPE_SECRET_KEY = "sk_test_tessyr_environment_check";
    process.env.STRIPE_TEST_PAYMENT_METHOD = "pm_card_mastercard";
    assert.deepEqual(paymentProviderStatus(), {
      provider: "stripe",
      mode: "stripe_test",
      ready: true,
      message: "Stripe test mode is configured. Approved payments create and confirm test PaymentIntents.",
      payment_method: "pm_card_mastercard"
    });
  } finally {
    restoreEnvironment(initial);
  }
});
