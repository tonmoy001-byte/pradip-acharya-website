// lib/otp.ts
// Supabase Auth's email OTP length is project-configured (6–10 digits), not
// always 6. This project currently issues 8-digit codes, so the UI must not
// hardcode six boxes/inputs or the user cannot type the code they received.
//
// We render OTP_LENGTH boxes but accept anything from OTP_MIN_LENGTH up, so a
// project switched back to the 6-digit default keeps working with empty
// trailing boxes.

export const OTP_LENGTH = 8
export const OTP_MIN_LENGTH = 6

/** Keep digits only, capped at the longest code the project can issue. */
export function normalizeOtp(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, OTP_LENGTH)
}

export function isCompleteOtp(code: string): boolean {
  return code.length >= OTP_MIN_LENGTH && code.length <= OTP_LENGTH
}
