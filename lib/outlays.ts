// Pure domain logic, ROI calculation engine, subscription burn analytics,
// and CSV-injection-safe export for the strictly isolated Outlays & ROI ledger.

import {
  addDaysIso,
  daysBetween,
  formatNativeMoney,
  formatShortDate,
  localIsoDay,
  round2,
} from "@/lib/loans"
import type { Currency, Outlay } from "@/lib/types"

export {
  addDaysIso,
  daysBetween,
  formatNativeMoney,
  formatShortDate,
  localIsoDay,
  round2,
}

/** Calendar-aware month addition clamping end-of-month dates (e.g. Jan 31 + 1m -> Feb 28/29). */
export function addMonthsIso(iso: string, months: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number)
  if (!y || !m || !d) return iso
  const totalMonths = y * 12 + (m - 1) + months
  const targetYear = Math.floor(totalMonths / 12)
  const targetMonth = ((totalMonths % 12) + 12) % 12
  const lastDay = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0)
  ).getUTCDate()
  const clampedDay = Math.min(d, lastDay)
  return `${targetYear}-${String(targetMonth + 1).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`
}

/** Calendar-aware year addition clamping Feb 29 -> Feb 28 on non-leap years. */
export function addYearsIso(iso: string, years: number): string {
  return addMonthsIso(iso, years * 12)
}

export const OUTLAY_CATEGORIES: string[] = [
  "AI Subscriptions",
  "Airdrop Farming",
  "Verification & KYC",
  "Proxies & Infra",
  "Tools & Software",
  "Alpha & Learning",
  "Hardware & Gear",
  "Side Experiments",
]

export const OUTLAY_UNIT_SUGGESTIONS: string[] = [
  "accounts",
  "months",
  "docs",
  "proxies",
  "seats",
  "licenses",
  "GB",
  "credits",
  "items",
]

export interface OutlayMetrics {
  initialCost: number
  additionalCosts: number
  totalInvested: number
  totalReturned: number
  netProfit: number
  roiPct: number
  multiple: number
  recoveryPct: number
  breakEvenRemaining: number
  paybackDays: number | null
  unitCostEffective: number | null
  returnCount: number
  costTopupCount: number
  isPureUpside: boolean
  isProfitable: boolean
  isBreakEven: boolean
  isSunk: boolean
}

export function getOutlayMetrics(outlay: Outlay): OutlayMetrics {
  const initialCost = round2(Math.max(0, outlay.initialCost))
  const costEvents = outlay.events.filter((event) => event.kind === "cost")
  const returnEvents = outlay.events.filter((event) => event.kind === "return")

  const additionalCosts = round2(
    costEvents.reduce((sum, event) => sum + event.amount, 0)
  )
  const totalInvested = round2(initialCost + additionalCosts)
  const totalReturned = round2(
    returnEvents.reduce((sum, event) => sum + event.amount, 0)
  )
  const netProfit = round2(totalReturned - totalInvested)
  const isPureUpside = totalInvested === 0 && totalReturned > 0
  const roiPct =
    totalInvested > 0 ? round2((netProfit / totalInvested) * 100) : 0
  const multiple = totalInvested > 0 ? round2(totalReturned / totalInvested) : 0
  const recoveryPct = isPureUpside
    ? 100
    : totalInvested > 0
      ? Math.min(100, Math.round((totalReturned / totalInvested) * 100))
      : 0
  const breakEvenRemaining = round2(Math.max(0, totalInvested - totalReturned))

  let paybackDays: number | null = null
  if (totalInvested > 0 && returnEvents.length > 0) {
    const chronologicalReturns = returnEvents
      .slice()
      .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
    let cumulative = 0
    for (const event of chronologicalReturns) {
      cumulative = round2(cumulative + event.amount)
      if (cumulative >= totalInvested) {
        paybackDays = Math.max(
          0,
          daysBetween(outlay.purchasedAt, event.occurredAt.slice(0, 10))
        )
        break
      }
    }
  }

  const unitCostEffective =
    outlay.quantity && outlay.quantity > 0
      ? round2(totalInvested / outlay.quantity)
      : null

  const isProfitable = totalReturned > totalInvested
  const isBreakEven = totalInvested > 0 && Math.abs(netProfit) <= 0.01
  const isSunk =
    totalReturned <= 0 &&
    (outlay.status === "written_off" || outlay.status === "completed")

  return {
    initialCost,
    additionalCosts,
    totalInvested,
    totalReturned,
    netProfit,
    roiPct,
    multiple,
    recoveryPct,
    breakEvenRemaining,
    paybackDays,
    unitCostEffective,
    returnCount: returnEvents.length,
    costTopupCount: costEvents.length,
    isPureUpside,
    isProfitable,
    isBreakEven,
    isSunk,
  }
}

