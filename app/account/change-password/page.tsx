// app/account/change-password/page.tsx
// Signed-in password change. No OTP: the server action updates the password
// through the existing session cookie.

"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/lib/auth"
import SeoNoindex from "@/components/SeoNoindex"
import PasswordInput from "@/components/PasswordInput"
import { resetPassword } from "@/app/actions/auth"
import { validatePassword } from "@/lib/password-policy"

function passwordStrength(password: string): number {
  if (!password) return 0
  let score = 0
  if (password.length >= 8) score++
  if (/[A-Za-z]/.test(password) && /\d/.test(password)) score++
  if (password.length >= 12 || /[^A-Za-z0-9]/.test(password)) score++
  return Math.min(score, 3)
}

export default function ChangePasswordPage() {
  const { user, loading: authLoading } = useAuth()
  const router = useRouter()

  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!authLoading && !user) router.push("/login")
  }, [authLoading, user, router])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError("")
    setMessage("")

    const passwordError = validatePassword(newPassword)
    if (passwordError) {
      setError(passwordError)
      return
    }
    if (newPassword !== confirmPassword) {
      setError("পাসওয়ার্ড মিলছে না")
      return
    }

    setSubmitting(true)
    try {
      const result = await resetPassword(newPassword, "")
      if (result.error) {
        setError(result.error)
      } else {
        setMessage("পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে।")
        setNewPassword("")
        setConfirmPassword("")
      }
    } catch {
      setError("একটি ত্রুটি ঘটেছে। আবার চেষ্টা করুন।")
    } finally {
      setSubmitting(false)
    }
  }

  if (authLoading) {
    return (
      <div className="container section-padding">
        <SeoNoindex />
        <p style={{ color: "var(--ink-muted)" }}>লোড হচ্ছে...</p>
      </div>
    )
  }

  if (!user) return null

  const strength = passwordStrength(newPassword)
  const strengthColors = ["var(--border)", "var(--terracotta)", "var(--terracotta)", "var(--green)"]
  const strengthLabels = ["", "দুর্বল", "মাঝারি", "শক্তিশালী"]

  return (
    <div>
      <SeoNoindex />
      <div style={{ maxWidth: 672, margin: "0 auto" }}>
        <nav aria-label="breadcrumb" style={{ fontSize: "0.8125rem", color: "var(--ink-muted)", marginBottom: "var(--sp-2)" }}>
          অ্যাকাউন্ট / পাসওয়ার্ড পরিবর্তন
        </nav>
        <div style={{ marginBottom: "var(--sp-6)" }}>
          <h1 style={{ fontSize: "1.5rem", fontWeight: 600, lineHeight: 1.3, margin: 0 }}>
            পাসওয়ার্ড পরিবর্তন
          </h1>
          <p style={{ fontSize: "0.9375rem", color: "var(--ink-muted)", marginTop: "var(--sp-1)", lineHeight: 1.6 }}>
            আপনার অ্যাকাউন্টের পাসওয়ার্ড নিরাপদে আপডেট করুন
          </p>
        </div>

        <div
          style={{
            background: "var(--white)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-lg, 1rem)",
            boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
            padding: "var(--sp-6)",
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", gap: "var(--sp-4)", marginBottom: "var(--sp-5)" }}>
            <div
              aria-hidden="true"
              style={{
                width: 48,
                height: 48,
                borderRadius: "50%",
                background: "rgba(196, 93, 58, 0.1)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--terracotta)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
            </div>
            <div>
              <h2 style={{ fontSize: "1.0625rem", fontWeight: 600, margin: 0, lineHeight: 1.4 }}>
                আপনার পাসওয়ার্ড নিরাপদ রাখুন
              </h2>
              <p style={{ fontSize: "0.875rem", color: "var(--ink-muted)", marginTop: "var(--sp-1)", lineHeight: 1.6, maxWidth: 480 }}>
                নতুন পাসওয়ার্ড দিন। আপনার বর্তমান লগইন সেশন দিয়েই পরিবর্তন হয়ে যাবে।
              </p>
            </div>
          </div>

          <div aria-live="polite" style={{ minHeight: "1.25rem", marginBottom: "var(--sp-4)" }}>
            {error && (
              <div role="alert" style={{ padding: "var(--sp-3) var(--sp-4)", background: "rgba(192, 57, 43, 0.06)", border: "1px solid rgba(192, 57, 43, 0.25)", borderRadius: "var(--radius-md, 0.5rem)", color: "#991b1b", fontSize: "0.875rem", display: "flex", alignItems: "center", gap: "var(--sp-2)" }}>
                <span aria-hidden="true">⚠</span> {error}
              </div>
            )}
            {message && !error && (
              <div role="status" style={{ padding: "var(--sp-3) var(--sp-4)", background: "rgba(74, 103, 65, 0.08)", border: "1px solid rgba(74, 103, 65, 0.25)", borderRadius: "var(--radius-md, 0.5rem)", color: "var(--green)", fontSize: "0.875rem", display: "flex", alignItems: "center", gap: "var(--sp-2)" }}>
                <span aria-hidden="true">✓</span> {message}
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit}>
            <div className="form-group" style={{ marginBottom: "var(--sp-4)" }}>
              <label className="form-label" htmlFor="cp-new" style={{ fontSize: "0.875rem", fontWeight: 500 }}>
                নতুন পাসওয়ার্ড
              </label>
              <PasswordInput
                id="cp-new"
                value={newPassword}
                onChange={setNewPassword}
                required
                minLength={8}
                autoComplete="new-password"
              />
            </div>

            <div className="form-group" style={{ marginBottom: "var(--sp-4)" }}>
              <label className="form-label" htmlFor="cp-confirm" style={{ fontSize: "0.875rem", fontWeight: 500 }}>
                নতুন পাসওয়ার্ড নিশ্চিত করুন
              </label>
              <PasswordInput
                id="cp-confirm"
                value={confirmPassword}
                onChange={setConfirmPassword}
                required
                minLength={8}
                autoComplete="new-password"
              />
            </div>

            {newPassword && (
              <div style={{ marginBottom: "var(--sp-5)" }}>
                <div style={{ display: "flex", gap: 4 }}>
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      style={{
                        flex: 1,
                        height: 4,
                        borderRadius: 2,
                        background: strength >= i ? strengthColors[strength] : "var(--border)",
                      }}
                    />
                  ))}
                </div>
                <div style={{ fontSize: "0.75rem", color: "var(--ink-muted)", marginTop: "var(--sp-1)" }}>
                  {strengthLabels[strength]}
                </div>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
              style={{ width: "100%", height: 46, borderRadius: "var(--radius-md, 0.5rem)", fontWeight: 500 }}
            >
              {submitting ? "পরিবর্তন হচ্ছে..." : "পাসওয়ার্ড পরিবর্তন করুন"}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
