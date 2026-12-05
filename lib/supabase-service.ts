// lib/supabase-service.ts
// Service-role Supabase client — bypasses RLS.
//
// ONLY use this from server routes that are not acting on behalf of a signed-in
// customer, and only where the correctness of the flow depends on writing rows
// the caller's role cannot touch. Today that is the payment settlement path:
// `orders` has no non-admin UPDATE policy, so the verify/webhook handlers must
// escalate to mark a payment settled and release download grants.
//
// Never import this into a Client Component or a Server Component that renders
// customer-facing data — it would expose the ability to read and write every
// row in the database. The key is server-only and lives in .env.local.

import { createClient as createSupabaseClient } from "@supabase/supabase-js"
import { withCompat, type AppSupabaseClient } from "./supabase-compat"
import { supabaseServiceKey, supabaseUrl } from "./supabase-env"

let cached: AppSupabaseClient | null = null

export function createServiceClient(): AppSupabaseClient {
  const serviceKey = supabaseServiceKey()
  if (!serviceKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured")
  }
  if (!cached) {
    const client = createSupabaseClient(supabaseUrl(), serviceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    })
    cached = withCompat(client)
  }
  return cached
}
