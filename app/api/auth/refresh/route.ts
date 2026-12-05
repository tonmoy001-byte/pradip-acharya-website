// app/api/auth/refresh/route.ts
// Refreshes the Supabase session from the refresh-token cookie.
// The @supabase/ssr browser client performs its own refresh, so this endpoint is
// only needed for clients that call it explicitly.

import { NextResponse } from "next/server"
import { createServerClient } from "@/lib/supabase-server"

export const dynamic = "force-dynamic"

export async function POST() {
  try {
    const client = await createServerClient()
    const { data, error } = await client.auth.refreshSession()
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 401 })
    }
    return NextResponse.json({ ok: true, user: data.user ?? null })
  } catch (err) {
    console.error("[auth/refresh]", err instanceof Error ? err.message : err)
    return NextResponse.json({ error: "Refresh failed" }, { status: 500 })
  }
}
