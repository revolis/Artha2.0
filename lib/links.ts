/**
 * Turns something a person typed into a link that can safely be followed.
 *
 * Two problems, both from the same place — these values are typed by hand into
 * a form with no validation beyond "looks like text".
 *
 * A URL without a scheme is not a URL. "www.buildpad.com" in an href is a
 * *relative* path, so the browser asks the site for /www.buildpad.com and the
 * link appears broken. Anything without a scheme is assumed to be https.
 *
 * And a scheme can be anything, including javascript:, which in an href is a
 * script that runs on click. Only http and https come back; everything else
 * returns null and the caller renders plain text instead of a link.
 */
export function externalHref(value: string | undefined): string | null {
  const trimmed = value?.trim()
  if (!trimmed) return null

  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`

  try {
    const url = new URL(withScheme)
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.href
      : null
  } catch {
    return null
  }
}

/** The bit worth reading — "buildpad.com/claim" rather than the whole thing. */
export function linkLabel(value: string | undefined): string {
  const href = externalHref(value)
  if (!href) return value?.trim() ?? ""
  const url = new URL(href)
  const path = url.pathname === "/" ? "" : url.pathname
  return `${url.host.replace(/^www\./, "")}${path}${url.search}`
}

const DISALLOWED_NEXT_PREFIXES = [
  "/demo",
  "/login",
  "/signup",
  "/forgot-password",
  "/auth",
]

const DUMMY_ORIGIN = "https://artha.invalid"

/**
 * Validates a post-auth / post-demo `?next=` redirect target so it can never
 * leave this origin or bounce back into an auth/demo loop.
 *
 * Rejects ASCII control characters (`\t`, `\n`, `\r`, etc.) and backslashes
 * before parsing: per the WHATWG URL spec, browsers silently strip ASCII tabs
 * and newlines, so `/\t/evil.com` would bypass a naive `!startsWith("//")`
 * check and navigate off-site.
 */
export function sanitizeNext(
  value: string | null | undefined,
  fallback = "/dashboard"
): string {
  if (typeof value !== "string") return fallback
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return fallback
  if (!value.startsWith("/") || value.startsWith("//")) return fallback

  try {
    const parsed = new URL(value, DUMMY_ORIGIN)
    if (parsed.origin !== DUMMY_ORIGIN) return fallback
    if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) {
      return fallback
    }
    const lowerPath = parsed.pathname.toLowerCase()
    if (
      DISALLOWED_NEXT_PREFIXES.some(
        (prefix) => lowerPath === prefix || lowerPath.startsWith(`${prefix}/`)
      )
    ) {
      return fallback
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return fallback
  }
}
