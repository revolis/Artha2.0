"use client"

// The doorway into the live demo.
//
// Signing in takes a moment and a blank screen in that moment reads as a
// broken link, so this says what is happening while it happens. On success it
// leaves for the dashboard with a hard navigation rather than a client-side
// push: the session cookie has just been set, and the middleware has to see it
// on the next request or it will send the visitor back to sign in.

import * as React from "react"
import Link from "next/link"

import { ArthaMark } from "@/components/layout/artha-mark"
import { Button } from "@/components/ui/button"
import { signOut } from "@/lib/auth-flow"
import { DEMO_USER_ID, enterDemo } from "@/lib/demo"
import { createClient } from "@/lib/supabase/client"

/**
 * Where to land after signing in.
 *
 * Read from the address bar rather than useSearchParams, which would want a
 * Suspense boundary around the page. Only same-site paths are accepted: a
 * value like "//evil.example.com" is a valid URL to a browser, and handing an
 * open redirect to a page anyone can reach is how a demo link becomes a
 * phishing link.
 */
function destination(): string {
  if (typeof window === "undefined") return "/dashboard"
  const next = new URLSearchParams(window.location.search).get("next")
  if (
    !next ||
    !next.startsWith("/") ||
    next.startsWith("//") ||
    next.startsWith("/\\")
  ) {
    return "/dashboard"
  }
  return next
}

type DemoStatus =
  | { kind: "loading" }
  | { kind: "signed-in"; email?: string }
  | { kind: "switching" }
  | { kind: "error"; message: string }

export function DemoEntry() {
  const [status, setStatus] = React.useState<DemoStatus>({ kind: "loading" })
  const started = React.useRef(false)

  const launchDemo = React.useCallback(async () => {
    const next = destination()
    setStatus({ kind: "switching" })
    try {
      await enterDemo()
      // A full navigation, not a client-side push: the session cookie has
      // only just been set and the middleware has to see it on the next
      // request, or the visitor is sent straight back to sign in.
      window.location.replace(next)
    } catch {
      setStatus({
        kind: "error",
        message:
          "The demo could not be opened just now. It may be being reset — try again in a moment.",
      })
    }
  }, [])

  const signOutAndEnterDemo = React.useCallback(async () => {
    setStatus({ kind: "switching" })
    try {
      await signOut()
    } catch {
      // Proceed to demo sign-in even if sign-out reported a network blip.
    }
    await launchDemo()
  }, [launchDemo])

  React.useEffect(() => {
    // Effects run twice in development; signing in twice is harmless but the
    // second failure would overwrite a good first result.
    if (started.current) return
    started.current = true

    void (async () => {
      try {
        const supabase = createClient()
        const { data } = await supabase.auth.getUser()
        const user = data.user
        if (user && user.id !== DEMO_USER_ID) {
          setStatus({ kind: "signed-in", email: user.email ?? undefined })
          return
        }
      } catch {
        // If session lookup fails, fall through and try entering the demo.
      }

      await launchDemo()
    })()
  }, [launchDemo])

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 px-6 text-center">
      <ArthaMark className="size-12 text-foreground" />

      {status.kind === "signed-in" ? (
        <>
          <div className="flex flex-col gap-2">
            <h1 className="text-xl font-semibold tracking-tight">
              You&apos;re already signed in
            </h1>
            <p className="max-w-sm text-sm text-muted-foreground">
              {status.email
                ? `You're currently signed in as ${status.email}. Entering the live demo will sign you out of your account.`
                : "You're currently signed in to your account. Entering the live demo will sign you out."}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button render={<Link href="/dashboard" />} nativeButton={false}>
              Return to my dashboard
            </Button>
            <Button
              variant="outline"
              onClick={() => void signOutAndEnterDemo()}
            >
              Sign out &amp; enter Demo
            </Button>
          </div>
        </>
      ) : status.kind === "error" ? (
        <>
          <div className="flex flex-col gap-2">
            <h1 className="text-xl font-semibold tracking-tight">
              Demo unavailable
            </h1>
            <p className="max-w-sm text-sm text-muted-foreground">
              {status.message}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button onClick={() => void launchDemo()}>Try again</Button>
            <Button
              variant="outline"
              render={<Link href="/" />}
              nativeButton={false}
            >
              Back to home
            </Button>
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-2">
          <h1 className="text-xl font-semibold tracking-tight">
            Opening the demo
          </h1>
          <p className="max-w-sm text-sm text-muted-foreground">
            Loading three years of sample entries. This takes a second.
          </p>
        </div>
      )}
    </main>
  )
}
