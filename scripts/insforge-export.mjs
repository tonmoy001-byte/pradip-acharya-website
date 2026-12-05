// scripts/insforge-export.mjs
// Emergency export of the InsForge backend before it shuts down.
// Dumps every public table/view to JSON and downloads every referenced storage
// object. Run with:
//   node --env-file=.env.local scripts/insforge-export.mjs
// Requires NEXT_PUBLIC_INSFORGE_URL, NEXT_PUBLIC_INSFORGE_ANON_KEY and
// INSFORGE_SERVICE_KEY (or INSFORGE_API_KEY) in .env.local.
// Never prints secret values.

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

const BASE = (process.env.NEXT_PUBLIC_INSFORGE_URL || process.env.INSFORGE_URL || "").replace(/\/+$/, "");
const ANON = process.env.NEXT_PUBLIC_INSFORGE_ANON_KEY || "";
const SERVICE = process.env.INSFORGE_SERVICE_KEY || process.env.INSFORGE_API_KEY || "";

if (!BASE) die("NEXT_PUBLIC_INSFORGE_URL is missing");
if (!SERVICE) die("INSFORGE_SERVICE_KEY (or INSFORGE_API_KEY) is missing");

const AUTH_HEADERS = {
  apikey: ANON || SERVICE,
  Authorization: `Bearer ${SERVICE}`,
};

// Public tables/views. Unknown names are reported, not fatal.
const TABLES = [
  "admin_memberships",
  "book_formats",
  "books",
  "categories",
  "contact_rate_limits",
  "customer_profiles",
  "digital_assets",
  "download_grants",
  "guest_checkout_rate_limits",
  "order_items",
  "orders",
  "payment_attempts",
  "payment_events",
  "posts",
  "profiles",
  "rate_limits",
  "site_settings",
];

const PAGE = 1000;
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const OUT = path.join(process.cwd(), "backups", `insforge-export-${stamp}`);
mkdirSync(path.join(OUT, "data"), { recursive: true });
mkdirSync(path.join(OUT, "storage"), { recursive: true });

const manifest = { base: BASE, startedAt: new Date().toISOString(), tables: {}, storage: [], missing: [], errors: [] };

function die(msg) {
  console.error("FATAL:", msg);
  process.exit(1);
}

async function getJson(url) {
  const res = await fetch(url, { headers: AUTH_HEADERS });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

async function exportTable(table) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE) {
    const url = `${BASE}/api/database/records/${table}?select=*&limit=${PAGE}&offset=${offset}`;
    let page;
    try {
      page = await getJson(url);
    } catch (err) {
      manifest.errors.push({ table, offset, error: String(err).slice(0, 400) });
      return null;
    }
    if (!Array.isArray(page)) {
      manifest.errors.push({ table, offset, error: "response is not an array" });
      return null;
    }
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  writeFileSync(path.join(OUT, "data", `${table}.json`), JSON.stringify(rows, null, 2));
  manifest.tables[table] = rows.length;
  console.log(`  ${table}: ${rows.length} rows`);
  return rows;
}

function isHttp(v) {
  return typeof v === "string" && /^https?:\/\//i.test(v);
}
function isLocal(v) {
  return typeof v === "string" && v.startsWith("/");
}
function isKey(v) {
  return typeof v === "string" && v.trim() && !isHttp(v) && !isLocal(v);
}

function addKey(bucket, key, source) {
  if (!isKey(key)) return;
  manifest.storage.push({ bucket, key: key.trim(), source });
}

