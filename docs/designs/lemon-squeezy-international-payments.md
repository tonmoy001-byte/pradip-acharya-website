# Lemon Squeezy International Payments

*   **Author:** Tonmoy
*   **Status:** Draft
*   **Date:** 2026-11-10

--------------------------------------------------------------------------------

## Overview

Add Lemon Squeezy as a second payment provider for international buyers of the Bengali ebook store. The existing NagorikPay flow remains unchanged for local buyers. Both providers use the same `orders` and `payment_attempts` records, but Lemon Squeezy has its own adapter, checkout creation, webhook verification, and provider-specific offer prices. Lemon Squeezy acts as merchant of record for VAT and sales tax. NagorikPay remains priced at 50 BDT. Lemon Squeezy uses a separate international price currently intended to display approximately 110 BDT. Because Lemon Squeezy processes transactions in USD, the system stores provider-reported currency, exchange rate, tax, fees, and USD totals separately. Payout reconciliation remains outside the application for v1.

## The Problem

International buyers cannot pay with NagorikPay, which is aimed at local Bangladeshi payments. The store needs a second checkout path that international buyers can use with payment methods presented by Lemon Squeezy, including cards and PayPal where available, while keeping one order and entitlement system. The design must avoid duplicating order creation, fulfillment, download grants, or guest delivery email logic. It must also handle providers with different price representations: NagorikPay uses a local BDT amount, while Lemon Squeezy may display a local-currency equivalent but settles through USD.

## Goals

*   Add a Lemon Squeezy adapter that mirrors the NagorikPay adapter's role.
*   Keep one unified order and payment attempt system for both providers.
*   Store provider-specific offer and price records, including a 50 BDT NagorikPay offer and an approximately 110 BDT Lemon Squeezy international offer for the current book.
*   Store Lemon Squeezy provider-reported currency, exchange rate, tax, fees, and USD totals separately because Lemon Squeezy processes transactions in USD. Payout data is not stored on payment attempts.
*   Support signed-in and guest buyers through separate checkout buttons.
*   Verify Lemon Squeezy webhooks by signature and confirm order status and amount through the Lemon Squeezy API before marking an order paid.
*   Reuse existing fulfillment, download grant issuance, and guest delivery email behavior.
*   Roll out safely by gating the international button on provider configuration and offer records.

## Non-Goals

*   Subscriptions or recurring billing.
*   Automated refunds or chargeback handling through the Lemon Squeezy API. Automated refund and chargeback synchronization is out of scope for v1. An admin may manually update the internal order and payment status and disable future downloads when necessary. No automated Lemon Squeezy refund API call is performed.
*   Multi-currency reporting or foreign exchange.
*   Migrating existing NagorikPay orders.
*   A generic payment provider plugin framework.
*   Changes to the existing NagorikPay flow.

## Open Questions

*   None remaining for v1 scope.

## Decisions

*   **Tax pricing decision**: Use Lemon Squeezy tax-inclusive pricing for the consumer ebook. Configure the Lemon Squeezy product tax category as `eBooks`. The application records the final tax and net amounts reported by Lemon Squeezy.
*   **Checkout display price**: The international checkout button displays the configured Lemon Squeezy retail price and clearly indicates that applicable taxes are included where Lemon Squeezy tax-inclusive pricing applies. If Lemon Squeezy dynamically displays a local-currency equivalent, label it as an approximate displayed price rather than guaranteeing exactly 110 BDT.
*   **Guest delivery email rule**: For guest orders, the internal guest order email is the delivery address. The Lemon Squeezy checkout email must match it, or the system must use a validated provider email only after correlating the provider order to the internal order.
*   **Webhook raw body verification**: The webhook route reads and preserves the raw request body, computes the HMAC-SHA256 signature using `LEMONSQUEEZY_WEBHOOK_SECRET`, and compares it to `X-Signature` using a timing-safe comparison. It does not parse and re-serialize JSON before verifying the signature.

--------------------------------------------------------------------------------

## Critical User Journeys (CUJs)

### CUJ 1: Signed-in international buyer purchases an ebook

*   **Given**: A signed-in buyer is on a book page and chooses the international checkout button.
*   **When**: The storefront creates an order with provider `lemonsqueezy`, creates a Lemon Squeezy checkout, and redirects the buyer.
*   **Then**: Lemon Squeezy processes payment, sends a verified `order_created` webhook, and the store marks the order paid and issues download grants.

