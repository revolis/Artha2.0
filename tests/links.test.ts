import { describe, expect, it } from "vitest"

import { externalHref, linkLabel, sanitizeNext } from "@/lib/links"

describe("sanitizeNext", () => {
  it("accepts safe relative in-app paths with query and hash", () => {
    expect(sanitizeNext("/dashboard")).toBe("/dashboard")
    expect(sanitizeNext("/entries?year=2026&q=airdrop#row-1")).toBe(
      "/entries?year=2026&q=airdrop#row-1"
    )
    expect(sanitizeNext("/outlays")).toBe("/outlays")
    expect(sanitizeNext("/lending")).toBe("/lending")
  })

  it("rejects nullish, empty, and non-leading-slash values", () => {
    expect(sanitizeNext(null)).toBe("/dashboard")
    expect(sanitizeNext(undefined)).toBe("/dashboard")
    expect(sanitizeNext("")).toBe("/dashboard")
    expect(sanitizeNext("entries")).toBe("/dashboard")
    expect(sanitizeNext("entries", "/portfolio")).toBe("/portfolio")
  })

  it("blocks open-redirect protocols, protocol-relative, backslash, and control-char bypasses", () => {
    const attacks = [
      "https://evil.com/phish",
      "http://evil.com",
      "//evil.com",
      "//evil.com/dashboard",
      "/\\evil.com",
      "/\t/evil.com",
      "/\n/evil.com",
      "/\r/evil.com",
      "/\u0000/evil.com",
      "javascript:alert(1)",
      "///evil.com",
    ]

    for (const vector of attacks) {
      expect(sanitizeNext(vector), `vector: ${JSON.stringify(vector)}`).toBe(
        "/dashboard"
      )
    }
  })

  it("blocks auth and demo redirect loops case-insensitively", () => {
    const loops = [
      "/demo",
      "/demo?next=/entries",
      "/DEMO/start",
      "/login",
      "/Login?next=/dashboard",
      "/signup",
      "/forgot-password",
      "/auth",
      "/auth/callback?code=abc",
    ]

    for (const path of loops) {
      expect(sanitizeNext(path), `loop: ${path}`).toBe("/dashboard")
    }
  })
})

describe("externalHref and linkLabel", () => {
  it("normalizes scheme-less domains to https and formats readable labels", () => {
    expect(externalHref("www.claude.ai/pricing")).toBe(
      "https://www.claude.ai/pricing"
    )
    expect(linkLabel("www.claude.ai/pricing")).toBe("claude.ai/pricing")
    expect(externalHref("https://0xr8n.me/")).toBe("https://0xr8n.me/")
    expect(linkLabel("https://0xr8n.me/")).toBe("0xr8n.me")
  })

  it("rejects dangerous or non-http(s) URL schemes", () => {
    expect(externalHref("")).toBeNull()
    expect(externalHref(undefined)).toBeNull()
    expect(externalHref("javascript:alert(1)")).toBeNull()
    expect(externalHref("JAVASCRIPT:alert(1)")).toBeNull()
    expect(externalHref("data:text/html,<script>alert(1)</script>")).toBeNull()
    expect(externalHref("vbscript:msgbox(1)")).toBeNull()
    expect(externalHref("mailto:test@example.com")).toBeNull()
    expect(externalHref("file:///etc/passwd")).toBeNull()
  })
})
