# Lemon Squeezy International Payments — Implementation Plan

**Author:** Tonmoy
**Status:** Implementation-ready
**Date:** 2026-11-10
**Version:** v1

## 1. Executive decision

Add Lemon Squeezy as a second payment provider for international ebook buyers while retaining the existing NagorikPay flow for local buyers.

The system will use one internal catalog, one order system, one payment-attempt system, and one fulfillment system. Lemon Squeezy will be implemented as a provider adapter with its own checkout creation, webhook verification, provider identifiers, and offer records.

The v1 decisions are:

- NagorikPay remains the local provider and continues to use a 50 BDT offer.

- Lemon Squeezy receives a provider-specific international offer intended to display approximately 110 BDT. This is an approximate display price, not a guaranteed payout or settlement amount.

- Lemon Squeezy displays prices in the configured store/display currency but processes transactions and pays out in USD. The application stores display-currency values and USD settlement values separately.

- Lemon Squeezy is the merchant of record for applicable VAT and sales tax on Lemon Squeezy sales. The product tax category is `eBooks`.

- Lemon Squeezy tax-inclusive pricing is used for the consumer ebook.

- A checkout creates a pending payment attempt. Only a signed, validated, paid `order_created` webhook can settle the order and issue download grants.

- The success page may poll internal order status but is never trusted as payment proof.

- Refund and chargeback synchronization is manual in v1. No automated refund API workflow is included.

- Existing NagorikPay behavior must remain unchanged.

## 2. Scope

### 2.1 In scope

- Lemon Squeezy adapter module.

- Provider-specific ebook offers and Lemon Squeezy variant IDs.

- Signed-in Lemon Squeezy checkout.

- Guest Lemon Squeezy checkout.

- Internal-order correlation through Lemon Squeezy custom checkout data.

- Raw-body HMAC webhook signature verification.

- Server-side Lemon Squeezy order confirmation.

- Provider-specific display-price validation.

- Shared idempotent payment settlement.

- Download-grant issuance.

- Guest delivery email.

- Webhook-event idempotency.

- Test-mode verification.

- Environment-gated rollout.

- Manual v1 refund and chargeback administration.

### 2.2 Out of scope

- Subscriptions or recurring billing.

- Automated refund or chargeback synchronization.

- Automated revocation of download grants after a refund.

- A generic payment-provider plugin framework.

- Foreign-exchange reporting or payout reconciliation.

- Migration of existing NagorikPay orders.

- Changes to the existing NagorikPay payment flow.

- Automatic provider switching after an order has been created.

- Discount-code support for Lemon Squeezy in v1 unless already required by the existing product.

## 3. Provider and pricing model

### 3.1 Internal catalog

The ebook catalog remains provider-neutral. The canonical book, format, files, entitlement, and download-grant behavior must not be duplicated for Lemon Squeezy.

The provider-specific offer record maps an internal book and format to a payment provider and, for Lemon Squeezy, to a provider variant.

Conceptually:

```
book + format
    -> provider offer
        -> nagorikpay: 50 BDT
        -> lemonsqueezy: configured international display price + variant ID
```

### 3.2 Amount terminology

Use explicit names throughout the code and database:

```
display_currency          Currency shown in the provider checkout
expected_display_amount   Expected provider price in provider minor units
provider_display_amount   Amount reported by the provider in display currency
provider_currency_rate    Provider-reported conversion rate
provider_total_usd        Provider-reported USD total
settlement_currency       USD for Lemon Squeezy reporting
```

Do not use one generic `currency` field for both display and settlement meaning.

Monetary amounts must be stored as integers in the provider’s documented minor-unit representation. The adapter owns conversion and normalization. Do not assume that every currency has two decimal places without checking the provider’s amount convention.

### 3.3 Price validation

For Lemon Squeezy, validate only values that are stable and relevant to payment authorization:

- The provider order is paid.

- The provider order belongs to the configured store.

- The provider product/variant matches the internal offer.

- The provider order is correlated to the internal order.

- The provider display currency matches the expected offer currency where the provider exposes it.

- The provider line-item price matches the expected display price, subject to the provider’s documented rounding and tax-inclusive behavior.

Record, but do not reject solely because of:

- Tax amount.

- Provider fee amount.

- Exchange rate.

- USD settlement total.

- Payout amount.