### CUJ 2: Guest international buyer purchases an ebook

*   **Given**: A guest buyer is on checkout and chooses the international checkout button.
*   **When**: The storefront creates a guest order with provider `lemonsqueezy`, creates a Lemon Squeezy checkout, and sets the guest order cookie.
*   **Then**: After Lemon Squeezy payment and verified webhook, the order is marked paid, grants are issued, and the delivery email is sent.

--------------------------------------------------------------------------------

## Technical Plan (Architecture)

The design keeps the existing payment state machine and adds a provider adapter boundary. The core tables remain the source of truth. Provider-specific checkout creation, webhook verification, and order lookup live in `lib/lemonsqueezy.ts`, mirroring `lib/nagorikpay.ts`.

```text
Checkout page
  -> /api/orders (provider=lemonsqueezy)
  -> /api/payment/create (dispatch by provider)
       -> lib/lemonsqueezy.ts create checkout
  -> Lemon Squeezy hosted checkout
  -> /payment/success (poll internal order status only)
  -> /api/payment/webhook/lemonsqueezy
       -> verify X-Signature
       -> fetch Lemon Squeezy order by id
       -> compare amount and currency
       -> shared settlement helper
            -> mark payment attempt paid
            -> mark order paid
            -> fulfill_paid_order (download grants)
            -> deliverGuestOrderEmail for guest orders
```

Key architectural decisions:

*   **Provider selection before order creation**: The checkout button determines the provider. `create_ebook_order` and `create_guest_ebook_order` accept a provider parameter, defaulting to `nagorikpay` for backward compatibility. The order stores `payment_method`. NagorikPay orders use BDT. Lemon Squeezy orders store the provider's display currency and display amount separately; settlement totals are stored in USD. Amount verification compares the Lemon Squeezy-reported display amount and currency against the Lemon Squeezy offer snapshot, rather than directly comparing a USD provider amount with a BDT order total.
*   **Offer and price records**: A small table keyed by book, format, and provider stores `lemonsqueezy_variant_id`, `display_currency`, and `display_amount`. For example, `display_currency = BDT` and `display_amount = 11000`. The current book has a 50 BDT NagorikPay offer and an approximately 110 BDT Lemon Squeezy international offer.
*   **Persisted provider identifiers**: Checkout creation stores `payment_attempt.provider_checkout_id`, `payment_attempt.provider_variant_id`, `payment_attempt.expected_display_amount`, and `payment_attempt.expected_display_currency`. `payment_attempt.provider_order_id` is initially nullable and is populated only after the verified `order_created` webhook. Checkout creation also passes the internal order ID through Lemon Squeezy custom checkout data. Display values use `display_currency` and `display_amount`; settlement values use `settlement_currency` (USD) and `settlement_amount_usd`; `currency_rate` records the conversion. `settlement_currency` may be kept as a constant for reporting, but it is not needed as an expected payment field.
*   **Provider-order correlation rule**: The webhook must contain a valid internal order identifier in Lemon Squeezy custom checkout data. The handler must also verify that the provider variant and checkout/payment-attempt data match the internal order. Email, amount, or product alone must never be used for correlation.
*   **Provider settlement data**: Lemon Squeezy payment attempts store `provider_display_currency`, `provider_display_amount`, `provider_currency_rate`, `provider_tax_amount`, `provider_total_usd`, and `provider_fee_amount` for accounting. Payout data is not stored on individual payment attempts; payout reconciliation remains outside the application for v1.
*   **Payment create route dispatch**: `/api/payment/create` reads the order's provider and calls the correct adapter. It does not branch on provider inside the settlement logic.
*   **Separate webhook route**: `/api/payment/webhook/lemonsqueezy` handles Lemon Squeezy's JSON payload and `X-Signature` verification. Permanent failures return HTTP 200 only after the event and failure reason are durably recorded for admin review. Transient failures return HTTP 500 so Lemon Squeezy can retry.
*   **Settlement verification**: The webhook verifies its signature, then fetches the Lemon Squeezy order through the API. It confirms the paid status, product/variant, provider order identity, display currency, and expected price. Tax, fees, exchange rate, and USD totals are recorded for accounting but are not used as settlement rejection criteria. This keeps the existing server-side verification rule.
*   **Amount verification is provider-specific**: NagorikPay compares BDT amounts directly. Lemon Squeezy compares the provider-reported display currency and amount against the stored Lemon Squeezy offer or price snapshot.
*   **Shared settlement helper**: A small helper marks the payment attempt and order paid and calls `fulfill_paid_order`. Provider-specific verification stays separate. Guest delivery email is reused for guest orders.
*   **Success page behavior**: The success page may poll the internal order status for display, but it does not independently grant access. Fulfillment occurs only through the verified, idempotent server-side settlement path.
*   **Idempotency**: Replayed webhooks and success-page status polling must not settle twice. Settlement and fulfillment run inside an idempotent transaction or protected state transition. Replayed webhooks and concurrent verification cannot create duplicate grants or duplicate emails. A `provider_webhook_events` table stores `provider`, `event_key`, `event_name`, `received_at`, `processed_at`, and `processing_status`. Use a stable Lemon Squeezy event ID as `event_key` if the webhook payload provides one. Otherwise use the SHA-256 hash of the exact raw request body. Enforce uniqueness on `(provider, event_key)`. `fulfill_paid_order` and guest delivery email must be idempotent; use a unique constraint or existing fulfillment marker so a retry cannot create duplicate download grants or send duplicate delivery emails. Existing payment attempt statuses and the unique provider transaction index also provide guards.
*   **Currency-aware comparison**: NagorikPay orders use BDT. Lemon Squeezy may display a local-currency equivalent but settles through USD. Amount verification uses `display_currency` and `display_amount` against the Lemon Squeezy offer snapshot; `settlement_currency` and `settlement_amount_usd` are stored for accounting.

