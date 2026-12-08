# Deployment Checklist

Safe checklist for deploying the reviewed commit. Do not include secret values.

## Before deploy

1. Confirm the Git working tree is clean.
2. Run `npm run typecheck`.
3. Run `npm test`.
4. Run `npm run build`.
5. Run `git diff --check`.
6. Record the exact commit SHA to be deployed.

## Supabase project

The database, auth and storage live in a Supabase project created from the
Vercel Marketplace integration. Keep the generated `POSTGRES_*` connection
string in `.env.local` / a password manager; the app itself only needs the
three keys below.

```text
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
```

Apply the schema once on an empty project, then import the InsForge export:

```bash
node --env-file=.env.local scripts/apply-supabase-schema.mjs db/supabase/001_schema.sql
node --env-file=.env.local scripts/apply-supabase-schema.mjs db/supabase/002_fix_guest_fulfillment.sql --force
node --env-file=.env.local scripts/import-to-supabase.mjs
node --env-file=.env.local scripts/verify-supabase.mjs
```

`verify-supabase.mjs` also needs `POSTGRES_URL_NON_POOLING` (or `POSTGRES_URL`)
and reads the newest `backups/insforge-export-*` directory for row parity.

## Supabase Auth settings (dashboard, one time)

Open the Supabase dashboard for the project and set:

1. **Authentication → URL Configuration**
   - Site URL: `https://pradipuponnash.com`
   - Redirect URLs: `https://pradipuponnash.com/**`,
     `https://www.pradipuponnash.com/**`
2. **Authentication → Emails → SMTP** — configured for **Resend**:
   - host `smtp.resend.com`, port `465`
   - user `resend`, password = Resend API key (sending access)
   - sender `no-reply@pradipuponnash.com`, name `Pradip Kumar Acharya`
   - Supabase email rate limit raised to 30/hour
   - The domain is verified in Resend (a send from `no-reply@pradipuponnash.com`
     returns `200`). The app's own mail uses the same relay through
     `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `EMAIL_FROM`.
3. **Authentication → Emails → Templates** — the app uses the **link** in the
   email (no typed code). Two options:
   - Keep the default templates (`{{ .ConfirmationURL }}`). Works when the
     link is opened in the same browser that signed up (the PKCE verifier
     cookie must still exist).
   - Recommended for links opened on another device: point the templates at
     the token-hash endpoints, which need no local cookie:
     - *Confirm signup*:
       `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`
     - *Reset password*:
       `{{ .SiteURL }}/auth/recovery?token_hash={{ .TokenHash }}&type=recovery`

   The link exchanges into a session at `/auth/confirm` or `/auth/recovery`
   and redirects to `/account` or `/reset-password`.
4. **Imported users** — the InsForge export contained no password hashes, so
   `scripts/import-to-supabase.mjs` created every migrated account with a
   random password. Those users must reset their password (or an admin must
   set one) before they can sign in.

## Production runtime variables

Confirm these exist in the runtime that actually runs Next.js. Report only
configured/missing; never print values.

```text
APP_URL
NEXT_PUBLIC_SITE_URL
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
NAGORIKPAY_API_KEY
NAGORIKPAY_BASE_URL
NAGORIKPAY_WEBHOOK_SECRET
SMTP_HOST
SMTP_PORT
SMTP_USER
SMTP_PASS
EMAIL_FROM
GMAIL_USER
GMAIL_APP_PASSWORD
GUEST_RATE_LIMIT_SALT
CONTACT_RATE_LIMIT_SALT
```

Expected public values:

```text
APP_URL=https://pradipuponnash.com
NEXT_PUBLIC_SITE_URL=https://pradipuponnash.com
NAGORIKPAY_BASE_URL=https://secure-pay.nagorikpay.com/api/payment
```

Check the Vercel project without printing secrets:

```bash
vercel env ls --project website
```

## Email provider

- The application uses the SMTP relay configured in `lib/mailer.ts`
  (`SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `EMAIL_FROM`).
- `GMAIL_USER` / `GMAIL_APP_PASSWORD` only act as a fallback when the
  `SMTP_*` variables are absent.
- Supabase Auth has its own SMTP settings (see above); point both at the same
  relay so guests receive order links and customers receive confirmation and
  password-reset mail.

## Rate-limit salts

Generate separately; never commit them:

```bash
openssl rand -hex 32
```

Store the result as `GUEST_RATE_LIMIT_SALT` and `CONTACT_RATE_LIMIT_SALT`.

## Deploy

1. Push the reviewed commit; Vercel builds the `website` project from `master`.
2. Record the deployed commit SHA.
3. Verify public routes:
   - `/`
   - `/books`, `/novels`, `/book/chhera-pushpo`
   - `/checkout`
   - `/payment/success`
   - `/guest/recover`
   - `/api/payment/verify` returns validation error without transaction ID
   - `/api/payment/webhook` accepts only POST
4. Verify `www` handling separately:
   - `curl -I https://www.pradipuponnash.com/`
   - Expected: `200` or `301` to `https://pradipuponnash.com/`
5. Perform a controlled owner/test payment only after all checks pass.

## Do not

- Do not print or commit secrets.
- Do not re-run `001_schema.sql` on a database that already has data.
- Do not create a real customer order for verification.
- Do not claim production payment works unless a controlled payment was actually performed.
