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
  const roiPct =
    totalInvested > 0 ? round2((netProfit / totalInvested) * 100) : 0
  const multiple = totalInvested > 0 ? round2(totalReturned / totalInvested) : 0
  const recoveryPct =
    totalInvested > 0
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
    isProfitable,
    isBreakEven,
    isSunk,
  }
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

    let latestCostEvent: Outlay["events"][number] | undefined
    for (const event of outlay.events) {
      if (event.kind !== "cost") continue
      if (
        !latestCostEvent ||
        event.occurredAt.localeCompare(latestCostEvent.occurredAt) > 0
      ) {
        latestCostEvent = event
      }
    }

    const renewalCost = round2(
      latestCostEvent ? latestCostEvent.amount : outlay.initialCost
    )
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
      m.roiPct,
      m.multiple,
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
