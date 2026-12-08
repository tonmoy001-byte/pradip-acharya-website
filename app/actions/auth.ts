// app/actions/auth.ts
// Server actions for authentication, backed by Supabase Auth.
//
// Sessions live in cookies managed by @supabase/ssr, so every mutation runs on
// the server and the browser never sees a password or a refresh token.

"use server"

import { cookies } from "next/headers"
import { createServerClient } from "@supabase/ssr"
import { createClient as createSupabaseClient } from "@supabase/supabase-js"
import { validatePassword } from "@/lib/password-policy"
import { supabaseAnonKey, supabaseUrl } from "@/lib/supabase-env"
import { createServerClient as createAppServerClient } from "@/lib/supabase-server"

/** SSR auth client that can read and write the session cookies. */
async function createAuthClient() {
  const cookieStore = await cookies()
  return createServerClient(supabaseUrl(), supabaseAnonKey(), {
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
          // Server Components cannot write cookies; the proxy refreshes instead.
        }
      },
    },
  })
}

function siteOrigin(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL || process.env.APP_URL || ""
  return raw.trim().replace(/\/+$/, "")
}

async function saveProfileName(userId: string, name: string) {
  try {
    const client = await createAppServerClient()
    const { data: existing } = await client.database
      .from("profiles")
      .select("user_id")
      .eq("user_id", userId)
      .maybeSingle()

    if (existing) {
      await client.database.from("profiles").update({ display_name: name }).eq("user_id", userId)
    } else {
      await client.database.from("profiles").insert([{ user_id: userId, display_name: name }])
    }
  } catch (e) {
    console.error("[auth] Failed to save profile name:", e)
  }
}

export async function signIn(email: string, password: string) {
  try {
    const auth = await createAuthClient()
    const { data, error } = await auth.auth.signInWithPassword({ email, password })
    if (error) return { error: error.message || "Sign in failed" }
    return { user: data.user ?? null }
  } catch (e: unknown) {
    console.error("[auth] signIn exception:", e instanceof Error ? e.message : e)
    return { error: "Server error during sign in" }
  }
}

export async function signUp(email: string, password: string, name?: string) {
  try {
    const passwordError = validatePassword(password)
    if (passwordError) return { error: passwordError }

    const auth = await createAuthClient()
    const origin = siteOrigin()
    const { data, error } = await auth.auth.signUp({
      email,
      password,
      options: {
        data: name ? { name } : undefined,
        emailRedirectTo: origin ? `${origin}/auth/confirm` : undefined,
      },
    })

    if (error) {
      // Supabase's built-in sender allows only a couple of messages per hour;
      // show that in Bengali instead of the raw English error.
      if (/rate limit|too many requests/i.test(error.message || "")) {
        return {
          error:
            "এখন ইমেইল পাঠানোর সীমা শেষ। কিছুক্ষণ পরে আবার চেষ্টা করুন, অথবা ইতিমধ্যে অ্যাকাউন্ট থাকলে সাইন ইন করুন।",
        }
      }
      return { error: error.message || "Sign up failed" }
    }

    // When email confirmation is enabled, signUp returns a user but no session.
    if (!data.session) {
      // Supabase deliberately hides whether an address is registered: for an
      // existing account it returns a user with an empty identities array and
      // sends NO email. Showing "link sent" there is a lie that sends people to
      // a mailbox that will never receive anything.
      if (Array.isArray(data.user?.identities) && data.user.identities.length === 0) {
        return {
          error:
            "এই ইমেইল দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট আছে, নতুন অ্যাকাউন্ট তৈরি হয়নি। সাইন ইন করুন; পাসওয়ার্ড মনে না থাকলে ‘পাসওয়ার্ড ভুলে গেছেন’ দিয়ে নতুন পাসওয়ার্ড সেট করুন।",
        }
      }
      return {
        requireEmailVerification: true,
        message:
          "অ্যাকাউন্ট তৈরি হয়েছে। আপনার ইমেইলে একটি যাচাইকরণ লিংক পাঠানো হয়েছে। লিংকটিতে ক্লিক করুন।",
      }
    }

    if (name && data.user?.id) {
      await saveProfileName(data.user.id, name)
    }

    return { user: data.user ?? null, message: "অ্যাকাউন্ট তৈরি হয়েছে।" }
  } catch (e: unknown) {
    console.error("[auth] signUp exception:", e instanceof Error ? e.message : e)
    return { error: "Server error during sign up" }
  }
}

