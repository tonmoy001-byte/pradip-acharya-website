// app/api/payment/webhook/route.ts
// POST: NagorikPay webhook (IPN) for server-to-server payment notifications.
// Thin wrapper around shared settlement logic with fail-closed signature check.

import { NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase-service"
import { verifyNagorikPayPayment } from "@/lib/nagorikpay"
import { verifyWebhookSignature } from "@/lib/nagorikpay-webhook"
import { settleNagorikPayTransaction } from "@/lib/payment-settlement"
import { revalidatePath } from "next/cache"
import { serverError } from "@/lib/http-errors"

export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  try {
    const rawBody = await req.text()
    const timestamp = req.headers.get("x-nagorikpay-timestamp")
    const signature = req.headers.get("x-nagorikpay-signature")

    // Fail closed: no webhook secret configured means no webhook is ever
    // accepted. There is deliberately NO fallback to the API key — key
    // reuse would let anyone holding the (more widely used) API key forge
    // IPNs, and a silent fallback hides a broken deployment. The response
    // stays a uniform 403; the loud log is the alert. Deploy note:
    // NAGORIKPAY_WEBHOOK_SECRET must be set in Vercel before this ships,
    // or webhook settlement stops (verify-route settlement still works).
    const webhookSecret = process.env.NAGORIKPAY_WEBHOOK_SECRET
    if (!webhookSecret) {
      console.error(
        "[webhook] ALERT NAGORIKPAY_WEBHOOK_SECRET is not set — rejecting webhook (fail closed)",
      )
      return NextResponse.json({ error: "Invalid signature" }, { status: 403 })
    }
    const isValid = verifyWebhookSignature(rawBody, timestamp, signature, webhookSecret)
    if (!isValid) {
      console.error("[webhook] Invalid or missing signature")
      return NextResponse.json({ error: "Invalid signature" }, { status: 403 })
    }

    // Form-urlencoded payload: transactionId, status, paymentMethod, ...
    const params = new URLSearchParams(rawBody)
    const transactionId = params.get("transactionId") || params.get("transaction_id")

    if (!transactionId) {
      // Malformed payload - permanent error, return 200 so gateway stops retrying
      return NextResponse.json({ received: true, ignored: "missing_transactionId" }, { status: 200 })
    }

    // Verify with NagorikPay API (always re-verify, never trust the webhook payload alone)
    let result
    try {
      result = await verifyNagorikPayPayment(transactionId)
    } catch (verifyErr) {
      console.error("[webhook] NagorikPay verify unavailable:", verifyErr)
      return NextResponse.json({ error: "verification_unavailable" }, { status: 500 })
    }

    const client = createServiceClient()

    // No caller/gateway-metadata order selection: settlement binds the
    // transaction only via the payment attempt / payment_reference /
    // metadata attempt_id recorded when the session was created.
    const outcome = await settleNagorikPayTransaction({
      client,
      transactionId,
      gateway: result,
    })

    // Map outcome to webhook response codes
    switch (outcome.kind) {
      case "paid":
        try { revalidatePath("/account/orders") } catch {}
        try { revalidatePath("/account") } catch {}
        try { revalidatePath("/my-downloads") } catch {}
        return NextResponse.json({ received: true })
      case "pending":
        return NextResponse.json({ received: true })
      case "failed":
        return NextResponse.json({ received: true })
      case "duplicate":
        return NextResponse.json({ received: true, ignored: "duplicate_payment" }, { status: 200 })
      case "amount_mismatch":
        // Permanent condition - log and return 200
        console.error("[webhook] amount mismatch", { order_id: outcome.order_id })
        return NextResponse.json({ received: true, ignored: "amount_mismatch" }, { status: 200 })
      case "transaction_mismatch":
        console.error("[webhook] gateway transaction id mismatch", { transactionId })
        return NextResponse.json({ received: true, ignored: "transaction_mismatch" }, { status: 200 })
      case "not_found":
        // Permanent condition - log and return 200
        console.error("[webhook] order not found", { transactionId })
        return NextResponse.json({ received: true, ignored: "order_not_found" }, { status: 200 })
    }
  } catch (err: unknown) {
    // Transient failures - 500 so gateway retries. Log the reason server-side only.
    return serverError("payment webhook", err)
  }
}
