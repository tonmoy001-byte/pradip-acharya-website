// scripts/smtp-test.mjs
// Checks the configured SMTP relay (Gmail by default, or any SMTP_HOST such as
// smtp.resend.com) without printing credentials.
//
//   node scripts/smtp-test.mjs                      # connection + auth check
//   node scripts/smtp-test.mjs you@example.com      # also send a test message

import fs from "node:fs"

const env = {}
for (const line of fs.readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line)
  if (m) {
    let value = m[2].trim()
    // Strip one pair of matching outer quotes, leaving inner quotes intact.
    const quoted = /^(["'])(.*)\1$/.exec(value)
    if (quoted) value = quoted[2]
    env[m[1]] = value
  }
}

const host = env.SMTP_HOST || "smtp.gmail.com"
const user = env.SMTP_USER || env.GMAIL_USER
const pass = env.SMTP_PASS || env.GMAIL_APP_PASSWORD
const from = env.EMAIL_FROM || `"Pradipkumarwebsite" <${user}>`

function info(label, v) {
  console.log(label, "set=", !!v, "len=", v ? v.length : 0, "hasWhitespace=", v ? /\s/.test(v) : false)
}
info("SMTP_HOST", host)
info("SMTP_USER", user)
info("SMTP_PASS", pass)
info("EMAIL_FROM", from)

if (!user || !pass) {
  console.error("No SMTP credentials in .env.local")
  process.exit(1)
}

const nodemailer = (await import("nodemailer")).default

const candidates = [
  { port: Number(env.SMTP_PORT || 465), secure: true, label: "465/tls" },
  { port: 587, secure: false, label: "587/starttls" },
]

for (const cfg of candidates) {
  const t = nodemailer.createTransport({
    host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 10000,
  })
  try {
    await t.verify()
    console.log(cfg.label, "=> SUCCESS")
    const to = process.argv[2]
    if (to) {
      const info = await t.sendMail({
        from,
        to,
        subject: "SMTP test — pradipuponnash.com",
        text: "If you can read this, the SMTP relay works.",
      })
      console.log("sent:", info.messageId)
    }
    break
  } catch (e) {
    console.log(cfg.label, "=> FAIL", "code=", e.code, "responseCode=", e.responseCode, "message=", String(e.message).replace(/\r?\n/g, " | ").slice(0, 200))
  }
}