--------------------------------------------------------------------------------

## Alternatives Considered

### Alternative A: Reuse `book_formats.price` for international buyers

*   **Pros**: Fewer tables and less migration work.
*   **Cons**: Currency and Lemon Squeezy variant ids would be coupled to the local catalog, and international prices would not be independently manageable.
*   **Reason for Rejection**: Rejected by author: provider-specific prices and variant ids differ from the local catalog.

### Alternative B: A single webhook endpoint for both providers

*   **Pros**: One route and one verification entry point.
*   **Cons**: NagorikPay and Lemon Squeezy use different payload and signature schemes, so the route would need provider-specific branching.
*   **Reason for Rejection**: Rejected by author: separate routes keep providers decoupled.

### Alternative C: A full payment provider plugin framework

*   **Pros**: Could make future providers easier to add.
*   **Cons**: Two providers do not justify the added abstraction and maintenance cost.
*   **Reason for Rejection**: Rejected by author: an adapter module is sufficient for two providers.

### Alternative D: Trust the Lemon Squeezy webhook payload alone

*   **Pros**: Faster webhook handling and no extra API call.
*   **Cons**: It breaks the existing server-side verification rule and allows forged settlement.
*   **Reason for Rejection**: Rejected by author: webhook signature plus API confirmation is required.

### Alternative E: Automated refunds and chargebacks through the Lemon Squeezy API

*   **Pros**: Less manual admin work.
*   **Cons**: Larger scope and more failure modes in the first version.
*   **Reason for Rejection**: Rejected by author: manual handling is sufficient initially.

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Security & Privacy**: Webhook signature verification, server-side amount and status confirmation, no order existence leakage in error responses, and guest token authorization.
*   **Performance & Latency**: The integration adds Lemon Squeezy API calls for checkout creation and server-side order confirmation. The exact number depends on whether checkout previews or reconciliation are enabled. No new infrastructure is required.
*   **Rollout & Rollback**: Provider parameter defaults to `nagorikpay`; international button is hidden when Lemon Squeezy configuration or offer records are missing; rollback is removing the button or environment variables.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Target Files to Create/Modify

#### 1. `db/migrations/XXX_lemonsqueezy_offers.sql` (Create)

