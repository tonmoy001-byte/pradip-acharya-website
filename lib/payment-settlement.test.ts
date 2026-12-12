// lib/payment-settlement.test.ts
// Settlement integrity regression tests.
//
// These lock in the rules that keep money honest:
//   * a NaN / non-numeric gateway amount can never mark an order paid
//   * a pending verdict parks the order in payment_review, and a later
//     failed verdict puts it back so the customer can pay again
//   * only pending_payment / payment_review orders can move to paid
//   * the gateway metadata user must own the order
//   * re-settling a paid order only re-runs fulfillment

import { describe, it, expect, vi } from "vitest"
import {
  amountCoversOrder,
  settleNagorikPayTransaction,
  type ServiceClient,
} from "./payment-settlement"

interface Call {
  fn: string
  args: unknown[]
}

interface Canned {
  orders: Array<Record<string, unknown>>
  attempts?: Array<Record<string, unknown>>
  updateResult?: Array<Record<string, unknown>>
  insertError?: unknown
  rpcError?: unknown
}

/**
 * Minimal PostgREST fake. `from()` returns a chainable stub whose
 * terminal method is `limit(1)`; the chain itself is thenable and
 * resolves with the canned update result (or the canned rows).
 * `database.rpc()` resolves directly. Every call is recorded so
 * tests can assert what the settlement actually asked the
 * database to do.
 */
