# Lemon Squeezy International Payments

*   **Author:** Tonmoy
*   **Status:** Draft
*   **Date:** 2026-11-10

--------------------------------------------------------------------------------

## Overview

Add Lemon Squeezy as a second payment provider for international buyers of the Bengali ebook store. The existing NagorikPay flow remains unchanged for local buyers. Both providers use the same `orders` and `payment_attempts` records, but Lemon Squeezy has its own adapter, checkout creation, webhook verification, and provider-specific offer prices. Lemon Squeezy acts as merchant of record for VAT and sales tax. The current book is priced at 50 BDT through NagorikPay and 110 BDT through Lemon Squeezy.

## The Problem

International buyers cannot pay with NagorikPay, which is aimed at local Bangladeshi payments. The store needs a second checkout path that international buyers can use with cards or PayPal while keeping one order and entitlement system. The design must avoid duplicating order creation, fulfillment, download grants, or guest delivery email logic. It must also handle two providers with different prices, currencies of the same type (BDT), and different trust models without branching throughout the codebase.

## Goals

*   Add a Lemon Squeezy adapter that mirrors the NagorikPay adapter's role.
*   Keep one unified order and payment attempt system for both providers.
*   Store provider-specific offer and price records, including a 50 BDT NagorikPay offer and a 110 BDT Lemon Squeezy offer for the current book.
*   Support signed-in and guest buyers through separate checkout buttons.
*   Verify Lemon Squeezy webhooks by signature and confirm order status and amount through the Lemon Squeezy API before marking an order paid.
*   Reuse existing fulfillment, download grant issuance, and guest delivery email behavior.
*   Roll out safely by gating the international button on provider configuration and offer records.

## Non-Goals

*   Subscriptions or recurring billing.
*   Automated refunds or chargeback handling through the Lemon Squeezy API.
*   Multi-currency reporting or foreign exchange.
*   Migrating existing NagorikPay orders.
*   A generic payment provider plugin framework.
*   Changes to the existing NagorikPay flow.

## Open Questions

*   Whether the international checkout button should show the Lemon Squeezy currency and tax-inclusive price before redirect.
*   Whether guest international orders need the same delivery email behavior when the Lemon Squeezy checkout collects a different buyer email.
*   Whether webhook signature verification should use raw body buffering in the Next.js route exactly as shown in Lemon Squeezy's Next.js guide.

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
  -> /payment/success (poll verify if needed)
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

*   **Provider selection before order creation**: The checkout button determines the provider. `create_ebook_order` and `create_guest_ebook_order` accept a provider parameter, defaulting to `nagorikpay` for backward compatibility. The order stores `payment_method` and the chosen BDT amount.
*   **Offer and price records**: A small table keyed by book, format, and provider stores the Lemon Squeezy variant id, price, and currency. The current book has a 50 BDT NagorikPay offer and a 110 BDT Lemon Squeezy offer.
*   **Payment create route dispatch**: `/api/payment/create` reads the order's provider and calls the correct adapter. It does not branch on provider inside the settlement logic.
*   **Separate webhook route**: `/api/payment/webhook/lemonsqueezy` handles Lemon Squeezy's JSON payload and `X-Signature` verification. It returns 200 for permanent failures such as amount mismatch or unknown order, and 500 for transient failures.
*   **Settlement verification**: The webhook verifies its signature, then fetches the Lemon Squeezy order through the API to confirm status and amount before settling. This keeps the existing server-side verification rule.
*   **Shared settlement helper**: A small helper marks the payment attempt and order paid and calls `fulfill_paid_order`. Provider-specific verification stays separate. Guest delivery email is reused for guest orders.
*   **Idempotency**: Replayed webhooks and the success-page verification call must not settle twice. Existing payment attempt statuses and the unique provider transaction index provide this guard.
*   **Currency-aware comparison**: Both providers use BDT, but amounts differ. Amount comparison uses the order total and provider-reported amount without assuming NagorikPay formatting.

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
*   **Performance & Latency**: One Lemon Squeezy API call per checkout and one per webhook; no new infrastructure.
*   **Rollout & Rollback**: Provider parameter defaults to `nagorikpay`; international button is hidden when Lemon Squeezy configuration or offer records are missing; rollback is removing the button or environment variables.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Target Files to Create/Modify

#### 1. `db/migrations/XXX_lemonsqueezy_offers.sql` (Create)

*   **Type / Scope**: Database migration
*   **Proposed Changes**: Add a table for provider-specific offers keyed by book, format, and provider. Store Lemon Squeezy variant id, price, and currency. Seed a 50 BDT NagorikPay offer and a 110 BDT Lemon Squeezy offer for the current book. Add `p_payment_provider` parameters to `create_ebook_order` and `create_guest_ebook_order`, defaulting to `nagorikpay`.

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
*   **Proposed Changes**: Accept raw JSON, verify `X-Signature` with `LEMONSQUEEZY_WEBHOOK_SECRET`, fetch the Lemon Squeezy order, compare amount and status, and call the shared settlement helper. Return 200 for permanent failures and 500 for transient failures.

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
*   **Proposed Changes**: Add unit tests for Lemon Squeezy adapter functions, webhook signature verification, amount comparison, and route behavior. Add tests for provider parameterization in order creation where practical.

### Verification Plan

*   **Compilation/Build**: `npm run typecheck`, `npm run build`
*   **Unit Tests**: `npm test`
*   **Manual**: Test in Lemon Squeezy test mode with a 110 BDT product; verify webhook settlement, grant issuance, guest delivery email, and idempotent replay.
*   **Rollback Check**: Remove Lemon Squeezy environment variables or offer records and confirm the international button is hidden.

--------------------------------------------------------------------------------

*Drafted with EGM*