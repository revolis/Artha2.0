// Fetches today's exchange rates and records them.
//
// Two jobs in one. The obvious one is keeping the rates current: they used to
// sit in each browser's localStorage and only moved when somebody pressed
// "Update rates", so a device that had never been told to refresh kept
// converting at the seeded figures forever.
//
// The other is keeping the project alive. Supabase pauses a free project after
// seven days without database traffic, and this app is used in bursts — a
// handful of entries at the end of a month, then nothing. A daily call writes a
// row, which is traffic, whether or not anyone visited.
//
// Open to anyone on purpose: JWT verification is off so a scheduler can call it
// without holding a key. That is safe because it takes no input, writes only a
// public exchange rate, and is idempotent — calling it twice in a day rewrites
// the same row. It also refuses to re-fetch within the hour, so hammering it
// costs nothing.

import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "jsr:@supabase/supabase-js@2"

// Daily mid-market rates, served from a CDN as plain JSON. No key, no signup.
const RATES_URL =
  "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json"

// The currencies Artha offers. Anything else in the feed is ignored.
const WANTED = ["USD", "NPR", "INR", "EUR", "GBP", "AED"] as const

const MIN_MINUTES_BETWEEN_FETCHES = 60

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    // supabase-js sends x-client-info on every functions.invoke, and
    // newer versions add x-supabase-api-version. A header the browser
    // asks for and does not get back fails the preflight, and the POST
    // is then never sent — the request does not fail loudly, it simply
    // never happens.
    "authorization, content-type, apikey, x-client-info, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  })
}

const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const FEED_TIMEOUT_MS = 10_000

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors })
  if (req.method !== "POST" && req.method !== "GET") {
    return json({ refreshed: false, error: "Method not allowed." }, 405)
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  )

  // Order by `fetched_at desc` (not `as_of desc`) so a weekend/lagging feed
  // date cannot defeat the 60-minute refresh throttle.
  const { data: latest, error: readErr } = await admin
    .from("fx_rates")
    .select("as_of, rates, fetched_at")
    .order("fetched_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  if (readErr) {
    console.error("refresh-rates: failed to read latest rates:", readErr)
    return json({ refreshed: false, error: "Could not read rate cache." }, 503)
  }

  const freshEnough =
    latest?.fetched_at &&
    Date.now() - new Date(latest.fetched_at).getTime() <
      MIN_MINUTES_BETWEEN_FETCHES * 60 * 1000

  if (freshEnough) {
    return json({
      refreshed: false,
      reason: "already fetched recently",
      asOf: latest.as_of,
    })
  }

  let payload: { date?: string; usd?: Record<string, number> }
  try {
    const res = await fetch(RATES_URL, {
      cache: "no-store",
      signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
    })
    if (!res.ok) {
      console.error(`refresh-rates: upstream feed returned ${res.status}`)
      return json({ refreshed: false, error: "Upstream rate feed error." }, 502)
    }
    payload = await res.json()
  } catch (cause) {
    console.error("refresh-rates: upstream feed threw:", cause)
    return json({ refreshed: false, error: "Could not reach rate feed." }, 502)
  }

  const table = payload.usd
  if (!table || typeof table !== "object") {
    return json({ refreshed: false, error: "Unexpected feed shape." }, 502)
  }

  const rates: Record<string, number> = { USD: 1 }
  let matched = 0
  for (const code of WANTED) {
    if (code === "USD") continue
    const value = table[code.toLowerCase()]
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      rates[code] = value
      matched += 1
    }
  }

  // A payload missing almost everything is a broken feed, not new rates —
  // better to keep yesterday's figures than to overwrite them with nothing.
  if (matched < WANTED.length - 1) {
    return json(
      { refreshed: false, error: "Incomplete exchange rate payload." },
      502
    )
  }

  const asOf =
    typeof payload.date === "string" && ISO_DAY_RE.test(payload.date)
      ? payload.date
      : todayIso()

  const { error } = await admin.from("fx_rates").upsert({
    as_of: asOf,
    rates,
    source: "live",
    fetched_at: new Date().toISOString(),
  })

  if (error) {
    console.error("refresh-rates: upsert failed:", error)
    return json({ refreshed: false, error: "Could not store rates." }, 500)
  }

  return json({ refreshed: true, asOf, rates })
})
