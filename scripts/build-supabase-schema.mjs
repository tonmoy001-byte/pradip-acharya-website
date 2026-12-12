// scripts/build-supabase-schema.mjs
// Converts backups/schema-from-snapshot.sql into a Supabase-runnable script:
//  - correct creation order (sequences -> tables -> FKs -> indexes -> functions
//    -> RLS -> policies -> triggers)
//  - pgcrypto in the search_path
//  - explicit grants for anon/authenticated/service_role
//  - adds wishlists/addresses tables that InsForge's export omitted
// Usage: node scripts/build-supabase-schema.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const src = path.join(root, "backups", "schema-from-snapshot.sql");
const out = path.join(root, "db", "supabase", "001_schema.sql");
mkdirSync(path.dirname(out), { recursive: true });

let sql = readFileSync(src, "utf8");
sql = sql.replace(/^--.*$/gm, ""); // strip line comments
// information_schema reports array columns as data_type "ARRAY", and the
// snapshot kept that literal. Postgres needs the element type (text[]).
sql = sql.replace(/\btags ARRAY\b/g, "tags text[]");

/** Split SQL into statements, respecting '...' and $tag$...$tag$. */
function splitStatements(text) {
  const out = [];
  let buf = "";
  let i = 0;
  while (i < text.length) {
    if (text[i] === "$") {
      const m = /^\$[A-Za-z_]*\$/.exec(text.slice(i));
      if (m) {
        const tag = m[0];
        const end = text.indexOf(tag, i + tag.length);
        if (end !== -1) {
          buf += text.slice(i, end + tag.length);
          i = end + tag.length;
          continue;
        }
      }
    }
    if (text[i] === "'") {
      let j = i + 1;
      buf += "'";
      while (j < text.length) {
        if (text[j] === "'" && text[j + 1] === "'") { buf += "''"; j += 2; continue; }
        if (text[j] === "'") { buf += "'"; j++; break; }
        buf += text[j++];
      }
      i = j;
      continue;
    }
    if (text[i] === ";") { out.push(buf.trim()); buf = ""; i++; continue; }
    buf += text[i++];
  }
  if (buf.trim()) out.push(buf.trim());
  return out.filter((s) => s && !/^(SET|SELECT pg_catalog|BEGIN|COMMIT)/i.test(s));
}

const statements = splitStatements(sql);

const buckets = {
  sequence: [], table: [], fk: [], index: [], fn: [], view: [],
  rls: [], policy: [], trigger: [], other: [],
};
for (const s of statements) {
  if (/^CREATE SEQUENCE/i.test(s)) buckets.sequence.push(s);
  else if (/^CREATE TABLE/i.test(s)) buckets.table.push(s);
  else if (/^ALTER TABLE[^;]*ADD CONSTRAINT/i.test(s)) buckets.fk.push(s);
  else if (/^CREATE (UNIQUE )?INDEX/i.test(s)) buckets.index.push(s);
  else if (/^CREATE OR REPLACE FUNCTION/i.test(s)) buckets.fn.push(s);
  else if (/^CREATE OR REPLACE VIEW/i.test(s)) buckets.view.push(s);
  else if (/^ALTER TABLE[^;]*ENABLE ROW LEVEL SECURITY/i.test(s)) buckets.rls.push(s);
  else if (/^CREATE POLICY/i.test(s)) buckets.policy.push(s);
  else if (/^CREATE TRIGGER/i.test(s)) buckets.trigger.push(s);
  else buckets.other.push(s);
}

// The InsForge schema snapshot dropped PRIMARY KEY constraints (the tables
// came back from information_schema without them). Foreign keys and
// `ON CONFLICT (key)` upserts need them, so they are restored explicitly from
// the live database's constraint list.
const primaryKeys = {
  admin_memberships: ["user_id"],
  book_formats: ["id"],
  books: ["id"],
  categories: ["id"],
  contact_rate_limits: ["id"],
  digital_assets: ["id"],
  download_grants: ["id"],
  guest_checkout_rate_limits: ["id"],
  order_items: ["id"],
  orders: ["id"],
  payment_attempts: ["id"],
  payment_events: ["id"],
  posts: ["id"],
  profiles: ["user_id"],
  rate_limits: ["key", "window_start"],
  site_settings: ["key"],
};

const primaryKeyStatements = Object.entries(primaryKeys).map(
  ([table, columns]) =>
    `ALTER TABLE ${table} ADD CONSTRAINT ${table}_pkey PRIMARY KEY (${columns.join(", ")})`,
);

