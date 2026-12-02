import { describe, expect, it } from "vitest"

import {
  getMonthlyPerformance,
  getPerformanceBreakdown,
  getWeekdayPerformance,
} from "@/lib/analytics"
import {
  getAvgMonthlyIncome,
  getEntryYear,
  getNetAmount,
} from "@/lib/entry-math"
import {
  getContributors,
  getPortfolioDelta,
  getPortfolioStats,
} from "@/lib/portfolio"
import type { Entry } from "@/lib/types"

function makeEntry(overrides: Partial<Entry> = {}): Entry {
  return {
    id: "e-1",
    datetime: "2026-02-15T12:00",
    type: "profit",
    amount: 100,
    category: "Trading",
    tags: [],
    ...overrides,
  }
}

describe("entry-math", () => {
  it("computes signed net amounts across all entry types", () => {
    expect(getNetAmount(makeEntry({ type: "profit", amount: 500 }))).toBe(500)
    expect(getNetAmount(makeEntry({ type: "loss", amount: 120 }))).toBe(-120)
    expect(getNetAmount(makeEntry({ type: "fee", amount: 15 }))).toBe(-15)
    expect(getNetAmount(makeEntry({ type: "tax", amount: 40 }))).toBe(-40)
    expect(getNetAmount(makeEntry({ type: "p2p", amount: 300 }))).toBe(0)
    expect(getNetAmount(makeEntry({ type: "transfer", amount: 900 }))).toBe(0)
    expect(getEntryYear(makeEntry({ datetime: "2026-07-04T08:00" }))).toBe(2026)
  })

  it("excludes future-dated entries from current-year monthly average", () => {
    const now = new Date(2026, 2, 15) // Mar 15, 2026 -> 3 elapsed months
    const entries = [
      makeEntry({ id: "1", datetime: "2026-01-10T10:00", amount: 300 }),
      makeEntry({ id: "2", datetime: "2026-03-10T10:00", amount: 300 }),
      makeEntry({ id: "3", datetime: "2026-09-01T10:00", amount: 9000 }), // future
    ]
    expect(getAvgMonthlyIncome(entries, 2026, now)).toBe(200)
  })
})

describe("portfolio math and future-date alignment", () => {
  it("tracks P2P cash-outs and cash-ins on portfolio value without altering net income", () => {
    const now = new Date(2026, 4, 1) // May 1, 2026
    const entries: Entry[] = [
      makeEntry({
        id: "1",
        datetime: "2026-02-01T10:00",
        type: "profit",
        amount: 1000,
        category: "Airdrops",
      }),
      makeEntry({
        id: "2",
        datetime: "2026-02-10T10:00",
        type: "p2p",
        amount: 400,
        p2p: {
          direction: "usd-to-cash",
          rate: 138,
          cashAmount: 55200,
          cashCurrency: "NPR",
        },
      }),
      makeEntry({
        id: "3",
        datetime: "2026-03-01T10:00",
        type: "p2p",
        amount: 100,
        p2p: {
          direction: "cash-to-usd",
          rate: 137,
          cashAmount: 13700,
          cashCurrency: "NPR",
        },
      }),
      makeEntry({
        id: "4",
        datetime: "2026-11-01T10:00", // future relative to May 1
        type: "profit",
        amount: 5000,
        category: "Airdrops",
      }),
    ]

    expect(getPortfolioDelta(entries[1])).toBe(-400)
    expect(getPortfolioDelta(entries[2])).toBe(100)

    const stats = getPortfolioStats(entries, 2026, now)
    expect(stats.netIncome).toBe(1000)
    expect(stats.portfolioValue).toBe(700)

    const contributors = getContributors(
      entries,
      2026,
      "category",
      (e) => e.category,
      now
    )
    expect(contributors).toHaveLength(1)
    expect(contributors[0].net).toBe(1000)
    expect(contributors[0].gross).toBe(1000)
  })
})

describe("analytics aggregations", () => {
  it("excludes routine fees and taxes from winRate while counting them in expense/net", () => {
    const entries: Entry[] = [
      makeEntry({ id: "1", type: "profit", amount: 500, category: "Trading" }),
      makeEntry({ id: "2", type: "loss", amount: 100, category: "Trading" }),
      makeEntry({ id: "3", type: "fee", amount: 25, category: "Trading" }),
      makeEntry({ id: "4", type: "tax", amount: 50, category: "Trading" }),
    ]
    const rows = getPerformanceBreakdown(entries, 2026, (e) => e.category)
    expect(rows).toHaveLength(1)
    expect(rows[0].wins).toBe(1)
    expect(rows[0].losses).toBe(1)
    expect(rows[0].winRate).toBe(50)
    expect(rows[0].expense).toBe(175)
    expect(rows[0].net).toBe(325)
  })

  it("ignores malformed month/weekday dates safely and sets topCategory null when net <= 0", () => {
    const entries: Entry[] = [
      makeEntry({
        id: "1",
        datetime: "2026-03-10T10:00",
        type: "loss",
        amount: 200,
        category: "BadTrade",
      }),
      makeEntry({
        id: "2",
        datetime: "2026-99-99T10:00",
        type: "profit",
        amount: 999,
        category: "Corrupt",
      }),
    ]
    const months = getMonthlyPerformance(entries, 2026)
    expect(months[2].net).toBe(-200)
    expect(months[2].topCategory).toBeNull()

    const weekdays = getWeekdayPerformance(entries, 2026)
    const totalCount = weekdays.reduce((sum, d) => sum + d.count, 0)
    expect(totalCount).toBe(1)
  })
})
