// scripts/build.mjs
//
// Build wrapper: `npm run build` runs this instead of `next build` directly.
//
// Why: `next build` prerenders the catalogue pages (/, /books, /novels,
// /blog, /llms.txt) from Supabase, and the book queries in lib/api.ts
// deliberately throw on error — a failed query must never be cached or
// served as an empty catalogue in production. CI therefore cannot point
// at an unreachable placeholder host, but it also must not need live
// network or real secrets.
//
// Behaviour:
// - If NEXT_PUBLIC_SUPABASE_URL is the CI placeholder
//   (https://ci-project.supabase.co, set only in .github/workflows/ci.yml),
//   start the local stub in scripts/ci-mock-supabase.mjs, wait for its
//   /health endpoint, and run `next build` against the stub instead.
// - Otherwise (local dev, Vercel production/preview, any real Supabase
//   URL) run plain `next build` with the environment untouched.
//
// Extra CLI args are passed through to `next build` either way, and the
// build's exit code is propagated.

import { spawn } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const nextBin = join(root, "node_modules", "next", "dist", "bin", "next")
const args = process.argv.slice(2)

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || ""
const isCiPlaceholder = supabaseUrl.includes("ci-project.supabase.co")
const stubPort = Number(process.env.CI_MOCK_SUPABASE_PORT || 54321)
const stubUrl = `http://127.0.0.1:${stubPort}`

function runBuild(env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [nextBin, "build", ...args], {
      cwd: root,
      env,
      stdio: "inherit",
    })
    child.on("error", (err) => {
      console.error(`build.mjs: failed to start next build: ${err.message}`)
      resolve(1)
    })
    child.on("close", (code, signal) => {
      if (signal) {
        console.error(`build.mjs: next build killed by ${signal}`)
        resolve(1)
      } else {
        resolve(code ?? 1)
      }
    })
  })
}

async function waitForStub(stub) {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (stub.exitCode !== null) {
      throw new Error(`ci-mock-supabase exited early (code ${stub.exitCode})`)
    }
    try {
      const res = await fetch(`${stubUrl}/health`)
      if (res.ok) return
    } catch {
      // Stub not up yet; retry.
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`ci-mock-supabase did not become healthy at ${stubUrl}/health`)
}

if (!isCiPlaceholder) {
  process.exit(await runBuild(process.env))
}

console.log(
  "build.mjs: CI placeholder Supabase URL detected; building against local stub",
)
const stub = spawn(
  process.execPath,
  [join(root, "scripts", "ci-mock-supabase.mjs")],
  { cwd: root, env: process.env, stdio: "inherit" },
)

let exitCode = 1
try {
  await waitForStub(stub)
  exitCode = await runBuild({
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: stubUrl,
  })
} catch (err) {
  console.error(`build.mjs: ${err.message}`)
} finally {
  stub.kill("SIGTERM")
}
process.exit(exitCode)
