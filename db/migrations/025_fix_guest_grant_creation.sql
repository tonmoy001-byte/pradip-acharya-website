-- 025_fix_guest_grant_creation.sql
--
-- Root cause: the live download_grants table has an owner CHECK
--   grant_has_owner: (user_id IS NOT NULL) OR
--     (is_guest AND guest_token_hash IS NOT NULL AND expires_at IS NOT NULL)
-- and NOT-NULL-ish columns is_guest (default false) / guest_token_hash.
-- Migration 021's guest branch of fulfill_paid_order inserted with
-- user_id = NULL and never set is_guest / guest_token_hash / expires_at, so
-- every guest fulfillment failed with:
--   "new row for relation download_grants violates check constraint
--    grant_has_owner"
-- and no grant (and therefore no download button / no email) was produced.
--
-- This migration redefines fulfill_paid_order, changing ONLY the guest branch
-- so the insert satisfies the live constraint:
--   * is_guest        = true
--   * guest_token_hash = the order's guest (checkout) token hash
--   * expires_at      = 'infinity' (preserves the unlimited-download policy
--                      from 019; consume_guest_download does not enforce expiry)
--
-- The logged-in branch is preserved byte-for-byte.
--
-- Idempotent: ON CONFLICT DO NOTHING keeps re-runs safe. Applying this to an
-- already-fulfilled order is a no-op for existing grants.

BEGIN;

CREATE OR REPLACE FUNCTION public.fulfill_paid_order(
  p_order_id uuid,
  p_payment_reference text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  v_order record;
  v_item record;
  v_token text;
  v_grant_id uuid;
  v_created integer := 0;
  v_grants jsonb := '[]'::jsonb;
begin
  select * into v_order from orders where id = p_order_id for update;

  if not found then
    raise exception 'Order not found';
  end if;

  if v_order.payment_status <> 'paid' then
    raise exception 'Order is not paid (current status: %)', v_order.payment_status;
  end if;

  -- Preserve the ORIGINAL payment reference. Only fill it when missing.
  if v_order.payment_reference is null and p_payment_reference is not null then
    update orders
       set payment_reference = p_payment_reference,
           payment_method    = coalesce(payment_method, 'nagorikpay'),
           paid_at           = coalesce(paid_at, now()),
           updated_at        = now()
     where id = p_order_id;
  else
    update orders
       set paid_at    = coalesce(paid_at, now()),
           updated_at = now()
     where id = p_order_id;
  end if;

  -- Logged-in owner branch (byte-for-byte behaviour from 020/021).
  if v_order.user_id is not null then
    for v_item in
      select oi.id as item_id
      from order_items oi
      where oi.order_id = p_order_id
        and oi.delivery_type_snapshot = 'digital'
    loop
      if not exists (
        select 1 from download_grants dg
        where dg.order_item_id = v_item.item_id
          and dg.user_id = v_order.user_id
      ) then
        v_token := encode(gen_random_bytes(32), 'hex');

        insert into download_grants (
          order_id, order_item_id, user_id, token_hash,
          max_downloads, download_count, expires_at
        ) values (
          p_order_id, v_item.item_id, v_order.user_id,
          encode(sha256(v_token::bytea), 'hex'),
          NULL, 0, NULL
        )
        returning id into v_grant_id;

        v_created := v_created + 1;
        v_grants := v_grants || jsonb_build_object('order_item_id', v_item.item_id, 'grant_id', v_grant_id);
      end if;
    end loop;

    return jsonb_build_object(
      'order_id',      p_order_id,
      'payment_status','paid',
      'grants_created',v_created,
      'grants',        v_grants,
      'ready',         true
    );
  end if;

  -- Guest branch: user_id IS NULL, guest_token_hash IS NOT NULL.
  if v_order.guest_token_hash is not null then
    for v_item in
      select oi.id as item_id
      from order_items oi
      where oi.order_id = p_order_id
        and oi.delivery_type_snapshot = 'digital'
    loop
      v_grant_id := null;

      insert into download_grants (
        order_id, order_item_id, user_id, token_hash,
        max_downloads, download_count, expires_at,
        is_guest, guest_token_hash
      ) values (
        p_order_id, v_item.item_id, NULL,
        encode(sha256(gen_random_bytes(32)), 'hex'),
        NULL, 0, 'infinity'::timestamptz,
        true, v_order.guest_token_hash
      )
      on conflict do nothing
      returning id into v_grant_id;

      if v_grant_id is not null then
        v_created := v_created + 1;
        v_grants := v_grants || jsonb_build_object('order_item_id', v_item.item_id, 'grant_id', v_grant_id);
      end if;
    end loop;

    return jsonb_build_object(
      'order_id',      p_order_id,
      'payment_status','paid',
      'grants_created',v_created,
      'grants',        v_grants,
      'ready',         true
    );
  end if;

  raise exception 'Order has no owner';
end;
$function$;

-- Permissions: service-only, unchanged.
REVOKE ALL ON FUNCTION public.fulfill_paid_order(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fulfill_paid_order(uuid, text) FROM anon;
REVOKE ALL ON FUNCTION public.fulfill_paid_order(uuid, text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.fulfill_paid_order(uuid, text) TO project_admin;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- ===== Alternative (NOT applied above): replace the live constraint =====
-- The live grant_has_owner CHECK requires expires_at IS NOT NULL for guest
-- grants, but 019 made downloads unlimited and consume_guest_download never
-- enforces expiry, so the column is vestigial. If you prefer to drop that
-- requirement instead of writing 'infinity', run (in a separate migration):
--
--   ALTER TABLE public.download_grants DROP CONSTRAINT IF EXISTS grant_has_owner;
--   ALTER TABLE public.download_grants ADD CONSTRAINT grant_has_owner CHECK (
--     (user_id IS NOT NULL) OR (is_guest AND guest_token_hash IS NOT NULL)
--   );
--   -- and change the insert above to expires_at = NULL.
--
-- Trade-off: dropping the constraint removes a (currently unenforced) guard
-- and lets guest grants carry NULL expiry, matching logged-in grants exactly.
-- Keeping the constraint + 'infinity' leaves the guard in place and is the
-- smaller, more reversible change. Recommend keeping the constraint.
--
-- ===== ROLLBACK (commented) =====
-- BEGIN;
-- -- Restore 021 definition by re-running db/migrations/021_guest_checkout.sql
-- -- section 6, or apply the original guest-branch insert (expires_at NULL,
-- -- no is_guest / guest_token_hash) -- which will only succeed if the
-- -- constraint has been replaced per the alternative above.
-- COMMIT;