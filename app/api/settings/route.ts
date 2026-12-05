// app/api/settings/route.ts
// Public read of site_settings via the get_site_settings() RPC.

import { NextResponse } from "next/server"

export async function GET() {
  try {
    const baseUrl = (
      process.env.NEXT_PUBLIC_SUPABASE_URL ??
      process.env.SUPABASE_URL ??
      ""
    ).replace(/\/+$/, "")
    const anonKey =
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY ?? ""
    const res = await fetch(`${baseUrl}/rest/v1/rpc/get_site_settings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
      },
      body: "{}",
    })
    const data = await res.json()
    return NextResponse.json(data)
  } catch {
    return NextResponse.json({})
  }
}
