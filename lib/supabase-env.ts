// lib/supabase-env.ts
// Centralised access to the Supabase project credentials.
//
// NEXT_PUBLIC_* values are public by design (they ship in the browser bundle).
// The service-role key is server-only and must never be imported into a Client
// Component.

/**
 * Supabase project URL, without a trailing slash.
 *
 * The Vercel Marketplace Supabase integration injects `SUPABASE_URL`; a manual
 * setup usually uses `NEXT_PUBLIC_SUPABASE_URL`. Accept either.
 */
export function supabaseUrl(): string {
  const value = (
    process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
  )?.trim()
  if (!value) throw new Error("NEXT_PUBLIC_SUPABASE_URL is not configured")
  return value.replace(/\/+$/, "")
}

/** Anon key. The integration calls it `SUPABASE_ANON_KEY`. */
export function supabaseAnonKey(): string {
  const value = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY
  )?.trim()
  if (!value) throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY is not configured")
  return value
}

/**
 * Service-role key. Bypasses RLS — server-only.
 * Returned as an empty string when unset so the service client can throw a
 * clear, route-local error instead of failing at module load.
 */
export function supabaseServiceKey(): string {
  return (
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_KEY?.trim() ||
    ""
  )
}