Tax, fees, exchange rate, and settlement totals vary by buyer location and provider calculation. They belong in accounting records, not in the base authorization comparison.

## 4. Data model changes

The existing `orders` and `payment_attempts` tables remain the system of record. Use the project’s existing naming and migration conventions; the following fields are the required logical data.

### 4.1 Provider offer table

Create a provider-offer table, for example `payment_offers` or `book_format_payment_offers`.

Required logical fields:

```
id
book_id
format_id
provider                    -- nagorikpay | lemonsqueezy
display_currency            -- e.g. BDT
expected_display_amount     -- integer minor units
lemonsqueezy_variant_id     -- nullable for NagorikPay, required for Lemon Squeezy
active
created_at
updated_at
```

Recommended constraints:

```
UNIQUE(book_id, format_id, provider)
CHECK(provider <> 'lemonsqueezy' OR lemonsqueezy_variant_id IS NOT NULL)
CHECK(expected_display_amount > 0)
```

The offer must be snapshotted onto the payment attempt at order/payment creation. Later offer edits must not change the expected amount for an existing order.

### 4.2 Payment-attempt fields

Add or reuse the following logical fields on `payment_attempts`:

```
provider
provider_transaction_id          -- existing field if available
provider_checkout_id             -- nullable until checkout creation succeeds
provider_order_id                -- nullable until verified order_created webhook
provider_variant_id              -- nullable until checkout creation or webhook
expected_display_currency        -- snapshot from the offer
expected_display_amount          -- snapshot from the offer
provider_display_currency        -- populated from confirmed provider order
provider_display_amount          -- populated from confirmed provider order
provider_currency_rate           -- nullable
provider_tax_amount              -- nullable
provider_total_usd               -- nullable
provider_fee_amount              -- nullable; do not assume the API provides it
provider_metadata_json           -- optional, sanitized provider metadata
```

`provider_order_id` must be nullable at checkout creation and populated only after the verified webhook or a trusted provider lookup.

Do not store payout data on individual payment attempts in v1. Payouts can aggregate multiple orders and are handled outside the application.

### 4.3 Webhook-event table

Create `provider_webhook_events`.

Required logical fields:

```
id
provider
event_key
provider_event_name
raw_body_hash
received_at
processed_at
processing_status             -- received | processed | ignored | failed
failure_reason                -- nullable
payload_json                  -- optional; redact sensitive data if retained
```

Required constraint:

```
UNIQUE(provider, event_key)
```

Use a stable Lemon Squeezy event ID if the actual webhook payload provides one. Otherwise use the SHA-256 hash of the exact raw request body. The fallback hash must be calculated before JSON parsing or re-serialization.

### 4.4 Fulfillment idempotency

`fulfill_paid_order` must be safe to call multiple times. Use existing fulfillment markers or database uniqueness constraints so that repeated settlement cannot create duplicate download grants.

Guest delivery email must also be idempotent. Store a delivery marker such as `guest_delivery_sent_at` or an equivalent outbound-message idempotency key. A webhook retry must not send the same ebook email repeatedly.

## 5. Checkout and payment flow

### 5.1 Provider selection

The buyer chooses Local/NagorikPay or International/Lemon Squeezy before order creation.

The selected provider is passed to order creation:

```
create_ebook_order(p_book_id, p_format_id, p_payment_provider = 'nagorikpay')
create_guest_ebook_order(p_book_id, p_format_id, p_email, p_payment_provider = 'nagorikpay')
```

The default preserves existing callers and existing NagorikPay behavior.

The order must store the selected payment method/provider at creation time. A buyer cannot switch providers on the same order because the order has one active payment attempt.

### 5.2 Order creation

When an international order is created:

1. Validate the requested book and format.

1. Validate that Lemon Squeezy is enabled.

1. Load the active Lemon Squeezy offer.

1. Snapshot the offer display currency and expected display amount.

1. Create the internal order with provider `lemonsqueezy`.

1. Create one pending payment attempt.

1. Generate a random internal payment-attempt identifier.

1. Do not grant access.

The API must not accept an arbitrary client-supplied price or provider variant ID. The server selects the active offer.

### 5.3 Lemon Squeezy checkout creation

The payment-create route reads the order’s provider and dispatches to `lib/lemonsqueezy.ts`.

The adapter creates the Lemon Squeezy checkout and passes custom checkout data containing only non-sensitive correlation data, for example:

