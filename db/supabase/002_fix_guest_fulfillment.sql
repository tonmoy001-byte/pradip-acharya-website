-- 002_fix_guest_fulfillment.sql
--
-- The InsForge schema snapshot that 001_schema.sql was generated from predates
-- db/migrations/025_fix_guest_grant_creation.sql, so 001 re-created the older
-- guest branch of fulfill_paid_order. That branch inserts user_id = NULL without
-- is_guest / guest_token_hash / expires_at, which violates the live
-- download_grants.grant_has_owner CHECK and makes every guest fulfillment fail.
--
-- This file is the Supabase port of migration 025:
--   * guest grants get is_guest = true, guest_token_hash = order token hash,
--     expires_at = 'infinity' (downloads remain unlimited)
--   * search_path includes extensions (pgcrypto lives there on Supabase)
--   * EXECUTE stays service-role only
--
-- Apply after 001_schema.sql:
--   node --env-file=.env.local scripts/apply-supabase-schema.mjs db/supabase/002_fix_guest_fulfillment.sql --force

CREATE OR REPLACE FUNCTION public.fulfill_paid_order(
  p_order_id uuid,
  p_payment_reference text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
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

  -- Logged-in owner branch (unchanged).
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

      -- download_grants.guest_token_hash has a UNIQUE index, so every grant in
      -- a multi-item guest order needs its own value. It is never used for
      -- authorization (authorize_guest_download compares the ORDER token), only
      -- to satisfy grant_has_owner.
      insert into download_grants (
        order_id, order_item_id, user_id, token_hash,
        max_downloads, download_count, expires_at,
        is_guest, guest_token_hash
      ) values (
        p_order_id, v_item.item_id, NULL,
        encode(sha256(gen_random_bytes(32)), 'hex'),
        NULL, 0, 'infinity'::timestamptz,
        true,
        encode(sha256((v_order.guest_token_hash || ':' || v_item.item_id::text)::bytea), 'hex')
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

-- Service-only, unchanged.
revoke all on function public.fulfill_paid_order(uuid, text) from public;
revoke all on function public.fulfill_paid_order(uuid, text) from anon;
revoke all on function public.fulfill_paid_order(uuid, text) from authenticated;
grant execute on function public.fulfill_paid_order(uuid, text) to service_role;

notify pgrst, 'reload schema';
