"use client"

// The browser client. One instance per tab, reused — creating a second one
// gives you a second auth listener and two copies of the session.

import { createBrowserClient } from "@supabase/ssr"

import type { Database } from "@/lib/supabase/database.types"

let client: ReturnType<typeof createBrowserClient<Database>> | null = null
let lastUserId: string | null | undefined = undefined
let resetHandler: (() => void) | null = null
let sessionSettled: Promise<void> | null = null

/**
 * Registers the cache-clearing handler invoked whenever the signed-in user
 * changes (sign-out, sign-in after browsing public pages, or account switch).
 * Kept as a registration hook to avoid a static import cycle with the stores.
 */
export function registerAuthReset(handler: () => void) {
  resetHandler = handler
}

/** Whether the browser client currently tracks a signed-in user. */
export function hasSignedInUser(): boolean {
  return Boolean(lastUserId)
}

function attachAuthListener(
  supabase: ReturnType<typeof createBrowserClient<Database>>
) {
  supabase.auth.onAuthStateChange((event, session) => {
    const nextUserId = session?.user?.id ?? null
    const switched =
      event === "SIGNED_OUT" ||
      (lastUserId !== undefined && nextUserId !== lastUserId)
    lastUserId = nextUserId

    if (switched) {
      // Refresh sessionReady() on every user transition so stores never stay
      // pinned to an earlier unauthenticated load, and wipe all client caches.
      // Never call getSession() synchronously inside onAuthStateChange (can
      // deadlock Supabase's auth lock).
      if (resetHandler) {
        const clear = resetHandler
        sessionSettled = Promise.resolve()
        try {
          clear()
        } catch {
          // Best-effort cleanup; never break Supabase's auth event dispatch.
        }
      } else {
        sessionSettled = import("@/lib/data/clear")
          .then((mod) => {
            resetHandler = mod.clearAllData
            mod.clearAllData()
          })
          .catch(() => undefined)
      }
    } else if (!sessionSettled) {
      sessionSettled = Promise.resolve()
    }
  })
}

export function createClient() {
  if (typeof window === "undefined") {
    return createBrowserClient<Database>(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
    )
  }
  if (client) return client
  client = createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
  )
  attachAuthListener(client)
  return client
}

/**
 * Resolves once the client has finished restoring the session from cookies.
 *
 * Every table is behind row-level security, so a read issued before the
 * session is hydrated goes out unauthenticated and comes back with **zero
 * rows** — not an error. A store cannot tell that apart from an empty account:
 * it records a successful, empty load and never asks again, and the page sits
 * at nothing until it is reloaded by hand. Arriving through /demo made this
 * easy to hit, because the sign-in and the first render are moments apart.
 *
 * getSession() forces that restore to complete. On any auth transition
 * (sign-in after browsing public pages, sign-out, or account switch), the
 * onAuthStateChange listener refreshes this promise and clears client caches.
 */
export function sessionReady(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve()
  if (!sessionSettled) {
    const supabase = createClient()
    const initial = supabase.auth
      .getSession()
      .then(({ data }) => {
        if (lastUserId === undefined) {
          lastUserId = data.session?.user?.id ?? null
        }
      })
      .catch(() => undefined)
    if (!sessionSettled) {
      sessionSettled = initial
    }
  }
  return sessionSettled
}
