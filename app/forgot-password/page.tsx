// app/forgot-password/page.tsx
// Password reset by EMAIL LINK (no typed code). Submitting the address sends a
// Supabase recovery link; clicking it opens /auth/recovery, which establishes
// a short-lived session and redirects to /reset-password.

"use client"

import { useState } from "react"
import Link from "next/link"
import SeoNoindex from "@/components/SeoNoindex"
import { sendResetPasswordEmail } from "@/app/actions/auth"

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("")
  const [stage, setStage] = useState<"email" | "sent">("email")
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [submitting, setSubmitting] = useState(false)

  async function handleSend(e: React.FormEvent) {
    e.preventDefault()
    setError("")
    setMessage("")
    setSubmitting(true)

    try {
      const normalizedEmail = email.trim().toLowerCase()
      const result = await sendResetPasswordEmail(normalizedEmail)
      if (result.error) {
        setError(result.error)
      } else {
        setEmail(normalizedEmail)
        setMessage("পাসওয়ার্ড রিসেট লিংক আপনার ইমেইলে পাঠানো হয়েছে।")
        setStage("sent")
      }
    } catch {
      setError("একটি ত্রুটি ঘটেছে। আবার চেষ্টা করুন।")
    } finally {
      setSubmitting(false)
    }
  }

  async function handleResend() {
    setError("")
    setMessage("")
    setSubmitting(true)
    try {
      const result = await sendResetPasswordEmail(email.trim().toLowerCase())
      if (result.error) setError(result.error)
      else setMessage("নতুন রিসেট লিংক পাঠানো হয়েছে।")
    } catch {
      setError("একটি ত্রুটি ঘটেছে। আবার চেষ্টা করুন।")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="container section-padding" style={{ maxWidth: 480, marginInline: "auto" }}>
      <SeoNoindex />
      <div className="page-header">
        <h1>পাসওয়ার্ড রিসেট করুন</h1>
        <p>আপনার ইমেইল ঠিকানা দিন। আমরা একটি রিসেট লিংক পাঠাবো।</p>
      </div>

      {error && (
        <div role="alert" style={{ padding: "var(--sp-3) var(--sp-4)", marginBottom: "var(--sp-4)", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: "var(--radius)", color: "#991b1b", fontSize: "0.875rem" }}>
          {error}
        </div>
      )}

      {message && (
        <div role="status" style={{ padding: "var(--sp-3) var(--sp-4)", marginBottom: "var(--sp-4)", background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: "var(--radius)", color: "#166534", fontSize: "0.875rem" }}>
          {message}
        </div>
      )}

      {stage === "email" ? (
        <form onSubmit={handleSend}>
          <div className="form-group" style={{ marginBottom: "var(--sp-6)" }}>
            <label className="form-label" htmlFor="reset-email">ইমেইল</label>
            <input
              id="reset-email"
              type="email"
              className="form-input"
              style={{ width: "100%" }}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="আপনার ইমেইল ঠিকানা"
              required
              autoComplete="email"
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: "100%" }}
            disabled={submitting}
          >
            {submitting ? "পাঠানো হচ্ছে..." : "রিসেট লিংক পাঠান"}
          </button>
        </form>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--sp-3)" }}>
          <div style={{ padding: "var(--sp-4)", background: "#f8f9fa", border: "1px solid #e2e8f0", borderRadius: "var(--radius)", fontSize: "0.9375rem", color: "#334155" }}>
            লিংক পাঠানো হয়েছে: <strong>{email}</strong>
            <div style={{ marginTop: "var(--sp-2)", fontSize: "0.8125rem", color: "#64748b" }}>
              ইমেইল না পেলে স্প্যাম ফোল্ডার দেখুন।
            </div>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            style={{ width: "100%" }}
            disabled={submitting}
            onClick={handleResend}
          >
            {submitting ? "পাঠানো হচ্ছে..." : "লিংক আবার পাঠান"}
          </button>
        </div>
      )}

      <div style={{ textAlign: "center", marginTop: "var(--sp-6)" }}>
        <Link href="/login" style={{ color: "var(--color-muted)", fontSize: "0.875rem" }}>
          ← সাইন ইন পৃষ্ঠায় ফিরে যান
        </Link>
      </div>
    </div>
  )
}