/**
 * Per-cycle renewal cost for a recurring outlay.
 * Anchors to explicit renewal events (so plan price changes propagate) or the
 * subscription's initialCost, ignoring ad-hoc extra cost top-ups.
 */
export function getOutlayRenewalCost(outlay: Outlay): number {
  let latestRenewal: Outlay["events"][number] | undefined
  for (const event of outlay.events) {
    if (event.kind !== "cost") continue
    if (!event.label || !/renewal/i.test(event.label)) continue
    if (
      !latestRenewal ||
      event.occurredAt.localeCompare(latestRenewal.occurredAt) > 0
    ) {
      latestRenewal = event
    }
  }
  if (latestRenewal) return round2(Math.max(0, latestRenewal.amount))
  if (outlay.initialCost > 0) return round2(outlay.initialCost)
  let latestCost: Outlay["events"][number] | undefined
  for (const event of outlay.events) {
    if (event.kind !== "cost") continue
    if (
      !latestCost ||
      event.occurredAt.localeCompare(latestCost.occurredAt) > 0
    ) {
      latestCost = event
    }
  }
  return round2(Math.max(0, latestCost ? latestCost.amount : 0))
}

export interface CategoryRoiRow {
  category: string
  count: number
  profitableCount: number
  investedUsd: number
  returnedUsd: number
  netUsd: number
  roiPct: number
  multiple: number
  isPureUpside: boolean
}

export function computeCategoryRoi(
  outlays: Outlay[],
  toUsd: (amount: number, currency: Currency) => number
): CategoryRoiRow[] {
  const map = new Map<
    string,
    {
      category: string
      count: number
      profitableCount: number
      investedUsd: number
      returnedUsd: number
    }
  >()

  for (const outlay of outlays) {
    const label = outlay.category.trim() || "Side Experiments"
    const key = label.toLowerCase()
    const metrics = getOutlayMetrics(outlay)
    const investedUsd = toUsd(metrics.totalInvested, outlay.currency)
    const returnedUsd = toUsd(metrics.totalReturned, outlay.currency)

    let bucket = map.get(key)
    if (!bucket) {
      bucket = {
        category: label,
        count: 0,
        profitableCount: 0,
        investedUsd: 0,
        returnedUsd: 0,
      }
      map.set(key, bucket)
    }

    bucket.count += 1
    if (metrics.isProfitable) bucket.profitableCount += 1
    bucket.investedUsd += investedUsd
    bucket.returnedUsd += returnedUsd
  }

  return [...map.values()]
    .map((bucket) => {
      const investedUsd = round2(bucket.investedUsd)
      const returnedUsd = round2(bucket.returnedUsd)
      const netUsd = round2(returnedUsd - investedUsd)
      const isPureUpside = investedUsd === 0 && returnedUsd > 0
      const roiPct = investedUsd > 0 ? round2((netUsd / investedUsd) * 100) : 0
      const multiple = investedUsd > 0 ? round2(returnedUsd / investedUsd) : 0
      return {
        category: bucket.category,
        count: bucket.count,
        profitableCount: bucket.profitableCount,
        investedUsd,
        returnedUsd,
        netUsd,
        roiPct,
        multiple,
        isPureUpside,
      }
    })
    .sort(
      (a, b) =>
        b.investedUsd - a.investedUsd ||
        b.returnedUsd - a.returnedUsd ||
        a.category.localeCompare(b.category)
    )
}