// The InsForge schema snapshot lost type modifiers (character length, numeric
// precision/scale). Restore the modifiers the live database actually had, but
// only inside the matching CREATE TABLE statement so function signatures and
// return types are untouched.
const columnTypeFixes = {
  book_formats: { price: "numeric(10,2)", compare_at_price: "numeric(10,2)" },
  order_items: {
    unit_price_snapshot: "numeric(10,2)",
    line_total: "numeric(10,2)",
  },
  orders: {
    subtotal: "numeric(10,2)",
    delivery_charge: "numeric(10,2)",
    total: "numeric(10,2)",
    guest_token_hash: "character(64)",
  },
  payment_attempts: { amount: "numeric(12,2)" },
  download_grants: { guest_token_hash: "character(64)" },
};

function applyColumnTypeFixes(statement) {
  const table = /CREATE TABLE IF NOT EXISTS (?:public\.)?([a-z0-9_]+)/i.exec(statement)?.[1]
  const fixes = table ? columnTypeFixes[table] : undefined
  if (!fixes) return statement
  let out = statement
  for (const [column, type] of Object.entries(fixes)) {
    const re = new RegExp(`([,(]\\s*${column}\\s+)(numeric|character)\\b`, "g")
    out = out.replace(re, `$1${type}`)
  }
  return out
}

// CHECK constraints are absent from the snapshot too. These definitions were
// read back from the live InsForge database before it shut down.
const checkConstraints = [
  ["book_formats", "book_formats_check", "((compare_at_price IS NULL) OR (compare_at_price >= price))"],
  ["book_formats", "book_formats_delivery_type_check", "(delivery_type = ANY (ARRAY['physical'::text, 'digital'::text]))"],
  ["book_formats", "book_formats_price_check", "(price >= (0)::numeric)"],
  ["books", "books_category_check", "(category = ANY (ARRAY['novels'::text, 'books'::text]))"],
  ["download_grants", "grant_has_owner", "((user_id IS NOT NULL) OR (is_guest AND (guest_token_hash IS NOT NULL) AND (expires_at IS NOT NULL)))"],
  ["order_items", "order_items_quantity_check", "(quantity > 0)"],
  ["orders", "guest_email_lower", "((guest_email IS NULL) OR (guest_email = lower(guest_email)))"],
  ["orders", "order_has_owner", "((user_id IS NOT NULL) OR (is_guest AND (guest_token_hash IS NOT NULL) AND (guest_email IS NOT NULL)))"],
  ["orders", "orders_fulfillment_status_check", "(fulfillment_status = ANY (ARRAY['not_applicable'::text, 'pending'::text, 'shipped'::text, 'delivered'::text, 'returned'::text]))"],
  ["orders", "orders_payment_status_check", "(payment_status = ANY (ARRAY['pending_payment'::text, 'payment_review'::text, 'pending_verification'::text, 'paid'::text, 'refunded'::text, 'failed'::text]))"],
  ["payment_attempts", "payment_attempts_status_check", "(status = ANY (ARRAY['created'::text, 'pending'::text, 'paid'::text, 'failed'::text, 'expired'::text, 'duplicate'::text, 'refund_required'::text, 'refunded'::text]))"],
  ["posts", "posts_post_type_check", "(post_type = ANY (ARRAY['blog'::text, 'page'::text]))"],
  ["posts", "posts_status_check", "(status = ANY (ARRAY['draft'::text, 'published'::text, 'archived'::text]))"],
];

const checkStatements = checkConstraints.map(
  ([table, name, clause]) =>
    `ALTER TABLE ${table} ADD CONSTRAINT ${name} CHECK ${clause}`,
);

const header = `-- Generated for Supabase from db/schema-snapshot.sql.
-- Run in the Supabase SQL editor (or psql) as a role that owns public.
-- Safe to run once on an empty public schema.

create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;

grant usage on schema public to anon, authenticated, service_role;

`;
// Admin RPCs the app calls through PostgREST with the admin's own JWT.
//
// Keep this list explicit and never use a name-pattern grant: a wildcard
// (`like 'admin\_%'`) silently exposed the internal `admin_*_impl` functions,
// which do not perform the admin check themselves. That regression let any
// authenticated customer call admin CRUD and settings RPCs directly.
const ADMIN_RPC_ALLOWLIST = [
  "admin_create_book",
  "admin_create_post",
  "admin_delete_book",
  "admin_delete_post",
  "admin_update_book",
  "admin_update_post",
  "admin_upsert_setting",
];

for (const name of ADMIN_RPC_ALLOWLIST) {
  if (name.endsWith("_impl")) {
    throw new Error(`ADMIN_RPC_ALLOWLIST must not contain internal impl function: ${name}`);
  }
}

