// scripts/verify-supabase.mjs
// Post-migration verification: schema shape, RLS, RPC grants, row parity with
// the InsForge export, anon-key data access, and storage object visibility.
//
// Usage: node --env-file=.env.local scripts/verify-supabase.mjs
// Requires NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
// SUPABASE_SERVICE_ROLE_KEY and POSTGRES_URL_NON_POOLING (or POSTGRES_URL).
// Prints names and counts only, never secret values.

import { readFileSync, readdirSync, existsSync, statSync } from "node:fs"
import path from "node:path"
import { Client } from "pg"

const URL_ = (
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  ""
).replace(/\/+$/, "")
const ANON =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  ""
const SERVICE =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || ""
const DB_URL =
  process.env.POSTGRES_URL_NON_POOLING || process.env.POSTGRES_URL || ""

let failures = 0
const ok = (message) => console.log(`  ok   ${message}`)
const bad = (message) => {
  failures++
  console.log(`  FAIL ${message}`)
}
const check = (condition, message) => (condition ? ok(message) : bad(message))

for (const [name, value] of [
  ["NEXT_PUBLIC_SUPABASE_URL", URL_],
  ["NEXT_PUBLIC_SUPABASE_ANON_KEY", ANON],
  ["SUPABASE_SERVICE_ROLE_KEY", SERVICE],
  ["POSTGRES_URL_NON_POOLING / POSTGRES_URL", DB_URL],
]) {
  if (!value) bad(`${name} is missing`)
}
if (failures) process.exit(1)

const anonHeaders = { apikey: ANON, Authorization: `Bearer ${ANON}` }
const serviceHeaders = {
  apikey: SERVICE,
  Authorization: `Bearer ${SERVICE}`,
}

async function restCount(table, headers) {
  const res = await fetch(`${URL_}/rest/v1/${table}?select=*`, {
    headers: { ...headers, Prefer: "count=exact", Range: "0-0" },
  })
  const body = await res.text()
  if (!res.ok) return { status: res.status, count: null, body }
  const range = res.headers.get("content-range") ?? ""
  const count = Number(range.split("/")[1])
  return { status: res.status, count: Number.isFinite(count) ? count : null, body }
}

// ---------- Postgres checks ----------
const db = new Client({
  connectionString: (() => {
    const u = new URL(DB_URL)
    u.searchParams.delete("sslmode")
    return u.toString()
  })(),
  ssl: { rejectUnauthorized: false },
  statement_timeout: 60_000,
})

await db.connect()

const one = async (sql, params) => (await db.query(sql, params)).rows

console.log("== schema ==")
const shape = (
  await one(`select
    (select count(*)::int from information_schema.tables
      where table_schema = 'public' and table_type = 'BASE TABLE') as tables,
    (select count(*)::int from information_schema.table_constraints
      where constraint_schema = 'public' and constraint_type = 'FOREIGN KEY') as fks,
    (select count(*)::int from information_schema.table_constraints
      where constraint_schema = 'public' and constraint_type = 'CHECK'
        and constraint_name not like '%_not_null') as checks,
    (select count(*)::int from pg_policies where schemaname = 'public') as policies,
    (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public') as functions`)
)[0]
check(shape.tables === 18, `tables = ${shape.tables} (expected 18)`)
check(shape.fks === 21, `foreign keys = ${shape.fks} (expected 21)`)
check(shape.checks === 13, `check constraints = ${shape.checks} (expected 13)`)
check(shape.policies === 39, `policies = ${shape.policies} (expected 39)`)
check(shape.functions === 50, `functions = ${shape.functions} (expected 50)`)

const noRls = await one(
  `select c.relname
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
    order by 1`,
)
check(noRls.length === 0, `RLS enabled on every table (${noRls.length} missing)`)

const pks = await one(
  `select count(*)::int as n from information_schema.table_constraints
    where constraint_schema = 'public' and constraint_type = 'PRIMARY KEY'`,
)
check(pks[0].n === 18, `primary keys = ${pks[0].n} (expected 18)`)

console.log("== RPC grants (anon/authenticated) ==")
const granted = await one(
  `select p.proname, pg_get_function_identity_arguments(p.oid) as args,
          has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
          has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and (has_function_privilege('anon', p.oid, 'EXECUTE')
        or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
    order by 1, 2`,
)
const dangerous = granted.filter(
  (r) =>
    /^(settle_order|fulfill_paid_order|refund_order|approve_order_payment|reject_order_payment|create_guest_ebook_order|record_guest_download|mark_guest_delivery_sent|release_guest_delivery_email|upsert_profile|get_user_orders|get_user_downloads|get_user_order_detail|get_wishlist)$/.test(
      r.proname,
    ),
)
check(
  dangerous.length === 0,
  `no privileged RPC is callable with anon/authenticated (${dangerous.length} leaked)`,
)

