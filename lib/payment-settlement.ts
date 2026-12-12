// lib/payment-settlement.ts
// Shared NagorikPay settlement logic used by the verify route and the
// webhook. Both must agree on every rule below, so the logic lives here
// exactly once.
//
// Settlement rules:
//   * The gateway is re-verified server-side first; the webhook payload
//     alone is never trusted, and the gateway must echo back the exact
//     transaction id that was asked about.
//   * The order is located ONLY through a trusted binding created when the
//     payment session was started: a payment_attempts row carrying this
//     transaction id, orders.payment_reference carrying this transaction
//     id, or gateway metadata.attempt_id pointing at an attempt row.
//     Caller-supplied order ids (query string, webhook body) and
//     metadata.order_id on its own NEVER select the order — that was the
//     replay hole: one real paid transaction could be aimed at a second
//     unpaid order. Conflicting bindings settle nothing.
//   * The transaction is atomically claimed (unique
//     payment_attempts(provider, provider_transaction_id), plus the unique
//     partial index on orders.payment_reference from migration 004) before
//     any order state changes, so concurrent verify/webhook calls cannot
//     settle two orders with one transaction.
//   * A paid outcome requires a real, finite gateway amount that covers
//     both the attempt amount and the order total. Underpayment is logged
//     and recorded as an amount_mismatch payment_event; overpayment is
//     logged/recorded too but still settles. The actual gateway
//     payment_method is persisted on the order for reconciliation.
//   * metadata.user_id (and attempt.user_id) must match the order owner.
//   * Only pending_payment and payment_review orders can move to paid.
//     A pending gateway status moves pending_payment -> payment_review; a
//     later failed status moves a stuck payment_review order back to
//     pending_payment so the customer can pay again. Pending/failed
//     verdicts only ever touch the bound order.
//   * Fulfillment is idempotent: re-running it for an already-paid
//     order is a safe no-op.
//   * A different successful transaction on an already-paid order is
//     recorded as duplicate/refund_required: original reference preserved,
//     no new grant.
//   * payment_events are deduped on (provider, transaction, status) —
//     migration 004 replaces the old (provider, transaction) unique index
//     so a pending event no longer swallows the later completed event,
//     while repeated verify polls cannot spam rows.

import { formatNagorikPayAmount } from "@/lib/nagorikpay"
import { classifyGatewayStatus } from "@/lib/payment-status"
import { deliverGuestOrderEmail } from "@/lib/guest-delivery"

export interface NagorikPayVerifyResult {
  cus_name: string
  cus_email: string
  amount: string
  transaction_id: string
  payment_method: string
  status: string
  metadata?: Record<string, unknown>
}

export type SettleOutcome =
  | { kind: "paid"; order_id: string; download_ready: boolean }
  | { kind: "pending"; order_id: string }
  | { kind: "failed"; order_id: string }
  | { kind: "duplicate"; order_id: string }
  | { kind: "amount_mismatch"; order_id: string }
  | { kind: "transaction_mismatch" }
  | { kind: "not_found" }

/** Service client type returned by createServiceClient() — intentionally loose. */
export type ServiceClient = any

interface OrderRow {
  id: string
  user_id: string | null
  payment_status: string
  total: number
  payment_reference: string | null
  payment_method: string | null
  currency: string
  contact: { name?: string; email?: string; phone?: string } | null
}

interface AttemptRow {
  id: string
  order_id: string
  user_id: string | null
  status: string
  provider_transaction_id: string | null
  amount: number | string | null
}

const ORDER_COLUMNS =
  "id, user_id, payment_status, total, payment_reference, payment_method, currency, contact"
const ATTEMPT_COLUMNS =
  "id, order_id, user_id, status, provider_transaction_id, amount"

// The NagorikPay verify response does not include a currency field, so we
// cannot compare currency here. The store is BDT-only; if a multi-currency
// gateway is ever introduced, add a currency check before marking paid.
export function amountCoversOrder(gatewayAmount: unknown, orderTotal: unknown): boolean {
  const paid = Number(gatewayAmount)
  const total = Number(orderTotal)
  if (!Number.isFinite(paid) || !Number.isFinite(total) || total < 0) return false
  const expected = Number(formatNagorikPayAmount(total))
  return paid >= expected
}

