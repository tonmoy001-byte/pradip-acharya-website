// proxy.ts
// Next.js 16 request proxy (formerly middleware).
//
// Two responsibilities:
//   1. Refresh the Supabase session so Server Components always render with an
//      up-to-date user. Server Components cannot write cookies, so the refresh
//      has to happen here.
//   2. Emit `X-Robots-Tag: noindex, nofollow` for every private or
//      transactional route.
//
// Why a header instead of a <meta> tag: several private screens
// (/verify, /payment/success, /my-downloads, /account/orders) are client
// components that use `useSearchParams` or gate on auth with early returns.
// Those pages ship no meaningful server HTML, so a <meta name="robots"> never
// reaches the crawler's initial fetch. A response header is emitted for every
// request regardless of how the body is rendered.
//
// robots.txt `Disallow` is deliberately not used as the substitute: a blocked
// URL can still be indexed as a bare link with no snippet. Blocking and
// noindexing are complementary, so both are sent.

import { NextResponse, type NextRequest } from "next/server"
import { createServerClient } from "@supabase/ssr"

/** Routes that must never appear in a search index. */
const PRIVATE_PREFIXES = [
  "/account",
  "/admin",
  "/checkout",
  "/payment",
  "/my-downloads",
  "/my-orders",
  "/login",
  "/logout",
  "/verify",
  "/forgot-password",
  "/reset-password",
  "/change-password",
  "/register",
  "/guest",
] as const

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  let response = NextResponse.next({ request })

  // Refresh the session when Supabase is configured. Guarded so a build or a
  // misconfigured environment cannot crash the proxy.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY
  if (url && anonKey) {
    const supabase = createServerClient(url, anonKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options)
          })
        },
      },
    })

    await supabase.auth.getUser()
  }

  const isPrivate = PRIVATE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  )
  const isApi = pathname === "/api" || pathname.startsWith("/api/")

  if (isPrivate || isApi) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive")
  }

  return response
}

export const config = {
  // Only private pages and APIs need the header, so the matcher stays narrow
  // and static assets, images and public routes skip the proxy entirely.
  matcher: [
    "/account/:path*",
    "/admin/:path*",
    "/checkout/:path*",
    "/payment/:path*",
    "/my-downloads/:path*",
    "/my-orders/:path*",
    "/api/:path*",
    "/login",
    "/logout",
    "/verify",
    "/forgot-password",
    "/reset-password",
    "/change-password",
    "/register",
    "/guest/:path*",
  ],
}