*   **Type / Scope**: Database migration
*   **Proposed Changes**: Add a table for provider-specific offers keyed by book, format, and provider. Store Lemon Squeezy variant id, display price, and provider currency. Seed a 50 BDT NagorikPay offer and an approximately 110 BDT Lemon Squeezy offer for the current book. Extend payment attempt storage for `provider_checkout_id`, `provider_order_id`, `provider_variant_id`, `expected_display_amount`, `expected_display_currency`, `provider_display_currency`, `provider_display_amount`, `provider_currency_rate`, `provider_tax_amount`, `provider_total_usd`, and `provider_fee_amount`. Add a `provider_webhook_events` table with `provider`, `event_key`, `event_name`, `received_at`, `processed_at`, and `processing_status`. Use a stable Lemon Squeezy event ID as `event_key` if available; otherwise use the SHA-256 hash of the exact raw request body. Add a unique constraint on `(provider, event_key)`. Add `p_payment_provider` parameters to `create_ebook_order` and `create_guest_ebook_order`, defaulting to `nagorikpay`.

#### 2. `lib/lemonsqueezy.ts` (Create)

*   **Type / Scope**: TypeScript adapter module
*   **Proposed Changes**: Add checkout creation, order fetch, and amount normalization functions mirroring `lib/nagorikpay.ts`. Read `LEMONSQUEEZY_API_KEY`, `LEMONSQUEEZY_STORE_ID`, and `LEMONSQUEEZY_WEBHOOK_SECRET` from environment.

#### 3. `lib/payment-settlement.ts` or new shared settlement helper (Modify/Create)

*   **Type / Scope**: TypeScript service module
*   **Proposed Changes**: Extract the shared steps for marking a payment attempt paid, marking an order paid, calling `fulfill_paid_order`, and sending guest delivery email. Keep provider-specific verification outside this helper.

#### 4. `app/api/payment/create/route.ts` (Modify)

*   **Type / Scope**: Next.js route handler
*   **Proposed Changes**: Read the order's provider and dispatch to NagorikPay or Lemon Squeezy. Keep authorization, idempotency, and attempt claiming unchanged. Add provider-specific metadata and currency handling.

#### 5. `app/api/payment/webhook/lemonsqueezy/route.ts` (Create)

*   **Type / Scope**: Next.js route handler
*   **Proposed Changes**: Accept raw JSON, verify `X-Signature` with `LEMONSQUEEZY_WEBHOOK_SECRET`, fetch the Lemon Squeezy order, confirm paid status, product/variant, provider order identity, display currency, and expected price, and call the shared settlement helper. Store webhook events for idempotency. Record tax, fees, exchange rate, and USD totals for accounting. Permanent failures return HTTP 200 only after the event and failure reason are durably recorded for admin review. Transient failures return HTTP 500 so Lemon Squeezy can retry.

#### 6. `app/api/orders/route.ts` (Modify)

*   **Type / Scope**: Next.js route handler
*   **Proposed Changes**: Accept and pass through the selected provider when creating signed-in and guest orders. Preserve the default provider as `nagorikpay`.

#### 7. Checkout UI components (Modify)

*   **Type / Scope**: React components
*   **Proposed Changes**: Add separate checkout buttons for local and international buyers. Gate the international button on Lemon Squeezy configuration and offer records. Label each button with region and price.

#### 8. `lib/payment-urls.ts` (Modify)

*   **Type / Scope**: TypeScript utility
*   **Proposed Changes**: Add Lemon Squeezy success, cancel, and webhook URL construction, matching the existing NagorikPay URL pattern.

#### 9. Tests (Create/Modify)

*   **Type / Scope**: Vitest tests
*   **Proposed Changes**: Add unit tests for Lemon Squeezy adapter functions, webhook signature verification, amount comparison, and route behavior. Add tests for provider parameterization in order creation where practical. Add webhook tests for missing custom order ID, invalid or unknown internal order ID, custom order ID belonging to another provider, provider variant mismatch, duplicate webhook, and valid webhook received after the success page is loaded.

### Verification Plan

*   **Compilation/Build**: `npm run typecheck`, `npm run build`
*   **Unit Tests**: `npm test`
*   **Manual**: Test in Lemon Squeezy test mode with the configured test variant and verify the displayed currency/amount, paid status, webhook signature, provider-order correlation, fulfillment, guest email, and idempotent replay. Do not assume the test transaction itself is exactly 110 BDT unless the Lemon Squeezy store configuration guarantees that display.
*   **Rollback Check**: Remove Lemon Squeezy environment variables or offer records and confirm the international button is hidden.

--------------------------------------------------------------------------------

*Drafted with EGM*