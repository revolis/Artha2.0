import { NextResponse, type NextRequest } from "next/server"

import { sanitizeNext } from "@/lib/links"
import { createClient } from "@/lib/supabase/server"

/**
 * Where Google sends the user back to. Exchanges the one-time code for a
 * session cookie, then forwards them on.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get("code")
  // Only ever redirect within this site — `next` arrives from the query string
  // and must pass strict same-origin validation.
  const destination = sanitizeNext(searchParams.get("next"))

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      return NextResponse.redirect(new URL(destination, origin))
    }
  }

  return NextResponse.redirect(new URL("/login?error=callback", origin))
}