export async function signOut() {
  try {
    const auth = await createAuthClient()
    const { error } = await auth.auth.signOut()
    if (error) return { error: error.message || "Sign out failed" }
    return {}
  } catch (e: unknown) {
    console.error("[auth] signOut exception:", e instanceof Error ? e.message : e)
    return { error: "Server error during sign out" }
  }
}

export async function verifyEmailAction(email: string, otp: string, name?: string) {
  try {
    const auth = await createAuthClient()
    const { data, error } = await auth.auth.verifyOtp({
      email,
      token: otp,
      type: "signup",
    })

    if (error) return { error: error.message || "Verification failed" }

    if (name && data.user?.id) {
      await saveProfileName(data.user.id, name)
    }

    return { user: data.user ?? null, success: true }
  } catch (e: unknown) {
    console.error("[auth] verifyEmail exception:", e instanceof Error ? e.message : e)
    return { error: "Server error during verification" }
  }
}

export async function resendVerification(email: string) {
  try {
    const auth = await createAuthClient()
    const origin = siteOrigin()
    const { error } = await auth.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: origin ? `${origin}/auth/confirm` : undefined },
    })
    if (error) {
      console.error("[auth] resend failed:", error.message)
      return { error: "Failed to resend verification email" }
    }
    return { success: true }
  } catch (e: unknown) {
    console.error("[auth] resend exception:", e instanceof Error ? e.message : e)
    return { error: "Server error" }
  }
}

export async function sendResetPasswordEmail(email: string) {
  try {
    const auth = await createAuthClient()
    const origin = siteOrigin()
    const { error } = await auth.auth.resetPasswordForEmail(email, {
      redirectTo: origin ? `${origin}/auth/recovery` : undefined,
    })
    if (error) {
      console.error("[auth] reset-send failed:", error.message)
      return { error: error.message || "Failed to send reset email" }
    }
    return { success: true }
  } catch (e: unknown) {
    console.error("[auth] reset-send exception:", e instanceof Error ? e.message : e)
    return { error: "Server error" }
  }
}

export async function resetPassword(
  newPassword: string,
  token: string,
  refreshToken?: string,
) {
  try {
    const passwordError = validatePassword(newPassword)
    if (passwordError) return { error: passwordError }

    // Preferred path: the recovery session established by verifyOtp.
    const auth = await createAuthClient()
    const { data: sessionData } = await auth.auth.getSession()
    if (sessionData.session) {
      const { error } = await auth.auth.updateUser({ password: newPassword })
      if (error) {
        console.error("[auth] reset failed:", error.message)
        return { error: error.message || "পাসওয়ার্ড রিসেট ব্যর্থ হয়েছে" }
      }
      return { success: true }
    }

    // Fallback: a recovery link delivered both tokens in the URL hash.
    if (token && refreshToken && token.split(".").length === 3) {
      const temp = createSupabaseClient(supabaseUrl(), supabaseAnonKey(), {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      })
      const { error: setError } = await temp.auth.setSession({
        access_token: token,
        refresh_token: refreshToken,
      })
      if (setError) return { error: setError.message || "রিসেট সেশন পাওয়া যায়নি" }

      const { error } = await temp.auth.updateUser({ password: newPassword })
      if (error) {
        console.error("[auth] reset (token) failed:", error.message)
        return { error: error.message || "পাসওয়ার্ড রিসেট ব্যর্থ হয়েছে" }
      }
      return { success: true }
    }

    return { error: "রিসেট লিংকটি মেয়াদোত্তীর্ণ। আবার লিংক পাঠান।" }
  } catch (e: unknown) {
    console.error("[auth] reset exception:", e instanceof Error ? e.message : e)
    return { error: "Server error" }
  }
}
