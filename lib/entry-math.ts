import type { AppSettings, Entry } from "@/lib/types"

/**
 * Default client settings snapshot before the authenticated user's settings row
 * finishes loading from Supabase. Kept here rather than `lib/mock-data.ts` so
 * authenticated routes never bundle the 1,200+ lines of demo/seed entries.
 */
export const DEFAULT_SETTINGS: AppSettings = {
  displayCurrency: "USD",
  language: "en",
  timezone: "Asia/Kathmandu",
  timeFormat: "12h",
  notifications: {
    goalMilestones: { inApp: true, email: false },
    weeklySummary: { inApp: true, email: false },
    monthlyReport: { inApp: true, email: true },
    largeEntries: { inApp: true, email: false },
    rateSync: { inApp: false, email: false },
    productNews: { inApp: false, email: false },
    loanReminders: { inApp: true, email: true },
  },
  privacyMode: false,
  loginMethod: "google",
  hasPassword: false,
}

/**
 * Money in minus money out. Profit adds; loss, fee, and tax subtract;
 * p2p and transfer move money around without changing net worth.
 */
export function getNetAmount(entry: Entry): number {
  if (entry.type === "profit") return entry.amount
  if (entry.type === "loss" || entry.type === "fee" || entry.type === "tax") {
    return -entry.amount
  }
  return 0
}

export function getEntryYear(entry: Entry): number {
  return Number(entry.datetime.slice(0, 4))
}

/**
 * Average monthly net income for a year, in USD.
 * The current year divides by elapsed months so far and stops at today so
 * future-dated entries never inflate the year-to-date average.
 */
export function getAvgMonthlyIncome(
  entries: Entry[],
  year: number,
  now = new Date()
): number {
  const current = year === now.getFullYear()
  const months = current ? now.getMonth() + 1 : 12
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
  const total = entries
    .filter((entry) => getEntryYear(entry) === year)
    .filter((entry) => !current || entry.datetime.slice(0, 10) <= today)
    .reduce((sum, entry) => sum + getNetAmount(entry), 0)
  return total / months
}
