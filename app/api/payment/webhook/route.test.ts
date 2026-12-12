// app/api/payment/webhook/route.test.ts
// IPN settlement regression tests.
//
// Locks in the Batch 2 webhook rules:
//   * settlement proceeds without metadata and finds the order through the
//     payment_reference stored at creation time
//   * metadata.order_id alone never selects the order (replay hole)
//   * a missing webhook secret fails closed — no API-key fallback

import { describe, it, expect, vi, beforeEach } from "vitest"

const verifyGateway = vi.fn()
const verifySignature = vi.fn((..._args: unknown[]) => true)
let serviceClient: any

vi.mock("@/lib/supabase-service", () => ({
  createServiceClient: () => serviceClient,
}))

vi.mock("@/lib/nagorikpay-webhook", () => ({
  verifyWebhookSignature: (...args: unknown[]) => verifySignature(...args),
}))

vi.mock("@/lib/nagorikpay", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/nagorikpay")>()
  return {
    ...actual,
    verifyNagorikPayPayment: (...args: unknown[]) => verifyGateway(...args),
  }
})

import { POST } from "./route"

interface Call {
  fn: string
  args: unknown[]
}

interface Canned {
  orders: Array<Record<string, unknown>>
  updateResult?: Array<Record<string, unknown>>
}

/** Same PostgREST fake as lib/payment-settlement.test.ts. */
function makeClient(canned: Canned) {
  const calls: Call[] = []
  const attempts: Array<Record<string, unknown>> = []

  function filtered(table: string, filters: Array<[string, unknown]>) {
    const rows =
      table === "payment_attempts" ? attempts : table === "orders" ? canned.orders : []
    return rows.filter((row) => filters.every(([col, val]) => (row as any)[col] === val))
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
        if (table === "payment_events") return Promise.resolve({ error: null })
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
      then: (resolve: (v: unknown) => unknown) => {
        if (mode === "insert") return resolve({ data: chain._inserted ?? [], error: null })
        if (mode === "update")
          return resolve({ data: canned.updateResult ?? filtered(table, filters), error: null })
        return resolve({ data: filtered(table, filters), error: null })
      },
    }
    return chain
  }

  const client = {
    calls,
    database: {
      from: (table: string) => {
        calls.push({ fn: "from", args: [table] })
        return chainFor(table)
      },
      rpc: (fn: string, args: unknown) => {
        calls.push({ fn: `rpc:${fn}`, args: [args] })
        return Promise.resolve({ error: null, data: null })
      },
    },
  }

  return client
}

function gatewayVerify(overrides: Record<string, unknown> = {}) {
  return {
    cus_name: "Test User",
    cus_email: "t@t.c",
    amount: "150",
    transaction_id: "txn-1",
    payment_method: "bKash",
    status: "COMPLETED",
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

function webhookRequest(body = "transactionId=txn-1&status=completed") {
  return new Request("https://site.test/api/payment/webhook", { method: "POST", body })
}

beforeEach(() => {
  vi.clearAllMocks()
  verifySignature.mockReturnValue(true)
  process.env.NAGORIKPAY_WEBHOOK_SECRET = "test-webhook-secret"
  process.env.NAGORIKPAY_API_KEY = "test-api-key"
})

describe("POST /api/payment/webhook — order matching", () => {
  it("settles when the gateway verify response has no metadata at all", async () => {
    serviceClient = makeClient({ orders: [ORDER], updateResult: [{ id: "order-1" }] })
    verifyGateway.mockResolvedValue(gatewayVerify({ metadata: undefined }))

    const res = await POST(webhookRequest())
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body).toEqual({ received: true })
    expect(body.ignored).toBeUndefined()
    // Found the order through the payment_reference stored at creation time.
    expect(
      serviceClient.calls.some(
        (c: Call) => c.fn === "eq" && c.args[0] === "payment_reference" && c.args[1] === "txn-1",
      ),
    ).toBe(true)
    expect(
      serviceClient.calls.some(
        (c: Call) => c.fn === "update" && (c.args[0] as any).payment_status === "paid",
      ),
    ).toBe(true)
  })

  it("ignores metadata pointing at a different order than the binding", async () => {
    serviceClient = makeClient({ orders: [ORDER], updateResult: [{ id: "order-1" }] })
    verifyGateway.mockResolvedValue(
      gatewayVerify({ metadata: { order_id: "order-2", user_id: "user-1" } }),
    )

    const res = await POST(webhookRequest())
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body).toEqual({ received: true, ignored: "order_not_found" })
    expect(serviceClient.calls.some((c: Call) => c.fn === "update")).toBe(false)
    expect(serviceClient.calls.some((c: Call) => c.fn.startsWith("rpc:"))).toBe(false)
  })

  it("settles when metadata.order_id matches the order holding the reference", async () => {
    serviceClient = makeClient({ orders: [ORDER], updateResult: [{ id: "order-1" }] })
    verifyGateway.mockResolvedValue(
      gatewayVerify({ metadata: { order_id: "order-1", user_id: "user-1" } }),
    )

    const res = await POST(webhookRequest())
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body).toEqual({ received: true })
    expect(
      serviceClient.calls.some(
        (c: Call) => c.fn === "update" && (c.args[0] as any).payment_status === "paid",
      ),
    ).toBe(true)
  })

  it("does not settle on metadata.order_id alone when nothing binds the transaction", async () => {
    serviceClient = makeClient({
      orders: [{ ...ORDER, payment_reference: null }],
      updateResult: [{ id: "order-1" }],
    })
    verifyGateway.mockResolvedValue(
      gatewayVerify({ metadata: { order_id: "order-1", user_id: "user-1" } }),
    )

    const res = await POST(webhookRequest())
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body).toEqual({ received: true, ignored: "order_not_found" })
    expect(serviceClient.calls.some((c: Call) => c.fn === "update")).toBe(false)
    expect(serviceClient.calls.some((c: Call) => c.fn.startsWith("rpc:"))).toBe(false)
  })

  it("fails closed when the webhook secret is unset — no API-key fallback", async () => {
    delete process.env.NAGORIKPAY_WEBHOOK_SECRET
    serviceClient = makeClient({ orders: [ORDER], updateResult: [{ id: "order-1" }] })
    verifyGateway.mockResolvedValue(gatewayVerify({ metadata: {} }))

    const res = await POST(webhookRequest())
    const body = await res.json()

    expect(res.status).toBe(403)
    expect(body).toEqual({ error: "Invalid signature" })
    // Signature check is not even attempted with the API key, and the
    // gateway is never called.
    expect(verifySignature).not.toHaveBeenCalled()
    expect(verifyGateway).not.toHaveBeenCalled()
  })

  it("verifies the signature with the webhook secret when configured", async () => {
    serviceClient = makeClient({ orders: [ORDER], updateResult: [{ id: "order-1" }] })
    verifyGateway.mockResolvedValue(gatewayVerify({ metadata: {} }))

    const res = await POST(webhookRequest())

    expect(res.status).toBe(200)
    expect(verifySignature).toHaveBeenCalledWith(
      expect.any(String),
      null,
      null,
      "test-webhook-secret",
    )
  })
})
