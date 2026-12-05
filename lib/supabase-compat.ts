// lib/supabase-compat.ts
// A thin compatibility layer over @supabase/supabase-js.
//
// The route handlers in this app were written against a client shape of
//   client.database.from(...) / client.database.rpc(...) / client.storage.from(...)
//   client.auth.getCurrentUser()
// Supabase exposes the same PostgREST and Storage builders as
//   client.from(...) / client.rpc(...) / client.storage.from(...)
// so we only need to add the `database` namespace and a `getCurrentUser`
// convenience method. Keeping that shape means the ~40 API routes did not have
// to be rewritten during the provider migration.

import type { SupabaseClient, User, AuthError } from "@supabase/supabase-js"

export type CurrentUserResult = {
  data: { user: User | null }
  error: (AuthError & { statusCode?: number }) | null
}

export type AppSupabaseClient = SupabaseClient & {
  database: {
    from: SupabaseClient["from"]
    rpc: SupabaseClient["rpc"]
  }
  auth: SupabaseClient["auth"] & {
    getCurrentUser: () => Promise<CurrentUserResult>
  }
}

function normalizeAuthError(error: AuthError): AuthError & { statusCode?: number } {
  // The rest of the app classifies auth failures with `statusCode`.
  return Object.assign(error, { statusCode: (error as { status?: number }).status ?? 401 })
}

/**
 * Wrap a Supabase client with the small compatibility surface described above.
 *
 * A Proxy is used (rather than copying methods) because the auth client keeps
 * private state and its methods must be invoked with the original instance as
 * `this`.
 */
export function withCompat(client: SupabaseClient): AppSupabaseClient {
  const database = {
    from: client.from.bind(client),
    rpc: client.rpc.bind(client),
  }

  // Validate the session against the Auth server (not just the cookie) before
  // reporting a user. A missing session is `{ user: null, error: null }` so the
  // callers can distinguish "signed out" (401) from "auth service down" (500).
  const getCurrentUser = async (): Promise<CurrentUserResult> => {
    const { data: sessionData, error: sessionError } = await client.auth.getSession()
    if (sessionError) {
      return { data: { user: null }, error: normalizeAuthError(sessionError) }
    }
    if (!sessionData?.session) {
      return { data: { user: null }, error: null }
    }

    const { data, error } = await client.auth.getUser()
    if (error) {
      return { data: { user: null }, error: normalizeAuthError(error) }
    }
    return { data: { user: data.user ?? null }, error: null }
  }

  const auth = new Proxy(client.auth, {
    get(target, prop) {
      if (prop === "getCurrentUser") return getCurrentUser
      const value = Reflect.get(target, prop, target)
      return typeof value === "function" ? value.bind(target) : value
    },
  })

  return new Proxy(client, {
    get(target, prop) {
      if (prop === "database") return database
      if (prop === "auth") return auth
      const value = Reflect.get(target, prop, target)
      return typeof value === "function" ? value.bind(target) : value
    },
  }) as AppSupabaseClient
}
