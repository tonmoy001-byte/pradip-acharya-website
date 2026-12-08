// lib/auth-confirm.ts
// Shared handler for Supabase email links (signup confirmation and password
// recovery). Supabase can send the browser here in two shapes:
//
//   ?code=...                       PKCE flow (default for @supabase/ssr)
//   ?token_hash=...&type=signup     "token hash" flow, works on any device
//                                   (requires a custom email template)
//
// Either way we exchange it for a session cookie, then redirect into the app.
// No one-time code is typed by the user.

import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { createServerClient } from "@supabase/ssr"
import type { EmailOtpType } from "@supabase/supabase-js"
import { supabaseAnonKey, supabaseUrl } from "@/lib/supabase-env"

/** Only allow same-origin relative paths. */
export function safeNextPath(raw: string | null, fallback: string): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return fallback
  return raw
}

export async function handleAuthLink(req: Request, defaultNext: string) {
  const url = new URL(req.url)
  const code = url.searchParams.get("code")
  const tokenHash = url.searchParams.get("token_hash")
  const type = url.searchParams.get("type")
  const next = safeNextPath(url.searchParams.get("next"), defaultNext)

  const cookieStore = await cookies()
  const supabase = createServerClient(supabaseUrl(), supabaseAnonKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          cookieStore.set(name, value, options)
        })
      },
    },
  })

  let failed = false
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    failed = Boolean(error)
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({
      type: type as EmailOtpType,
      token_hash: tokenHash,
    })
    failed = Boolean(error)
  } else {
    failed = true
  }

  if (failed) {
    const target = new URL("/login", url.origin)
    target.searchParams.set("authError", "link")
    return NextResponse.redirect(target)
  }

  return NextResponse.redirect(new URL(next, url.origin))
}