function normalizePaymentMethod(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const method = raw.trim().slice(0, 64)
  return method.length > 0 ? method : null
}

async function findAttemptByTxn(client: ServiceClient, transactionId: string): Promise<AttemptRow | null> {
  const { data } = await client.database
    .from("payment_attempts")
    .select(ATTEMPT_COLUMNS)
    .eq("provider", "nagorikpay")
    .eq("provider_transaction_id", transactionId)
    .limit(1)
  return data && data.length > 0 ? (data[0] as AttemptRow) : null
}

async function findAttemptById(client: ServiceClient, attemptId: string): Promise<AttemptRow | null> {
  const { data } = await client.database
    .from("payment_attempts")
    .select(ATTEMPT_COLUMNS)
    .eq("id", attemptId)
    .limit(1)
  return data && data.length > 0 ? (data[0] as AttemptRow) : null
}

async function findOrderById(client: ServiceClient, orderId: string): Promise<OrderRow | null> {
  const { data } = await client.database
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq("id", orderId)
    .limit(1)
  return data && data.length > 0 ? (data[0] as OrderRow) : null
}

async function findOrderByReference(client: ServiceClient, transactionId: string): Promise<OrderRow | null> {
  const { data } = await client.database
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq("payment_reference", transactionId)
    .limit(1)
  return data && data.length > 0 ? (data[0] as OrderRow) : null
}

/**
 * Insert a payment_event, tolerating the dedupe unique index
 * (provider, transaction, status). A 23505 here means this exact verdict
 * was already recorded — expected on verify polling / webhook retries.
 */
async function insertPaymentEvent(
  client: ServiceClient,
  args: {
    transactionId: string
    orderId: string
    status: string
    rawPayload?: Record<string, unknown>
  },
): Promise<void> {
  const { error } = await client.database.from("payment_events").insert({
    provider: "nagorikpay",
    provider_transaction_id: args.transactionId,
    order_id: args.orderId,
    status: args.status,
    verified: true,
    ...(args.rawPayload ? { raw_payload: args.rawPayload } : {}),
  })
  if (error && (error as { code?: string }).code !== "23505") {
    console.error("[payment] could not log payment event", {
      order_id: args.orderId,
      status: args.status,
      code: (error as { code?: string }).code,
    })
  }
}

async function fulfill(client: ServiceClient, order: OrderRow, transactionId: string): Promise<SettleOutcome> {
  const { error } = await client.database.rpc("fulfill_paid_order", {
    p_order_id: order.id,
    p_payment_reference: transactionId,
  })
  if (error) {
    console.error("[payment] fulfillment failed", {
      order_id: order.id,
      code: (error as { code?: string }).code,
      message: (error as { message?: string }).message,
    })
    return { kind: "paid", order_id: order.id, download_ready: false }
  }

  // Guest orders get their download link by email. The lease makes this safe
  // to retry from both verify and webhook: only one caller sends, and a failed
  // send is released for the next settlement attempt.
  if (order.user_id === null) {
    try {
      await deliverGuestOrderEmail(client, order)
    } catch (err) {
      console.error("[payment] guest delivery failed", {
        order_id: order.id,
        message: err instanceof Error ? err.message : "unknown",
      })
    }
  }

  return { kind: "paid", order_id: order.id, download_ready: true }
}

/**
 * Atomically claim this transaction for the bound order before any order
 * state changes.
 *
 * - Existing attempt (found by transaction id): already claimed.
 * - Existing attempt (found via metadata.attempt_id) whose stored
 *   provider_transaction_id is still the payment-URL placeholder from
 *   creation time: conditionally replace it with the real transaction id.
 *   The conditional update on the old value makes concurrent claims safe;
 *   the unique (provider, provider_transaction_id) index is the backstop.
 * - No attempt yet (legacy order bound only by payment_reference): insert
 *   one. A unique violation means another order claimed the transaction
 *   first — that is a replay conflict, reported to the caller.
 *
 * Returns { attempt, conflict }. On conflict the caller must not mutate
 * any order.
 */
