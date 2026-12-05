import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const root = process.argv[2] ?? process.cwd();
const snapshotPath = path.join(root, "db", "schema-snapshot.sql");
const outDir = path.join(root, "backups");
mkdirSync(outDir, { recursive: true });

const raw = readFileSync(snapshotPath, "utf8");
let sql;
try {
  const parsed = JSON.parse(raw);
  sql = parsed.data;
} catch {
  sql = raw;
}

const outPath = path.join(outDir, "schema-from-snapshot.sql");
writeFileSync(outPath, sql, "utf8");

const tables = [...sql.matchAll(/CREATE TABLE IF NOT EXISTS ([a-z0-9_]+)/gi)].map((m) => m[1]);
const funcs = [...sql.matchAll(/CREATE OR REPLACE FUNCTION (public\.[a-z0-9_]+)/gi)].map((m) => m[1]);
const buckets = sql.match(/storage\.buckets/gi) ?? [];

console.log("wrote", outPath, sql.length, "bytes");
console.log("tables:", [...new Set(tables)].sort().join(", "));
console.log("functions:", [...new Set(funcs)].length);
console.log("auth refs:", (sql.match(/auth\.users/gi) ?? []).length, "| storage refs:", buckets.length);