```json
{
  "order_id": "internal-order-uuid",
  "payment_attempt_id": "internal-payment-attempt-uuid"
}
```

The custom data must not contain secrets, download tokens, payment credentials, or unnecessary personal information.

After successful checkout creation, save:

```
provider_checkout_id
provider_variant_id
expected_display_currency
expected_display_amount
```

`provider_order_id` remains null because the final provider order may not yet exist.

If checkout creation fails, mark the attempt as failed or leave it safely retryable according to the existing state machine. Do not create a second active attempt accidentally.

### 5.4 Customer redirect

Redirect the buyer to Lemon Squeezy’s hosted checkout.

The international button must clearly identify:

- That it is for international checkout.

- The configured approximate display price.

- That the actual display currency may be localized by Lemon Squeezy.

- That taxes are included under the selected tax-inclusive configuration where applicable.

The application must not promise that the buyer will be charged exactly 110 BDT or that the payout will equal 110 BDT.

### 5.5 Success page

The success page can poll the internal order status for customer feedback:

```
pending -> waiting for payment confirmation
paid    -> show download access
failed  -> show payment failure
```

The success page must not:

- Trust a query parameter as payment proof.

- Mark an order paid.

- Create a download grant.

- Send the guest delivery email.

Only the verified server-side settlement path may fulfill the order.

## 6. Webhook processing

### 6.1 Endpoint

Create:

```
POST /api/payment/webhook/lemonsqueezy
```

The endpoint must be publicly reachable over HTTPS and must not require a customer session.

### 6.2 Raw-body signature verification

The route must read the exact raw request body first.

Processing order:

1. Read raw bytes/body.

1. Read `X-Signature`.

1. Compute HMAC-SHA256 using `LEMONSQUEEZY_WEBHOOK_SECRET`.

1. Compare the expected digest and header with a timing-safe comparison.

1. Reject invalid signatures without parsing or settling anything.

1. Parse JSON only after signature verification succeeds.

Never parse and re-serialize JSON before computing the signature.

### 6.3 Event recording and idempotency

After signature verification, derive `event_key` using this priority:

1. Stable provider event ID, if present.

1. SHA-256 hash of the exact raw request body otherwise.

Insert the event using the unique `(provider, event_key)` constraint.

If the event already exists and was processed, return HTTP 200 without repeating settlement. If it exists but is marked transiently failed, apply the project’s retry policy without creating a duplicate fulfillment.

### 6.4 Supported v1 events

Subscribe at minimum to:

- `order_created` — required for successful one-time payments.

- `order_refunded` — record or alert only in v1; do not build automatic grant revocation.

The v1 settlement path is driven by `order_created`.

### 6.5 Correlation and validation

The handler must require the internal order identifier from Lemon Squeezy custom checkout data. It must then verify:

1. The internal order exists.

1. The order provider is `lemonsqueezy`.

1. The payment attempt belongs to the order.

1. The payment attempt is not already settled.

1. The provider variant matches the stored offer snapshot.

1. The provider checkout/order identifiers are consistent.

1. The provider order belongs to the configured Lemon Squeezy store.

1. The provider order status is `paid`.

1. The provider line item is the expected product/variant.

1. The provider display currency and line-item price match the expected offer under the provider’s documented representation.

Email, product name, amount alone, or customer-supplied query parameters must never be used as the sole correlation key.

If a custom order ID is missing, invalid, belongs to another provider, or does not match the stored payment attempt, record a permanent failure for admin review and return HTTP 200 after durable recording. Do not fulfill.

### 6.6 Provider API confirmation

After signature and correlation checks, fetch the provider order through the Lemon Squeezy API using server-side credentials.

Use the API response to confirm:

- Paid status.

- Store identity.

- Product and variant identity.

- Display currency and line-item price.

- Provider order identifier.

- Tax, exchange rate, and USD totals for accounting.

Do not reject an otherwise valid paid order solely because tax, fees, exchange rate, or USD totals differ from a precomputed estimate.

If the provider API is unavailable or times out, return HTTP 500 so Lemon Squeezy can retry. Do not mark the order paid.

### 6.7 Settlement transaction

After validation, execute settlement through one shared idempotent helper:

1. Lock or atomically update the payment attempt.

1. Re-check that it is not already paid.