export interface SubscriptionBurnSummary {
  activeRecurringCount: number
  monthlyBurnUsd: number
  yearlyBurnUsd: number
  upcomingRenewals: {
    outlay: Outlay
    daysUntil: number
    renewalCost: number
  }[]
}

export function computeSubscriptionBurn(
  outlays: Outlay[],
  toUsd: (amount: number, currency: Currency) => number,
  todayIso = localIsoDay()
): SubscriptionBurnSummary {
  let activeRecurringCount = 0
  let monthlySum = 0
  let yearlySum = 0
  const upcomingRenewals: SubscriptionBurnSummary["upcomingRenewals"] = []

  for (const outlay of outlays) {
    if (outlay.status === "written_off" || outlay.status === "completed") {
      continue
    }
    if (outlay.billingCycle !== "monthly" && outlay.billingCycle !== "yearly") {
      continue
    }

    activeRecurringCount += 1

    const renewalCost = getOutlayRenewalCost(outlay)
    const costUsd = toUsd(renewalCost, outlay.currency)

    if (outlay.billingCycle === "monthly") {
      monthlySum += costUsd
      yearlySum += costUsd * 12
    } else {
      monthlySum += costUsd / 12
      yearlySum += costUsd
    }

    if (outlay.nextRenewalDate) {
      upcomingRenewals.push({
        outlay,
        daysUntil: daysBetween(todayIso, outlay.nextRenewalDate),
        renewalCost,
      })
    }
  }

  upcomingRenewals.sort(
    (a, b) =>
      a.daysUntil - b.daysUntil || a.outlay.title.localeCompare(b.outlay.title)
  )

  return {
    activeRecurringCount,
    monthlyBurnUsd: round2(monthlySum),
    yearlyBurnUsd: round2(yearlySum),
    upcomingRenewals,
  }
}

function csvCell(raw: string | number | undefined | null): string {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? String(raw) : ""
  }
  const str = String(raw ?? "")
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str
  if (/[",\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`
  return safe
}

export function outlaysToCSV(outlays: Outlay[]): string {
  const headers = [
    "Title",
    "Category",
    "Vendor",
    "Vendor URL",
    "Status",
    "Billing Cycle",
    "Purchased At",
    "Next Renewal",
    "Currency",
    "Quantity",
    "Unit Label",
    "Unit Cost",
    "Initial Cost",
    "Additional Costs",
    "Total Invested",
    "Total Returned",
    "Net P&L",
    "ROI %",
    "Multiple (x)",
    "Recovery %",
    "Break-Even Remaining",
    "Payback Days",
    "Effective Unit Cost",
    "Return Events",
    "Cost Events",
    "Tags",
    "Note",
    "Attachments",
  ]

  const rows = outlays.map((outlay) => {
    const m = getOutlayMetrics(outlay)
    return [
      outlay.title,
      outlay.category,
      outlay.vendor ?? "",
      outlay.vendorUrl ?? "",
      outlay.status,
      outlay.billingCycle,
      outlay.purchasedAt,
      outlay.nextRenewalDate ?? "",
      outlay.currency,
      outlay.quantity ?? "",
      outlay.unitLabel ?? "",
      outlay.unitCost ?? "",
      m.initialCost,
      m.additionalCosts,
      m.totalInvested,
      m.totalReturned,
      m.netProfit,
      m.isPureUpside ? "Pure Upside" : m.roiPct,
      m.isPureUpside ? "" : m.multiple,
      m.recoveryPct,
      m.breakEvenRemaining,
      m.paybackDays ?? "",
      m.unitCostEffective ?? "",
      m.returnCount,
      m.costTopupCount,
      outlay.tags.join("; "),
      outlay.note ?? "",
      outlay.attachments.map((att) => att.name).join("; "),
    ]
      .map(csvCell)
      .join(",")
  })

  return [headers.map(csvCell).join(","), ...rows].join("\n")
}
