// app/api/payment/verify/route.recovery.test.ts
// Guest verify must not be a status oracle (Batch 2, M5): without a valid
// guest cookie the response is the same 404 whether the order is paid,
// pending, or nonexistent. With a valid cookie the owner sees the result.

import { describe, it, expect, vi, beforeEach } from "vitest"

const getOptionalUser = vi.fn()
const verifyGateway = vi.fn()
let serviceClient: any
let cookieToken: string | undefined

vi.mock("@/lib/auth-helpers", () => ({
  getOptionalUser: () => getOptionalUser(),
  requireUser: () => getOptionalUser(),
}))

vi.mock("@/lib/supabase-service", () => ({
  createServiceClient: () => serviceClient,
}))

vi.mock("@/lib/guest-rate-limit", () => ({
  clientIp: () => "203.0.113.7",
  isRateLimited: async () => false,
}))

vi.mock("@/lib/nagorikpay", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/nagorikpay")>()
  return { ...actual, verifyNagorikPayPayment: (...args: unknown[]) => verifyGateway(...args) }
})

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      cookieToken && name === "go_order-1" ? { value: cookieToken } : undefined,
  }),
}))

import { GET } from "./route"

function makeClient(order: Record<string, unknown>) {
  const attempts: Array<Record<string, unknown>> = []
  const chainFor = (table: string) => {
    let mode = "select"
    const filters: Array<[string, unknown]> = []
    const rows = () => {
      const all = table === "payment_attempts" ? attempts : table === "orders" ? [order] : []
      return all.filter((r) => filters.every(([c, v]) => (r as any)[c] === v))
    }
    const chain: any = {
      select: () => chain,
      eq: (c: string, v: unknown) => { filters.push([c, v]); return chain },
      is: (c: string, v: unknown) => { filters.push([c, v]); return chain },
      in: () => chain,
      update: () => { mode = "update"; return chain },
      insert: (row: unknown) => {
        mode = "insert"
        if (table === "payment_events") return Promise.resolve({ error: null })
        if (table === "payment_attempts") {
          const inserted = { id: "attempt-new", ...(row as object) }
          attempts.push(inserted)
          chain._inserted = [inserted]
        }
        return chain
      },
      limit: async () => ({
        data: mode === "insert" ? chain._inserted ?? [] : rows(),
        error: null,
      }),
      then: (resolve: (v: unknown) => unknown) =>
        resolve({
          data: mode === "insert" ? chain._inserted ?? [] : rows(),
          error: null,
        }),
    }
    return chain
  }
  return {
    database: {
      from: (table: string) => chainFor(table),
      rpc: vi.fn(async (fn: string) =>
        fn === "get_guest_order"
          ? { data: { id: "order-1" }, error: null }
          : { data: null, error: null },
      ),
    },
  }
}

const GUEST_ORDER = {
  id: "order-1",
  user_id: null,
  total: 150,
  payment_reference: "txn-1",
  payment_method: "nagorikpay",
  currency: "BDT",
}

beforeEach(() => {
  vi.clearAllMocks()
  cookieToken = undefined
  getOptionalUser.mockResolvedValue(null)
  verifyGateway.mockResolvedValue({
    cus_name: "t", cus_email: "t@t.c", amount: "150", transaction_id: "txn-1",
    payment_method: "bKash", status: "COMPLETED", metadata: { order_id: "order-1" },
  })
})

describe("guest verify — no status oracle", () => {
  it("uniform 404 without a guest cookie even when the order is paid", async () => {
    serviceClient = makeClient({ ...GUEST_ORDER, payment_status: "paid" })
    const res = await GET(new Request("https://site.test/api/payment/verify?transactionId=txn-1"))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: "Order not found" })
  })

  it("uniform 404 without a guest cookie when the order is pending", async () => {
    verifyGateway.mockResolvedValue({
      cus_name: "t", cus_email: "t@t.c", amount: "150", transaction_id: "txn-1",
      payment_method: "bKash", status: "PENDING", metadata: { order_id: "order-1" },
    })
    serviceClient = makeClient({ ...GUEST_ORDER, payment_status: "pending_payment" })
    const res = await GET(new Request("https://site.test/api/payment/verify?transactionId=txn-1"))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: "Order not found" })
  })

  it("paid result for the guest-cookie owner", async () => {
    cookieToken = "a".repeat(43)
    serviceClient = makeClient({ ...GUEST_ORDER, payment_status: "paid" })
    const res = await GET(new Request("https://site.test/api/payment/verify?transactionId=txn-1"))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body).toMatchObject({ status: "paid", order_id: "order-1", guest: true })
  })
})
