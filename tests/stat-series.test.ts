import { describe, expect, it } from "vitest"

import { autoBuckets, toStatPoints, trendOf } from "@/lib/stat-series"
import type { Entry } from "@/lib/types"

function makeEntry(id: string, datetime: string, amount: number): Entry {
  return {
    id,
    datetime,
    type: "profit",
    amount,
    tags: [],
  }
}

describe("stat-series bucketing", () => {
  it("anchors autoBuckets to the dataset max timestamp instead of stretching historical years to today", () => {
    const entries = [
      makeEntry("1", "2024-01-10T10:00", 100),
      makeEntry("2", "2024-03-15T10:00", 200),
    ]
    const buckets = autoBuckets(entries)
    expect(buckets).toHaveLength(3) // Jan, Feb, Mar 2024 — not stretched to 2026!
    expect(buckets[0].entries).toHaveLength(1)
    expect(buckets[1].entries).toHaveLength(0)
    expect(buckets[2].entries).toHaveLength(1)
  })

  it("drops entries with malformed timestamps cleanly", () => {
    const entries = [
      makeEntry("1", "not-a-date", 500),
      makeEntry("2", "2026-04-01T09:00", 100),
      makeEntry("3", "2026-04-03T09:00", 250),
    ]
    const buckets = autoBuckets(entries)
    expect(buckets).toHaveLength(3) // Apr 1, 2, 3 (daily granularity < 2 months)
    const cumulative = toStatPoints(
      buckets,
      (list) => list.reduce((sum, e) => sum + e.amount, 0),
      { cumulative: true }
    )
    expect(cumulative.map((p) => p.value)).toEqual([100, 100, 350])
  })

  it("computes trendOf between the last two non-zero points", () => {
    const points = [
      { date: new Date(2026, 0, 1), value: 100 },
      { date: new Date(2026, 1, 1), value: 0 },
      { date: new Date(2026, 2, 1), value: 150 },
    ]
    expect(trendOf(points)).toBe(50)
    expect(trendOf([{ date: new Date(2026, 0, 1), value: 100 }])).toBeNull()
  })
})
