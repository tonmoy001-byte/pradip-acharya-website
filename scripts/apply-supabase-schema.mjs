// scripts/apply-supabase-schema.mjs
// Applies a SQL file (default: db/supabase/001_schema.sql) to the Supabase
// Postgres database in one transaction.
//
// Usage:
//   node --env-file=.env.local scripts/apply-supabase-schema.mjs [file] [--force|--reset]
//
// --reset drops and recreates the public schema first. Use it only on a fresh
// project that has no data; it destroys everything in public.
//
// Uses POSTGRES_URL_NON_POOLING (session pooler) when present, else
// POSTGRES_URL. Both are injected by the Vercel Supabase integration.
// Never prints the connection string or password.

import { readFileSync } from "node:fs"
import { Client } from "pg"

const args = process.argv.slice(2)
const force = args.includes("--force")
const reset = args.includes("--reset")
const file = args.find((a) => !a.startsWith("--")) ?? "db/supabase/001_schema.sql"

const connectionString =
  process.env.POSTGRES_URL_NON_POOLING || process.env.POSTGRES_URL

if (!connectionString) {
  console.error(
    "POSTGRES_URL_NON_POOLING / POSTGRES_URL is missing. " +
      "Run `vercel env pull" +
      ".env.vercel.local` (or add the connection string to .env.local).",
  )
  process.exit(1)
}

const sql = readFileSync(file, "utf8")
if (!sql.trim()) {
  console.error(`empty SQL file: ${file}`)
  process.exit(1)
}

// pg >= 8.16 treats sslmode=require as verify-full, which fails on the
// Supabase pooler's chain. Drop the parameter so the explicit `ssl` option
// below wins. Traffic is still TLS-encrypted.
const url = new URL(connectionString)
url.searchParams.delete("sslmode")

const client = new Client({
  connectionString: url.toString(),
  ssl: { rejectUnauthorized: false },
  statement_timeout: 0,
  query_timeout: 0,
})

try {
  await client.connect()

  if (reset) {
    console.log("Resetting schema public (cascade)...")
    await client.query("begin")
    await client.query("drop schema public cascade")
    await client.query("create schema public")
    await client.query(
      "grant usage on schema public to anon, authenticated, service_role",
    )
    await client.query("commit")
  }

  const existing = await client.query(
    `select count(*)::int as n
       from information_schema.tables
      where table_schema = 'public'
        and table_type = 'BASE TABLE'
        and table_name <> 'schema_migrations'`,
  )
  const tableCount = existing.rows[0]?.n ?? 0

  if (tableCount > 0 && !force) {
    console.error(
      `public already has ${tableCount} table(s). Refusing to apply a one-shot schema. ` +
        `Re-run with --force only if you know the schema is incomplete.`,
    )
    process.exit(1)
  }

  console.log(`Applying ${file} (${(sql.length / 1024).toFixed(1)} KB)...`)

  await client.query("begin")
  await client.query(sql)
  await client.query("commit")

  const counts = await client.query(
    `select
       (select count(*)::int from information_schema.tables
         where table_schema = 'public' and table_type = 'BASE TABLE') as tables,
       (select count(*)::int from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public') as functions,
       (select count(*)::int from pg_policies where schemaname = 'public') as policies`,
  )
  console.log("Applied successfully:", counts.rows[0])
} catch (error) {
  try {
    await client.query("rollback")
  } catch {
    // The connection may already be gone; the original error is what matters.
  }
  console.error("Schema apply failed:", error.message)
  if (error.detail) console.error("detail:", error.detail)
  if (error.hint) console.error("hint:", error.hint)
  process.exitCode = 1
} finally {
  await client.end().catch(() => {})
}
