import { describe, expect, it } from "vitest"

import {
  addMonthsIso,
  addYearsIso,
  computeCategoryRoi,
  computeSubscriptionBurn,
  getOutlayMetrics,
  getOutlayRenewalCost,
  outlaysToCSV,
} from "@/lib/outlays"
import type { Currency, Outlay } from "@/lib/types"

function makeOutlay(overrides: Partial<Outlay> = {}): Outlay {
  return {
    id: "outlay-1",
    title: "Claude Max",
    category: "AI Subscriptions",
    currency: "USD",
    initialCost: 200,
    billingCycle: "monthly",
    purchasedAt: "2026-01-31",
    nextRenewalDate: "2026-02-28",
    status: "active",
    tags: [],
    events: [],
    attachments: [],
    ...overrides,
  }
}

const identityToUsd = (amount: number, currency: Currency) =>
  currency === "USD" ? amount : amount / 100

describe("calendar-aware renewal date math", () => {
  it("clamps end-of-month and leap-year dates cleanly", () => {
    expect(addMonthsIso("2026-01-31", 1)).toBe("2026-02-28")
    expect(addMonthsIso("2028-01-31", 1)).toBe("2028-02-29")
    expect(addMonthsIso("2026-12-15", 1)).toBe("2027-01-15")
    expect(addYearsIso("2028-02-29", 1)).toBe("2029-02-28")
    expect(addYearsIso("2026-03-10", 1)).toBe("2027-03-10")
  })
})

describe("getOutlayMetrics", () => {
  it("computes total invested, ROI %, multiple, payback days, and effective unit cost", () => {
    const outlay = makeOutlay({
      initialCost: 120,
      quantity: 100,
      unitLabel: "accounts",
      purchasedAt: "2026-01-01",
      events: [
        {
          id: "e1",
          kind: "cost",
          occurredAt: "2026-01-05T10:00",
          amount: 30,
          label: "Proxies top-up",
        },
        {
          id: "e2",
          kind: "return",
          occurredAt: "2026-01-10T10:00",
          amount: 100,
          label: "Airdrop 1",
        },
        {
          id: "e3",
          kind: "return",
          occurredAt: "2026-01-21T10:00",
          amount: 200,
          label: "Airdrop 2",
        },
      ],
    })

    const m = getOutlayMetrics(outlay)
    expect(m.totalInvested).toBe(150)
    expect(m.totalReturned).toBe(300)
    expect(m.netProfit).toBe(150)
    expect(m.roiPct).toBe(100)
    expect(m.multiple).toBe(2)
    expect(m.recoveryPct).toBe(100)
    expect(m.breakEvenRemaining).toBe(0)
    expect(m.paybackDays).toBe(20)
    expect(m.unitCostEffective).toBe(1.5)
    expect(m.isProfitable).toBe(true)
    expect(m.isPureUpside).toBe(false)
  })

  it("handles zero-cost Pure Upside outlays cleanly", () => {
    const freeDrop = makeOutlay({
      initialCost: 0,
      events: [
        {
          id: "r1",
          kind: "return",
          occurredAt: "2026-02-01T12:00",
          amount: 250,
          label: "Free testnet reward",
        },
      ],
    })

    const m = getOutlayMetrics(freeDrop)
    expect(m.isPureUpside).toBe(true)
    expect(m.isProfitable).toBe(true)
    expect(m.recoveryPct).toBe(100)
    expect(m.netProfit).toBe(250)
  })
})

describe("getOutlayRenewalCost and computeSubscriptionBurn", () => {
  it("anchors burn rate to initialCost and ignores ad-hoc non-renewal cost top-ups", () => {
    const sub = makeOutlay({
      initialCost: 200,
      billingCycle: "monthly",
      events: [
        {
          id: "addon",
          kind: "cost",
          occurredAt: "2026-02-10T12:00",
          amount: 5,
          label: "Extra API credits",
        },
      ],
    })
    expect(getOutlayRenewalCost(sub)).toBe(200)

    // Explicit renewal event updates the renewal price (e.g. plan upgrade/downgrade)
    const upgraded = makeOutlay({
      ...sub,
      events: [
        ...sub.events,
        {
          id: "ren",
          kind: "cost",
          occurredAt: "2026-02-28T12:00",
          amount: 100,
          label: "Monthly renewal",
        },
      ],
    })
    expect(getOutlayRenewalCost(upgraded)).toBe(100)
  })

  it("normalizes monthly and yearly burn and skips closed subscriptions", () => {
    const monthly = makeOutlay({
      id: "m1",
      initialCost: 100,
      billingCycle: "monthly",
      nextRenewalDate: "2026-03-05",
    })
    const yearly = makeOutlay({
      id: "y1",
      title: "VPS Annual",
      initialCost: 240,
      billingCycle: "yearly",
      nextRenewalDate: "2026-03-01",
    })
    const cancelled = makeOutlay({
      id: "c1",
      initialCost: 500,
      billingCycle: "monthly",
      status: "written_off",
    })

    const summary = computeSubscriptionBurn(
      [monthly, yearly, cancelled],
      identityToUsd,
      "2026-02-25"
    )
    expect(summary.activeRecurringCount).toBe(2)
    expect(summary.monthlyBurnUsd).toBe(120)
    expect(summary.yearlyBurnUsd).toBe(1440)
    expect(summary.upcomingRenewals.map((r) => r.outlay.id)).toEqual([
      "y1",
      "m1",
    ])
  })
})

describe("computeCategoryRoi and outlaysToCSV", () => {
  it("merges categories case-insensitively and flags Pure Upside categories", () => {
    const rows = computeCategoryRoi(
      [
        makeOutlay({
          id: "1",
          category: "Airdrop Farming",
          initialCost: 0,
          events: [
            { id: "r1", kind: "return", occurredAt: "2026-02-01", amount: 50 },
          ],
        }),
        makeOutlay({
          id: "2",
          category: "airdrop farming",
          initialCost: 0,
          events: [
            { id: "r2", kind: "return", occurredAt: "2026-02-02", amount: 25 },
          ],
        }),
      ],
      identityToUsd
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].count).toBe(2)
    expect(rows[0].returnedUsd).toBe(75)
    expect(rows[0].isPureUpside).toBe(true)
  })

  it("exports Pure Upside cleanly and neutralizes CSV formula injection", () => {
    const csv = outlaysToCSV([
      makeOutlay({
        title: "=2+2",
        initialCost: 0,
        events: [
          { id: "r1", kind: "return", occurredAt: "2026-02-01", amount: 50 },
        ],
      }),
    ])
    expect(csv).toContain("'=2+2")
    expect(csv).toContain("Pure Upside")
  })
})
