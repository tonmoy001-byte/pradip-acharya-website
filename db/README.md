# db/migrations

Ordered copies of the database function definitions and data updates that the
live database was built with. These are historical records from the original
InsForge deployment; the current Supabase schema is generated into
`db/supabase/001_schema.sql` by `scripts/build-supabase-schema.mjs`.

If the Supabase database ever needs rebuilding, run `db/supabase/001_schema.sql`
once on an empty `public` schema (Supabase SQL editor or `psql`), then run
`db/supabase/002_fix_guest_fulfillment.sql` (the snapshot predates migration
025 and would otherwise re-create a guest fulfillment bug).

- `001`–`007`: core RPCs (`is_admin`, book CRUD, order approve/reject).
- `008`: admin update-book fix.
- `009`: ebook-only migration.
- `010`: settings-encoding fix.
- `011`: `chhera-pushpo` description data update (history).
- `012`: `fulfill_paid_order` — creates download grants for paid ebook orders (idempotent, service-only).
- `013`: drops `approve_order_payment` and `reject_order_payment` (manual admin approval removed).
- `014`: `contact_rate_limits` table — persistent per-IP rate limit for the public contact form.

## SECURITY DEFINER contract

Every `SECURITY DEFINER` function must follow the same contract, or it is a
security bug:

1. **Admin functions** must call `PERFORM public.require_admin();` (or the
   equivalent guard) before touching any row.
2. **User functions** must check `auth.uid()` against the row they are
   touching (`user_id = auth.uid()`), and must never trust a caller-supplied
   user id.
3. **`search_path` must be set explicitly** (`SET search_path TO 'public'`)
   so a caller cannot supply a `schema` argument and reach another schema.
4. **EXECUTE is opt-in.** `db/supabase/001_schema.sql` revokes EXECUTE from
   `public`, `anon` and `authenticated`, then grants only the RPCs the app
   actually calls. Function bodies must also enforce the user/admin checks
   above — the grant is a second layer, not the only one.

Do not edit these legacy files — they record what was actually applied. New
changes go in a new numbered file (or in the schema generator).