const implLeaks = granted.filter((r) => /^admin_.*_impl$/.test(r.proname))
check(
  implLeaks.length === 0,
  `no admin_*_impl function is callable with anon/authenticated (${implLeaks.length} leaked)`,
)
console.log(`  info  ${granted.length} functions granted to anon/authenticated:`)
for (const r of granted) console.log(`        ${r.proname}(${r.args})`)

// ---------- row parity ----------
console.log("== row parity with the InsForge export ==")
const backupsDir = path.join(process.cwd(), "backups")
const exportDir = path.join(
  backupsDir,
  readdirSync(backupsDir)
    .filter((d) => d.startsWith("insforge-export-"))
    .sort()
    .pop(),
)
const exported = readdirSync(path.join(exportDir, "data")).filter(
  (f) => f.endsWith(".json") && !f.startsWith("_"),
)
// Views and transient rate-limit buckets are intentionally not imported.
const NOT_IMPORTED = new Set([
  "customer_profiles",
  "contact_rate_limits",
  "guest_checkout_rate_limits",
  "rate_limits",
])
for (const file of exported) {
  const table = file.replace(/\.json$/, "")
  if (NOT_IMPORTED.has(table)) continue
  const rows = JSON.parse(readFileSync(path.join(exportDir, "data", file), "utf8"))
  if (!Array.isArray(rows) || rows.length === 0) continue
  const got = await restCount(table, serviceHeaders)
  // The live database keeps accepting new rows after the import (new orders,
  // payment attempts, grants...). Parity only fails when rows are MISSING.
  check(got.count >= rows.length, `${table}: ${got.count}/${rows.length} imported`)
  if (got.count > rows.length) {
    console.log(`  info  ${table} has ${got.count - rows.length} newer row(s) since the export`)
  }
}

// ---------- anon access ----------
console.log("== anon-key access ==")
const books = await restCount("books", anonHeaders)
check(books.count !== null && books.count >= 1, `books readable by anon (${books.count})`)
const settings = await restCount("site_settings", anonHeaders)
check(settings.count !== null && settings.count >= 1, `site_settings readable by anon (${settings.count})`)
const hidden = (r) => r.count === 0 || [401, 403].includes(r.status)
for (const table of ["orders", "profiles", "download_grants", "payment_attempts", "digital_assets"]) {
  const r = await restCount(table, anonHeaders)
  check(hidden(r), `${table} hidden from anon (${r.count ?? r.status})`)
}
const view = await restCount("customer_profiles", anonHeaders)
check(hidden(view), `customer_profiles hidden from anon (${view.count ?? view.status})`)

// ---------- storage ----------
console.log("== storage ==")
const buckets = await fetch(`${URL_}/storage/v1/bucket`, { headers: serviceHeaders })
const bucketList = buckets.ok ? await buckets.json() : []
const bucketIds = new Set(bucketList.map((b) => b.id))
for (const id of ["book-covers", "digital-books", "payment-receipts"]) {
  check(bucketIds.has(id), `bucket ${id} exists`)
}

const storageRoot = path.join(exportDir, "storage")
const firstFile = (bucket) => {
  const dir = path.join(storageRoot, bucket)
  if (!existsSync(dir)) return null
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const full = path.join(d, name)
      if (statSync(full).isDirectory()) {
        const found = walk(full)
        if (found) return found
      } else {
        return path.relative(dir, full).split(path.sep).join("/")
      }
    }
    return null
  }
  return walk(dir)
}

const cover = firstFile("book-covers")
if (cover) {
  const res = await fetch(
    `${URL_}/storage/v1/object/public/book-covers/${cover
      .split("/")
      .map(encodeURIComponent)
      .join("/")}`,
  )
  check(res.status === 200, `public cover ${cover} -> ${res.status}`)
}

const pdf = firstFile("digital-books")
if (pdf) {
  const res = await fetch(
    `${URL_}/storage/v1/object/public/digital-books/${pdf
      .split("/")
      .map(encodeURIComponent)
      .join("/")}`,
  )
  check(res.status !== 200, `private ebook ${pdf} is not public -> ${res.status}`)
}

await db.end()

console.log(
  failures === 0
    ? "\nAll checks passed."
    : `\n${failures} check(s) failed.`,
)
process.exitCode = failures === 0 ? 0 : 1
