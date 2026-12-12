// scripts/ci-mock-supabase.mjs
//
// Minimal local Supabase/PostgREST stub for CI builds.
//
// Why this exists: `next build` prerenders the catalogue pages (/, /books,
// /novels, /blog, /llms.txt) from Supabase. The book queries in lib/api.ts
// deliberately throw on error — a failed query must never be cached or
// served as an empty catalogue / 404 in production — so pointing CI at a
// placeholder host (ci-project.supabase.co) makes static generation fail
// or hang. This stub answers those build-time reads with empty results,
// so CI can build with no live network and no real secrets, and production
// behaviour is completely unchanged.
//
// It only ever runs in CI (see .github/workflows/ci.yml), bound to
// 127.0.0.1. It is not a general-purpose mock: writes and auth are not
// implemented beyond returning empty JSON.

import { createServer } from "node:http"

const port = Number(process.env.CI_MOCK_SUPABASE_PORT || 54321)

const server = createServer((req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1")
  const send = (status, body, contentType = "application/json") => {
    res.writeHead(status, { "Content-Type": contentType })
    res.end(typeof body === "string" ? body : JSON.stringify(body))
  }

  if (url.pathname === "/health") {
    return send(200, "ok", "text/plain")
  }

  // RPCs used at build time (get_site_settings) return a JSON object.
  if (url.pathname.startsWith("/rest/v1/rpc/")) {
    return send(200, {})
  }

  // Table reads (books, posts, ...) return an empty list. A maybeSingle()
  // caller sends the PostgREST object Accept header; mirror PostgREST's
  // "no rows" response so supabase-js resolves it as data: null.
  if (url.pathname.startsWith("/rest/v1/")) {
    if ((req.headers.accept || "").includes("application/vnd.pgrst.object+json")) {
      return send(406, {
        code: "PGRST116",
        details: "The result contains 0 rows",
        hint: null,
        message: "JSON object requested, multiple (or no) rows returned",
      })
    }
    res.setHeader("Content-Range", "0-0/0")
    return send(200, [])
  }

  if (url.pathname.startsWith("/auth/v1/")) {
    return send(200, {})
  }

  return send(404, { message: "ci-mock-supabase: not implemented" })
})

server.listen(port, "127.0.0.1", () => {
  console.log(`ci-mock-supabase listening on http://127.0.0.1:${port}`)
})