1. Save provider order ID and provider-reported accounting values.

1. Mark the payment attempt paid.

1. Mark the internal order paid.

1. Call idempotent fulfillment.

1. Issue download grants once.

1. Send the guest delivery email once, if applicable.

1. Mark the webhook event processed.

The exact transaction boundary must respect the project’s database and email-delivery architecture. If external email sending cannot occur inside a database transaction, use an outbox or durable email-job record with a unique idempotency key.

### 6.8 HTTP response rules

Return HTTP 200 after durable recording for:

- Valid and successfully processed events.

- Duplicate already-processed events.

- Unsupported events that are safely recorded.

- Permanent validation failures, such as unknown internal order, wrong provider, invalid variant, or amount mismatch.

Return HTTP 500 for transient failures:

- Database outage.

- Provider API timeout or outage.

- Temporary internal service failure before durable processing.

This ensures Lemon Squeezy retries only when retrying may help.

## 7. Guest-order behavior

The internal guest order email is the delivery address of record.

At checkout creation, pass the internal order and payment-attempt identifiers. When the webhook arrives:

- Prefer the validated internal guest email for delivery.

- If Lemon Squeezy reports a different email, do not silently replace the internal email.

- Either require an exact match or apply a documented, validated policy after the provider order has been securely correlated.

- Never send a download to a different email solely because it appeared in an unverified request parameter.

The guest order cookie/token must continue to authorize the buyer’s order-status and download pages according to the existing guest-token rules.

## 8. Refunds and chargebacks in v1

Refund and chargeback automation is intentionally deferred.

For v1:

- Do not issue refunds automatically.

- Do not call a Lemon Squeezy refund API.

- Do not automatically revoke grants based on a refund webhook.

- An admin may inspect Lemon Squeezy and manually update the internal order/payment status.

- An admin may disable future downloads when necessary.

- Preserve the order, payment attempt, webhook event, and grant audit history.

Subscribe to `order_refunded` only if the team wants an audit/alert record. If subscribed, recording the event must not accidentally revoke access or create a new payment state transition without an explicit admin action.

The customer may already possess a downloaded file; v1 cannot reliably retrieve it. Manual handling can prevent future downloads but cannot claw back an already downloaded ebook.

## 9. Security requirements

- Store Lemon Squeezy API credentials and webhook secret only in server-side environment variables/secrets.

- Never expose the API key or webhook secret to the browser.

- Verify the raw-body HMAC signature before JSON parsing or processing.

- Use timing-safe signature comparison.

- Use server-selected offers; never trust client prices or variant IDs.

- Correlate through signed provider custom data plus stored payment-attempt identifiers.

- Do not use email, amount, or product alone to identify an order.

- Do not expose whether an order exists in unauthorized error responses.

- Apply guest-token authorization to order status and download access.

- Redact secrets, raw signatures, and sensitive checkout data from logs.

- Include provider, internal order ID, payment-attempt ID, provider checkout ID, and provider order ID in structured logs where available.

- Use rate limits and request-size limits on public payment endpoints where supported.

- Ensure webhook processing is replay-safe.

## 10. Implementation plan by file/component

### 10.1 Database migration

Create `db/migrations/XXX_lemonsqueezy_offers.sql` or the project-equivalent migration.

Implement:

- Provider-offer table and constraints.

- Offer seed/configuration for the existing book and format.

- Nullable Lemon Squeezy provider identifiers on payment attempts.

- Expected display-price snapshot fields.

- Provider-reported accounting fields.

- `provider_webhook_events` and its unique key.

- Stored-procedure/function parameters for provider selection with `nagorikpay` as the default.

- Any required indexes for provider/order/payment-attempt lookup.

Migration requirements:

- Existing NagorikPay rows must remain valid.

- Existing NagorikPay callers must continue to work without code changes.

- Existing order and payment states must not be rewritten.

- Rollback must not delete existing purchase or fulfillment history.

### 10.2 `lib/lemonsqueezy.ts`

Implement server-only functions such as:

```
createLemonSqueezyCheckout(input): Promise<{
  checkoutId: string;
  checkoutUrl: string;
  variantId: string;
}>;

fetchLemonSqueezyOrder(providerOrderId: string): Promise<NormalizedProviderOrder>;

verifyLemonSqueezySignature(rawBody: Buffer, signature: string): boolean;

normalizeLemonSqueezyOrder(rawOrder): NormalizedProviderOrder;
```

