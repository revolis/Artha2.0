import { NextResponse, type NextRequest } from "next/server"
import { createServerClient } from "@supabase/ssr"

import { sanitizeNext } from "@/lib/links"
import type { Database } from "@/lib/supabase/database.types"

/** Routes anyone may see, signed in or not. */
const PUBLIC_ROUTES = [
  "/",
  "/login",
  "/signup",
  "/forgot-password",
  "/auth",
  "/about",
  "/contact",
  "/help",
  // Scheduled jobs arrive with no session, so they have to be let through or
  // the scheduler just collects redirects to the sign-in page. Only /api/cron
  // rather than all of /api, so a future route is not made public by accident.
  "/api/cron",
  // The doorway into the live demo. It signs the visitor in and then leaves
  // for the dashboard, so it has to be reachable before there is a session —
  // otherwise the Live demo button lands on the sign-in page, which is the
  // one place a demo should never send anybody.
  "/demo",
]

function isPublic(pathname: string): boolean {
  // Reject protocol-relative paths like `//dashboard` explicitly; `"/"` must
  // match only the exact landing route, never `startsWith("//")`.
  if (pathname.startsWith("//")) return false
  return PUBLIC_ROUTES.some((route) =>
    route === "/"
      ? pathname === "/"
      : pathname === route || pathname.startsWith(`${route}/`)
  )
}

function redirectWithCookies(
  url: URL | NextRequest["nextUrl"],
  source: NextResponse
): NextResponse {
  const redirect = NextResponse.redirect(url)
  for (const cookie of source.cookies.getAll()) {
    redirect.cookies.set(cookie)
  }
  return redirect
}

/**
 * Refreshes the session on every request and turns unauthenticated visitors
 * away from the application.
 *
 * The cookie juggling is deliberate and load-bearing: Supabase may hand back
 * rotated auth cookies, and they have to be written onto the response that is
 * actually returned. Building a new NextResponse later would drop them and
 * sign the user out on the next navigation.
 */
export async function updateSession(request: NextRequest) {
  const { pathname } = request.nextUrl

  // Cron webhooks and the OAuth callback exchange handle their own server
  // auth; never spend a redundant Auth round-trip on them.
  if (
    pathname === "/auth/callback" ||
    pathname === "/api/cron" ||
    pathname.startsWith("/api/cron/")
  ) {
    return NextResponse.next({ request })
  }

  // Anonymous visitors with no Supabase auth cookies hitting public pages do
  // not need a remote getUser() verification call.
  const hasAuthCookie = request.cookies
    .getAll()
    .some((cookie) => cookie.name.startsWith("sb-"))
  if (!hasAuthCookie && isPublic(pathname)) {
    return NextResponse.next({ request })
  }

  let response = NextResponse.next({ request })

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value)
          }
          response = NextResponse.next({ request })
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options)
          }
        },
      },
    }
  )

  // getUser, not getSession: this one verifies the token with the auth server
  // rather than trusting whatever the cookie claims.
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user && !isPublic(pathname)) {
    const url = request.nextUrl.clone()
    const next = sanitizeNext(`${pathname}${request.nextUrl.search}`)
    url.pathname = "/login"
    url.search = ""
    // So the user lands back where they were headed once they are in.
    url.searchParams.set("next", next)
    return redirectWithCookies(url, response)
  }

  // Someone already signed in has no use for the sign-in screens.
  if (user && ["/login", "/signup", "/forgot-password"].includes(pathname)) {
    const url = request.nextUrl.clone()
    url.pathname = "/dashboard"
    url.search = ""
    return redirectWithCookies(url, response)
  }

  return response
}