const adminRpcArray = ADMIN_RPC_ALLOWLIST.map((name) => `'${name}'`).join(", ");

const footer = `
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
  allowed text[] := array[${adminRpcArray}];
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
`;

const fix = (s) =>
  s
    .replace(/SET search_path TO 'public'/gi, "SET search_path TO 'public', 'extensions'")
    // The InsForge dump rendered this parameter as bare `character`, which is
    // char(1) in Postgres. It must hold a 64-char hex hash.
    .replace(/p_grant_token_hash character\)/gi, "p_grant_token_hash text)")
    // InsForge exposed `auth.users.email_verified`; Supabase exposes the
    // timestamp instead. Keep the function's output column name the same.
    .replace(/\bu\.email_verified\b/g, "(u.email_confirmed_at IS NOT NULL)");

const extraTables = `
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
`;

const parts = [
  header,
  "-- sequences\n" + buckets.sequence.map(fix).join(";\n\n") + ";",
  "-- tables\n" + buckets.table.map((s) => fix(applyColumnTypeFixes(s))).join(";\n\n") + ";",
  "-- primary keys\n" + primaryKeyStatements.map(fix).join(";\n\n") + ";",
  "-- checks\n" + checkStatements.map(fix).join(";\n\n") + ";",
  "-- foreign keys\n" + buckets.fk.map(fix).join(";\n\n") + ";",
  "-- indexes\n" + buckets.index.map(fix).join(";\n\n") + ";",
  "-- functions\n" + buckets.fn.map(fix).join(";\n\n") + ";",
  "-- views\n" + (buckets.view.length ? buckets.view.map(fix).join(";\n\n") + ";" : "-- none"),
  extraTables,
  "-- rls\n" + buckets.rls.map(fix).join(";\n\n") + ";",
  "-- policies\n" + buckets.policy.map(fix).join(";\n\n") + ";",
  "-- triggers\n" + buckets.trigger.map(fix).join(";\n\n") + ";",
  "-- other\n" + (buckets.other.length ? buckets.other.map(fix).join(";\n\n") + ";" : "-- none"),
  footer,
];
let finalSql = parts.join("\n\n");

// The InsForge view exposed every customer email to any authenticated caller.
// Restrict it to admins, matching the only code paths that read it.
finalSql = finalSql.replace(
  /CREATE OR REPLACE VIEW customer_profiles[\s\S]*?;/i,
  `CREATE OR REPLACE VIEW public.customer_profiles AS
  SELECT p.user_id, p.display_name, p.created_at, u.email
    FROM public.profiles p
    LEFT JOIN auth.users u ON u.id = p.user_id
   WHERE public.is_admin(auth.uid());`,
);

// These two SECURITY DEFINER functions take a caller-supplied user id and are
// callable with the signed-in user's key, so they must prove the id is the
// caller's before touching that user's rows.
finalSql = finalSql.replace(
  /(CREATE OR REPLACE FUNCTION public\.get_user_profile\(p_user_id uuid\)[\s\S]*?)WHERE p\.user_id = p_user_id;/,
  (_m, head) => `${head}WHERE p.user_id = p_user_id AND p_user_id = auth.uid();`,
);
finalSql = finalSql.replace(
  /(CREATE OR REPLACE FUNCTION public\.toggle_wishlist\(p_user_id uuid, p_book_id text\)[\s\S]*?AS \$function\$\nDECLARE\n  v_exists BOOLEAN;\nBEGIN\n)/,
  (_m, head) =>
    `${head}  IF p_user_id IS DISTINCT FROM auth.uid() THEN\n    RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501';\n  END IF;\n\n`,
);

// The snapshot predates db/migrations/025_fix_guest_grant_creation.sql. Its
// guest branch inserts user_id = NULL without is_guest / guest_token_hash /
// expires_at, which violates grant_has_owner and breaks every guest
// fulfillment. Restore the fixed insert (guest grants get a per-item token
// hash and an 'infinity' expiry; downloads remain unlimited). The hash is
// derived per item because download_grants.guest_token_hash is UNIQUE, and a
// multi-item guest order would otherwise only get one grant.
finalSql = finalSql.replace(
  /insert into download_grants \(\n\s*order_id, order_item_id, user_id, token_hash,\n\s*max_downloads, download_count, expires_at\n\s*\) values \(\n\s*p_order_id, v_item\.item_id, NULL,\n\s*encode\(sha256\(gen_random_bytes\(32\)\), 'hex'\),\n\s*NULL, 0, NULL\n\s*\)\n\s*on conflict do nothing/,
  `insert into download_grants (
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
      on conflict do nothing`,
);