The normalized provider order should expose separate fields for:

```
{
  providerOrderId: string;
  providerStoreId: string;
  status: 'paid' | 'pending' | 'failed' | 'refunded' | 'partial_refund' | 'fraudulent' | string;
  productId: string;
  variantId: string;
  displayCurrency: string;
  displayAmountMinor: number;
  currencyRate?: string;
  taxAmountMinor?: number;
  totalUsdMinor?: number;
  feeAmountMinor?: number;
  customerEmail?: string;
}
```

Do not put browser-facing code in this module if it contains secrets.

### 10.3 `/api/orders`

Accept a server-validated provider selection.

Rules:

- Allow only known providers.

- Default missing provider to `nagorikpay`.

- Load the provider offer server-side.

- Reject disabled or missing Lemon Squeezy offers.

- Snapshot offer data into the order/payment attempt.

- Preserve existing authorization and guest-token behavior.

### 10.4 `/api/payment/create`

Rules:

- Load the internal order.

- Confirm the caller is authorized for the order.

- Confirm the payment attempt belongs to the order.

- Confirm the attempt is eligible for checkout creation or retry.

- Dispatch based on the stored provider.

- For Lemon Squeezy, create checkout custom data with internal order/payment-attempt IDs.

- Save the provider checkout ID and variant ID.

- Never trust a client-provided amount.

- Return only the checkout URL and non-sensitive status data.

### 10.5 `/api/payment/webhook/lemonsqueezy`

Implement the exact processing sequence described in Section 6. The route must preserve raw body bytes and use the shared settlement helper.

### 10.6 Checkout UI

Add separate buttons for:

- Local checkout — NagorikPay, 50 BDT.

- International checkout — Lemon Squeezy, configured approximate display price.

Hide the international button when any required configuration is missing:

- API/store configuration.

- Webhook configuration readiness, if used by the deployment gate.

- Active provider offer.

- Lemon Squeezy variant ID.

The UI must not display a guaranteed USD payout or imply that exactly 110 BDT will be charged in every buyer location.

### 10.7 `lib/payment-urls.ts`

Add URL construction only for non-secret success/cancel destinations. The webhook endpoint is configured in Lemon Squeezy and is not a customer redirect URL.

### 10.8 Admin operations

For v1, provide or document an admin procedure to:

- Find the Lemon Squeezy order by provider order ID.

- Inspect payment attempt and webhook event history.

- Mark an order/payment attempt as manually refunded or `refund_required`.

- Disable future download grants when needed.

- Record the admin actor and reason.

Do not let a normal customer request perform these actions.

## 11. Testing plan

### 11.1 Unit tests

Cover:

- Provider-offer lookup.

- Default provider behavior.

- Provider selection validation.

- Amount normalization and minor-unit conversion.

- Display-currency and display-amount comparison.

- Variant matching.

- Store-ID matching.

- HMAC signature verification with valid signatures.

- Invalid signature rejection.

- Raw-body mutation rejection.

- Missing signature rejection.

- Custom checkout-data parsing.

- Missing/invalid internal order ID.

- Wrong-provider order correlation.

- Wrong variant correlation.

- Paid versus pending/failed status.

- Permanent versus transient webhook error classification.

- Event-key generation and uniqueness.

- Duplicate event handling.

- Idempotent fulfillment.

- Idempotent guest email delivery.

### 11.2 Integration tests

Cover:

- Signed-in NagorikPay flow remains unchanged.

- Guest NagorikPay flow remains unchanged.

- Signed-in Lemon Squeezy order creation.

- Guest Lemon Squeezy order creation.

- Checkout creation saves provider checkout ID.

- Provider order ID is null before webhook and populated after successful webhook.

- Valid webhook marks the payment attempt paid.

- Valid webhook marks the order paid.

- Valid webhook creates exactly one grant.

- Valid guest webhook sends exactly one delivery email.

- Duplicate webhook does not duplicate grants or email.

- Success-page polling does not settle payment.

- Provider API outage returns retryable failure and does not fulfill.

- Permanent amount/variant mismatch is recorded and does not fulfill.

- Missing configuration hides the international button.

- Removing the offer hides the international button.

- Manual refund state changes do not delete audit history.

### 11.3 End-to-end test-mode checklist

