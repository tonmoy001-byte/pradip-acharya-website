// scripts/check-db-permissions.mjs
//
// Static regression guard for the database privilege model.
//
// It fails when db/supabase/*.sql would let a normal user reach an internal
// `admin_*_impl` SECURITY DEFINER function, when a wildcard admin grant is
// reintroduced, or when an admin wrapper/impl stops enforcing require_admin().
//
// Usage: node scripts/check-db-permissions.mjs
// Exit code 1 on any violation (wired into CI as `npm run check:db`).

import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"

const dir = path.join(process.cwd(), "db", "supabase")
const files = readdirSync(dir)
  .filter((name) => name.endsWith(".sql"))
  .sort()

const problems = []
const notes = []

function check(condition, message) {
  if (!condition) problems.push(message)
}

const grantRe =
  /grant\s+execute\s+on\s+function\s+(?:public\.)?([a-z0-9_]+)(?:\s*\([^)]*\))?\s+to\s+([^;]+);/gi
const implFnRe =
  /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+(?:public\.)?(admin_[a-z0-9_]+_impl)\s*\([\s\S]*?\$function\$;/gi
const adminFnRe =
  /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+(?:public\.)?(admin_[a-z0-9_]+)\s*\([\s\S]*?\$function\$;/gi

let implCount = 0
let grantCount = 0
const implDefinitions = new Map()
const adminDefinitions = new Map()

for (const file of files) {
  const sql = readFileSync(path.join(dir, file), "utf8")

  // 1. No explicit EXECUTE grant on an internal impl to normal users.
  for (const match of sql.matchAll(grantRe)) {
    grantCount++
    const fn = match[1].toLowerCase()
    const roles = match[2].toLowerCase()
    if (fn.endsWith("_impl") && /\b(anon|authenticated|public)\b/.test(roles)) {
      problems.push(`${file}: grant execute on ${fn} to ${match[2].trim()}`)
    }
  }

  // 2. No name-pattern grants such as `proname like 'admin\_%'`.
  if (/like\s+'admin[^']*_%'/i.test(sql)) {
    problems.push(
      `${file}: wildcard admin function grant found (` +
        `use the explicit allowlist instead of a name pattern)`,
    )
  }

  // 3. Every impl definition must defend itself, even though it is not granted.
  for (const match of sql.matchAll(implFnRe)) {
    implCount++
    const name = match[1].toLowerCase()
    const block = match[0]
    implDefinitions.set(name, file)
    check(
      /PERFORM\s+public\.require_admin\(\)/i.test(block),
      `${file}: ${name} does not call public.require_admin()`,
    )
    check(
      /SET\s+search_path/i.test(block),
      `${file}: ${name} does not pin search_path`,
    )
  }

  for (const match of sql.matchAll(adminFnRe)) {
    adminDefinitions.set(match[1].toLowerCase(), match[0])
  }

  // 4. The allowlist must never contain an impl.
  for (const match of sql.matchAll(/allowed\s+text\[\]\s*:=\s*array\[([^\]]*)\]/gi)) {
    const names = match[1]
      .split(",")
      .map((value) => value.trim().replace(/^'|'$/g, "").toLowerCase())
      .filter(Boolean)
    for (const name of names) {
      check(!name.endsWith("_impl"), `${file}: allowlist contains internal function ${name}`)
      const definition = adminDefinitions.get(name)
      check(Boolean(definition), `${file}: allowlisted admin function ${name} is not defined`)
      if (definition) {
        check(
          /PERFORM\s+public\.require_admin\(\)/i.test(definition),
          `${file}: allowlisted wrapper ${name} does not call public.require_admin()`,
        )
      }
    }
    notes.push(`${file}: admin allowlist has ${names.length} wrapper(s)`)
  }
}

check(implCount > 0, "no admin_*_impl definitions found to verify")
check(grantCount > 0, "no static EXECUTE grants found to verify")

if (problems.length > 0) {
  console.error("Database permission check FAILED:")
  for (const problem of problems) console.error(`  - ${problem}`)
  process.exit(1)
}

console.log("Database permission check passed.")
console.log(`  scanned ${files.length} schema file(s)`)
console.log(`  verified ${implCount} admin impl(s) are guarded and not granted`)
console.log(`  verified ${grantCount} explicit grant statement(s)`)
for (const note of notes) console.log(`  ${note}`)
