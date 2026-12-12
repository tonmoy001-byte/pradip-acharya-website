-- Generated for Supabase from db/schema-snapshot.sql.
-- Run in the Supabase SQL editor (or psql) as a role that owns public.
-- Safe to run once on an empty public schema.

create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;

grant usage on schema public to anon, authenticated, service_role;



-- sequences
CREATE SEQUENCE IF NOT EXISTS contact_rate_limits_id_seq START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 NO CYCLE;

CREATE SEQUENCE IF NOT EXISTS guest_checkout_rate_limits_id_seq START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 NO CYCLE;

-- tables
CREATE TABLE IF NOT EXISTS admin_memberships (user_id uuid NOT NULL DEFAULT gen_random_uuid(), granted_by uuid, created_at timestamptz DEFAULT now());

CREATE TABLE IF NOT EXISTS book_formats (id uuid NOT NULL DEFAULT gen_random_uuid(), book_id text NOT NULL, format_name text NOT NULL, delivery_type text NOT NULL, price numeric(10,2) NOT NULL, compare_at_price numeric(10,2), available boolean DEFAULT true, created_at timestamptz DEFAULT now());

CREATE TABLE IF NOT EXISTS books (id text NOT NULL DEFAULT gen_random_uuid(), title text NOT NULL, author text NOT NULL, category text NOT NULL, subcategory text NOT NULL, subcategory_slug text NOT NULL, description text NOT NULL, synopsis text, language text DEFAULT 'বাংলা'::text, publication_date date, publisher text, isbn text, pages integer, cover_primary text, cover_hover text, featured boolean DEFAULT false, is_new boolean DEFAULT false, trending boolean DEFAULT false, is_demo boolean DEFAULT false, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());

CREATE TABLE IF NOT EXISTS categories (id uuid NOT NULL DEFAULT gen_random_uuid(), name text NOT NULL, slug text NOT NULL, description text, parent_id uuid, sort_order integer DEFAULT 0, created_at timestamptz DEFAULT now());

