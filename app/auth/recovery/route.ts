// app/auth/recovery/route.ts
// Landing point for the password-reset email. Establishes the short-lived
// recovery session, then hands off to /reset-password.

import { handleAuthLink } from "@/lib/auth-confirm"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  return handleAuthLink(req, "/reset-password")
}