// ---------------------------------------------------------------------------
// Defense in depth for the admin impls.
//
// The explicit grant allowlist in the footer is the primary control. These
// edits make a future grant mistake non-exploitable: every impl checks admin
// membership itself and pins search_path.
// ---------------------------------------------------------------------------
function hardenAdminImpls(text) {
  return text.replace(
    /CREATE OR REPLACE FUNCTION public\.(admin_[a-z0-9_]+_impl)\([\s\S]*?\$function\$;/g,
    (block) => {
      let out = block;
      if (!/SET search_path/i.test(out)) {
        out = out.replace(
          /(\n LANGUAGE plpgsql\n SECURITY DEFINER)/,
          "$1\n SET search_path TO 'public', 'extensions'",
        );
      }
      if (!/PERFORM public\.require_admin\(\)/.test(out)) {
        out = out.replace(
          /(AS \$function\$[\s\S]*?\nBEGIN\n)/,
          "$1  PERFORM public.require_admin();\n\n",
        );
      }
      return out;
    },
  );
}

function assertAdminImplsLockedDown(text) {
  const problems = [];

  const grantRe =
    /grant\s+execute\s+on\s+function\s+(?:public\.)?([a-z0-9_]+)(?:\s*\([^)]*\))?\s+to\s+([^;]+);/gi;
  for (const match of text.matchAll(grantRe)) {
    const fn = match[1].toLowerCase();
    const roles = match[2].toLowerCase();
    if (fn.endsWith("_impl") && /\b(anon|authenticated|public)\b/.test(roles)) {
      problems.push(`grant execute on ${fn} to ${match[2].trim()}`);
    }
  }

  if (/like\s+'admin\\_%'/i.test(text)) {
    problems.push("wildcard admin function grant (`like 'admin\\_%'`) is forbidden");
  }

  const fnRe =
    /CREATE OR REPLACE FUNCTION\s+(?:public\.)?(admin_[a-z0-9_]+_impl)\s*\([\s\S]*?\$function\$;/gi;
  const seen = new Set();
  for (const match of text.matchAll(fnRe)) {
    const name = match[1].toLowerCase();
    const block = match[0];
    seen.add(name);
    if (!/PERFORM public\.require_admin\(\)/.test(block)) {
      problems.push(`${name} does not call require_admin()`);
    }
    if (!/SET search_path/i.test(block)) {
      problems.push(`${name} does not pin search_path`);
    }
  }
  if (seen.size === 0) problems.push("no admin_*_impl functions found to verify");

  if (problems.length > 0) {
    throw new Error(`Refusing to write unsafe schema:\n - ${problems.join("\n - ")}`);
  }
  return seen.size;
}

// ---------------------------------------------------------------------------
// Payment integrity indexes (migration 004, folded in for rebuilds).
//
// The snapshot predates these: orders.payment_reference must be unique per
// transaction (replay backstop), and payment_events dedupe is per verdict
// (provider, transaction, status), not per transaction. Refuse to write a
// schema where either transform did not apply.
// ---------------------------------------------------------------------------
function applyPaymentIntegrityIndexes(text) {
  const eventsBefore =
    "CREATE UNIQUE INDEX payment_events_provider_provider_transaction_id_key ON public.payment_events USING btree (provider, provider_transaction_id)";
  if (!text.includes(eventsBefore)) {
    throw new Error("payment_events dedupe index not found in snapshot; refusing to write schema");
  }
  let out = text.replace(
    eventsBefore,
    "CREATE UNIQUE INDEX payment_events_provider_txn_status_key ON public.payment_events USING btree (provider, provider_transaction_id, status)",
  );
  const ordersIndex =
    "CREATE UNIQUE INDEX orders_payment_reference_key ON public.orders USING btree (payment_reference) WHERE (payment_reference IS NOT NULL);";
  if (!out.includes("orders_payment_reference_key")) {
    out = out.replace(
      "-- functions\n",
      "-- payment integrity (004)\n" + ordersIndex + "\n\n-- functions\n",
    );
  }
  if (!out.includes("orders_payment_reference_key")) {
    throw new Error("orders payment_reference unique index was not added; refusing to write schema");
  }
  return out;
}

finalSql = applyPaymentIntegrityIndexes(finalSql);

finalSql = hardenAdminImpls(finalSql);
const hardenedImpls = assertAdminImplsLockedDown(finalSql);

writeFileSync(out, finalSql, "utf8");

console.log("wrote", out);
console.log("admin impls hardened:", hardenedImpls);
console.log("counts:", Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, v.length])));
