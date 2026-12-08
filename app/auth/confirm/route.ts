// app/auth/confirm/route.ts
// Landing point for the signup confirmation email (and any non-recovery
// Supabase email link). See lib/auth-confirm.ts.

import { handleAuthLink } from "@/lib/auth-confirm"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  return handleAuthLink(req, "/account")
}
