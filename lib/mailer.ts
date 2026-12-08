// lib/mailer.ts
// Shared SMTP configuration for the site's own transactional mail (guest
// download links and the contact form). Server-only.
//
// Defaults keep the original Gmail setup working, but any SMTP relay can be
// used by setting:
//   SMTP_HOST  e.g. smtp.resend.com
//   SMTP_PORT  465 (implicit TLS) or 587 (STARTTLS)
//   SMTP_USER  e.g. resend
//   SMTP_PASS  the provider's API key / password
//   EMAIL_FROM the verified sender, e.g. "Pradipkumarwebsite" <no-reply@domain>
//
// GMAIL_USER / GMAIL_APP_PASSWORD remain supported as fallbacks.

import nodemailer, { type Transporter } from "nodemailer"

export interface MailConfig {
  host: string
  port: number
  secure: boolean
  user: string
  pass: string
  from: string
}

/** Returns null when no SMTP credentials are configured. */
export function mailConfig(): MailConfig | null {
  const user = process.env.SMTP_USER || process.env.GMAIL_USER
  const pass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD
  if (!user || !pass) return null

  const host = process.env.SMTP_HOST || "smtp.gmail.com"
  const port = Number(process.env.SMTP_PORT || 587)
  const secure = process.env.SMTP_SECURE
    ? process.env.SMTP_SECURE === "true"
    : port === 465
  const from = process.env.EMAIL_FROM || `"Pradipkumarwebsite" <${user}>`

  return { host, port, secure, user, pass, from }
}

export function createMailTransport(config: MailConfig): Transporter {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 10_000,
  })
}
