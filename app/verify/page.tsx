// app/verify/page.tsx
// "Check your email" page shown after signup. Supabase sends a confirmation
// LINK (not a typed code). Clicking it lands on /auth/confirm, which exchanges
// the link for a session and sends the buyer into the app.

"use client"

import { useState, useEffect } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useAuth } from "@/lib/auth"
import Link from "next/link"
import SeoNoindex from "@/components/SeoNoindex"

export default function VerifyPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { resendVerification, user, loading } = useAuth()

  const [email, setEmail] = useState("")
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [resending, setResending] = useState(false)
  const [emailChecked, setEmailChecked] = useState(false)

  // Pre-fill email from URL or localStorage (saved by the signup form).
  useEffect(() => {
    const emailParam = searchParams.get("email")
    if (emailParam) {
      setEmail(emailParam)
    } else {
      const saved = localStorage.getItem("pending_verification_email")
      if (saved) setEmail(saved)
    }
    setEmailChecked(true)
  }, [searchParams])

  // Redirect if already logged in (the confirmation link already worked).
  useEffect(() => {
    if (!loading && user) {
      router.push("/account")
    }
  }, [user, loading, router])

  // Redirect if no email is available.
  useEffect(() => {
    if (emailChecked && !loading && !user) {
      const emailParam = searchParams.get("email")
      const saved = localStorage.getItem("pending_verification_email")
      if (!emailParam && !saved) {
        router.push("/login")
      }
    }
  }, [emailChecked, loading, user, router, searchParams])

  async function handleResend() {
    if (!email.trim()) {
      setError("ইমেইল প্রবেশ করুন")
      return
    }
    setError("")
    setMessage("")
    setResending(true)
    try {
      const result = await resendVerification(email.trim())
      if (result.error) {
        setError(result.error)
      } else {
        setMessage("নতুন যাচাইকরণ লিংক পাঠানো হয়েছে। আপনার ইমেইল চেক করুন।")
      }
    } catch {
      setError("লিংক পুনরায় পাঠাতে ব্যর্থ হয়েছে।")
    } finally {
      setResending(false)
    }
  }

  return (
    <div className="container section-padding" style={{ maxWidth: 480, marginInline: "auto" }}>
      <SeoNoindex />
      <div className="page-header">
        <h1>ইমেইল যাচাই করুন</h1>
        <p>
          আমরা আপনার ইমেইলে একটি যাচাইকরণ <strong>লিংক</strong> পাঠিয়েছি।
          লিংকটিতে ক্লিক করলেই অ্যাকাউন্ট চালু হয়ে যাবে।
        </p>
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

      <div style={{ padding: "var(--sp-4)", background: "#f8f9fa", border: "1px solid #e2e8f0", borderRadius: "var(--radius)", marginBottom: "var(--sp-6)", fontSize: "0.9375rem", color: "#334155" }}>
        {email ? (
          <>
            লিংক পাঠানো হয়েছে: <strong>{email}</strong>
          </>
        ) : (
          "আপনার ইমেইল ঠিকানায় পাঠানো লিংকটি খুলুন।"
        )}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "var(--sp-3)" }}>
        <button
          type="button"
          onClick={handleResend}
          disabled={resending}
          className="btn btn-secondary"
          style={{ width: "100%" }}
        >
          {resending ? "পাঠানো হচ্ছে..." : "লিংক পুনরায় পাঠান"}
        </button>

        <Link
          href="/login"
          className="btn btn-primary"
          style={{ width: "100%", textAlign: "center" }}
        >
          সাইন ইন পৃষ্ঠায় যান
        </Link>
      </div>

      <p style={{ textAlign: "center", marginTop: "var(--sp-4)", color: "var(--color-muted)", fontSize: "0.8125rem" }}>
        ইমেইল না পেলে স্প্যাম ফোল্ডার দেখুন। লিংকটি একই ব্রাউজারে খুললে সরাসরি সাইন ইন হয়ে যাবে।
      </p>
    </div>
  )
}