async function downloadObject(entry) {
  const dest = path.join(OUT, "storage", entry.bucket, ...entry.key.split("/").map(safe));
  if (existsSync(dest)) return;
  mkdirSync(path.dirname(dest), { recursive: true });
  const url = `${BASE}/api/storage/buckets/${encodeURIComponent(entry.bucket)}/objects/${entry.key.split("/").map(encodeURIComponent).join("/")}`;
  const res = await fetch(url, { headers: AUTH_HEADERS });
  if (!res.ok) {
    manifest.missing.push({ ...entry, status: res.status });
    return;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(dest, buf);
  entry.bytes = buf.length;
  entry.sha256 = createHash("sha256").update(buf).digest("hex");
}

function safe(part) {
  return part.replace(/[^A-Za-z0-9._-]/g, "_");
}

console.log(`InsForge export -> ${OUT}`);
console.log(`Source: ${BASE}`);
console.log("Tables:");

const data = {};
for (const table of TABLES) {
  data[table] = await exportTable(table);
}

// Auth users (metadata only — password hashes are not exposed by the API).
try {
  const authRes = await getJson(`${BASE}/api/auth/users?limit=1000`);
  const users = Array.isArray(authRes) ? authRes : authRes.data ?? authRes.users ?? [];
  writeFileSync(path.join(OUT, "data", "_auth_users.json"), JSON.stringify(users, null, 2));
  manifest.authUsers = users.length;
  console.log(`\nAuth users: ${users.length}`);
} catch (err) {
  manifest.errors.push({ table: "_auth_users", error: String(err).slice(0, 400) });
}

// Full storage bucket listings (not only DB-referenced keys).
for (const bucket of ["book-covers", "digital-books", "payment-receipts"]) {
  try {
    const listing = await getJson(`${BASE}/api/storage/buckets/${bucket}/objects?limit=1000`);
    const objects = Array.isArray(listing) ? listing : listing.data ?? [];
    manifest.buckets ??= {};
    manifest.buckets[bucket] = objects.length;
    console.log(`Bucket ${bucket}: ${objects.length} objects`);
    for (const obj of objects) addKey(bucket, obj.key, `bucket-list:${bucket}`);
  } catch (err) {
    manifest.errors.push({ table: `bucket:${bucket}`, error: String(err).slice(0, 400) });
  }
}

// Collect storage references from the rows we actually exported.
for (const book of data.books ?? []) {
  addKey("book-covers", book.cover_primary, `books.cover_primary:${book.id}`);
  addKey("book-covers", book.cover_hover, `books.cover_hover:${book.id}`);
}
for (const post of data.posts ?? []) {
  addKey("book-covers", post.cover_image, `posts.cover_image:${post.id}`);
}
for (const asset of data.digital_assets ?? []) {
  addKey("digital-books", asset.storage_key, `digital_assets.storage_key:${asset.id}`);
}
for (const order of data.orders ?? []) {
  addKey("payment-receipts", order.receipt_storage_key, `orders.receipt_storage_key:${order.id}`);
}

// De-duplicate.
const seen = new Set();
manifest.storage = manifest.storage.filter((e) => {
  const k = `${e.bucket}\u0000${e.key}`;
  if (seen.has(k)) return false;
  seen.add(k);
  return true;
});

console.log(`\nStorage objects referenced: ${manifest.storage.length}`);
for (const entry of manifest.storage) {
  try {
    await downloadObject(entry);
  } catch (err) {
    manifest.missing.push({ ...entry, error: String(err).slice(0, 300) });
  }
}

manifest.finishedAt = new Date().toISOString();
manifest.authNote =
  "Auth users (auth.users) are not exposed through the public REST API. If INSFORGE_DATABASE_URL is available, export auth.users separately with pg_dump/psql.";
writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2));

const ok = manifest.storage.filter((s) => s.sha256).length;
console.log(`\nDone. Tables: ${Object.keys(manifest.tables).length}, rows: ${Object.values(manifest.tables).reduce((a, b) => a + b, 0)}`);
console.log(`Storage downloaded: ${ok}/${manifest.storage.length}, missing: ${manifest.missing.length}, table errors: ${manifest.errors.length}`);
console.log(`Backup: ${OUT}`);
if (manifest.missing.length || manifest.errors.length) {
  console.log("Review manifest.json for the exact failures.");
  process.exitCode = 2;
}
