// scripts/import-to-supabase.mjs
// Imports a backups/insforge-export-* directory into Supabase.
// Usage: node --env-file=.env.local scripts/import-to-supabase.mjs [backup-dir]
// Requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
// Idempotent: existing auth users are matched by email, rows use
// resolution=ignore-duplicates, storage uploads use x-upsert.

import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";

const URL_ = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || "";
if (!URL_ || !SERVICE) {
  console.error("FATAL: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  process.exit(1);
}

const H = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" };

const root = process.cwd();
const backupsDir = path.join(root, "backups");
const dirArg = process.argv[2];
const dir = dirArg
  ? path.resolve(dirArg)
  : path.join(backupsDir, readdirSync(backupsDir).filter((d) => d.startsWith("insforge-export-")).sort().pop());
if (!dir || !existsSync(dir)) {
  console.error("FATAL: export directory not found");
  process.exit(1);
}

const load = (name) => JSON.parse(readFileSync(path.join(dir, "data", `${name}.json`), "utf8"));

async function api(method, pathname, body, extraHeaders = {}) {
  const res = await fetch(`${URL_}${pathname}`, {
    method,
    headers: { ...H, ...extraHeaders },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { ok: res.ok, status: res.status, json, text };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- buckets ----------
const BUCKETS = [
  { id: "book-covers", public: true },
  { id: "digital-books", public: false },
  { id: "payment-receipts", public: false },
];
for (const b of BUCKETS) {
  const payload = { id: b.id, name: b.id, public: b.public }
  const r = await api("POST", "/storage/v1/bucket", payload);
  const exists = !r.ok && (r.status === 409 || /already exists/i.test(r.text));
  console.log(`bucket ${b.id}: ${r.ok ? "created" : exists ? "exists" : `error ${r.status} ${r.text.slice(0, 120)}`}`);
}

// ---------- auth users ----------
const authUsers = load("_auth_users");
const existing = await api("GET", "/auth/v1/admin/users?page=1&per_page=1000");
const byEmail = new Map();
for (const u of existing.json?.users ?? []) byEmail.set(String(u.email).toLowerCase(), u.id);

const idMap = new Map();
let created = 0;
for (const u of authUsers) {
  const email = String(u.email).toLowerCase();
  let id = byEmail.get(email);
  if (!id) {
    const password = randomBytes(24).toString("hex");
    const r = await api("POST", "/auth/v1/admin/users", {
      email,
      password,
      email_confirm: true,
      user_metadata: u.metadata ?? {},
    });
    if (r.ok && r.json?.id) {
      id = r.json.id;
      byEmail.set(email, id);
      created++;
    } else if (/already/i.test(r.text)) {
      const again = await api("GET", "/auth/v1/admin/users?page=1&per_page=1000");
      for (const x of again.json?.users ?? []) byEmail.set(String(x.email).toLowerCase(), x.id);
      id = byEmail.get(email);
    } else {
      console.error(`auth user ${email}: ${r.status} ${r.text.slice(0, 160)}`);
      continue;
    }
  }
  if (id) idMap.set(u.id, id);
  await sleep(60);
}
console.log(`auth users: ${idMap.size}/${authUsers.length} mapped (${created} created)`);

// ---------- rows ----------
const USER_COLS = {
  admin_memberships: ["user_id", "granted_by"],
  orders: ["user_id"],
  profiles: ["user_id"],
  download_grants: ["user_id"],
  payment_attempts: ["user_id"],
  payment_events: ["actor_id"],
  addresses: ["user_id"],
  wishlists: ["user_id"],
};

const ORDER = [
  "categories",
  "books",
  "book_formats",
  "digital_assets",
  "profiles",
  "admin_memberships",
  "orders",
  "order_items",
  "download_grants",
  "payment_attempts",
  "payment_events",
  "site_settings",
  "posts",
];

const remap = (table, row) => {
  const out = { ...row };
  for (const col of USER_COLS[table] ?? []) {
    if (out[col] && idMap.has(out[col])) out[col] = idMap.get(out[col]);
    else if (out[col]) {
      console.warn(`  ${table}.${col}: no mapping for ${out[col]} (kept)`);
    }
  }
  return out;
};

for (const table of ORDER) {
  let rows;
  try { rows = load(table); } catch { continue; }
  if (!rows.length) { console.log(`rows ${table}: 0 (skipped)`); continue; }
  const mapped = rows.map((r) => remap(table, r));
  let inserted = 0;
  for (let i = 0; i < mapped.length; i += 200) {
    const chunk = mapped.slice(i, i + 200);
    const r = await api("POST", `/rest/v1/${table}`, chunk, {
      Prefer: "resolution=ignore-duplicates,return=minimal",
    });
    if (!r.ok) {
      console.error(`rows ${table}: FAILED ${r.status} ${r.text.slice(0, 300)}`);
      process.exitCode = 1;
      break;
    }
    inserted += chunk.length;
  }
  console.log(`rows ${table}: ${inserted}/${rows.length}`);
}

// ---------- storage ----------
const storageRoot = path.join(dir, "storage");
let uploaded = 0;
if (existsSync(storageRoot)) {
  for (const bucket of readdirSync(storageRoot)) {
    const bucketDir = path.join(storageRoot, bucket);
    if (!statSync(bucketDir).isDirectory()) continue;
    const walk = (d) => {
      let out = [];
      for (const name of readdirSync(d)) {
        const full = path.join(d, name);
        if (statSync(full).isDirectory()) out = out.concat(walk(full));
        else out.push(full);
      }
      return out;
    };
    for (const file of walk(bucketDir)) {
      const key = path.relative(bucketDir, file).split(path.sep).join("/");
      const ext = path.extname(file).toLowerCase();
      const type = { ".pdf": "application/pdf", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" }[ext] ?? "application/octet-stream";
      const res = await fetch(`${URL_}/storage/v1/object/${bucket}/${key.split("/").map(encodeURIComponent).join("/")}`, {
        method: "POST",
        headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "x-upsert": "true", "Content-Type": type },
        body: readFileSync(file),
      });
      if (res.ok) { uploaded++; console.log(`storage ${bucket}/${key}: uploaded`); }
      else console.error(`storage ${bucket}/${key}: ${res.status} ${(await res.text()).slice(0, 160)}`);
    }
  }
}
console.log(`\nDone. users mapped: ${idMap.size}, storage uploaded: ${uploaded}`);
console.log("Passwords were not exportable — users must use the password-reset flow once email is configured.");
