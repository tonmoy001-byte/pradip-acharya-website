-- 004_payment_integrity.sql
-- Payment replay / event-dedupe hardening (Batch 2: H2 + M5).
--
-- 1. orders.payment_reference gets a UNIQUE partial index: one gateway
--    transaction can be the payment reference of at most one order, at the
--    database level, regardless of application races. Settlement already
--    binds transactions only through the attempt / payment_reference /
--    metadata attempt_id recorded at payment-session creation; this index
--    is the backstop that makes a replayed transaction fail instead of
--    settling a second order.
--
-- 2. payment_events dedupe moves from UNIQUE (provider, transaction) to
--    UNIQUE (provider, transaction, status). The old index meant a
--    "pending" event swallowed the later "completed" event for the same
--    transaction, and repeated verify polls could not be deduped per
--    verdict. The new index records each distinct verdict once.
--
-- Apply after 003_lock_admin_impls.sql, BEFORE or WITH the Batch 2 deploy:
--   Supabase SQL editor or psql as the schema owner.
-- The application code tolerates either index shape (it ignores 23505 on
-- event insert and treats a 23505 on the paid update as a replay), so
-- applying this first is safe.
--
-- If duplicate payment_reference values already exist, this migration
-- raises and changes nothing: reconcile those orders manually first
-- (they are exactly the replay/duplicate cases this index prevents).

do $$
declare
  v_dupes int;
begin
  select count(*)::int into v_dupes
    from (
      select payment_reference
        from public.orders
       where payment_reference is not null
       group by payment_reference
      having count(*) > 1
    ) d;
  if v_dupes > 0 then
    raise exception
      'orders.payment_reference has % duplicated value(s); reconcile before applying 004',
      v_dupes;
  end if;
end $$;

create unique index if not exists orders_payment_reference_key
  on public.orders (payment_reference)
  where payment_reference is not null;

-- Replace the (provider, transaction) dedupe with per-verdict dedupe.
-- Existing rows cannot violate the new index: the old one already
-- guaranteed at most one row per (provider, transaction).
drop index if exists public.payment_events_provider_provider_transaction_id_key;

create unique index if not exists payment_events_provider_txn_status_key
  on public.payment_events (provider, provider_transaction_id, status);

-- Verify afterwards:
--   select indexname, indexdef from pg_indexes
--    where schemaname = 'public'
--      and indexname in ('orders_payment_reference_key',
--                        'payment_events_provider_txn_status_key');
-- Both rows must exist, and payment_events_provider_provider_transaction_id_key
-- must be gone.
