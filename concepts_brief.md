# Lemon Squeezy International Payments

* **Author:** Tonmoy
* **Date:** 2026-11-10

## Overview

Add Lemon Squeezy as a second payment provider alongside NagorikPay so international buyers can purchase the same digital ebooks. The existing unified `orders` and `payment_attempts` tables stay the system of record. Lemon Squeezy gets its own adapter module and its own offer/price records that map each book and format to a Lemon Squeezy variant and price. Lemon Squeezy acts as merchant of record for VAT and sales tax. Provider-specific pricing applies: NagorikPay charges 50 BDT for the current book. Lemon Squeezy uses a separate international price currently intended to display approximately 110 BDT. Because Lemon Squeezy processes transactions in USD, the system stores provider-reported currency, exchange rate, tax, fees, USD totals, and payout data separately. A verified `order_created` webhook marks the order paid and issues download grants. Both signed-in and guest buyers are supported through separate checkout buttons. Refunds and chargebacks are handled manually at first.

## Analysis

The feature reuses almost all of the existing payment machinery: order creation, payment attempts, fulfillment, download grants, guest tokens, and guest delivery email. The new work is a provider adapter, provider-specific pricing, currency handling, and a second webhook route.

Cost and quota impact is small. The change adds one HTTPS webhook endpoint and one Lemon Squeezy API call per checkout and per webhook. No new database tables beyond offer/price records and no new infrastructure are needed. The main cost risk is duplicate settlement if the webhook and the success-page verify call race; both must be idempotent, as the NagorikPay path already is.

The main architectural bottleneck is that order creation and payment creation are hard-coded to NagorikPay. `create_ebook_order` and `create_guest_ebook_order` set `payment_method = 'nagorikpay'` and `currency = 'BDT'`. The payment create route calls `createNagorikPayPayment` directly. To support a second provider, the chosen provider must be passed into order creation so the order can carry the right payment method, and the payment create route must dispatch to the right adapter. Both providers use BDT, so the order currency stays `BDT`; amount comparison remains straightforward but must still be provider-aware and compare the provider-reported amount against the order total. The unique indexes on `payment_attempts` are already scoped by `(provider, provider_transaction_id)`, so Lemon Squeezy transactions will not collide with NagorikPay ones. The one-active-attempt-per-order index means a buyer cannot switch providers on the same order; that is acceptable if the provider is chosen before the order is created.

Observability needs care. Every Lemon Squeezy log line and payment event must carry `provider = 'lemonsqueezy'` and the Lemon Squeezy order or transaction id. The admin order pages should show the provider. The webhook must return 200 for permanent failures such as amount mismatch or unknown order, and 500 for transient failures, so Lemon Squeezy retries only when it should. Without this, on-call triage at 3 AM will be guesswork.

From a YAGNI perspective, the offer/price records are justified because international prices and Lemon Squeezy variant ids differ from the local catalog, but a generic pricing engine is not. A small table keyed by book, format, and provider is enough. A full payment provider plugin framework is also not justified by two providers; a single `lemonsqueezy.ts` adapter that mirrors `nagorikpay.ts` is enough. Reuse `fulfill_paid_order`, download grants, guest delivery email, and payment attempts rather than duplicating them.

UX needs clear separation. The two checkout buttons must be labeled by region and currency so a buyer knows which one applies. The international button should show the price in the Lemon Squeezy currency, likely USD. Lemon Squeezy collects the buyer email during checkout, but the order contact email still drives the download delivery email, so the two must agree or the delivery email may go to the wrong address. Error messages must not reveal whether an order exists.

Migration and backward compatibility are manageable if the provider parameter is optional. `create_ebook_order` and `create_guest_ebook_order` should accept `p_payment_provider` defaulting to `'nagorikpay'`, preserving all existing callers. Existing orders remain BDT and NagorikPay. Rollout can be gated on the presence of Lemon Squeezy environment variables and offer records, with the international button hidden when they are missing. Rollback is then just removing the button or the environment variables.

Long-term tech debt comes from duplicating settlement logic for a second provider. The shared steps, marking the order paid and fulfilling grants, should be extracted into a small helper used by both providers' settlement modules, while provider-specific verification stays separate. Two webhook routes are preferable to one dispatcher because the payload and signature schemes differ. The source of truth for the provider should be `payment_attempts.provider`; `orders.payment_method` should be set consistently at creation and not diverge.

The central contradiction is that one unified orders and payment_attempts schema must serve two providers with different currencies, prices, and trust models without branching everywhere. The resolution is an adapter boundary plus provider-specific offer records: the core state machine stays provider-agnostic, and each adapter implements checkout creation, webhook verification, and order lookup. A second contradiction is that the webhook must immediately mark the order paid while the existing safety rule requires server-side verification. For Lemon Squeezy, verify the webhook signature and then fetch the Lemon Squeezy order through its API to confirm status and amount before marking paid. The secondary trade-off is an extra API call per webhook. The ideal final result is a webhook handler that trusts only the signed payload plus an API confirmation, then delegates to the shared settlement path.

## Goals vs. Non-Goals

* **In-Scope Goals:** Lemon Squeezy adapter module; provider-specific offer and price records; international checkout button for signed-in and guest buyers; Lemon Squeezy checkout creation; verified `order_created` webhook settlement; download grant issuance; guest delivery email for guest orders; manual refund and chargeback handling by an admin; currency-aware amount comparison; environment-gated rollout.
* **Out-of-Scope Non-Goals:** Subscriptions or recurring billing; automated refunds or chargeback handling through the Lemon Squeezy API; multi-currency reporting or foreign exchange; migrating existing NagorikPay orders; a generic payment provider plugin framework; changes to the NagorikPay flow.

## Alternatives Weighed

* Reusing `book_formats.price` for international buyers: rejected because currency and Lemon Squeezy variant ids differ from the local catalog and would couple the catalog to a provider.
* A single webhook endpoint for both providers: rejected because the payloads and signature schemes differ; separate routes keep them decoupled.
* A full payment provider plugin framework: rejected as premature; two providers do not justify more than an adapter module.
* Trusting the webhook payload alone: rejected because it breaks the existing server-side verification rule.
* Automated refund handling through the Lemon Squeezy API: rejected for the first version to reduce scope and risk; manual handling is sufficient initially.

## Key Decisions & Staging for Next Steps

* Provider is chosen at checkout, and the order is created with that provider, currency, and payment method.
* NagorikPay orders use BDT at 50 BDT. Lemon Squeezy uses an international price currently intended to display approximately 110 BDT, but processes transactions in USD. The system stores provider-reported currency, exchange rate, tax, fees, USD totals, and payout data separately. Amounts are compared against provider-specific offer records.
* Amount comparison is currency-aware and compares the provider-reported amount against the order total.
* The webhook verifies its signature with `LEMON_SQUEEZY_WEBHOOK_SECRET` and then confirms the order through the Lemon Squeezy API before settling.
* `fulfill_paid_order` is reused for grant issuance, and `deliverGuestOrderEmail` is reused for guest orders.
* Refunds and chargebacks are manual: an admin updates payment status to `refunded` or `refund_required`; no Lemon Squeezy API calls are made.
* Staging order: add the offer/price table and migration; add the adapter module; parameterize order creation and the payment create route; add the Lemon Squeezy webhook route; add the international checkout button; test in Lemon Squeezy test mode; leave NagorikPay untouched.