In Lemon Squeezy test mode:

1. Create/configure the test product and variant.

1. Configure the `eBooks` tax category.

1. Enable tax-inclusive pricing.

1. Configure the webhook URL and signing secret.

1. Create a signed-in international checkout.

1. Complete a test payment.

1. Confirm the webhook signature is accepted.

1. Confirm the internal order ID is correlated correctly.

1. Confirm the provider order is fetched server-side.

1. Confirm the order is marked paid exactly once.

1. Confirm exactly one download grant is created.

1. Confirm the success page only polls status.

1. Repeat with a guest order.

1. Confirm the guest delivery email is sent once.

1. Replay the same webhook and confirm no duplicate settlement.

1. Test an invalid signature.

1. Test an unknown internal order ID.

1. Test a wrong variant.

1. Test a provider API timeout.

1. Confirm the international button disappears when configuration is removed.

Do not assume the test checkout itself is exactly 110 BDT unless the configured Lemon Squeezy display currency and price prove that value.

## 12. Observability and operations

Every structured payment log should include, where available:

```
provider
internal_order_id
payment_attempt_id
provider_checkout_id
provider_order_id
provider_webhook_event_key
event_name
status
failure_reason
```

Metrics should include:

- Checkout creation success/failure by provider.

- Webhook accepted/rejected count.

- Invalid-signature count.

- Permanent validation-failure count.

- Transient webhook-failure count.

- Settlement success count.

- Duplicate webhook count.

- Fulfillment failure count.

- Guest-email delivery failure count.

Create an admin-visible failure record for permanent webhook failures. Returning HTTP 200 must never mean silently discarding a payment event.

## 13. Rollout and rollback

### 13.1 Rollout stages

1. Apply the database migration.

1. Deploy adapter and shared settlement changes with Lemon Squeezy UI disabled.

1. Configure server-side secrets.

1. Configure the Lemon Squeezy product, variant, tax category, tax-inclusive setting, and webhook.

1. Seed/enable the provider offer.

1. Run unit and integration tests.

1. Run a test-mode checkout for signed-in and guest users.

1. Enable the international button behind the configuration gate.

1. Monitor checkout, webhook, settlement, and fulfillment metrics.

1. Document the manual refund/chargeback procedure.

### 13.2 Rollback

Safe rollback is:

- Hide/disable the international button.

- Disable the Lemon Squeezy offer.

- Remove or disable the provider environment configuration.

- Leave existing internal orders and audit records intact.

- Do not roll back by deleting payment attempts, webhook events, grants, or orders.

If the adapter is deployed but disabled, existing NagorikPay behavior must continue normally.

## 14. Acceptance criteria

The feature is ready for v1 release only when all of the following are true:

- Existing NagorikPay tests pass unchanged.

- Local NagorikPay checkout still charges 50 BDT through the existing path.

- International checkout is hidden when Lemon Squeezy configuration or offer data is missing.

- International checkout creates a provider-specific pending order and payment attempt.

- The internal order ID is passed through Lemon Squeezy custom checkout data.

- Provider checkout ID is saved at checkout creation.

- Provider order ID remains nullable until a verified provider order event arrives.

- Invalid webhook signatures never settle an order.

- A valid paid webhook is API-confirmed before settlement.

- Wrong provider, wrong store, wrong variant, wrong order, and wrong price never fulfill.

- Tax, fees, exchange rates, and USD totals are recorded without being incorrectly used as fixed-price rejection criteria.

- A valid event marks the payment attempt and order paid exactly once.

- Exactly one download grant is issued.

- Exactly one guest delivery email is sent.

- Replayed webhooks are harmless.

- Success-page polling cannot grant access.

- Provider API outages do not fulfill orders.

- Manual refund/chargeback handling is documented and preserves audit history.

- The international flow can be disabled without affecting NagorikPay.

## 15. Final implementation rule

The payment boundary must remain explicit:

```
Provider adapter:
  create checkout
  verify webhook signature
  fetch and normalize provider order
  validate provider-specific data

Shared application core:
  correlate internal order
  transition payment state
  transition order state
  fulfill idempotently
  deliver guest email idempotently
  record audit events
```

Lemon Squeezy may verify and process the customer’s payment, but the application must verify the signed webhook, confirm the paid provider order server-side, correlate it to the correct internal order, and only then grant access.