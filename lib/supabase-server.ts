// lib/supabase-server.ts
// Server-side Supabase client for Next.js App Router.
//
// Reads the session from the request cookies. `setAll` is wrapped in a
// try/catch because Server Components cannot write cookies; token refresh in
// those renders is handled by the session-refresh proxy.
//
// ONLY import this in API routes, Server Actions and Server Components — NOT
// in Client Components.

import { cookies } from "next/headers"
import { createServerClient as createSSRServerClient } from "@supabase/ssr"
import { withCompat, type AppSupabaseClient } from "./supabase-compat"
import { supabaseAnonKey, supabaseUrl } from "./supabase-env"

export async function createServerClient(): Promise<AppSupabaseClient> {
  const cookieStore = await cookies()

  const client = createSSRServerClient(supabaseUrl(), supabaseAnonKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options)
          })
        } catch {
          // Called from a Server Component render: cookies are read-only.
          // The proxy refreshes the session on the next request instead.
        }
      },
    },
  })

  return withCompat(client)
}
