// app/api/payment/verify/route.ts
// GET: Verify a NagorikPay payment after the customer redirect.
// Thin wrapper around shared settlement logic.
//
// Anyone may trigger settlement (it re-verifies with the gateway and the
// money only ever unlocks the order's own files), but the response must not
// leak order details — not even paid/not-paid — to anyone except the
// order's owner. Unauthorized callers always get the same 404, whether the
// order is paid, pending, or does not exist (no status oracle). The order
// is selected only by the trusted payment binding inside settlement;
// a caller-supplied order_id is ignored entirely.
//   * signed-in owner  -> user_id must match
//   * guest order      -> the httpOnly `go_<order>` cookie must authorize the
//                         order through the service-only get_guest_order RPC

import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { getOptionalUser } from "@/lib/auth-helpers"
import { createServiceClient } from "@/lib/supabase-service"
import { verifyNagorikPayPayment } from "@/lib/nagorikpay"
import { settleNagorikPayTransaction } from "@/lib/payment-settlement"
import { sha256hex } from "@/lib/guest-token"
import { clientIp, isRateLimited } from "@/lib/guest-rate-limit"
import { revalidatePath } from "next/cache"
import { serverError } from "@/lib/http-errors"

export const dynamic = "force-dynamic"

const GUEST_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/

export async function GET(req: Request) {
  try {
    const user = await getOptionalUser()

    const { searchParams } = new URL(req.url)
    const transactionId =
      searchParams.get("transactionId") || searchParams.get("transaction_id")

    if (!transactionId) {
      return NextResponse.json({ error: "transactionId required" }, { status: 400 })
    }
    if (!/^[A-Za-z0-9._-]{1,128}$/.test(transactionId)) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 })
    }

    // Rate limit before touching the gateway or the database: per-IP and
    // per-IP+transaction. The success page polls every 5s for up to
    // 2 minutes (~24 calls), so these limits sit well above legitimate
    // use while bounding gateway/DB amplification. Fail open on limiter
    // infrastructure errors — the buyer has already paid and the webhook
    // settles independently — but log loudly.
    try {
      const ip = clientIp(req)
      const [ipLimited, txnLimited] = await Promise.all([
        isRateLimited({ scope: "payment-verify-ip", key: ip, limit: 120, windowMs: 10 * 60 * 1000 }),
        isRateLimited({
          scope: "payment-verify-txn",
          key: `${ip}|${transactionId}`,
          limit: 60,
          windowMs: 10 * 60 * 1000,
        }),
      ])
      if (ipLimited || txnLimited) {
        return NextResponse.json(
          { error: "Too many requests" },
          { status: 429, headers: { "Retry-After": "600", "Cache-Control": "no-store" } },
        )
      }
    } catch (err) {
      console.warn(
        "[rate-limit-open] payment-verify limiter failed:",
        err instanceof Error ? err.message : err,
      )
    }

    // Verify with NagorikPay
    let result
    try {
      result = await verifyNagorikPayPayment(transactionId)
    } catch (verifyErr) {
      console.error("NagorikPay verify unavailable:", verifyErr)
      return NextResponse.json(
        { status: "error", error: "verification_unavailable" },
        { status: 502 },
      )
    }

    const client = createServiceClient()

    // No caller-supplied order selection: settlement binds the transaction
    // to an order only via the payment attempt / payment_reference /
    // gateway metadata attempt_id recorded when the session was created.
    const outcome = await settleNagorikPayTransaction({
      client,
      transactionId,
      gateway: result,
    })

    // Only the order's owner (signed-in or guest cookie) may see the result.
    let isGuestOrder = false
    if ("order_id" in outcome) {
      const settledOrderId = outcome.order_id

      if (user) {
        const { data: owner } = await client.database
          .from("orders").select("user_id").eq("id", settledOrderId).limit(1)
        if (owner?.[0]?.user_id !== user.id) {
          return NextResponse.json({ error: "Order not found" }, { status: 404 })
        }
      } else {
        const token = (await cookies()).get(`go_${settledOrderId}`)?.value
        if (!token || !GUEST_TOKEN_RE.test(token)) {
          return NextResponse.json({ error: "Order not found" }, { status: 404 })
        }
        const { data: guestOrder, error: guestError } = await client.database.rpc(
          "get_guest_order",
          { p_order_id: settledOrderId, p_token_hash: sha256hex(token) },
        )
        if (guestError || !guestOrder) {
          return NextResponse.json({ error: "Order not found" }, { status: 404 })
        }
        isGuestOrder = true
      }
    }

    // Map SettleOutcome to HTTP response
    switch (outcome.kind) {
      case "paid":
        try { revalidatePath("/account/orders") } catch {}
        try { revalidatePath("/account") } catch {}
        try { revalidatePath("/my-downloads") } catch {}
        return NextResponse.json({
          status: "paid",
          order_id: outcome.order_id,
          download_ready: outcome.download_ready,
          guest: isGuestOrder,
        })
      case "pending":
        return NextResponse.json({ status: "pending", order_id: outcome.order_id, guest: isGuestOrder })
      case "failed":
        return NextResponse.json({ status: "failed", order_id: outcome.order_id, guest: isGuestOrder })
      case "duplicate":
        return NextResponse.json({ status: "duplicate_payment", order_id: outcome.order_id, guest: isGuestOrder })
      case "amount_mismatch":
        return NextResponse.json({ error: "Payment amount does not match order total" }, { status: 400 })
      case "transaction_mismatch":
        return NextResponse.json({ error: "Order not found" }, { status: 404 })
      case "not_found":
        return NextResponse.json({ error: "Order not found" }, { status: 404 })
    }
  } catch (err: unknown) {
    if (err instanceof Response) return err
    return serverError("payment verify", err)
  }
}
