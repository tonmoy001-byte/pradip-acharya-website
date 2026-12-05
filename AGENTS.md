<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- SUPABASE:START -->
## Supabase backend

This project uses [Supabase](https://supabase.com) for Postgres, authentication and file storage.

- **Clients:**
  - `lib/supabase-server.ts` — cookie-bound SSR client for API routes, Server Actions and Server Components.
  - `lib/supabase-service.ts` — service-role client that bypasses RLS. Server-only; never import it into a Client Component.
  - Auth mutations run as Server Actions, so there is no browser Supabase client.
- **Compatibility layer:** `lib/supabase-compat.ts` adds `client.database.from/rpc` and `client.auth.getCurrentUser()` on top of `@supabase/supabase-js`, so route handlers keep their existing call shape.
- **Credentials:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` live in `.env.local` and in Vercel environment variables. Never hardcode or commit keys.
- **Schema:** `db/supabase/001_schema.sql`; data import: `scripts/import-to-supabase.mjs`.

Key patterns:

- Database inserts take an array: `insert([{ ... }])`.
- Reference users with `auth.users(id)`; use `auth.uid()` in RLS policies.
- Storage buckets: `book-covers` (public) and `digital-books` (private).
<!-- SUPABASE:END -->