async function claimTransaction(
  client: ServiceClient,
  order: OrderRow,
  transactionId: string,
  attempt: AttemptRow | null,
  statusForNew: string,
): Promise<{ attempt: AttemptRow | null; conflict: boolean }> {
  if (attempt) {
    if (attempt.provider_transaction_id === transactionId) {
      return { attempt, conflict: false }
    }
    // A settled attempt carrying a different transaction id must never be
    // silently re-pointed; the caller handles it as a duplicate.
    if (["paid", "refund_required", "refunded"].includes(attempt.status)) {
      return { attempt, conflict: true }
    }
    let query = client.database
      .from("payment_attempts")
      .update({ provider_transaction_id: transactionId })
      .eq("id", attempt.id)
    query =
      attempt.provider_transaction_id === null
        ? query.is("provider_transaction_id", null)
        : query.eq("provider_transaction_id", attempt.provider_transaction_id)
    const { data, error } = await query.select("id")
    if (!error && data && data.length > 0) {
      return { attempt: { ...attempt, provider_transaction_id: transactionId }, conflict: false }
    }
    // Lost a race or hit the unique index: whoever holds the transaction
    // now decides. Same order -> fine; different order -> replay.
    const holder = await findAttemptByTxn(client, transactionId)
    if (holder && holder.order_id !== order.id) return { attempt: holder, conflict: true }
    if (holder) return { attempt: holder, conflict: false }
    const refreshed = await findAttemptById(client, attempt.id)
    if (refreshed?.provider_transaction_id === transactionId) {
      return { attempt: refreshed, conflict: false }
    }
    return { attempt: refreshed ?? attempt, conflict: true }
  }

  // Backfill a row for pre-attempt transactions. The insert itself is the
  // atomic claim thanks to the unique (provider, provider_transaction_id).
  const { data, error } = await client.database
    .from("payment_attempts")
    .insert({
      order_id: order.id,
      user_id: order.user_id,
      provider: "nagorikpay",
      provider_transaction_id: transactionId,
      status: statusForNew,
      amount: order.total,
      currency: order.currency || "BDT",
      completed_at: statusForNew === "paid" ? new Date().toISOString() : null,
    })
    .select(ATTEMPT_COLUMNS)
    .limit(1)
  if (data && data.length > 0) return { attempt: data[0] as AttemptRow, conflict: false }
  const holder = await findAttemptByTxn(client, transactionId)
  if (holder) {
    return { attempt: holder, conflict: holder.order_id !== order.id }
  }
  if (error && (error as { code?: string }).code !== "23505") {
    console.error("[payment] attempt claim insert failed", {
      order_id: order.id,
      code: (error as { code?: string }).code,
    })
  }
  // No row and no holder: the unique orders.payment_reference index and the
  // conditional paid update still protect the order transition.
  return { attempt: null, conflict: false }
}

