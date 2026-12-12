// app/api/payment/verify/route.test.ts
// Post-redirect settlement regression tests (Batch 2 payment integrity).
//
// Locks in the binding rules that replaced the query-string order_id
// fallback:
//   * a caller-supplied order_id NEVER selects the order (replay hole)
//   * settlement binds via payment_reference / attempt / metadata.attempt_id
//   * conflicting bindings get a uniform 404 (no status oracle, no writes)
//   * rate limiting runs before the gateway is touched

import { describe, it, expect, vi, beforeEach } from "vitest"

const getOptionalUser = vi.fn()
const verifyGateway = vi.fn()
const rateLimited = vi.fn()
let serviceClient: any

vi.mock("@/lib/auth-helpers", () => ({
  getOptionalUser: () => getOptionalUser(),
  requireUser: () => getOptionalUser(),
}))

vi.mock("@/lib/supabase-service", () => ({
  createServiceClient: () => serviceClient,
}))

vi.mock("@/lib/guest-rate-limit", () => ({
  clientIp: () => "203.0.113.7",
  isRateLimited: (...args: unknown[]) => rateLimited(...args),
}))

vi.mock("@/lib/nagorikpay", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/nagorikpay")>()
  return {
    ...actual,
    verifyNagorikPayPayment: (...args: unknown[]) => verifyGateway(...args),
  }
})

import { GET } from "./route"

interface Call {
  fn: string
  args: unknown[]
}

interface Canned {
  orders: Array<Record<string, unknown>>
  attempts?: Array<Record<string, unknown>>
  updateResult?: Array<Record<string, unknown>>
}

/** Table/filter-aware PostgREST fake (same shape as settlement tests). */
function makeClient(canned: Canned) {
  const calls: Call[] = []
  const attempts: Array<Record<string, unknown>> = [...(canned.attempts ?? [])]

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

function verifyRequest(query = "transactionId=txn-1") {
  return new Request(`https://site.test/api/payment/verify?${query}`)
}

beforeEach(() => {
  vi.clearAllMocks()
  getOptionalUser.mockResolvedValue({ id: "user-1" })
  rateLimited.mockResolvedValue(false)
})

describe("GET /api/payment/verify — order binding", () => {
  it("ignores a caller-supplied order_id when nothing binds the transaction", async () => {
    serviceClient = makeClient({
      orders: [{ ...ORDER, payment_reference: null }],
      updateResult: [{ id: "order-1" }],
    })
    verifyGateway.mockResolvedValue(gatewayVerify({ metadata: {} }))

    const res = await GET(verifyRequest("transactionId=txn-1&order_id=order-1"))
    const body = await res.json()

    expect(res.status).toBe(404)
    expect(body).toEqual({ error: "Order not found" })
    expect(serviceClient.calls.some((c: Call) => c.fn === "update")).toBe(false)
    expect(serviceClient.calls.some((c: Call) => c.fn.startsWith("rpc:"))).toBe(false)
  })

  it("settles via the payment_reference binding when metadata is missing", async () => {
    serviceClient = makeClient({ orders: [ORDER], updateResult: [{ id: "order-1" }] })
    verifyGateway.mockResolvedValue(gatewayVerify({ metadata: {} }))

    const res = await GET(verifyRequest())
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body).toEqual({ status: "paid", order_id: "order-1", download_ready: true, guest: false })
  })

  it("settles via metadata.attempt_id binding", async () => {
    serviceClient = makeClient({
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
    verifyGateway.mockResolvedValue(
      gatewayVerify({ metadata: { attempt_id: "attempt-1", order_id: "order-1", user_id: "user-1" } }),
    )

    const res = await GET(verifyRequest())
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.status).toBe("paid")
  })

  it("uniform 404 when attempt and reference bindings conflict (replay)", async () => {
    serviceClient = makeClient({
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
      updateResult: [{ id: "order-1" }],
    })
    verifyGateway.mockResolvedValue(gatewayVerify({ metadata: {} }))

    const res = await GET(verifyRequest("transactionId=txn-1&order_id=order-1"))
    const body = await res.json()

    expect(res.status).toBe(404)
    expect(body).toEqual({ error: "Order not found" })
    expect(serviceClient.calls.some((c: Call) => c.fn === "update")).toBe(false)
    expect(serviceClient.calls.some((c: Call) => c.fn.startsWith("rpc:"))).toBe(false)
  })

  it("rate limits before touching the gateway", async () => {
    serviceClient = makeClient({ orders: [ORDER] })
    rateLimited.mockResolvedValue(true)

    const res = await GET(verifyRequest())
    const body = await res.json()

    expect(res.status).toBe(429)
    expect(body).toEqual({ error: "Too many requests" })
    expect(verifyGateway).not.toHaveBeenCalled()
  })

  it("uniform 404 when the gateway echoes a different transaction id", async () => {
    serviceClient = makeClient({ orders: [ORDER], updateResult: [{ id: "order-1" }] })
    verifyGateway.mockResolvedValue(gatewayVerify({ transaction_id: "txn-other", metadata: {} }))

    const res = await GET(verifyRequest())
    const body = await res.json()

    expect(res.status).toBe(404)
    expect(body).toEqual({ error: "Order not found" })
    expect(serviceClient.calls.some((c: Call) => c.fn === "update")).toBe(false)
  })
})