function makeClient(canned: Canned) {
  const calls: Call[] = []
  const attempts: Array<Record<string, unknown>> = [...(canned.attempts ?? [])]
  const events: Array<Record<string, unknown>> = []

  function filtered(table: string, filters: Array<[string, unknown]>) {
    const rows =
      table === "payment_attempts" ? attempts : table === "orders" ? canned.orders : []
    return rows.filter((row) =>
      filters.every(([col, val]) => (row as any)[col] === val),
    )
  }

  const chainFor = (table: string) => {
    let mode: "select" | "update" | "insert" = "select"
    const filters: Array<[string, unknown]> = []
    const chain: any = {
      select: () => chain,
      eq: (col: string, val: unknown) => {
        calls.push({ fn: "eq", args: [col, val] })
        filters.push([col, val])
        return chain
      },
      is: (col: string, val: unknown) => {
        calls.push({ fn: "is", args: [col, val] })
        filters.push([col, val])
        return chain
      },
      in: () => chain,
      update: (patch: unknown) => {
        mode = "update"
        calls.push({ fn: "update", args: [patch] })
        return chain
      },
      insert: (rows: unknown) => {
        mode = "insert"
        calls.push({ fn: "insert", args: [rows] })
        if (table === "payment_events") {
          events.push(rows as Record<string, unknown>)
          return Promise.resolve({ data: null, error: canned.insertError ?? null })
        }
        if (table === "payment_attempts") {
          const row = { id: "attempt-new", ...(rows as Record<string, unknown>) }
          attempts.push(row)
          chain._inserted = [row]
        }
        return chain
      },
      limit: async () => {
        if (mode === "insert") return { data: chain._inserted ?? [], error: null }
        return { data: filtered(table, filters), error: null }
      },
      single: async () => ({ data: filtered(table, filters)[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => unknown) => {
        if (mode === "insert") {
          return resolve({ data: chain._inserted ?? [], error: null })
        }
        if (mode === "update") {
          return resolve({ data: canned.updateResult ?? filtered(table, filters), error: null })
        }
        return resolve({ data: filtered(table, filters), error: null })
      },
    }
    return chain
  }

  const client = {
    calls,
    events,
    database: {
      from: (table: string) => {
        calls.push({ fn: "from", args: [table] })
        return chainFor(table)
      },
      rpc: (fn: string, args: unknown) => {
        calls.push({ fn: `rpc:${fn}`, args: [args] })
        return Promise.resolve({ error: canned.rpcError ?? null, data: null })
      },
    },
  }

  return { client: client as unknown as ServiceClient, calls, events }
}

function gateway(overrides: Record<string, unknown> = {}) {
  return {
    cus_name: "Test User",
    cus_email: "t@t.c",
    amount: "150",
    transaction_id: "txn-1",
    payment_method: "bKash",
    status: "COMPLETED",
    metadata: { order_id: "order-1", user_id: "user-1" },
    ...overrides,
  }
}

const ORDER = {
  id: "order-1",
  user_id: "user-1",
  payment_status: "pending_payment",
  total: 150,
  payment_reference: "txn-1",
  payment_method: "nagorikpay",
  currency: "BDT",
}

describe("amountCoversOrder", () => {
  it("rejects NaN and non-numeric amounts (NaN < x is false)", () => {
    expect(amountCoversOrder(NaN, 150)).toBe(false)
    expect(amountCoversOrder(undefined, 150)).toBe(false)
    expect(amountCoversOrder(null, 150)).toBe(false)
    expect(amountCoversOrder("", 150)).toBe(false)
    expect(amountCoversOrder("abc", 150)).toBe(false)
  })

  it("rejects underpaid amounts and negative totals", () => {
    expect(amountCoversOrder(100, 150)).toBe(false)
    expect(amountCoversOrder("100", 150)).toBe(false)
    expect(amountCoversOrder(150, -5)).toBe(false)
  })

  it("accepts exact payment and overpayment", () => {
    expect(amountCoversOrder(150, 150)).toBe(true)
    expect(amountCoversOrder("150", 150)).toBe(true)
    expect(amountCoversOrder(200, 150)).toBe(true)
  })

  it("compares against the rounded amount sent to the gateway", () => {
    // 99.999 is sent to the gateway as "100" (2-decimal rounding).
    expect(amountCoversOrder(100, 99.999)).toBe(true)
    expect(amountCoversOrder(99.99, 99.999)).toBe(false)
  })
})

describe("settleNagorikPayTransaction", () => {
  it("marks a covered payment paid, logs the event and fulfills", async () => {
    const { client, calls } = makeClient({
      orders: [ORDER],
      updateResult: [{ id: "order-1" }],
    })

    const outcome = await settleNagorikPayTransaction({
      client,
      transactionId: "txn-1",
      gateway: gateway() as any,
    })

    expect(outcome).toEqual({ kind: "paid", order_id: "order-1", download_ready: true })
    expect(calls.some((c) => c.fn === "rpc:fulfill_paid_order")).toBe(true)
    expect(calls.some((c) => c.fn === "insert")).toBe(true)

    // The "mark paid" update only runs for the two waiting states.
    const paidUpdate = calls.find((c) => c.fn === "update")
    expect(paidUpdate?.args[0]).toMatchObject({
      payment_status: "paid",
      payment_reference: "txn-1",
    })
  })

  it("never marks an order paid when the gateway amount is NaN", async () => {
    const { client, calls } = makeClient({
      orders: [ORDER],
      updateResult: [{ id: "order-1" }],
    })

    const outcome = await settleNagorikPayTransaction({
      client,
      transactionId: "txn-1",
      gateway: gateway({ amount: "NaN" }) as any,
    })

    expect(outcome).toEqual({ kind: "amount_mismatch", order_id: "order-1" })
    expect(
      calls.some((c) => c.fn === "update" && (c.args[0] as any).payment_status === "paid"),
    ).toBe(false)
    expect(calls.some((c) => c.fn === "rpc:fulfill_paid_order")).toBe(false)
    // The mismatch is recorded as a deduped payment_event for alerting.
    expect(
      calls.some(
        (c) => c.fn === "insert" && (c.args[0] as any).status === "amount_mismatch",
      ),
    ).toBe(true)
  })

  it("parks a pending payment in payment_review, then a failed verdict reverts it", async () => {
    const pending = makeClient({ orders: [ORDER] })
    const first = await settleNagorikPayTransaction({
      client: pending.client,
      transactionId: "txn-1",
      gateway: gateway({ status: "PENDING" }) as any,
    })

    expect(first).toEqual({ kind: "pending", order_id: "order-1" })
    expect(pending.calls.find((c) => c.fn === "update")?.args[0]).toMatchObject({
      payment_status: "payment_review",
      payment_reference: "txn-1",
    })

    const review = makeClient({ orders: [{ ...ORDER, payment_status: "payment_review" }] })
    const second = await settleNagorikPayTransaction({
      client: review.client,
      transactionId: "txn-1",
      gateway: gateway({ status: "FAILED" }) as any,
    })

    expect(second).toEqual({ kind: "failed", order_id: "order-1" })
    expect(review.calls.find((c) => c.fn === "update")?.args[0]).toMatchObject({
      payment_status: "pending_payment",
      payment_reference: null,
    })
  })

  it("never marks an order paid from an unrelated status", async () => {
    // The .in(payment_status, [...]) guard blocks the update (empty
    // result), the re-read still shows the old status, settlement
    // gives up — and no grant is released.
    const { client, calls } = makeClient({
      orders: [{ ...ORDER, payment_status: "refunded" }],
      updateResult: [],
    })

    const outcome = await settleNagorikPayTransaction({
      client,
      transactionId: "txn-1",
      gateway: gateway() as any,
    })

    expect(outcome).toEqual({ kind: "failed", order_id: "order-1" })
    expect(calls.some((c) => c.fn === "rpc:fulfill_paid_order")).toBe(false)
  })

  it("returns not_found when the gateway metadata user does not own the order", async () => {
    const { client, calls } = makeClient({ orders: [ORDER] })

    const outcome = await settleNagorikPayTransaction({
      client,
      transactionId: "txn-1",
      gateway: gateway({ metadata: { order_id: "order-1", user_id: "user-other" } }) as any,
    })

    expect(outcome).toEqual({ kind: "not_found" })
    expect(calls.some((c) => c.fn === "update")).toBe(false)
  })

  it("re-runs fulfillment for an already-paid order without touching its status", async () => {
    const { client, calls } = makeClient({ orders: [{ ...ORDER, payment_status: "paid" }] })

    const outcome = await settleNagorikPayTransaction({
      client,
      transactionId: "txn-1",
      gateway: gateway() as any,
    })

    expect(outcome).toEqual({ kind: "paid", order_id: "order-1", download_ready: true })
    expect(calls.some((c) => c.fn === "rpc:fulfill_paid_order")).toBe(true)
    expect(
      calls.some((c) => c.fn === "update" && (c.args[0] as any).payment_status),
    ).toBe(false)
    // Placeholder method is replaced with the real gateway method.
    expect(
      calls.some((c) => c.fn === "update" && (c.args[0] as any).payment_method === "bKash"),
    ).toBe(true)
  })

  it("falls back to the payment_reference lookup when metadata has no order id", async () => {
    const { client, calls } = makeClient({
      orders: [ORDER],
      updateResult: [{ id: "order-1" }],
    })

    const outcome = await settleNagorikPayTransaction({
      client,
      transactionId: "txn-1",
      gateway: gateway({ metadata: { user_id: "user-1" } }) as any,
    })

    expect(outcome).toEqual({ kind: "paid", order_id: "order-1", download_ready: true })
    expect(
      calls.some(
        (c) => c.fn === "eq" && c.args[0] === "payment_reference" && c.args[1] === "txn-1",
      ),
    ).toBe(true)
  })

  it("does NOT settle on metadata.order_id alone when nothing binds the transaction", async () => {
    const { client, calls } = makeClient({
      orders: [{ ...ORDER, payment_reference: null }],
      updateResult: [{ id: "order-1" }],
    })

    const outcome = await settleNagorikPayTransaction({
      client,
      transactionId: "txn-1",
      gateway: gateway({ metadata: { order_id: "order-1", user_id: "user-1" } }) as any,
    })

    expect(outcome).toEqual({ kind: "not_found" })
    expect(calls.some((c) => c.fn === "update")).toBe(false)
    expect(calls.some((c) => c.fn === "insert")).toBe(false)
    expect(calls.some((c) => c.fn === "rpc:fulfill_paid_order")).toBe(false)
  })

  it("binds via metadata.attempt_id and claims the real transaction id", async () => {
    const { client, calls } = makeClient({
      orders: [{ ...ORDER, payment_reference: "gateway-ref" }],
      attempts: [
        {
          id: "attempt-1",
          order_id: "order-1",
          user_id: "user-1",
          status: "pending",
          provider: "nagorikpay",
          provider_transaction_id: "gateway-ref",
          amount: 150,
        },
      ],
      updateResult: [{ id: "order-1" }],
    })

    const outcome = await settleNagorikPayTransaction({
      client,
      transactionId: "txn-1",
      gateway: gateway({
        metadata: { order_id: "order-1", attempt_id: "attempt-1", user_id: "user-1" },
      }) as any,
    })

    expect(outcome).toEqual({ kind: "paid", order_id: "order-1", download_ready: true })
    expect(
      calls.some(
        (c) =>
          c.fn === "update" &&
          (c.args[0] as any).payment_status === "paid" &&
          (c.args[0] as any).payment_method === "bKash",
      ),
    ).toBe(true)
  })

  it("rejects a transaction whose attempt and reference bindings conflict", async () => {
    const { client, calls } = makeClient({
      orders: [ORDER],
      attempts: [
        {
          id: "attempt-9",
          order_id: "order-2",
          user_id: "user-1",
          status: "pending",
          provider: "nagorikpay",
          provider_transaction_id: "txn-1",
          amount: 150,
        },
      ],
    })

    const outcome = await settleNagorikPayTransaction({
      client,
      transactionId: "txn-1",
      gateway: gateway({ metadata: {} }) as any,
    })

    expect(outcome).toEqual({ kind: "not_found" })
    expect(calls.some((c) => c.fn === "update")).toBe(false)
    expect(calls.some((c) => c.fn === "rpc:fulfill_paid_order")).toBe(false)
  })

  it("rejects when the gateway echoes a different transaction id", async () => {
    const { client, calls } = makeClient({ orders: [ORDER] })

    const outcome = await settleNagorikPayTransaction({
      client,
      transactionId: "txn-1",
      gateway: gateway({ transaction_id: "txn-other" }) as any,
    })

    expect(outcome).toEqual({ kind: "transaction_mismatch" })
    expect(calls.some((c) => c.fn === "update")).toBe(false)
    expect(calls.some((c) => c.fn === "insert")).toBe(false)
  })

  it("amount mismatch against the attempt amount, even if the order total is covered", async () => {
    const { client, calls } = makeClient({
      orders: [ORDER],
      attempts: [
        {
          id: "attempt-1",
          order_id: "order-1",
          user_id: "user-1",
          status: "pending",
          provider: "nagorikpay",
          provider_transaction_id: "txn-1",
          amount: 200,
        },
      ],
    })

    const outcome = await settleNagorikPayTransaction({
      client,
      transactionId: "txn-1",
      gateway: gateway() as any,
    })

    expect(outcome).toEqual({ kind: "amount_mismatch", order_id: "order-1" })
    expect(
      calls.some((c) => c.fn === "update" && (c.args[0] as any).payment_status === "paid"),
    ).toBe(false)
  })

  it("settles an overpayment but records an overpayment event", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const { client, calls } = makeClient({
      orders: [ORDER],
      updateResult: [{ id: "order-1" }],
    })

    const outcome = await settleNagorikPayTransaction({
      client,
      transactionId: "txn-1",
      gateway: gateway({ amount: "200" }) as any,
    })

    expect(outcome).toEqual({ kind: "paid", order_id: "order-1", download_ready: true })
    expect(
      calls.some((c) => c.fn === "insert" && (c.args[0] as any).status === "overpayment"),
    ).toBe(true)
    errSpy.mockRestore()
  })

  it("tolerates deduped payment_events (23505) while settling", async () => {
    const { client } = makeClient({
      orders: [ORDER],
      updateResult: [{ id: "order-1" }],
      insertError: { code: "23505", message: "duplicate key" },
    })

    const outcome = await settleNagorikPayTransaction({
      client,
      transactionId: "txn-1",
      gateway: gateway() as any,
    })

    expect(outcome).toEqual({ kind: "paid", order_id: "order-1", download_ready: true })
  })

  it("pending verdict on an unbound transaction touches no order", async () => {
    const { client, calls } = makeClient({
      orders: [{ ...ORDER, payment_reference: null }],
    })

    const outcome = await settleNagorikPayTransaction({
      client,
      transactionId: "txn-1",
      gateway: gateway({ status: "PENDING", metadata: { order_id: "order-1" } }) as any,
    })

    expect(outcome).toEqual({ kind: "not_found" })
    expect(calls.some((c) => c.fn === "update")).toBe(false)
    expect(calls.some((c) => c.fn === "insert")).toBe(false)
  })

  it("settles with no metadata and no order id by falling back to payment_reference", async () => {
    const { client, calls } = makeClient({
      orders: [ORDER],
      updateResult: [{ id: "order-1" }],
    })

    const outcome = await settleNagorikPayTransaction({
      client,
      transactionId: "txn-1",
      gateway: gateway({ metadata: undefined }) as any,
    })

    expect(outcome).toEqual({ kind: "paid", order_id: "order-1", download_ready: true })
    expect(
      calls.some(
        (c) => c.fn === "eq" && c.args[0] === "payment_reference" && c.args[1] === "txn-1",
      ),
    ).toBe(true)
    expect(calls.some((c) => c.fn === "update")).toBe(true)
  })

  it("returns download_ready:false and logs code+message when fulfill RPC fails", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const { client } = makeClient({
      orders: [{ ...ORDER, payment_status: "paid" }],
      rpcError: { code: "23514", message: "check constraint violated" },
    })

    const outcome = await settleNagorikPayTransaction({
      client,
      transactionId: "txn-1",
      gateway: gateway() as any,
    })

    expect(outcome).toEqual({ kind: "paid", order_id: "order-1", download_ready: false })
    expect(errSpy).toHaveBeenCalledWith(
      "[payment] fulfillment failed",
      expect.objectContaining({ order_id: "order-1", code: "23514", message: "check constraint violated" }),
    )
    errSpy.mockRestore()
  })
})