export async function settleNagorikPayTransaction(args: {
  client: ServiceClient
  transactionId: string
  gateway: NagorikPayVerifyResult
}): Promise<SettleOutcome> {
  const { client, transactionId, gateway } = args

  // The gateway must be talking about the transaction we asked about.
  if (gateway.transaction_id !== transactionId) {
    console.error("[payment] gateway transaction id mismatch", {
      requested: transactionId,
      returned: gateway.transaction_id,
    })
    return { kind: "transaction_mismatch" }
  }

  // Resolve the trusted binding. metadata.order_id is deliberately NOT a
  // binding source on its own; it is only cross-checked below.
  const attemptByTxn = await findAttemptByTxn(client, transactionId)
  const metaAttemptId =
    typeof gateway.metadata?.attempt_id === "string" && gateway.metadata.attempt_id
      ? gateway.metadata.attempt_id
      : null
  const attemptByMeta = metaAttemptId ? await findAttemptById(client, metaAttemptId) : null
  const orderByRef = await findOrderByReference(client, transactionId)

  if (attemptByTxn && attemptByMeta && attemptByTxn.id !== attemptByMeta.id) {
    console.error("[payment] conflicting attempt bindings", { transactionId })
    return { kind: "not_found" }
  }
  const attempt = attemptByTxn ?? attemptByMeta

  if (attempt && orderByRef && attempt.order_id !== orderByRef.id) {
    console.error("[payment] transaction replay blocked", {
      transactionId,
      attempt_order_id: attempt.order_id,
      reference_order_id: orderByRef.id,
    })
    return { kind: "not_found" }
  }

  const order = attempt ? await findOrderById(client, attempt.order_id) : orderByRef
  if (!order) return { kind: "not_found" }

  // Cross-checks: gateway metadata and the attempt must agree with the
  // bound order's owner. Any disagreement settles nothing.
  const metaOrderId = gateway.metadata?.order_id
  if (typeof metaOrderId === "string" && metaOrderId && metaOrderId !== order.id) {
    console.error("[payment] metadata order mismatch", { order_id: order.id })
    return { kind: "not_found" }
  }
  const metaUser = gateway.metadata?.user_id
  if (typeof metaUser === "string" && order.user_id && metaUser !== order.user_id) {
    console.error("[payment] metadata user mismatch", { order_id: order.id })
    return { kind: "not_found" }
  }
  if (attempt && attempt.user_id !== order.user_id) {
    console.error("[payment] attempt user mismatch", { order_id: order.id })
    return { kind: "not_found" }
  }

  const outcome = classifyGatewayStatus(gateway.status)
  const paymentMethod = normalizePaymentMethod(gateway.payment_method)

  // Already paid: idempotent handling.
  if (order.payment_status === "paid") {
    const isSameTransaction =
      order.payment_reference === transactionId || attempt?.status === "paid"
    if (isSameTransaction || (!order.payment_reference && outcome === "paid")) {
      // Persist the real method if the placeholder is still there.
      if (paymentMethod && (!order.payment_method || order.payment_method === "nagorikpay")) {
        await client.database
          .from("orders")
          .update({ payment_method: paymentMethod })
          .eq("id", order.id)
      }
      return fulfill(client, order, transactionId)
    }

    if (outcome === "paid") {
      // Different successful transaction on a paid order -> duplicate.
      const claim = await claimTransaction(client, order, transactionId, attempt, "refund_required")
      if (claim.conflict && claim.attempt && claim.attempt.order_id !== order.id) {
        return { kind: "not_found" }
      }
      const att = claim.attempt
      let duplicateOf: string | null = null
      if (order.payment_reference) {
        const orig = await findAttemptByTxn(client, order.payment_reference)
        duplicateOf = orig?.id ?? null
      }
      if (att && att.order_id === order.id) {
        await client.database
          .from("payment_attempts")
          .update({
            status: "refund_required",
            duplicate_of_attempt_id: duplicateOf,
            raw_payload: gateway as unknown as Record<string, unknown>,
          })
          .eq("id", att.id)
      }
      await insertPaymentEvent(client, {
        transactionId,
        orderId: order.id,
        status: "duplicate",
        rawPayload: gateway as unknown as Record<string, unknown>,
      })
      return { kind: "duplicate", order_id: order.id }
    }
    // Not a paid outcome: record event, do not touch the order, and never
    // adopt this transaction as the order's reference.
    await insertPaymentEvent(client, {
      transactionId,
      orderId: order.id,
      status: outcome === "pending" ? "pending" : "failed",
    })
    return { kind: outcome === "pending" ? "pending" : "failed", order_id: order.id }
  }

  if (outcome === "pending") {
    const claim = await claimTransaction(client, order, transactionId, attempt, "pending")
    if (claim.conflict) return { kind: "not_found" }
    if (
      order.payment_status === "pending_payment" &&
      (!order.payment_reference || order.payment_reference === transactionId)
    ) {
      await client.database
        .from("orders")
        .update({ payment_status: "payment_review", payment_reference: transactionId })
        .eq("id", order.id)
        .eq("payment_status", "pending_payment")
    }
    if (claim.attempt) {
      await client.database
        .from("payment_attempts")
        .update({ status: "pending", provider_transaction_id: transactionId })
        .eq("id", claim.attempt.id)
    }
    await insertPaymentEvent(client, { transactionId, orderId: order.id, status: "pending" })
    return { kind: "pending", order_id: order.id }
  }

  if (outcome === "failed") {
    const claim = await claimTransaction(client, order, transactionId, attempt, "failed")
    if (claim.conflict) return { kind: "not_found" }
    if (order.payment_status === "payment_review" && order.payment_reference === transactionId) {
      await client.database
        .from("orders")
        .update({ payment_status: "pending_payment", payment_reference: null })
        .eq("id", order.id)
        .eq("payment_status", "payment_review")
        .eq("payment_reference", transactionId)
    }
    if (claim.attempt) {
      await client.database
        .from("payment_attempts")
        .update({ status: "failed" })
        .eq("id", claim.attempt.id)
    }
    await insertPaymentEvent(client, { transactionId, orderId: order.id, status: "failed" })
    return { kind: "failed", order_id: order.id }
  }

  if (outcome !== "paid") return { kind: "failed", order_id: order.id }

  // ---- paid ----
  // Claim first: even an amount-mismatched transaction stays bound to this
  // order and cannot be replayed against another one.
  const claim = await claimTransaction(client, order, transactionId, attempt, "pending")
  if (claim.conflict) return { kind: "not_found" }
  const att = claim.attempt

  const attemptAmount = att?.amount ?? attempt?.amount
  const coversAttempt =
    attemptAmount === null || attemptAmount === undefined
      ? true
      : amountCoversOrder(gateway.amount, attemptAmount)
  if (!coversAttempt || !amountCoversOrder(gateway.amount, order.total)) {
    console.error("[payment] amount mismatch", {
      order_id: order.id,
      paid: gateway.amount,
      expected_total: order.total,
      expected_attempt: attemptAmount ?? null,
    })
    await insertPaymentEvent(client, {
      transactionId,
      orderId: order.id,
      status: "amount_mismatch",
      rawPayload: {
        paid: gateway.amount,
        expected_total: order.total,
        expected_attempt: attemptAmount ?? null,
        payment_method: paymentMethod,
      },
    })
    return { kind: "amount_mismatch", order_id: order.id }
  }

  const expected = Number(formatNagorikPayAmount(Number(attemptAmount ?? order.total)))
  if (Number(gateway.amount) > expected) {
    console.error("[payment] overpayment", {
      order_id: order.id,
      paid: gateway.amount,
      expected,
    })
    await insertPaymentEvent(client, {
      transactionId,
      orderId: order.id,
      status: "overpayment",
      rawPayload: { paid: gateway.amount, expected, payment_method: paymentMethod },
    })
  }

  const { data: updated, error: updateError } = await client.database
    .from("orders")
    .update({
      payment_status: "paid",
      payment_reference: transactionId,
      ...(paymentMethod ? { payment_method: paymentMethod } : {}),
      paid_at: new Date().toISOString(),
    })
    .eq("id", order.id)
    .in("payment_status", ["pending_payment", "payment_review"])
    .select("id")

  if (updateError) {
    // Unique payment_reference index (migration 004): another order holds
    // this transaction. That is a replay, not a transient failure.
    if ((updateError as { code?: string }).code === "23505") {
      console.error("[payment] transaction replay blocked by unique reference", {
        order_id: order.id,
        transactionId,
      })
      await insertPaymentEvent(client, {
        transactionId,
        orderId: order.id,
        status: "duplicate",
        rawPayload: gateway as unknown as Record<string, unknown>,
      })
      return { kind: "duplicate", order_id: order.id }
    }
    console.error("[payment] failed to update order", { order_id: order.id })
    throw new Error("Failed to update order")
  }

  if (!updated || updated.length === 0) {
    // Another request settled it first, or terminal state.
    const { data: again } = await client.database
      .from("orders").select("payment_status, payment_reference").eq("id", order.id).limit(1)
    if (again?.[0]?.payment_status === "paid") {
      if (again[0].payment_reference !== transactionId) {
        return { kind: "duplicate", order_id: order.id }
      }
      return fulfill(client, order, transactionId)
    }
    return { kind: "failed", order_id: order.id }
  }

  if (att) {
    await client.database
      .from("payment_attempts")
      .update({ status: "paid", completed_at: new Date().toISOString(), provider_transaction_id: transactionId })
      .eq("id", att.id)
  }

  await insertPaymentEvent(client, { transactionId, orderId: order.id, status: "completed" })

  return fulfill(client, order, transactionId)
}
