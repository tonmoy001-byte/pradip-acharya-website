# প্রদীপ কুমার আচার্য্য — Bengali ebook store

Next.js 16 (App Router) + React 19 + Supabase (Postgres, Auth, Storage) storefront for
Bengali social novels as digital ebooks (PDF). Live site:
`https://pradipuponnash.com`.

## Getting started

```bash
npm ci
npm run dev        # http://localhost:3000
```

## Environment

Copy `.env.example` to `.env.local` and fill in real values. Never commit
`.env.local`. Required for tests and local runs:

- `NEXT_PUBLIC_SITE_URL` — canonical public origin (only change needed for a custom domain)
- `APP_URL` — server-side public origin used for NagorikPay redirect/webhook URLs and guest email exchange links (production: https://pradipuponnash.com; local: http://localhost:3000). Required; app fails fast if missing or localhost in production.
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` — Supabase project credentials
- `NAGORIKPAY_API_KEY`, `NAGORIKPAY_BASE_URL`, `NAGORIKPAY_WEBHOOK_SECRET` — payment gateway
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` — SMTP relay for contact-form mail and guest download delivery (server-only). Resend: `smtp.resend.com`, `465`, `resend`, the Resend API key, `"Pradipkumarwebsite" <no-reply@pradipuponnash.com>`
- `GMAIL_USER`, `GMAIL_APP_PASSWORD` — legacy Gmail fallback used when the `SMTP_*` variables are absent
- `GUEST_RATE_LIMIT_SALT`, `CONTACT_RATE_LIMIT_SALT` — rate-limiting salts
- `NEXT_PUBLIC_SUPPORT_EMAIL`, `NEXT_PUBLIC_WHATSAPP_NUMBER`, `NEXT_PUBLIC_GA_ID` — optional, empty until the owner provides them

## Checks

```bash
npm test            # vitest run (reads SUPABASE credentials or test defaults)
npm run typecheck   # tsc --noEmit
npm run build && npm start
```

No ESLint is configured; typecheck + tests + build are the quality gates.

## Payments

Flow: `/checkout` → `/api/orders` → `/api/payment/create` → NagorikPay gateway → `/payment/success` → `/api/payment/verify`; webhook in parallel at `/api/payment/webhook`.

Statuses handled:
- `COMPLETED` / `SUCCESS` → `paid` → order marked paid, grants issued immediately
- `PENDING` → `payment_review` → polls `/api/payment/verify` every 5s (max 2min); second webhook completes it
- `ERROR` / unknown → `failed` or verification error page (never shows as paid)

`fulfill_paid_order` (migration `012`) creates `download_grants` for each digital `order_item`; idempotent and callable by service client.

Email delivery uses SMTP (`lib/mailer.ts`). Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `EMAIL_FROM` in the runtime that actually runs the Next.js application (Resend: `smtp.resend.com:465`, user `resend`, password = API key, sender on the verified domain). `GMAIL_USER` / `GMAIL_APP_PASSWORD` still work as a fallback. Supabase Auth SMTP should point at the same relay so signup verification and password-reset mail is delivered reliably.

Testing a signed webhook locally:
```bash
node -e "
const crypto = require('crypto')
const ts = Math.floor(Date.now()/1000)
const body = 'transactionId=TEST123&status=completed'
const secret = process.env.NAGORIKPAY_WEBHOOK_SECRET
console.log(ts)
console.log('sha256=' + crypto.createHmac('sha256', secret).update(ts + '.' + body).digest('hex'))
"
# curl -X POST http://localhost:3000/api/payment/webhook \
#   -H "Content-Type: application/x-www-form-urlencoded" \
#   -H "X-NagorikPay-Timestamp: <ts>" \
#   -H "X-NagorikPay-Signature: sha256=<sig>" \
#   -d "transactionId=TEST123&status=completed"
```

Gor diagnostic: `node scripts/check-nagorikpay.mjs` (requires `NAGORIKPAY_API_KEY` and `SITE_URL`).

## Deployment

Deploys are handled automatically by Vercel on git push to `master`.
Deployment checklist and verification steps: see `docs/deployment-checklist.md`.
SEO smoke checks: `node scripts/verify-seo.mjs`,
`node scripts/verify-structured-data.mjs`, `node scripts/smoke-test.mjs`
(all accept `SITE_URL` env, defaulting to the canonical host).