CREATE TABLE IF NOT EXISTS contact_rate_limits (id bigint NOT NULL DEFAULT nextval('contact_rate_limits_id_seq'::regclass), ip_hash text NOT NULL, submitted_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS digital_assets (id uuid NOT NULL DEFAULT gen_random_uuid(), format_id uuid NOT NULL, storage_key text NOT NULL, version integer DEFAULT 1, file_size_bytes bigint, checksum text, active boolean DEFAULT true, created_at timestamptz DEFAULT now());

CREATE TABLE IF NOT EXISTS download_grants (id uuid NOT NULL DEFAULT gen_random_uuid(), order_id uuid NOT NULL, order_item_id uuid NOT NULL, user_id uuid, token_hash text NOT NULL, max_downloads integer DEFAULT 3, download_count integer NOT NULL DEFAULT 0, expires_at timestamptz, revoked_at timestamptz, created_at timestamptz DEFAULT now(), last_downloaded_at timestamptz, is_guest boolean NOT NULL DEFAULT false, guest_token_hash character(64));

CREATE TABLE IF NOT EXISTS guest_checkout_rate_limits (id bigint NOT NULL DEFAULT nextval('guest_checkout_rate_limits_id_seq'::regclass), ip_hash text NOT NULL, email_hash text NOT NULL, scope text NOT NULL DEFAULT 'order'::text, created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS order_items (id uuid NOT NULL DEFAULT gen_random_uuid(), order_id uuid NOT NULL, book_id text NOT NULL, format_id uuid NOT NULL, title_snapshot text NOT NULL, author_snapshot text NOT NULL, format_snapshot text NOT NULL, delivery_type_snapshot text NOT NULL, quantity integer NOT NULL, unit_price_snapshot numeric(10,2) NOT NULL, line_total numeric(10,2) NOT NULL, created_at timestamptz DEFAULT now());

CREATE TABLE IF NOT EXISTS orders (id uuid NOT NULL DEFAULT gen_random_uuid(), user_id uuid, payment_status text NOT NULL DEFAULT 'pending_payment'::text, fulfillment_status text NOT NULL DEFAULT 'not_applicable'::text, currency text NOT NULL DEFAULT 'BDT'::text, subtotal numeric(10,2) NOT NULL DEFAULT 0, delivery_charge numeric(10,2) NOT NULL DEFAULT 0, total numeric(10,2) NOT NULL DEFAULT 0, contact jsonb NOT NULL DEFAULT '{}'::jsonb, shipping_address jsonb, payment_method text, payment_reference text, receipt_storage_key text, created_at timestamptz DEFAULT now(), paid_at timestamptz, cancelled_at timestamptz, updated_at timestamptz DEFAULT now(), bkash_trx_id text, is_guest boolean NOT NULL DEFAULT false, guest_email text, guest_token_hash character(64), guest_email_token_hash text, delivery_email_claimed_at timestamptz, delivery_emailed_at timestamptz);

CREATE TABLE IF NOT EXISTS payment_attempts (id uuid NOT NULL DEFAULT gen_random_uuid(), order_id uuid NOT NULL, user_id uuid, book_id text, provider text NOT NULL DEFAULT 'nagorikpay'::text, provider_transaction_id text, provider_checkout_id text, status text NOT NULL, amount numeric(12,2) NOT NULL, currency text NOT NULL DEFAULT 'BDT'::text, payment_url text, duplicate_of_attempt_id uuid, raw_payload jsonb, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz, completed_at timestamptz);

CREATE TABLE IF NOT EXISTS payment_events (id uuid NOT NULL DEFAULT gen_random_uuid(), provider text NOT NULL, provider_transaction_id text NOT NULL, order_id uuid, status text NOT NULL, verified boolean DEFAULT false, actor_id uuid, raw_payload jsonb, received_at timestamptz DEFAULT now());

CREATE TABLE IF NOT EXISTS posts (id uuid NOT NULL DEFAULT gen_random_uuid(), title text NOT NULL, slug text NOT NULL, content text NOT NULL DEFAULT ''::text, excerpt text, cover_image text, author_name text DEFAULT 'প্রদীপ কুমার আচার্য্য'::text, post_type text NOT NULL DEFAULT 'blog'::text, status text NOT NULL DEFAULT 'draft'::text, tags text[] DEFAULT '{}'::text[], meta_title text, meta_description text, published_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());

CREATE TABLE IF NOT EXISTS profiles (user_id uuid NOT NULL, display_name text, created_at timestamptz DEFAULT now());

CREATE TABLE IF NOT EXISTS rate_limits (key text NOT NULL, window_start timestamptz NOT NULL, count integer NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS site_settings (key text NOT NULL, value jsonb NOT NULL, category text NOT NULL DEFAULT 'general'::text, updated_at timestamptz DEFAULT now());

-- primary keys
ALTER TABLE admin_memberships ADD CONSTRAINT admin_memberships_pkey PRIMARY KEY (user_id);

ALTER TABLE book_formats ADD CONSTRAINT book_formats_pkey PRIMARY KEY (id);

ALTER TABLE books ADD CONSTRAINT books_pkey PRIMARY KEY (id);

ALTER TABLE categories ADD CONSTRAINT categories_pkey PRIMARY KEY (id);

ALTER TABLE contact_rate_limits ADD CONSTRAINT contact_rate_limits_pkey PRIMARY KEY (id);

ALTER TABLE digital_assets ADD CONSTRAINT digital_assets_pkey PRIMARY KEY (id);

ALTER TABLE download_grants ADD CONSTRAINT download_grants_pkey PRIMARY KEY (id);

ALTER TABLE guest_checkout_rate_limits ADD CONSTRAINT guest_checkout_rate_limits_pkey PRIMARY KEY (id);

ALTER TABLE order_items ADD CONSTRAINT order_items_pkey PRIMARY KEY (id);

ALTER TABLE orders ADD CONSTRAINT orders_pkey PRIMARY KEY (id);

ALTER TABLE payment_attempts ADD CONSTRAINT payment_attempts_pkey PRIMARY KEY (id);

ALTER TABLE payment_events ADD CONSTRAINT payment_events_pkey PRIMARY KEY (id);

ALTER TABLE posts ADD CONSTRAINT posts_pkey PRIMARY KEY (id);

ALTER TABLE profiles ADD CONSTRAINT profiles_pkey PRIMARY KEY (user_id);

ALTER TABLE rate_limits ADD CONSTRAINT rate_limits_pkey PRIMARY KEY (key, window_start);

ALTER TABLE site_settings ADD CONSTRAINT site_settings_pkey PRIMARY KEY (key);

-- checks
ALTER TABLE book_formats ADD CONSTRAINT book_formats_check CHECK ((compare_at_price IS NULL) OR (compare_at_price >= price));

ALTER TABLE book_formats ADD CONSTRAINT book_formats_delivery_type_check CHECK (delivery_type = ANY (ARRAY['physical'::text, 'digital'::text]));

ALTER TABLE book_formats ADD CONSTRAINT book_formats_price_check CHECK (price >= (0)::numeric);

ALTER TABLE books ADD CONSTRAINT books_category_check CHECK (category = ANY (ARRAY['novels'::text, 'books'::text]));

ALTER TABLE download_grants ADD CONSTRAINT grant_has_owner CHECK ((user_id IS NOT NULL) OR (is_guest AND (guest_token_hash IS NOT NULL) AND (expires_at IS NOT NULL)));

ALTER TABLE order_items ADD CONSTRAINT order_items_quantity_check CHECK (quantity > 0);

ALTER TABLE orders ADD CONSTRAINT guest_email_lower CHECK ((guest_email IS NULL) OR (guest_email = lower(guest_email)));

ALTER TABLE orders ADD CONSTRAINT order_has_owner CHECK ((user_id IS NOT NULL) OR (is_guest AND (guest_token_hash IS NOT NULL) AND (guest_email IS NOT NULL)));

ALTER TABLE orders ADD CONSTRAINT orders_fulfillment_status_check CHECK (fulfillment_status = ANY (ARRAY['not_applicable'::text, 'pending'::text, 'shipped'::text, 'delivered'::text, 'returned'::text]));

ALTER TABLE orders ADD CONSTRAINT orders_payment_status_check CHECK (payment_status = ANY (ARRAY['pending_payment'::text, 'payment_review'::text, 'pending_verification'::text, 'paid'::text, 'refunded'::text, 'failed'::text]));

ALTER TABLE payment_attempts ADD CONSTRAINT payment_attempts_status_check CHECK (status = ANY (ARRAY['created'::text, 'pending'::text, 'paid'::text, 'failed'::text, 'expired'::text, 'duplicate'::text, 'refund_required'::text, 'refunded'::text]));

ALTER TABLE posts ADD CONSTRAINT posts_post_type_check CHECK (post_type = ANY (ARRAY['blog'::text, 'page'::text]));

ALTER TABLE posts ADD CONSTRAINT posts_status_check CHECK (status = ANY (ARRAY['draft'::text, 'published'::text, 'archived'::text]));

-- foreign keys
ALTER TABLE admin_memberships ADD CONSTRAINT admin_memberships_granted_by_fkey FOREIGN KEY (granted_by) REFERENCES auth.users (id);

ALTER TABLE admin_memberships ADD CONSTRAINT admin_memberships_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users (id) ON DELETE CASCADE;

ALTER TABLE book_formats ADD CONSTRAINT book_formats_book_id_fkey FOREIGN KEY (book_id) REFERENCES books (id) ON DELETE CASCADE;

ALTER TABLE categories ADD CONSTRAINT categories_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES categories (id);

ALTER TABLE digital_assets ADD CONSTRAINT digital_assets_format_id_fkey FOREIGN KEY (format_id) REFERENCES book_formats (id) ON DELETE CASCADE;

ALTER TABLE download_grants ADD CONSTRAINT download_grants_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE;

ALTER TABLE download_grants ADD CONSTRAINT download_grants_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES order_items (id) ON DELETE CASCADE;

ALTER TABLE download_grants ADD CONSTRAINT download_grants_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users (id) ON DELETE CASCADE;

ALTER TABLE order_items ADD CONSTRAINT order_items_book_id_fkey FOREIGN KEY (book_id) REFERENCES books (id);

ALTER TABLE order_items ADD CONSTRAINT order_items_format_id_fkey FOREIGN KEY (format_id) REFERENCES book_formats (id);

ALTER TABLE order_items ADD CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE;

ALTER TABLE orders ADD CONSTRAINT orders_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users (id) ON DELETE SET NULL;

ALTER TABLE payment_attempts ADD CONSTRAINT payment_attempts_book_id_fkey FOREIGN KEY (book_id) REFERENCES books (id);

ALTER TABLE payment_attempts ADD CONSTRAINT payment_attempts_duplicate_of_attempt_id_fkey FOREIGN KEY (duplicate_of_attempt_id) REFERENCES payment_attempts (id);

ALTER TABLE payment_attempts ADD CONSTRAINT payment_attempts_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE;

ALTER TABLE payment_attempts ADD CONSTRAINT payment_attempts_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users (id) ON DELETE CASCADE;

ALTER TABLE payment_events ADD CONSTRAINT payment_events_order_id_fkey FOREIGN KEY (order_id) REFERENCES orders (id);

ALTER TABLE profiles ADD CONSTRAINT profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users (id) ON DELETE CASCADE;

-- indexes
CREATE UNIQUE INDEX book_formats_book_id_format_name_key ON public.book_formats USING btree (book_id, format_name);

CREATE UNIQUE INDEX categories_slug_key ON public.categories USING btree (slug);

CREATE INDEX contact_rate_limits_ip_hash_submitted_at_idx ON public.contact_rate_limits USING btree (ip_hash, submitted_at);

CREATE UNIQUE INDEX digital_assets_format_id_version_key ON public.digital_assets USING btree (format_id, version);

CREATE UNIQUE INDEX download_grants_one_per_item_guest ON public.download_grants USING btree (order_item_id) WHERE (user_id IS NULL);

CREATE UNIQUE INDEX download_grants_one_per_item_user ON public.download_grants USING btree (order_item_id, user_id);

CREATE UNIQUE INDEX download_grants_token_hash_key ON public.download_grants USING btree (token_hash);

CREATE UNIQUE INDEX grants_guest_token_hash_idx ON public.download_grants USING btree (guest_token_hash) WHERE (guest_token_hash IS NOT NULL);

CREATE INDEX guest_checkout_rate_limits_email_idx ON public.guest_checkout_rate_limits USING btree (email_hash, scope, created_at);

CREATE INDEX guest_checkout_rate_limits_ip_idx ON public.guest_checkout_rate_limits USING btree (ip_hash, scope, created_at);

CREATE INDEX orders_guest_email_idx ON public.orders USING btree (guest_email) WHERE is_guest;

CREATE UNIQUE INDEX orders_guest_email_token_hash_key ON public.orders USING btree (guest_email_token_hash) WHERE (guest_email_token_hash IS NOT NULL);

CREATE UNIQUE INDEX orders_guest_token_hash_idx ON public.orders USING btree (guest_token_hash) WHERE (guest_token_hash IS NOT NULL);

CREATE UNIQUE INDEX orders_guest_token_hash_key ON public.orders USING btree (guest_token_hash) WHERE (guest_token_hash IS NOT NULL);

CREATE UNIQUE INDEX payment_attempts_one_active_per_order ON public.payment_attempts USING btree (order_id) WHERE (status = ANY (ARRAY['created'::text, 'pending'::text]));

CREATE UNIQUE INDEX payment_attempts_one_active_per_user_book ON public.payment_attempts USING btree (user_id, book_id) WHERE ((status = ANY (ARRAY['created'::text, 'pending'::text])) AND (book_id IS NOT NULL));

CREATE INDEX payment_attempts_order_id_idx ON public.payment_attempts USING btree (order_id);

CREATE UNIQUE INDEX payment_attempts_provider_txn_key ON public.payment_attempts USING btree (provider, provider_transaction_id) WHERE (provider_transaction_id IS NOT NULL);

CREATE INDEX payment_attempts_status_idx ON public.payment_attempts USING btree (status);

CREATE INDEX payment_attempts_user_id_idx ON public.payment_attempts USING btree (user_id);

CREATE UNIQUE INDEX payment_events_provider_txn_status_key ON public.payment_events USING btree (provider, provider_transaction_id, status);

CREATE UNIQUE INDEX orders_payment_reference_key ON public.orders USING btree (payment_reference) WHERE (payment_reference IS NOT NULL);

CREATE INDEX idx_posts_post_type ON public.posts USING btree (post_type);

CREATE INDEX idx_posts_slug ON public.posts USING btree (slug);

CREATE INDEX idx_posts_status ON public.posts USING btree (status);

CREATE UNIQUE INDEX posts_slug_key ON public.posts USING btree (slug);

CREATE INDEX idx_profiles_user_id ON public.profiles USING btree (user_id);

-- functions
CREATE OR REPLACE FUNCTION public.admin_create_book(p_title text, p_author text, p_category text, p_subcategory text, p_subcategory_slug text, p_description text, p_synopsis text, p_cover_primary text, p_cover_hover text, p_featured boolean, p_is_new boolean, p_trending boolean, p_is_demo boolean, p_formats jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  PERFORM public.require_admin();
  RETURN public.admin_create_book_impl(
    p_title, p_author, p_category, p_subcategory, p_subcategory_slug,
    p_description, p_synopsis, p_cover_primary, p_cover_hover,
    p_featured, p_is_new, p_trending, p_is_demo, p_formats
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_create_book_impl(p_title text, p_author text, p_category text, p_subcategory text, p_subcategory_slug text, p_description text, p_synopsis text, p_cover_primary text, p_cover_hover text, p_featured boolean, p_is_new boolean, p_trending boolean, p_is_demo boolean, p_formats jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_book_id text;
  v_fmt jsonb;
BEGIN
  PERFORM public.require_admin();

  INSERT INTO books (title, author, category, subcategory, subcategory_slug,
    description, synopsis, cover_primary, cover_hover, featured, is_new, trending, is_demo)
  VALUES (p_title, p_author, p_category, COALESCE(p_subcategory, ''), COALESCE(p_subcategory_slug, ''),
    COALESCE(p_description, ''), p_synopsis, p_cover_primary, p_cover_hover,
    COALESCE(p_featured, false), COALESCE(p_is_new, false),
    COALESCE(p_trending, false), COALESCE(p_is_demo, false))
  RETURNING id INTO v_book_id;

  IF p_formats IS NOT NULL THEN
    FOR v_fmt IN SELECT * FROM jsonb_array_elements(p_formats)
    LOOP
      INSERT INTO book_formats (book_id, format_name, price, compare_at_price, available, delivery_type)
      VALUES (v_book_id, v_fmt->>'name', (v_fmt->>'price')::numeric,
        NULLIF(v_fmt->>'compareAtPrice', '')::numeric,
        COALESCE((v_fmt->>'available')::boolean, true),
        COALESCE(v_fmt->>'delivery_type', 'physical'));
    END LOOP;
  END IF;

  RETURN v_book_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_create_post(p_title text, p_slug text, p_content text, p_excerpt text, p_cover_image text, p_post_type text, p_status text, p_tags text[], p_meta_title text, p_meta_description text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  PERFORM public.require_admin();
  RETURN public.admin_create_post_impl(
    p_title, p_slug, p_content, p_excerpt, p_cover_image,
    p_post_type, p_status, p_tags, p_meta_title, p_meta_description
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_create_post_impl(p_title text, p_slug text, p_content text, p_excerpt text, p_cover_image text, p_post_type text, p_status text, p_tags text[], p_meta_title text, p_meta_description text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_id UUID;
BEGIN
  PERFORM public.require_admin();

  INSERT INTO posts (title, slug, content, excerpt, cover_image, post_type, status, tags,
    meta_title, meta_description, author_name, published_at)
  VALUES (p_title, p_slug, COALESCE(p_content, ''), p_excerpt, p_cover_image,
    COALESCE(p_post_type, 'blog'), COALESCE(p_status, 'draft'),
    COALESCE(p_tags, '{}'), p_meta_title, p_meta_description,
    'প্রদীপ কুমার আচার্য্য',
    CASE WHEN p_status = 'published' THEN now() ELSE NULL END)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_delete_book(p_book_id text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  PERFORM public.require_admin();
  PERFORM public.admin_delete_book_impl(p_book_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_delete_book_impl(p_book_id text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_book_id text := p_book_id;
    v_order_count int;
    v_asset_count int;
BEGIN
  PERFORM public.require_admin();

    IF NOT EXISTS (SELECT 1 FROM books WHERE id = v_book_id) THEN
        RAISE EXCEPTION 'Book not found: %', v_book_id;
    END IF;

    SELECT COUNT(*) INTO v_order_count
    FROM order_items oi
    LEFT JOIN book_formats bf ON bf.id = oi.format_id
    WHERE oi.book_id = v_book_id OR bf.book_id = v_book_id;

    IF v_order_count > 0 THEN
        RAISE EXCEPTION 'Cannot delete book: % order(s) reference this book', v_order_count;
    END IF;

    SELECT COUNT(*) INTO v_asset_count
    FROM digital_assets da
    JOIN book_formats bf ON bf.id = da.format_id
    WHERE bf.book_id = v_book_id;

    IF v_asset_count > 0 THEN
        RAISE EXCEPTION 'Cannot delete book: % digital asset(s) exist for this book', v_asset_count;
    END IF;

    DELETE FROM book_formats WHERE book_id = v_book_id;
    DELETE FROM books WHERE id = v_book_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_delete_post(p_post_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  PERFORM public.require_admin();
  PERFORM public.admin_delete_post_impl(p_post_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_delete_post_impl(p_post_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  PERFORM public.require_admin();

  DELETE FROM posts WHERE id = p_post_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_update_book(p_book_id text, p_title text, p_author text, p_category text, p_subcategory text, p_subcategory_slug text, p_description text, p_synopsis text, p_cover_primary text, p_cover_hover text, p_featured boolean, p_is_new boolean, p_trending boolean, p_is_demo boolean, p_formats jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  PERFORM public.require_admin();
  PERFORM public.admin_update_book_impl(
    p_book_id, p_title, p_author, p_category, p_subcategory, p_subcategory_slug,
    p_description, p_synopsis, p_cover_primary, p_cover_hover,
    p_featured, p_is_new, p_trending, p_is_demo, p_formats
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_update_book_impl(p_book_id text, p_title text, p_author text, p_category text, p_subcategory text, p_subcategory_slug text, p_description text, p_synopsis text, p_cover_primary text, p_cover_hover text, p_featured boolean, p_is_new boolean, p_trending boolean, p_is_demo boolean, p_formats jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_fmt JSONB;
  v_book_id TEXT := p_book_id;
  v_name TEXT;
  v_existing_id UUID;
  v_kept_ids UUID[] := ARRAY[]::uuid[];
  v_order_count INT;
  v_row RECORD;
  v_updated INT;
BEGIN
  PERFORM public.require_admin();

  UPDATE books SET
    title = p_title, author = p_author, category = p_category,
    subcategory = p_subcategory, subcategory_slug = p_subcategory_slug,
    description = COALESCE(p_description, ''), synopsis = p_synopsis,
    cover_primary = p_cover_primary, cover_hover = p_cover_hover,
    featured = COALESCE(p_featured, false), is_new = COALESCE(p_is_new, false),
    trending = COALESCE(p_trending, false), is_demo = COALESCE(p_is_demo, false)
  WHERE id = v_book_id;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 0 THEN
    RAISE EXCEPTION 'Book not found: %', v_book_id;
  END IF;

  IF p_formats IS NULL THEN
    RETURN;
  END IF;

  FOR v_fmt IN SELECT * FROM jsonb_array_elements(p_formats)
  LOOP
    v_name := v_fmt->>'name';
    IF v_name IS NULL OR v_name = '' THEN
      CONTINUE;
    END IF;

    SELECT bf.id INTO v_existing_id
    FROM book_formats bf
    WHERE bf.book_id = v_book_id AND bf.format_name = v_name
    LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      UPDATE book_formats SET
        price = (v_fmt->>'price')::numeric,
        compare_at_price = NULLIF(v_fmt->>'compareAtPrice', '')::numeric,
        available = COALESCE((v_fmt->>'available')::boolean, true),
        delivery_type = COALESCE(v_fmt->>'delivery_type', 'physical')
      WHERE id = v_existing_id;
      v_kept_ids := array_append(v_kept_ids, v_existing_id);
      v_existing_id := NULL;
    ELSE
      INSERT INTO book_formats (book_id, format_name, price, compare_at_price, available, delivery_type)
      VALUES (
        v_book_id,
        v_name,
        (v_fmt->>'price')::numeric,
        NULLIF(v_fmt->>'compareAtPrice', '')::numeric,
        COALESCE((v_fmt->>'available')::boolean, true),
        COALESCE(v_fmt->>'delivery_type', 'physical')
      )
      RETURNING id INTO v_existing_id;
      v_kept_ids := array_append(v_kept_ids, v_existing_id);
      v_existing_id := NULL;
    END IF;
  END LOOP;

  FOR v_row IN
    SELECT bf.id, bf.format_name
    FROM book_formats bf
    WHERE bf.book_id = v_book_id
      AND NOT (bf.id = ANY (v_kept_ids))
  LOOP
    SELECT COUNT(*) INTO v_order_count
    FROM order_items oi
    WHERE oi.format_id = v_row.id;

    IF v_order_count > 0 THEN
      UPDATE book_formats SET available = false WHERE id = v_row.id;
    ELSE
      DELETE FROM book_formats WHERE id = v_row.id;
    END IF;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_update_post(p_post_id uuid, p_title text, p_slug text, p_content text, p_excerpt text, p_cover_image text, p_post_type text, p_status text, p_tags text[], p_meta_title text, p_meta_description text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  PERFORM public.require_admin();
  PERFORM public.admin_update_post_impl(
    p_post_id, p_title, p_slug, p_content, p_excerpt, p_cover_image,
    p_post_type, p_status, p_tags, p_meta_title, p_meta_description
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_update_post_impl(p_post_id uuid, p_title text, p_slug text, p_content text, p_excerpt text, p_cover_image text, p_post_type text, p_status text, p_tags text[], p_meta_title text, p_meta_description text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  PERFORM public.require_admin();

  UPDATE posts SET
    title = p_title, slug = p_slug, content = COALESCE(p_content, ''),
    excerpt = p_excerpt, cover_image = p_cover_image,
    post_type = COALESCE(p_post_type, 'blog'),
    status = COALESCE(p_status, 'draft'),
    tags = COALESCE(p_tags, '{}'),
    meta_title = p_meta_title, meta_description = p_meta_description,
    updated_at = now(),
    published_at = CASE
      WHEN p_status = 'published' AND published_at IS NULL THEN now()
      WHEN p_status = 'published' THEN published_at
      ELSE NULL
    END
  WHERE id = p_post_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_upsert_setting(p_key text, p_value jsonb, p_category text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  PERFORM public.require_admin();
  PERFORM public.admin_upsert_setting_impl(p_key, p_value, p_category);
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_upsert_setting_impl(p_key text, p_value jsonb, p_category text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  PERFORM public.require_admin();

  INSERT INTO site_settings (key, value, category, updated_at)
  VALUES (p_key, p_value, COALESCE(p_category, 'general'), now())
  ON CONFLICT (key) DO UPDATE SET value = p_value, category = COALESCE(p_category, site_settings.category), updated_at = now();
END;
$function$;

CREATE OR REPLACE FUNCTION public.approve_order_payment(p_order_id uuid, p_payment_reference text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_admin_id uuid := auth.uid();
  v_order record;
  v_event_id uuid;
  v_result jsonb;
  v_item record;
  v_token text;
  v_token_hash text;
  v_grant_id uuid;
  v_txn_id text;
BEGIN
  IF NOT is_admin(v_admin_id) THEN
    RAISE EXCEPTION 'Forbidden: not an admin';
  END IF;

  SELECT * INTO v_order
  FROM orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF v_order.payment_status = 'paid' AND v_order.payment_reference = p_payment_reference THEN
    SELECT jsonb_build_object(
      'order_id', v_order.id,
      'payment_status', v_order.payment_status,
      'message', 'Already approved'
    ) INTO v_result;
    RETURN v_result;
  END IF;

  IF v_order.payment_status NOT IN ('pending_payment', 'payment_review', 'pending_verification') THEN
    RAISE EXCEPTION 'Order cannot be approved in current status: %', v_order.payment_status;
  END IF;

  v_txn_id := COALESCE(NULLIF(p_payment_reference, ''), 'manual-' || p_order_id || '-' || extract(epoch from now())::bigint);

  INSERT INTO payment_events (provider, provider_transaction_id, order_id, status, verified, actor_id, raw_payload)
  VALUES ('manual', v_txn_id, p_order_id, 'approved', true, v_admin_id,
    jsonb_build_object('action', 'approve', 'admin_id', v_admin_id))
  ON CONFLICT (provider, provider_transaction_id) DO NOTHING
  RETURNING id INTO v_event_id;

  IF v_event_id IS NULL THEN
    SELECT jsonb_build_object(
      'order_id', v_order.id,
      'payment_status', v_order.payment_status,
      'message', 'Event already recorded'
    ) INTO v_result;
    RETURN v_result;
  END IF;

  UPDATE orders
  SET payment_status = 'paid',
      payment_reference = p_payment_reference,
      payment_method = 'manual',
      paid_at = now(),
      updated_at = now()
  WHERE id = p_order_id;

  IF v_order.user_id IS NOT NULL THEN
    FOR v_item IN
      SELECT oi.id as item_id, oi.format_id, oi.delivery_type_snapshot
      FROM order_items oi
      WHERE oi.order_id = p_order_id
        AND oi.delivery_type_snapshot = 'digital'
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM download_grants dg
        WHERE dg.order_item_id = v_item.item_id
          AND dg.user_id = v_order.user_id
      ) THEN
        v_token := encode(gen_random_bytes(32), 'hex');
        v_token_hash := encode(sha256(v_token::bytea), 'hex');

        INSERT INTO download_grants (
          order_id, order_item_id, user_id, token_hash, max_downloads, download_count, expires_at
        ) VALUES (
          p_order_id, v_item.item_id, v_order.user_id, v_token_hash, 5, 0,
          now() + interval '30 days'
        ) RETURNING id INTO v_grant_id;
      END IF;
    END LOOP;
  END IF;

  SELECT jsonb_build_object(
    'order_id', o.id,
    'payment_status', o.payment_status,
    'paid_at', o.paid_at,
    'message', 'Payment approved'
  )
  INTO v_result
  FROM orders o
  WHERE o.id = p_order_id;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.authorize_guest_download(p_grant_id uuid, p_order_id uuid, p_token_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_grant  record;
  v_order  record;
  v_asset  record;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT dg.*, oi.format_id, oi.title_snapshot
    INTO v_grant
    FROM download_grants dg
    JOIN order_items oi ON oi.id = dg.order_item_id
   WHERE dg.id = p_grant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF v_grant.user_id IS NOT NULL OR v_grant.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF v_grant.order_id <> p_order_id THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = v_grant.order_id;
  IF NOT FOUND
     OR v_order.user_id IS NOT NULL
     OR v_order.payment_status <> 'paid' THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(v_order.guest_token_hash = p_token_hash, false) IS NOT TRUE
     AND COALESCE(v_order.guest_email_token_hash = p_token_hash, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT da.* INTO v_asset
    FROM digital_assets da
   WHERE da.format_id = v_grant.format_id
     AND da.active = true
   LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  RETURN jsonb_build_object('storage_key', v_asset.storage_key, 'title', v_grant.title_snapshot);
END;
$function$;

CREATE OR REPLACE FUNCTION public.begin_guest_payment_attempt(p_order_id uuid, p_guest_token_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_order     record;
  v_attempt   record;
  v_new_id    uuid;
  v_now       timestamptz := now();
BEGIN
  IF p_guest_token_hash IS NULL OR p_guest_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF v_order.user_id IS NOT NULL
     OR COALESCE(v_order.guest_token_hash = p_guest_token_hash, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF v_order.payment_status IN ('paid','refunded','failed') THEN
    RETURN jsonb_build_object('action','rejected','reason',v_order.payment_status,'order_id',v_order.id);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('guest-order:' || p_order_id::text)::bigint);

  UPDATE public.payment_attempts
     SET status = 'expired', updated_at = v_now
   WHERE order_id = p_order_id
     AND status IN ('created','pending')
     AND (expires_at IS NULL OR expires_at < v_now)
     AND created_at < v_now - interval '10 minutes';

  SELECT * INTO v_attempt
    FROM public.payment_attempts
   WHERE order_id = p_order_id AND status = 'pending' AND payment_url IS NOT NULL
   ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('action','reuse','attempt_id',v_attempt.id,
                              'payment_url',v_attempt.payment_url,'order_id',v_order.id);
  END IF;

  SELECT * INTO v_attempt
    FROM public.payment_attempts
   WHERE order_id = p_order_id AND status = 'pending' AND payment_url IS NULL
     AND created_at > v_now - interval '2 minutes'
   ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('action','in_progress','attempt_id',v_attempt.id,'order_id',v_order.id);
  END IF;

  SELECT * INTO v_attempt
    FROM public.payment_attempts
   WHERE order_id = p_order_id AND status = 'created'
   ORDER BY created_at DESC LIMIT 1
   FOR UPDATE;
  IF FOUND THEN
    UPDATE public.payment_attempts
       SET status = 'pending', expires_at = COALESCE(expires_at, v_now + interval '30 minutes')
     WHERE id = v_attempt.id
       AND status = 'created'
    RETURNING id INTO v_new_id;
    IF v_new_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'action','claimed','attempt_id',v_new_id,'order_id',v_order.id,
        'total',v_order.total,'currency',v_order.currency,'contact',v_order.contact
      );
    END IF;
  END IF;

  INSERT INTO public.payment_attempts
    (order_id, user_id, book_id, provider, status, amount, currency, expires_at)
  VALUES
    (p_order_id, NULL,
     (SELECT oi.book_id FROM order_items oi WHERE oi.order_id = p_order_id LIMIT 1),
     'nagorikpay', 'pending', v_order.total, v_order.currency, v_now + interval '30 minutes')
  RETURNING id INTO v_new_id;

  RETURN jsonb_build_object(
    'action','claimed','attempt_id',v_new_id,'order_id',v_order.id,
    'total',v_order.total,'currency',v_order.currency,'contact',v_order.contact
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.begin_payment_attempt(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_uid       uuid := auth.uid();
  v_order     record;
  v_attempt   record;
  v_new_id    uuid;
  v_now       timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found';
  END IF;
  IF v_order.user_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF v_order.payment_status IN ('paid','refunded','failed') THEN
    RETURN jsonb_build_object('action','rejected','reason',v_order.payment_status,'order_id',v_order.id);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_uid::text || ':order:' || p_order_id::text)::bigint);

  -- Expire stale attempts.
  UPDATE public.payment_attempts
     SET status = 'expired', updated_at = v_now
   WHERE order_id = p_order_id
     AND status IN ('created','pending')
     AND (expires_at IS NULL OR expires_at < v_now)
     AND created_at < v_now - interval '10 minutes';

  -- Reuse a live pending attempt that already has a URL.
  SELECT * INTO v_attempt
    FROM public.payment_attempts
   WHERE order_id = p_order_id AND status = 'pending' AND payment_url IS NOT NULL
   ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('action','reuse','attempt_id',v_attempt.id,'payment_url',v_attempt.payment_url,'order_id',v_order.id);
  END IF;

  -- A freshly claimed attempt without a URL yet (another request in flight).
  SELECT * INTO v_attempt
    FROM public.payment_attempts
   WHERE order_id = p_order_id AND status = 'pending' AND payment_url IS NULL
     AND created_at > v_now - interval '2 minutes'
   ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('action','in_progress','attempt_id',v_attempt.id,'order_id',v_order.id);
  END IF;

  -- Claim a 'created' attempt.
  SELECT * INTO v_attempt
    FROM public.payment_attempts
   WHERE order_id = p_order_id AND status = 'created'
   ORDER BY created_at DESC LIMIT 1
   FOR UPDATE;
  IF FOUND THEN
    UPDATE public.payment_attempts
       SET status = 'pending', expires_at = COALESCE(expires_at, v_now + interval '30 minutes')
     WHERE id = v_attempt.id
       AND status = 'created'
    RETURNING id INTO v_new_id;
    IF v_new_id IS NOT NULL THEN
      RETURN jsonb_build_object('action','claimed','attempt_id',v_new_id,'order_id',v_order.id);
    END IF;
  END IF;

  -- No reusable/claimable attempt: create a new one (may conflict; partial unique handles).
  INSERT INTO public.payment_attempts (order_id, user_id, book_id, provider, status, amount, currency, expires_at)
  VALUES (p_order_id, v_uid,
          (SELECT oi.book_id FROM order_items oi WHERE oi.order_id = p_order_id LIMIT 1),
          'nagorikpay', 'pending', v_order.total, v_order.currency, v_now + interval '30 minutes')
  RETURNING id INTO v_new_id;

  RETURN jsonb_build_object('action','claimed','attempt_id',v_new_id,'order_id',v_order.id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_guest_delivery_email(p_order_id uuid, p_email_token_hash text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_rows int;
BEGIN
  IF p_email_token_hash IS NULL OR p_email_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN false;
  END IF;

  UPDATE orders
     SET guest_email_token_hash     = p_email_token_hash,
         delivery_email_claimed_at  = now(),
         delivery_emailed_at        = NULL
   WHERE id = p_order_id
     AND user_id IS NULL
     AND payment_status = 'paid'
     AND delivery_emailed_at IS NULL
     AND (delivery_email_claimed_at IS NULL
          OR delivery_email_claimed_at < now() - interval '15 minutes');

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$function$;

CREATE OR REPLACE FUNCTION public.consume_download(p_grant_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_grant record;
  v_asset record;
  v_result jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_grant
  FROM download_grants
  WHERE id = p_grant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Download grant not found';
  END IF;

  -- F1: NULL-safe ownership check.
  IF v_grant.user_id IS DISTINCT FROM v_user_id THEN
    RAISE EXCEPTION 'Forbidden: not your download grant';
  END IF;

  IF v_grant.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'Download grant has been revoked';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM orders
    WHERE id = v_grant.order_id AND payment_status = 'paid'
  ) THEN
    RAISE EXCEPTION 'Order payment not verified';
  END IF;

  SELECT da.* INTO v_asset
  FROM digital_assets da
  JOIN book_formats bf ON bf.id = da.format_id
  JOIN order_items oi ON oi.format_id = bf.id
  WHERE oi.id = v_grant.order_item_id AND da.active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Digital asset not found';
  END IF;

  UPDATE download_grants
  SET download_count = download_count + 1,
      last_downloaded_at = now()
  WHERE id = p_grant_id;

  SELECT jsonb_build_object(
    'storage_key', v_asset.storage_key,
    'download_count', v_grant.download_count + 1
  ) INTO v_result;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.consume_guest_download(p_grant_id uuid, p_token_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_grant  record;
  v_order  record;
  v_asset  record;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT dg.*, oi.title_snapshot, oi.format_id
    INTO v_grant
    FROM download_grants dg
    JOIN order_items oi ON oi.id = dg.order_item_id
   WHERE dg.id = p_grant_id
   FOR UPDATE OF dg;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF v_grant.user_id IS NOT NULL OR v_grant.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = v_grant.order_id;
  IF NOT FOUND
     OR v_order.user_id IS NOT NULL
     OR v_order.payment_status <> 'paid' THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(v_order.guest_token_hash = p_token_hash, false) IS NOT TRUE
     AND COALESCE(v_order.guest_email_token_hash = p_token_hash, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT da.* INTO v_asset
    FROM digital_assets da
   WHERE da.format_id = v_grant.format_id
     AND da.active = true
   LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  -- Private statistic only (unlimited downloads).
  UPDATE download_grants
     SET download_count = download_count + 1,
         last_downloaded_at = now()
   WHERE id = p_grant_id;

  RETURN jsonb_build_object(
    'storage_key',    v_asset.storage_key,
    'download_count', v_grant.download_count + 1,
    'title',          v_grant.title_snapshot
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_ebook_order(p_items jsonb, p_contact jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_uid        uuid := auth.uid();
  v_order_id   uuid;
  v_total      numeric := 0;
  v_count      int := 0;
  v_book_id    text;
  v_book       record;
  v_fmt        record;
  v_ref        text;
  v_existing   uuid;
  v_first_book text := NULL;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'cart_empty';
  END IF;
  IF jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'cart_too_large';
  END IF;

  -- Validate + lock per book first, so concurrent orders for the same book
  -- cannot both pass the active-order / already-owned checks.
  FOR v_book_id IN SELECT DISTINCT jsonb_array_elements_text(p_items) LOOP
    PERFORM pg_advisory_xact_lock(hashtext(v_uid::text || ':' || v_book_id)::bigint);

    SELECT id, title, author INTO v_book FROM books WHERE id = v_book_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'book_not_found:%', v_book_id;
    END IF;

    SELECT id, price, format_name INTO v_fmt
    FROM book_formats
    WHERE book_id = v_book_id AND delivery_type = 'digital' AND available
    LIMIT 1;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ebook_unavailable:%', v_book.title;
    END IF;
    IF v_fmt.price IS NULL OR v_fmt.price < 0 THEN
      RAISE EXCEPTION 'invalid_price:%', v_book.title;
    END IF;

    -- Block buying again only while the customer still has a non-revoked grant.
    IF EXISTS (
      SELECT 1
      FROM order_items oi
      JOIN orders o           ON o.id = oi.order_id
      JOIN download_grants dg ON dg.order_item_id = oi.id
      WHERE o.user_id = v_uid
        AND o.payment_status = 'paid'
        AND oi.book_id = v_book_id
        AND dg.revoked_at IS NULL
    ) THEN
      RAISE EXCEPTION 'already_owned:%', v_book.title;
    END IF;

    -- One active (pending) order per book.
    SELECT o.id INTO v_existing
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    WHERE o.user_id = v_uid
      AND o.payment_status IN ('pending_payment','payment_review','pending_verification')
      AND oi.book_id = v_book_id
    LIMIT 1;
    IF v_existing IS NOT NULL THEN
      RAISE EXCEPTION 'active_order_exists:%', v_existing;
    END IF;

    IF v_first_book IS NULL THEN v_first_book := v_book_id; END IF;
  END LOOP;

  INSERT INTO orders (user_id, contact, shipping_address, currency, payment_method,
                      payment_status, subtotal, delivery_charge, total, fulfillment_status)
  VALUES (v_uid, p_contact, NULL, 'BDT', 'nagorikpay',
          'pending_payment', 0, 0, 0, 'not_applicable')
  RETURNING id INTO v_order_id;

  FOR v_book_id IN SELECT DISTINCT jsonb_array_elements_text(p_items) LOOP
    SELECT id, title, author INTO v_book FROM books WHERE id = v_book_id;

    SELECT id, price, format_name INTO v_fmt
    FROM book_formats
    WHERE book_id = v_book_id AND delivery_type = 'digital' AND available
    LIMIT 1;

    INSERT INTO order_items (order_id, book_id, format_id, title_snapshot, author_snapshot,
                             format_snapshot, delivery_type_snapshot, quantity,
                             unit_price_snapshot, line_total)
    VALUES (v_order_id, v_book_id, v_fmt.id, v_book.title, v_book.author,
            v_fmt.format_name, 'digital', 1, v_fmt.price, v_fmt.price);

    v_total := v_total + v_fmt.price;
    v_count := v_count + 1;
  END LOOP;

  UPDATE orders SET subtotal = v_total, total = v_total WHERE id = v_order_id;

  -- Free books: settle immediately, no attempt row.
  IF v_total = 0 THEN
    v_ref := 'free-' || v_order_id::text;
    UPDATE orders
       SET payment_status = 'paid', paid_at = now(), payment_reference = v_ref
     WHERE id = v_order_id;
    PERFORM public.fulfill_paid_order(v_order_id, v_ref);
    RETURN jsonb_build_object(
      'order_id', v_order_id, 'subtotal', v_total, 'delivery_charge', 0,
      'total', v_total, 'item_count', v_count, 'digital_only', true,
      'free', true, 'attempt_id', NULL
    );
  END IF;

  -- Create the first (created) attempt atomically with the order.
  INSERT INTO public.payment_attempts (order_id, user_id, book_id, provider, status, amount, currency, expires_at)
  VALUES (v_order_id, v_uid, v_first_book, 'nagorikpay', 'created', v_total, 'BDT', now() + interval '30 minutes')
  ON CONFLICT DO NOTHING;

  RETURN jsonb_build_object(
    'order_id', v_order_id, 'subtotal', v_total, 'delivery_charge', 0,
    'total', v_total, 'item_count', v_count, 'digital_only', true,
    'free', false,
    'attempt_id', (SELECT id FROM public.payment_attempts WHERE order_id = v_order_id AND status IN ('created','pending') ORDER BY created_at DESC LIMIT 1)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_guest_ebook_order(p_items jsonb, p_contact jsonb, p_guest_token_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_order_id   uuid;
  v_total      numeric := 0;
  v_count      int := 0;
  v_book_id    text;
  v_book       record;
  v_fmt        record;
  v_first_book text := NULL;
  v_guest_email text;
BEGIN
  IF p_guest_token_hash IS NULL OR p_guest_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid_guest_token' USING ERRCODE = '42501';
  END IF;

  v_guest_email := NULLIF(TRIM(COALESCE(p_contact->>'email', '')), '');
  IF v_guest_email IS NULL THEN
    RAISE EXCEPTION 'invalid_guest_token' USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'cart_empty';
  END IF;
  IF jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'cart_too_large';
  END IF;

  FOR v_book_id IN SELECT DISTINCT jsonb_array_elements_text(p_items) LOOP
    PERFORM pg_advisory_xact_lock(hashtext('guest:' || p_guest_token_hash || ':' || v_book_id)::bigint);

    SELECT id, title, author INTO v_book FROM books WHERE id = v_book_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'book_not_found:%', v_book_id;
    END IF;

    SELECT id, price, format_name INTO v_fmt
    FROM book_formats
    WHERE book_id = v_book_id AND delivery_type = 'digital' AND available
    LIMIT 1;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ebook_unavailable:%', v_book.title;
    END IF;
    IF v_fmt.price IS NULL OR v_fmt.price < 0 THEN
      RAISE EXCEPTION 'invalid_price:%', v_book.title;
    END IF;

    IF v_first_book IS NULL THEN v_first_book := v_book_id; END IF;
  END LOOP;

  INSERT INTO orders (user_id, is_guest, guest_email, guest_token_hash, contact, shipping_address, currency,
                      payment_method, payment_status, subtotal, delivery_charge, total,
                      fulfillment_status)
  VALUES (NULL, true, v_guest_email, p_guest_token_hash, p_contact, NULL, 'BDT', 'nagorikpay',
          'pending_payment', 0, 0, 0, 'not_applicable')
  RETURNING id INTO v_order_id;

  FOR v_book_id IN SELECT DISTINCT jsonb_array_elements_text(p_items) LOOP
    SELECT id, title, author INTO v_book FROM books WHERE id = v_book_id;

    SELECT id, price, format_name INTO v_fmt
    FROM book_formats
    WHERE book_id = v_book_id AND delivery_type = 'digital' AND available
    LIMIT 1;

    INSERT INTO order_items (order_id, book_id, format_id, title_snapshot, author_snapshot,
                             format_snapshot, delivery_type_snapshot, quantity,
                             unit_price_snapshot, line_total)
    VALUES (v_order_id, v_book_id, v_fmt.id, v_book.title, v_book.author,
            v_fmt.format_name, 'digital', 1, v_fmt.price, v_fmt.price);

    v_total := v_total + v_fmt.price;
    v_count := v_count + 1;
  END LOOP;

  UPDATE orders SET subtotal = v_total, total = v_total WHERE id = v_order_id;

  IF v_total = 0 THEN
    RAISE EXCEPTION 'free_not_allowed';
  END IF;

  INSERT INTO public.payment_attempts
    (order_id, user_id, book_id, provider, status, amount, currency, expires_at)
  VALUES
    (v_order_id, NULL, v_first_book, 'nagorikpay', 'created', v_total, 'BDT',
     now() + interval '30 minutes')
  ON CONFLICT DO NOTHING;

  RETURN jsonb_build_object(
    'order_id', v_order_id, 'subtotal', v_total, 'delivery_charge', 0,
    'total', v_total, 'item_count', v_count, 'digital_only', true,
    'free', false,
    'attempt_id', (
      SELECT id FROM public.payment_attempts
      WHERE order_id = v_order_id AND status IN ('created','pending')
      ORDER BY created_at DESC LIMIT 1
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_order_from_cart(p_cart_items jsonb, p_contact jsonb, p_shipping_address jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_order_id uuid;
  v_item jsonb;
  v_format record;
  v_book record;
  v_quantity int;
  v_unit_price numeric(10,2);
  v_line_total numeric(10,2);
  v_subtotal numeric(10,2) := 0;
  v_has_physical boolean := false;
  v_delivery_charge numeric(10,2) := 0;
  v_total numeric(10,2) := 0;
  v_order_item_id uuid;
  v_token_hash text;
  v_token_raw text;
  v_result jsonb;
BEGIN
  -- Validate user is authenticated
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- Validate cart is not empty
  IF jsonb_array_length(p_cart_items) = 0 THEN
    RAISE EXCEPTION 'Cart is empty';
  END IF;

  -- Create the order
  INSERT INTO orders (user_id, contact, shipping_address, currency)
  VALUES (v_user_id, p_contact, p_shipping_address, 'BDT')
  RETURNING id INTO v_order_id;

  -- Process each cart item
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_cart_items)
  LOOP
    v_quantity := (v_item->>'quantity')::int;

    -- Validate quantity
    IF v_quantity <= 0 THEN
      RAISE EXCEPTION 'Invalid quantity for item';
    END IF;

    -- Fetch format with price verification
    SELECT bf.id, bf.price, bf.delivery_type, bf.format_name, bf.available
    INTO v_format
    FROM book_formats bf
    WHERE bf.id = (v_item->>'format_id')::uuid
      AND bf.book_id = v_item->>'book_id';

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Format not found for book %', v_item->>'book_id';
    END IF;

    IF NOT v_format.available THEN
      RAISE EXCEPTION 'Format % is not available', v_format.format_name;
    END IF;

    -- Server-owned price (ignore any client-provided price)
    v_unit_price := v_format.price;
    v_line_total := v_unit_price * v_quantity;
    v_subtotal := v_subtotal + v_line_total;

    -- Track physical items for delivery
    IF v_format.delivery_type = 'physical' THEN
      v_has_physical := true;
    END IF;

    -- Fetch book snapshot data
    SELECT title, author INTO v_book FROM books WHERE id = v_item->>'book_id';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Book not found: %', v_item->>'book_id';
    END IF;

    -- Insert order item
    INSERT INTO order_items (
      order_id, book_id, format_id,
      title_snapshot, author_snapshot, format_snapshot, delivery_type_snapshot,
      quantity, unit_price_snapshot, line_total
    ) VALUES (
      v_order_id, v_item->>'book_id', v_format.id,
      v_book.title, v_book.author, v_format.format_name, v_format.delivery_type,
      v_quantity, v_unit_price, v_line_total
    )
    RETURNING id INTO v_order_item_id;

    -- For digital items: create download grant
    IF v_format.delivery_type = 'digital' THEN
      v_token_raw := encode(gen_random_bytes(32), 'hex');
      v_token_hash := encode(digest(v_token_raw::bytea, 'sha256'), 'hex');

      INSERT INTO download_grants (
        order_id, order_item_id, user_id,
        token_hash, max_downloads, expires_at
      ) VALUES (
        v_order_id, v_order_item_id, v_user_id,
        v_token_hash, 3, now() + INTERVAL '30 days'
      );
    END IF;
  END LOOP;

  -- Calculate delivery charge (60 BDT if physical items, free above 750)
  IF v_has_physical THEN
    IF v_subtotal >= 750 THEN
      v_delivery_charge := 0;
    ELSE
      v_delivery_charge := 60;
    END IF;
  END IF;

  v_total := v_subtotal + v_delivery_charge;

  -- Update order totals
  UPDATE orders
  SET subtotal = v_subtotal,
      delivery_charge = v_delivery_charge,
      total = v_total,
      fulfillment_status = CASE WHEN v_has_physical THEN 'pending' ELSE 'not_applicable' END
  WHERE id = v_order_id;

  -- Return order summary
  SELECT jsonb_build_object(
    'order_id', o.id,
    'subtotal', o.subtotal,
    'delivery_charge', o.delivery_charge,
    'total', o.total,
    'payment_status', o.payment_status,
    'fulfillment_status', o.fulfillment_status,
    'item_count', (SELECT count(*) FROM order_items WHERE order_id = o.id),
    'has_physical', v_has_physical
  )
  INTO v_result
  FROM orders o
  WHERE o.id = v_order_id;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fulfill_paid_order(p_order_id uuid, p_payment_reference text DEFAULT NULL::text)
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

  -- Logged-in owner branch (byte-for-byte behaviour from 020).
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

CREATE OR REPLACE FUNCTION public.generate_token_hash()
 RETURNS text
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
  SELECT encode(digest(gen_random_bytes(32), 'sha256'), 'hex');
$function$;

CREATE OR REPLACE FUNCTION public.get_guest_order(p_order_id uuid, p_token_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_order record;
  v_items jsonb;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = p_order_id;
  IF NOT FOUND OR v_order.user_id IS NOT NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(v_order.guest_token_hash = p_token_hash, false) IS NOT TRUE
     AND COALESCE(v_order.guest_email_token_hash = p_token_hash, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
           jsonb_agg(
             jsonb_build_object('title', oi.title_snapshot, 'grant_id', dg.id)
             ORDER BY oi.created_at
           ),
           '[]'::jsonb
         )
    INTO v_items
    FROM order_items oi
    LEFT JOIN download_grants dg
      ON dg.order_item_id = oi.id
     AND dg.user_id IS NULL
     AND dg.revoked_at IS NULL
   WHERE oi.order_id = p_order_id
     AND oi.delivery_type_snapshot = 'digital';

  RETURN jsonb_build_object(
    'order_id',       v_order.id,
    'payment_status', v_order.payment_status,
    'total',          v_order.total,
    'currency',       v_order.currency,
    'items',          v_items
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_order_items(p_order_id uuid)
 RETURNS TABLE(id uuid, book_id text, title_snapshot text, author_snapshot text, format_snapshot text, unit_price_snapshot numeric, quantity integer, line_total numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  RETURN QUERY
  SELECT oi.id, oi.book_id, oi.title_snapshot, oi.author_snapshot,
         oi.format_snapshot, oi.unit_price_snapshot, oi.quantity, oi.line_total
  FROM public.order_items oi
  WHERE oi.order_id = p_order_id
  ORDER BY oi.created_at;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_site_settings()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
  RETURN (SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb) FROM site_settings);
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_user_downloads(p_user_id uuid)
 RETURNS TABLE(id uuid, order_id uuid, token_hash text, download_count integer, max_downloads integer, expires_at timestamp with time zone, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  RETURN QUERY
  SELECT dg.id, dg.order_id, dg.token_hash,
         dg.download_count, dg.max_downloads,
         dg.expires_at, dg.created_at
  FROM public.download_grants dg
  WHERE dg.user_id = p_user_id
  ORDER BY dg.created_at DESC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_user_order_detail(p_user_id uuid, p_order_id uuid)
 RETURNS TABLE(id uuid, payment_status text, fulfillment_status text, total numeric, currency text, delivery_charge numeric, contact jsonb, shipping_address jsonb, notes text, created_at timestamp with time zone, updated_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  RETURN QUERY
  SELECT o.id, o.payment_status, o.fulfillment_status,
         o.total, o.currency, o.delivery_charge,
         o.contact, o.shipping_address,
         NULL::TEXT as notes, o.created_at, o.updated_at
  FROM public.orders o
  WHERE o.id = p_order_id AND o.user_id = p_user_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_user_orders(p_user_id uuid)
 RETURNS TABLE(id uuid, payment_status text, fulfillment_status text, total numeric, currency text, delivery_charge numeric, created_at timestamp with time zone, updated_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  RETURN QUERY
  SELECT o.id, o.payment_status, o.fulfillment_status,
         o.total, o.currency, o.delivery_charge,
         o.created_at, o.updated_at
  FROM public.orders o
  WHERE o.user_id = p_user_id
  ORDER BY o.created_at DESC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_user_profile()
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_profile JSON;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN json_build_object('error', 'Not authenticated');
  END IF;
  SELECT row_to_json(p) INTO v_profile FROM profiles p WHERE p.user_id = v_user_id;
  IF v_profile IS NULL THEN
    INSERT INTO profiles (user_id) VALUES (v_user_id);
    SELECT row_to_json(p) INTO v_profile FROM profiles p WHERE p.user_id = v_user_id;
  END IF;
  RETURN json_build_object('data', v_profile);
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_user_profile(p_user_id uuid)
 RETURNS TABLE(user_id uuid, display_name text, created_at timestamp with time zone, email text, email_verified boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    p.user_id,
    p.display_name,
    p.created_at,
    u.email::text,
    (u.email_confirmed_at IS NOT NULL)
  FROM public.profiles p
  LEFT JOIN auth.users u ON u.id = p.user_id
  WHERE p.user_id = p_user_id AND p_user_id = auth.uid();
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_wishlist(p_user_id uuid)
 RETURNS TABLE(book_id text, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  RETURN QUERY
  SELECT w.book_id, w.created_at
  FROM public.wishlists w
  WHERE w.user_id = p_user_id
  ORDER BY w.created_at DESC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.is_admin(uid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
  SELECT auth.uid() IS NOT NULL
    AND (uid IS NULL OR uid = auth.uid())
    AND EXISTS (
      SELECT 1 FROM admin_memberships WHERE user_id = auth.uid()
    );
$function$;

CREATE OR REPLACE FUNCTION public.is_in_wishlist(p_book_id text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_exists BOOLEAN;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN json_build_object('in_wishlist', false);
  END IF;
  SELECT EXISTS(SELECT 1 FROM wishlists WHERE user_id = v_user_id AND book_id = p_book_id) INTO v_exists;
  RETURN json_build_object('in_wishlist', v_exists);
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_guest_delivery_sent(p_order_id uuid, p_email_token_hash text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_rows int;
BEGIN
  IF p_email_token_hash IS NULL OR p_email_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN false;
  END IF;

  UPDATE orders
     SET delivery_emailed_at = now()
   WHERE id = p_order_id
     AND user_id IS NULL
     AND guest_email_token_hash = p_email_token_hash;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$function$;

CREATE OR REPLACE FUNCTION public.orders_validate_guest_owner()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.user_id IS NULL AND NEW.guest_token_hash IS NULL THEN
    RAISE EXCEPTION 'order_owner_required' USING ERRCODE = '23514';
  END IF;
  IF NEW.user_id IS NOT NULL AND NEW.guest_token_hash IS NOT NULL THEN
    RAISE EXCEPTION 'order_owner_conflict' USING ERRCODE = '23514';
  END IF;
  IF NEW.guest_token_hash IS NOT NULL AND NEW.guest_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid_guest_token' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_guest_download(p_grant_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  UPDATE download_grants
     SET download_count = download_count + 1,
         last_downloaded_at = now()
   WHERE id = p_grant_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.refund_order(p_order_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_admin_id uuid := auth.uid();
  v_order record;
  v_event_id uuid;
  v_result jsonb;
BEGIN
  IF NOT is_admin(v_admin_id) THEN
    RAISE EXCEPTION 'Forbidden: not an admin';
  END IF;

  SELECT * INTO v_order
  FROM orders WHERE id = p_order_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF v_order.payment_status != 'paid' THEN
    RAISE EXCEPTION 'Only paid orders can be refunded';
  END IF;

  INSERT INTO payment_events (provider, provider_transaction_id, order_id, status, verified, actor_id, raw_payload)
  VALUES ('manual', 'refund-' || p_order_id::text, p_order_id, 'refunded', true, v_admin_id,
    jsonb_build_object('action', 'refund', 'reason', p_reason, 'admin_id', v_admin_id))
  ON CONFLICT (provider, provider_transaction_id) DO NOTHING
  RETURNING id INTO v_event_id;

  IF v_event_id IS NULL THEN
    SELECT jsonb_build_object('order_id', v_order.id, 'message', 'Already refunded') INTO v_result;
    RETURN v_result;
  END IF;

  -- Revoke all download grants for this order
  UPDATE download_grants
  SET revoked_at = now()
  WHERE order_id = p_order_id AND revoked_at IS NULL;

  UPDATE orders
  SET payment_status = 'refunded',
      updated_at = now()
  WHERE id = p_order_id;

  SELECT jsonb_build_object('order_id', o.id, 'payment_status', o.payment_status, 'message', 'Order refunded')
  INTO v_result FROM orders o WHERE o.id = p_order_id;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reject_order_payment(p_order_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_admin_id uuid := auth.uid();
  v_order record;
  v_event_id uuid;
  v_result jsonb;
BEGIN
  IF NOT is_admin(v_admin_id) THEN
    RAISE EXCEPTION 'Forbidden: not an admin';
  END IF;

  SELECT * INTO v_order
  FROM orders WHERE id = p_order_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF v_order.payment_status NOT IN ('pending_payment', 'payment_review', 'pending_verification') THEN
    RAISE EXCEPTION 'Order cannot be rejected in current status: %', v_order.payment_status;
  END IF;

  INSERT INTO payment_events (provider, provider_transaction_id, order_id, status, verified, actor_id, raw_payload)
  VALUES ('manual', 'reject-' || p_order_id::text, p_order_id, 'rejected', false, v_admin_id,
    jsonb_build_object('action', 'reject', 'reason', p_reason, 'admin_id', v_admin_id))
  ON CONFLICT (provider, provider_transaction_id) DO NOTHING
  RETURNING id INTO v_event_id;

  IF v_event_id IS NULL THEN
    SELECT jsonb_build_object('order_id', v_order.id, 'message', 'Already rejected') INTO v_result;
    RETURN v_result;
  END IF;

  UPDATE orders
  SET payment_status = 'failed',
      payment_method = 'manual',
      updated_at = now(),
      cancelled_at = now()
  WHERE id = p_order_id;

  SELECT jsonb_build_object('order_id', o.id, 'payment_status', o.payment_status, 'message', 'Payment rejected')
  INTO v_result FROM orders o WHERE o.id = p_order_id;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_guest_delivery_email(p_order_id uuid, p_email_token_hash text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_rows int;
BEGIN
  IF p_email_token_hash IS NULL OR p_email_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN false;
  END IF;

  UPDATE orders
     SET guest_email_token_hash    = NULL,
         delivery_email_claimed_at = NULL,
         delivery_emailed_at       = NULL
   WHERE id = p_order_id
     AND user_id IS NULL
     AND guest_email_token_hash = p_email_token_hash;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$function$;

CREATE OR REPLACE FUNCTION public.require_admin()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_default_address(p_address_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RETURN json_build_object('error', 'Not authenticated');
  END IF;
  UPDATE addresses SET is_default = false WHERE user_id = v_user_id;
  UPDATE addresses SET is_default = true, updated_at = now() WHERE id = p_address_id AND user_id = v_user_id;
  RETURN json_build_object('success', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.settle_order(p_order_id uuid, p_payment_ref text, p_amount numeric, p_currency text, p_grant_token_hash text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE v orders%ROWTYPE; g uuid;
BEGIN
  SELECT * INTO v FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order_not_found'; END IF;
  IF v.status = 'paid' THEN RETURN NULL; END IF;
  IF v.status NOT IN ('pending_payment','expired') THEN RAISE EXCEPTION 'bad_status'; END IF;
  IF v.amount <> p_amount OR v.currency <> p_currency THEN RAISE EXCEPTION 'amount_mismatch'; END IF;

  UPDATE orders SET status = 'paid', paid_at = now(), payment_reference = p_payment_ref WHERE id = v.id;

  INSERT INTO download_grants (order_id, user_id, is_guest, guest_token_hash, expires_at)
  VALUES (v.id, v.user_id, v.is_guest,
          CASE WHEN v.is_guest THEN p_grant_token_hash END,
          CASE WHEN v.is_guest THEN now() + interval '30 days' END)
  RETURNING id INTO g;
  RETURN g;
END $function$;

CREATE OR REPLACE FUNCTION public.toggle_wishlist(p_book_id text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_existing UUID;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN json_build_object('error', 'Not authenticated');
  END IF;
  SELECT id INTO v_existing FROM wishlists WHERE user_id = v_user_id AND book_id = p_book_id;
  IF v_existing IS NOT NULL THEN
    DELETE FROM wishlists WHERE id = v_existing;
    RETURN json_build_object('action', 'removed', 'in_wishlist', false);
  ELSE
    INSERT INTO wishlists (user_id, book_id) VALUES (v_user_id, p_book_id);
    RETURN json_build_object('action', 'added', 'in_wishlist', true);
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.toggle_wishlist(p_user_id uuid, p_book_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_exists BOOLEAN;
BEGIN
  IF p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS(
    SELECT 1 FROM public.wishlists w
    WHERE w.user_id = p_user_id AND w.book_id = p_book_id
  ) INTO v_exists;

  IF v_exists THEN
    DELETE FROM public.wishlists w
    WHERE w.user_id = p_user_id AND w.book_id = p_book_id;
    RETURN FALSE;
  ELSE
    INSERT INTO public.wishlists (user_id, book_id)
    VALUES (p_user_id, p_book_id);
    RETURN TRUE;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.touch_payment_attempts_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.upsert_profile(p_user_id uuid, p_full_name text DEFAULT NULL::text, p_phone text DEFAULT NULL::text)
 RETURNS TABLE(user_id uuid, display_name text, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  INSERT INTO public.profiles (user_id, display_name, created_at)
  VALUES (p_user_id, p_full_name, NOW())
  ON CONFLICT (user_id) DO UPDATE
  SET display_name = COALESCE(EXCLUDED.display_name, profiles.display_name);

  RETURN QUERY
  SELECT p.user_id, p.display_name, p.created_at
  FROM public.profiles p
  WHERE p.user_id = p_user_id;
END;
$function$;

-- views
CREATE OR REPLACE VIEW public.customer_profiles AS
  SELECT p.user_id, p.display_name, p.created_at, u.email
    FROM public.profiles p
    LEFT JOIN auth.users u ON u.id = p.user_id
   WHERE public.is_admin(auth.uid());


-- Tables referenced by RPCs but absent from the InsForge export.
CREATE TABLE IF NOT EXISTS public.wishlists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  book_id text NOT NULL REFERENCES public.books(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, book_id)
);
ALTER TABLE public.wishlists ENABLE ROW LEVEL SECURITY;
CREATE POLICY wishlists_own ON public.wishlists
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE TABLE IF NOT EXISTS public.addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text,
  phone text,
  address_line text,
  city text,
  postal_code text,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.addresses ENABLE ROW LEVEL SECURITY;
CREATE POLICY addresses_own ON public.addresses
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- The app creates the profile row from the signup action using the user's own
-- session, so an INSERT policy scoped to the row owner is required.
CREATE POLICY profiles_insert_own ON public.profiles
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

-- Legacy table kept for schema parity. It is unused by the app; RLS with no
-- policies makes it service-role-only instead of world-readable.
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;


-- rls
ALTER TABLE admin_memberships ENABLE ROW LEVEL SECURITY;

ALTER TABLE book_formats ENABLE ROW LEVEL SECURITY;

ALTER TABLE books ENABLE ROW LEVEL SECURITY;

ALTER TABLE categories ENABLE ROW LEVEL SECURITY;

ALTER TABLE contact_rate_limits ENABLE ROW LEVEL SECURITY;

ALTER TABLE digital_assets ENABLE ROW LEVEL SECURITY;

ALTER TABLE download_grants ENABLE ROW LEVEL SECURITY;

ALTER TABLE guest_checkout_rate_limits ENABLE ROW LEVEL SECURITY;

ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;

ALTER TABLE payment_attempts ENABLE ROW LEVEL SECURITY;

ALTER TABLE payment_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE posts ENABLE ROW LEVEL SECURITY;

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

ALTER TABLE site_settings ENABLE ROW LEVEL SECURITY;

-- policies
CREATE POLICY admin_memberships_admin_only ON admin_memberships FOR ALL TO authenticated USING (is_admin(auth.uid()));

CREATE POLICY formats_admin_all ON book_formats FOR ALL TO authenticated USING (is_admin(auth.uid()));

CREATE POLICY formats_select_public ON book_formats FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY books_admin_all ON books FOR ALL TO authenticated USING (is_admin(auth.uid()));

CREATE POLICY books_select_public ON books FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY categories_delete_admin ON categories FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM admin_memberships
  WHERE (admin_memberships.user_id = auth.uid()))));

CREATE POLICY categories_insert_admin ON categories FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM admin_memberships
  WHERE (admin_memberships.user_id = auth.uid()))));

CREATE POLICY categories_select_public ON categories FOR SELECT TO public USING (true);

CREATE POLICY categories_update_admin ON categories FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM admin_memberships
  WHERE (admin_memberships.user_id = auth.uid()))));

CREATE POLICY contact_rate_limits_service_only ON contact_rate_limits FOR ALL TO authenticated USING (false) WITH CHECK (false);

CREATE POLICY digital_assets_admin_only ON digital_assets FOR ALL TO authenticated USING (is_admin(auth.uid()));

CREATE POLICY grants_admin_all ON download_grants FOR ALL TO authenticated USING (is_admin(auth.uid()));

CREATE POLICY grants_select_own ON download_grants FOR SELECT TO authenticated USING ((user_id = auth.uid()));

CREATE POLICY order_items_admin_select ON order_items FOR SELECT TO authenticated USING (is_admin(auth.uid()));

CREATE POLICY order_items_select_own ON order_items FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM orders
  WHERE ((orders.id = order_items.order_id) AND (orders.user_id = auth.uid())))));

CREATE POLICY orders_admin_select ON orders FOR SELECT TO authenticated USING (is_admin(auth.uid()));

CREATE POLICY orders_admin_update ON orders FOR UPDATE TO authenticated USING (is_admin(auth.uid()));

CREATE POLICY orders_select_own ON orders FOR SELECT TO authenticated USING ((user_id = auth.uid()));

CREATE POLICY payment_attempts_admin_select ON payment_attempts FOR SELECT TO public USING (is_admin(auth.uid()));

CREATE POLICY payment_events_admin_select ON payment_events FOR SELECT TO authenticated USING (is_admin(auth.uid()));

CREATE POLICY posts_delete_admin ON posts FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM admin_memberships
  WHERE (admin_memberships.user_id = auth.uid()))));

CREATE POLICY posts_insert_admin ON posts FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM admin_memberships
  WHERE (admin_memberships.user_id = auth.uid()))));

CREATE POLICY posts_select_admin ON posts FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM admin_memberships
  WHERE (admin_memberships.user_id = auth.uid()))));

CREATE POLICY posts_select_published ON posts FOR SELECT TO public USING ((status = 'published'::text));

CREATE POLICY posts_update_admin ON posts FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM admin_memberships
  WHERE (admin_memberships.user_id = auth.uid()))));

CREATE POLICY "Users can insert own profile" ON profiles FOR INSERT TO public WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can update own profile" ON profiles FOR UPDATE TO public USING ((auth.uid() = user_id));

CREATE POLICY "Users can view own profile" ON profiles FOR SELECT TO public USING ((auth.uid() = user_id));

CREATE POLICY profiles_admin_insert ON profiles FOR INSERT TO authenticated WITH CHECK (is_admin(auth.uid()));

CREATE POLICY profiles_admin_select ON profiles FOR SELECT TO authenticated USING (is_admin(auth.uid()));

CREATE POLICY profiles_select_own ON profiles FOR SELECT TO authenticated USING ((user_id = auth.uid()));

CREATE POLICY profiles_update_own ON profiles FOR UPDATE TO authenticated USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));

CREATE POLICY settings_delete_admin ON site_settings FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM admin_memberships
  WHERE (admin_memberships.user_id = auth.uid()))));

CREATE POLICY settings_insert_admin ON site_settings FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM admin_memberships
  WHERE (admin_memberships.user_id = auth.uid()))));

CREATE POLICY settings_select_public ON site_settings FOR SELECT TO public USING (true);

CREATE POLICY settings_update_admin ON site_settings FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM admin_memberships
  WHERE (admin_memberships.user_id = auth.uid()))));

-- triggers
CREATE TRIGGER orders_validate_guest_owner BEFORE INSERT ON orders FOR EACH ROW EXECUTE FUNCTION orders_validate_guest_owner();

CREATE TRIGGER payment_attempts_touch_updated_at BEFORE UPDATE ON payment_attempts FOR EACH ROW EXECUTE FUNCTION touch_payment_attempts_updated_at();

-- other
-- none


-- Supabase storage buckets are created by the import script, not here.

-- Default privileges so PostgREST can see tables created later.
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;

-- Function EXECUTE is opt-in.
--
-- Postgres grants EXECUTE on every new function to PUBLIC by default. Several
-- functions here are SECURITY DEFINER and perform privileged writes
-- (fulfill_paid_order, refund_order, settle_order, create_guest_ebook_order,
-- guest download authorization). Granting execute to anon/authenticated would
-- let anyone call them directly through PostgREST and, for example, mark an
-- order paid and mint download grants.
revoke execute on all functions in schema public from public;
revoke execute on all functions in schema public from anon, authenticated;
grant execute on all functions in schema public to service_role;

-- RPCs the browser/server routes legitimately call with a user or anon key.
grant execute on function public.get_site_settings() to anon, authenticated;
grant execute on function public.get_user_profile() to authenticated;
grant execute on function public.get_user_profile(uuid) to authenticated;
grant execute on function public.is_admin(uuid) to authenticated;
grant execute on function public.create_ebook_order(jsonb, jsonb) to authenticated;
grant execute on function public.begin_payment_attempt(uuid) to authenticated;
grant execute on function public.consume_download(uuid) to authenticated;
grant execute on function public.toggle_wishlist(uuid, text) to authenticated;

-- Admin routes call these with the signed-in admin's cookie.
--
-- This is an explicit allowlist of the public wrappers only. The internal
-- admin_*_impl functions are intentionally excluded: they are an
-- implementation detail and must never be reachable through PostgREST.
-- Each wrapper calls require_admin() before delegating to its impl, and every
-- impl also carries its own require_admin() as defense in depth.
do $$
declare
  r record;
  allowed text[] := array['admin_create_book', 'admin_create_post', 'admin_delete_book', 'admin_delete_post', 'admin_update_book', 'admin_update_post', 'admin_upsert_setting'];
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = any(allowed)
  loop
    execute format('grant execute on function %s to authenticated', r.sig);
  end loop;
end $$;
