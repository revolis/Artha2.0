"use client"

import * as React from "react"

import { Bar } from "@/components/charts/bar"
import { BarChart } from "@/components/charts/bar-chart"
import { BarXAxis } from "@/components/charts/bar-x-axis"
import { Grid } from "@/components/charts/grid"
import { ChartTooltip } from "@/components/charts/tooltip"
import {
  ArrowDownLeft,
  ArrowUpRight,
  BadgeCheck,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clock,
  Coins,
  Copy,
  Download,
  FilterX,
  Layers,
  MoreVertical,
  Paperclip,
  Pencil,
  Percent,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  Wallet,
} from "@/components/icons"
import { AppShell } from "@/components/layout/app-shell"
import { QueryParamSync } from "@/components/layout/query-param-sync"
import { OutlayDetailRow } from "@/components/outlays/outlay-detail-row"
import { OutlayEventDialog } from "@/components/outlays/outlay-event-dialog"
import { OutlayFormDialog } from "@/components/outlays/outlay-form-dialog"
import { StatCard } from "@/components/stats/stat-card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { InteractiveHoverButton } from "@/components/ui/interactive-hover-button"
import { Progress } from "@/components/ui/progress"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { newId } from "@/lib/id"
import {
  formatNativeMoney,
  formatShortDate,
  localIsoDay,
  round2,
} from "@/lib/loans"
import { PRIVACY_MASK } from "@/lib/money"
import {
  addMonthsIso,
  addYearsIso,
  computeCategoryRoi,
  computeSubscriptionBurn,
  getOutlayMetrics,
  getOutlayRenewalCost,
  outlaysToCSV,
  type OutlayMetrics,
} from "@/lib/outlays"
import { trendOf } from "@/lib/stat-series"
import { tagStyle } from "@/lib/tag-colors"
import type {
  Currency,
  Outlay,
  OutlayBillingCycle,
  OutlayEventKind,
  OutlayStatus,
} from "@/lib/types"
import { useMoney } from "@/lib/use-money"
import { useOutlays } from "@/lib/use-outlays"
import { CURRENCY_OPTIONS } from "@/lib/use-settings"
import { cn } from "@/lib/utils"

type TabKey = "outlays" | "breakdown" | "subscriptions"
type StatusFilter = "all" | OutlayStatus
type OutcomeFilter = "all" | "profitable" | "recovering" | "zero"
type BillingFilter = "all" | "one-time" | "recurring" | "custom"
type SortKey = "newest" | "roi" | "net" | "invested"

const INVESTED_COLOR = "var(--chart-3)"
const RETURNED_COLOR = "var(--success)"
const NET_COLOR = "var(--chart-line-primary)"

const STATUS_FILTER_ITEMS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "All statuses" },
  { value: "active", label: "Active" },
  { value: "paid_off", label: "Paid Off" },
  { value: "completed", label: "Completed" },
  { value: "written_off", label: "Written Off" },
]

const OUTCOME_FILTER_ITEMS: { value: OutcomeFilter; label: string }[] = [
  { value: "all", label: "All outcomes" },
  { value: "profitable", label: "Profitable (Paid Off)" },
  { value: "recovering", label: "Recovering" },
  { value: "zero", label: "Zero Return" },
]

const BILLING_FILTER_ITEMS: { value: BillingFilter; label: string }[] = [
  { value: "all", label: "All billing" },
  { value: "one-time", label: "One-time" },
  { value: "recurring", label: "Recurring (Mo/Yr)" },
  { value: "custom", label: "Custom" },
]

const CURRENCY_FILTER_ITEMS = [
  { value: "all", label: "All currencies" },
  ...CURRENCY_OPTIONS.map((c) => ({ value: c.value, label: c.value })),
]

const SORT_ITEMS: { value: SortKey; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "roi", label: "Highest ROI %" },
  { value: "net", label: "Biggest Net Profit" },
  { value: "invested", label: "Most Invested" },
]

const BILLING_SHORT: Record<OutlayBillingCycle, string> = {
  "one-time": "One-time",
  monthly: "Monthly",
  yearly: "Yearly",
  custom: "Custom",
}

function buildMonthlySparkline(
  outlays: Outlay[],
  valueOf: (outlay: Outlay) => number
): { date: Date; value: number }[] {
  const byMonth = new Map<string, number>()
  for (const outlay of outlays) {
    const key = outlay.purchasedAt.slice(0, 7)
    byMonth.set(key, round2((byMonth.get(key) ?? 0) + valueOf(outlay)))
  }
  const keys = [...byMonth.keys()].sort()
  if (keys.length === 0) return []
  return keys.map((key) => {
    const [y, m] = key.split("-").map(Number)
    return { date: new Date(y, m - 1, 1), value: byMonth.get(key) ?? 0 }
  })
}

function buildMonthlyRoiSparkline(
  outlays: Outlay[],
  toUsd: (amount: number, currency: Currency) => number
): { date: Date; value: number }[] {
  const byMonth = new Map<string, { inv: number; ret: number }>()
  for (const outlay of outlays) {
    const key = outlay.purchasedAt.slice(0, 7)
    const m = getOutlayMetrics(outlay)
    const prev = byMonth.get(key) ?? { inv: 0, ret: 0 }
    byMonth.set(key, {
      inv: prev.inv + toUsd(m.totalInvested, outlay.currency),
      ret: prev.ret + toUsd(m.totalReturned, outlay.currency),
    })
  }
  const keys = [...byMonth.keys()].sort()
  if (keys.length === 0) return []
  return keys.map((key) => {
    const [y, m] = key.split("-").map(Number)
    const bucket = byMonth.get(key) ?? { inv: 0, ret: 0 }
    const roi =
      bucket.inv > 0
        ? round2(((bucket.ret - bucket.inv) / bucket.inv) * 100)
        : 0
    return { date: new Date(y, m - 1, 1), value: roi }
  })
}

function shortAxisLabel(name: string, used: Set<string>): string {
  const base = name.length > 14 ? `${name.slice(0, 13).trimEnd()}…` : name
  if (!used.has(base)) {
    used.add(base)
    return base
  }
  let idx = 2
  while (used.has(`${base} ${idx}`)) idx += 1
  const unique = `${base} ${idx}`
  used.add(unique)
  return unique
}

export function OutlaysPage() {
  const { formatMoney, convert, displayCurrency, privacyMode } = useMoney()
  const {
    outlays,
    error,
    reload,
    saveOutlay,
    deleteOutlay,
    addEvent,
    deleteEvent,
    logRenewal,
    updateStatus,
    categoryOptions,
    vendorOptions,
    tagOptions,
    unitOptions,
  } = useOutlays()

  const [tab, setTab] = React.useState<TabKey>("outlays")
  const [search, setSearch] = React.useState("")
  const [categoryFilter, setCategoryFilter] = React.useState<string>("all")
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("all")
  const [outcomeFilter, setOutcomeFilter] = React.useState<OutcomeFilter>("all")
  const [billingFilter, setBillingFilter] = React.useState<BillingFilter>("all")
  const [currencyFilter, setCurrencyFilter] = React.useState<"all" | Currency>(
    "all"
  )
  const [sortBy, setSortBy] = React.useState<SortKey>("newest")

  const [expanded, setExpanded] = React.useState<string | null>(null)
  const [formOpen, setFormOpen] = React.useState(false)
  const [editing, setEditing] = React.useState<Outlay | null>(null)
  const [defaultBillingCycle, setDefaultBillingCycle] =
    React.useState<OutlayBillingCycle>("one-time")
  const [eventDialogState, setEventDialogState] = React.useState<{
    outlay: Outlay
    kind: OutlayEventKind
  } | null>(null)

  const today = React.useMemo(() => localIsoDay(), [])

  const toUsd = React.useCallback(
    (amount: number, currency: Currency) => convert(amount, currency, "USD"),
    [convert]
  )

  const fmtSignedUsd = React.useCallback(
    (usd: number) => {
      if (privacyMode) return PRIVACY_MASK
      const sign = usd > 0 ? "+" : usd < 0 ? "−" : ""
      return `${sign}${formatMoney(Math.abs(usd), "USD")}`
    },
    [formatMoney, privacyMode]
  )

  const enriched = React.useMemo(() => {
    return outlays.map((outlay) => {
      const metrics = getOutlayMetrics(outlay)
      const investedUsd = round2(toUsd(metrics.totalInvested, outlay.currency))
      const returnedUsd = round2(toUsd(metrics.totalReturned, outlay.currency))
      const netUsd = round2(returnedUsd - investedUsd)
      return {
        outlay,
        metrics,
        investedUsd,
        returnedUsd,
        netUsd,
      }
    })
  }, [outlays, toUsd])

  const subscriptionBurn = React.useMemo(
    () => computeSubscriptionBurn(outlays, toUsd, today),
    [outlays, toUsd, today]
  )

  const categoryRoi = React.useMemo(
    () => computeCategoryRoi(outlays, toUsd),
    [outlays, toUsd]
  )

  const categoryFilterItems = React.useMemo(() => {
    const byKey = new Map<string, string>()
    for (const raw of [...categoryOptions, ...outlays.map((o) => o.category)]) {
      const clean = raw.trim()
      if (!clean) continue
      const key = clean.toLowerCase()
      if (!byKey.has(key)) byKey.set(key, clean)
    }
    return [
      { value: "all", label: "All categories" },
      ...[...byKey.values()]
        .sort((a, b) => a.localeCompare(b))
        .map((c) => ({ value: c, label: c })),
    ]
  }, [categoryOptions, outlays])

  // Aggregate KPI totals — computed 100% from isolated `outlays`.
  const kpis = React.useMemo(() => {
    let investedUsd = 0
    let returnedUsd = 0
    let profitableCount = 0
    let returnEventCount = 0

    for (const item of enriched) {
      investedUsd += item.investedUsd
      returnedUsd += item.returnedUsd
      if (item.metrics.isProfitable || item.metrics.isBreakEven) {
        profitableCount += 1
      }
      returnEventCount += item.metrics.returnCount
    }

    const netUsd = round2(returnedUsd - investedUsd)
    const isPureUpside = investedUsd === 0 && returnedUsd > 0
    const portfolioRoiPct =
      investedUsd > 0 ? round2((netUsd / investedUsd) * 100) : 0
    const portfolioMultiple =
      investedUsd > 0 ? round2(returnedUsd / investedUsd) : 0

    const investedSeries = buildMonthlySparkline(outlays, (o) =>
      toUsd(getOutlayMetrics(o).totalInvested, o.currency)
    )
    const returnedSeries = buildMonthlySparkline(outlays, (o) =>
      toUsd(getOutlayMetrics(o).totalReturned, o.currency)
    )
    const netSeries = buildMonthlySparkline(outlays, (o) => {
      const m = getOutlayMetrics(o)
      return toUsd(m.netProfit, o.currency)
    })
    const roiSeries = buildMonthlyRoiSparkline(outlays, toUsd)
    const burnSeries = buildMonthlySparkline(outlays, (o) => {
      if (o.status === "written_off" || o.status === "completed") return 0
      const cycleCost = getOutlayRenewalCost(o)
      if (o.billingCycle === "monthly") return toUsd(cycleCost, o.currency)
      if (o.billingCycle === "yearly") return toUsd(cycleCost / 12, o.currency)
      return 0
    })

    return {
      investedUsd: round2(investedUsd),
      returnedUsd: round2(returnedUsd),
      netUsd,
      isPureUpside,
      portfolioRoiPct,
      portfolioMultiple,
      profitableCount,
      returnEventCount,
      series: {
        invested: { data: investedSeries, trend: trendOf(investedSeries) },
        returned: { data: returnedSeries, trend: trendOf(returnedSeries) },
        net: { data: netSeries, trend: trendOf(netSeries) },
        roi: { data: roiSeries, trend: trendOf(roiSeries) },
        burn: { data: burnSeries, trend: trendOf(burnSeries) },
      },
    }
  }, [enriched, outlays, toUsd])

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase()

    const list = enriched.filter(({ outlay, metrics }) => {
      if (
        categoryFilter !== "all" &&
        outlay.category.trim().toLowerCase() !==
          categoryFilter.trim().toLowerCase()
      ) {
        return false
      }
      if (statusFilter !== "all" && outlay.status !== statusFilter) {
        return false
      }
      if (currencyFilter !== "all" && outlay.currency !== currencyFilter) {
        return false
      }
      if (outcomeFilter === "profitable") {
        if (!metrics.isProfitable && !metrics.isBreakEven) return false
      } else if (outcomeFilter === "recovering") {
        if (
          metrics.totalReturned <= 0 ||
          metrics.isProfitable ||
          metrics.isBreakEven
        ) {
          return false
        }
      } else if (outcomeFilter === "zero") {
        if (metrics.totalReturned > 0) return false
      }

      if (billingFilter === "one-time" && outlay.billingCycle !== "one-time") {
        return false
      } else if (
        billingFilter === "recurring" &&
        outlay.billingCycle !== "monthly" &&
        outlay.billingCycle !== "yearly"
      ) {
        return false
      } else if (
        billingFilter === "custom" &&
        outlay.billingCycle !== "custom"
      ) {
        return false
      }

      if (q) {
        const hay = [
          outlay.title,
          outlay.category,
          outlay.vendor,
          outlay.vendorUrl,
          outlay.unitLabel,
          outlay.currency,
          outlay.note,
          ...outlay.tags,
          ...outlay.events.map((e) => e.label ?? ""),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
        if (!hay.includes(q)) return false
      }

      return true
    })

    return list.sort((a, b) => {
      if (sortBy === "roi") {
        if (b.metrics.isPureUpside !== a.metrics.isPureUpside) {
          return Number(b.metrics.isPureUpside) - Number(a.metrics.isPureUpside)
        }
        if (b.metrics.roiPct !== a.metrics.roiPct) {
          return b.metrics.roiPct - a.metrics.roiPct
        }
        return b.netUsd - a.netUsd
      }
      if (sortBy === "net") {
        if (b.netUsd !== a.netUsd) return b.netUsd - a.netUsd
        if (b.metrics.isPureUpside !== a.metrics.isPureUpside) {
          return Number(b.metrics.isPureUpside) - Number(a.metrics.isPureUpside)
        }
        return b.metrics.roiPct - a.metrics.roiPct
      }
      if (sortBy === "invested") {
        return b.investedUsd - a.investedUsd
      }
      // "newest"
      return b.outlay.purchasedAt.localeCompare(a.outlay.purchasedAt)
    })
  }, [
    enriched,
    search,
    categoryFilter,
    statusFilter,
    outcomeFilter,
    billingFilter,
    currencyFilter,
    sortBy,
  ])

  const categoryChartData = React.useMemo(() => {
    const used = new Set<string>()
    return categoryRoi.map((row) => ({
      label: shortAxisLabel(row.category, used),
      fullCategory: row.category,
      invested: round2(convert(row.investedUsd, "USD", displayCurrency)),
      returned: round2(convert(row.returnedUsd, "USD", displayCurrency)),
      investedUsd: row.investedUsd,
      returnedUsd: row.returnedUsd,
      netUsd: row.netUsd,
      roiPct: row.roiPct,
      multiple: row.multiple,
    }))
  }, [categoryRoi, convert, displayCurrency])

  const topWinners = React.useMemo(() => {
    return enriched
      .filter((item) => item.metrics.netProfit > 0)
      .sort((a, b) => {
        if (b.netUsd !== a.netUsd) return b.netUsd - a.netUsd
        if (b.metrics.isPureUpside !== a.metrics.isPureUpside) {
          return Number(b.metrics.isPureUpside) - Number(a.metrics.isPureUpside)
        }
        return b.metrics.roiPct - a.metrics.roiPct
      })
      .slice(0, 5)
  }, [enriched])

  const biggestSunk = React.useMemo(() => {
    return enriched
      .filter((item) => item.netUsd < 0)
      .sort((a, b) => a.netUsd - b.netUsd)
      .slice(0, 5)
  }, [enriched])

  const recurringOutlays = React.useMemo(() => {
    return enriched
      .filter(({ outlay }) => outlay.billingCycle !== "one-time")
      .sort((a, b) => {
        const aActive =
          a.outlay.status !== "written_off" && a.outlay.status !== "completed"
        const bActive =
          b.outlay.status !== "written_off" && b.outlay.status !== "completed"
        if (aActive !== bActive) return aActive ? -1 : 1
        const aRen = a.outlay.nextRenewalDate ?? "9999-12-31"
        const bRen = b.outlay.nextRenewalDate ?? "9999-12-31"
        if (aRen !== bRen) return aRen.localeCompare(bRen)
        return b.investedUsd - a.investedUsd
      })
  }, [enriched])

  const dueSoonRenewalCount = React.useMemo(
    () =>
      subscriptionBurn.upcomingRenewals.filter((item) => item.daysUntil <= 14)
        .length,
    [subscriptionBurn.upcomingRenewals]
  )

  const hasActiveFilters =
    Boolean(search.trim()) ||
    categoryFilter !== "all" ||
    statusFilter !== "all" ||
    outcomeFilter !== "all" ||
    billingFilter !== "all" ||
    currencyFilter !== "all"

  function resetFilters() {
    setSearch("")
    setCategoryFilter("all")
    setStatusFilter("all")
    setOutcomeFilter("all")
    setBillingFilter("all")
    setCurrencyFilter("all")
  }

  function jumpToOutlay(outlay: Outlay) {
    setSearch(outlay.title)
    setCategoryFilter("all")
    setStatusFilter("all")
    setOutcomeFilter("all")
    setBillingFilter("all")
    setCurrencyFilter("all")
    setTab("outlays")
    setExpanded(outlay.id)
  }

  function jumpToCategory(category: string) {
    setSearch("")
    setCategoryFilter(category)
    setStatusFilter("all")
    setOutcomeFilter("all")
    setBillingFilter("all")
    setCurrencyFilter("all")
    setTab("outlays")
  }

  function openCreate(cycle: OutlayBillingCycle = "one-time") {
    setEditing(null)
    setDefaultBillingCycle(cycle)
    setFormOpen(true)
  }

  function openEdit(outlay: Outlay) {
    setEditing(outlay)
    setDefaultBillingCycle(outlay.billingCycle)
    setFormOpen(true)
  }

  function openEventDialog(outlay: Outlay, kind: OutlayEventKind) {
    setEventDialogState({ outlay, kind })
  }

  function handleDuplicate(outlay: Outlay) {
    let nextRenewalDate = outlay.nextRenewalDate
    if (outlay.billingCycle === "one-time") {
      nextRenewalDate = undefined
    } else if (nextRenewalDate && nextRenewalDate < today) {
      if (outlay.billingCycle === "monthly") {
        nextRenewalDate = addMonthsIso(today, 1)
      } else if (outlay.billingCycle === "yearly") {
        nextRenewalDate = addYearsIso(today, 1)
      } else {
        nextRenewalDate = undefined
      }
    }

    saveOutlay({
      ...outlay,
      id: newId(),
      purchasedAt: today,
      nextRenewalDate,
      status: "active",
      events: [],
      attachments: [],
    })
  }

  function handleQuickRenewal(outlay: Outlay, renewalCost: number) {
    if (
      renewalCost > 0 &&
      (outlay.billingCycle === "monthly" || outlay.billingCycle === "yearly")
    ) {
      logRenewal(outlay.id, renewalCost)
    } else {
      openEventDialog(outlay, "cost")
    }
  }

  function handleExportCsv() {
    const csv = outlaysToCSV(filtered.map((item) => item.outlay))
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `artha-outlays-roi-${today}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  function renderStatusBadge(outlay: Outlay) {
    if (outlay.status === "paid_off") {
      return (
        <Badge
          variant="outline"
          className="border-success/40 bg-success/10 text-success"
        >
          <BadgeCheck />
          Paid Off
        </Badge>
      )
    }
    if (outlay.status === "completed") {
      return <Badge variant="secondary">Completed</Badge>
    }
    if (outlay.status === "written_off") {
      return <Badge variant="destructive">Written Off</Badge>
    }
    return <Badge variant="outline">Active</Badge>
  }

  function renderRoiBadge(metrics: OutlayMetrics) {
    if (privacyMode) {
      return (
        <Badge variant="outline" className="tabular-nums">
          {PRIVACY_MASK}
        </Badge>
      )
    }
    if (metrics.totalInvested === 0) {
      return metrics.totalReturned > 0 ? (
        <Badge
          variant="outline"
          className="border-success/40 bg-success/10 text-success"
        >
          Pure Upside
        </Badge>
      ) : (
        <Badge variant="outline">0%</Badge>
      )
    }
    const sign = metrics.roiPct > 0 ? "+" : ""
    const text = `${sign}${metrics.roiPct.toFixed(0)}% · ${metrics.multiple.toFixed(1)}x`
    if (metrics.isProfitable) {
      return (
        <Badge
          variant="outline"
          className="border-success/40 bg-success/10 text-success tabular-nums"
        >
          {text}
        </Badge>
      )
    }
    if (metrics.isBreakEven) {
      return (
        <Badge variant="secondary" className="tabular-nums">
          Break-Even · 1.0x
        </Badge>
      )
    }
    return (
      <Badge variant="outline" className="text-muted-foreground tabular-nums">
        {text}
      </Badge>
    )
  }

  const handleSearchParam = React.useCallback((value: string) => {
    if (!value) return
    setSearch(value)
    setStatusFilter("all")
    setCategoryFilter("all")
    setOutcomeFilter("all")
    setBillingFilter("all")
    setCurrencyFilter("all")
    setTab("outlays")
  }, [])

  return (
    <AppShell>
      <React.Suspense fallback={null}>
        <QueryParamSync name="q" onChange={handleSearchParam} />
      </React.Suspense>

      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
            Side Ledger
          </span>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight">
              Outlays &amp; ROI
            </h1>
            <Badge variant="outline" className="gap-1.5">
              <ShieldCheck className="text-success" />
              Isolated · Excluded from main ledger &amp; reports
            </Badge>
          </div>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Dedicated sandbox for AI subscriptions, account batches, KYC docs,
            proxies, tools, and side experiments — track real returns without
            polluting your main Artha metrics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {outlays.length > 0 ? (
            <Button variant="outline" size="sm" onClick={handleExportCsv}>
              <Download data-icon="inline-start" />
              Export CSV
            </Button>
          ) : null}
          <InteractiveHoverButton onClick={() => openCreate("one-time")}>
            Log Expense
          </InteractiveHoverButton>
        </div>
      </div>

      {/* Graceful setup / sync error banner */}
      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <div className="flex items-start gap-2.5">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
            <div className="flex flex-col gap-0.5">
              <span className="font-medium">
                Could not sync Outlays &amp; ROI data
              </span>
              <span className="text-xs text-muted-foreground">
                {error} — if you just added this feature, apply migration{" "}
                <code>20261202010000_add_isolated_outlays.sql</code> to your
                Supabase project.
              </span>
            </div>
          </div>
          <Button variant="outline" size="xs" onClick={reload}>
            <RefreshCw data-icon="inline-start" />
            Retry
          </Button>
        </div>
      ) : null}

      {/* 5 Isolated KPI Stat Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          title="Total Invested"
          data={kpis.series.invested.data}
          value={kpis.investedUsd}
          restLabel={`${outlays.length} ${outlays.length === 1 ? "outlay" : "outlays"}`}
          trend={kpis.series.invested.trend}
          color="var(--chart-3)"
          gradientId="outlays-invested"
        />
        <StatCard
          title="Total ROI Returned"
          data={kpis.series.returned.data}
          value={kpis.returnedUsd}
          restLabel={`${kpis.returnEventCount} ${kpis.returnEventCount === 1 ? "payout" : "payouts"}`}
          trend={kpis.series.returned.trend}
          color="var(--success)"
          gradientId="outlays-returned"
        />
        <StatCard
          title="Net Side P&L"
          data={kpis.series.net.data}
          value={kpis.netUsd}
          restLabel={kpis.netUsd >= 0 ? "Net Profit" : "Unrecovered"}
          trend={kpis.series.net.trend}
          color="var(--chart-1)"
          gradientId="outlays-net"
        />
        <StatCard
          title="Portfolio ROI"
          data={kpis.series.roi.data}
          value={kpis.portfolioRoiPct}
          restLabel={
            privacyMode
              ? "% ROI"
              : kpis.isPureUpside
                ? "Pure Upside"
                : `% ROI · ${kpis.portfolioMultiple.toFixed(2)}x`
          }
          trend={kpis.series.roi.trend}
          color="var(--chart-5)"
          gradientId="outlays-roi"
          maskable
          formatOptions={{ maximumFractionDigits: 1, style: "decimal" }}
        />
        <StatCard
          title="Monthly Burn"
          data={kpis.series.burn.data}
          value={subscriptionBurn.monthlyBurnUsd}
          restLabel={
            subscriptionBurn.activeRecurringCount > 0
              ? `${subscriptionBurn.activeRecurringCount} active ${subscriptionBurn.activeRecurringCount === 1 ? "sub" : "subs"}`
              : `${kpis.profitableCount} profitable`
          }
          trend={kpis.series.burn.trend}
          color="var(--chart-4)"
          gradientId="outlays-burn"
        />
      </div>

      {/* Main 3-Tab Workspace */}
      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as TabKey)}
        className="flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="outlays">
              <Wallet className="size-3.5" />
              All Outlays &amp; ROI
              <span className="ml-1 text-xs tabular-nums opacity-65">
                {outlays.length}
              </span>
            </TabsTrigger>
            <TabsTrigger value="breakdown">
              <Percent className="size-3.5" />
              Category ROI &amp; Charts
              <span className="ml-1 text-xs tabular-nums opacity-65">
                {categoryRoi.length}
              </span>
            </TabsTrigger>
            <TabsTrigger value="subscriptions">
              <CalendarClock className="size-3.5" />
              Subscriptions &amp; Burn
              <span className="ml-1 text-xs tabular-nums opacity-65">
                {subscriptionBurn.activeRecurringCount}
              </span>
            </TabsTrigger>
          </TabsList>
        </div>

        {/* ==================== TAB 1: ALL OUTLAYS & ROI ==================== */}
        <TabsContent value="outlays" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-52 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search item, category, vendor, tags, or notes…"
                className="pl-9"
              />
            </div>

            <Select
              items={categoryFilterItems}
              value={categoryFilter}
              onValueChange={(v) => setCategoryFilter(v ?? "all")}
            >
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {categoryFilterItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>

            <Select
              items={STATUS_FILTER_ITEMS}
              value={statusFilter}
              onValueChange={(v) => setStatusFilter(v as StatusFilter)}
            >
              <SelectTrigger className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {STATUS_FILTER_ITEMS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>

            <Select
              items={OUTCOME_FILTER_ITEMS}
              value={outcomeFilter}
              onValueChange={(v) => setOutcomeFilter(v as OutcomeFilter)}
            >
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {OUTCOME_FILTER_ITEMS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>

            <Select
              items={BILLING_FILTER_ITEMS}
              value={billingFilter}
              onValueChange={(v) => setBillingFilter(v as BillingFilter)}
            >
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {BILLING_FILTER_ITEMS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>

            <Select
              items={CURRENCY_FILTER_ITEMS}
              value={currencyFilter}
              onValueChange={(v) => setCurrencyFilter(v as "all" | Currency)}
            >
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {CURRENCY_FILTER_ITEMS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>

            <Select
              items={SORT_ITEMS}
              value={sortBy}
              onValueChange={(v) => setSortBy(v as SortKey)}
            >
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {SORT_ITEMS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>

            {hasActiveFilters ? (
              <Button variant="ghost" size="sm" onClick={resetFilters}>
                <FilterX data-icon="inline-start" />
                Reset
              </Button>
            ) : null}
          </div>

          {filtered.length === 0 ? (
            <Empty className="rounded-xl border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Sparkles />
                </EmptyMedia>
                <EmptyTitle>
                  {outlays.length === 0
                    ? "No outlays tracked yet"
                    : "No outlays match these filters"}
                </EmptyTitle>
                <EmptyDescription>
                  {outlays.length === 0
                    ? "Log AI Max/Ultra plans, 100 Telegram accounts, $30 KYC docs, proxies, or experimental bets — then log every ROI payout against them in complete isolation."
                    : "Try clearing your search or switching category, status, or outcome filters."}
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <div className="flex flex-wrap justify-center gap-2">
                  {outlays.length === 0 ? (
                    <Button size="sm" onClick={() => openCreate("one-time")}>
                      <Plus data-icon="inline-start" />
                      Log First Expense
                    </Button>
                  ) : (
                    <Button variant="outline" size="sm" onClick={resetFilters}>
                      Reset filters
                    </Button>
                  )}
                </div>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="overflow-x-auto rounded-xl border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10" />
                    <TableHead>Product / Category</TableHead>
                    <TableHead className="text-right">Total Invested</TableHead>
                    <TableHead className="text-right">
                      Returned &amp; ROI
                    </TableHead>
                    <TableHead className="hidden sm:table-cell">
                      Status
                    </TableHead>
                    <TableHead className="w-32 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map(({ outlay, metrics }) => {
                    const isOpenRow = expanded === outlay.id
                    const isClosed =
                      outlay.status === "completed" ||
                      outlay.status === "written_off"
                    return (
                      <React.Fragment key={outlay.id}>
                        <TableRow>
                          <TableCell className="px-1 sm:pr-0 sm:pl-3">
                            <button
                              type="button"
                              aria-expanded={isOpenRow}
                              aria-label={
                                isOpenRow
                                  ? "Hide outlay details"
                                  : "Show outlay details"
                              }
                              onClick={() =>
                                setExpanded(isOpenRow ? null : outlay.id)
                              }
                              className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:size-6"
                            >
                              <ChevronDown
                                className={cn(
                                  "size-4 transition-transform duration-200",
                                  isOpenRow && "rotate-180"
                                )}
                              />
                            </button>
                          </TableCell>

                          <TableCell>
                            <div className="flex min-w-0 flex-col gap-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpanded(isOpenRow ? null : outlay.id)
                                  }
                                  className="text-left font-medium hover:underline"
                                >
                                  {outlay.title}
                                </button>
                                <Badge
                                  variant="secondary"
                                  className="px-1.5 py-0 text-[10px]"
                                >
                                  {outlay.category}
                                </Badge>
                                {outlay.billingCycle !== "one-time" ? (
                                  <Badge
                                    variant="outline"
                                    className="px-1.5 py-0 text-[10px]"
                                  >
                                    {BILLING_SHORT[outlay.billingCycle]}
                                  </Badge>
                                ) : null}
                                {outlay.quantity ? (
                                  <span className="flex items-center gap-0.5 text-[11px] text-muted-foreground tabular-nums">
                                    <Layers className="size-3" />
                                    {outlay.quantity}{" "}
                                    {outlay.unitLabel || "units"}
                                  </span>
                                ) : null}
                                {outlay.attachments.length > 0 ? (
                                  <span className="flex items-center gap-0.5 text-[11px] text-muted-foreground">
                                    <Paperclip className="size-3" />
                                    {outlay.attachments.length}
                                  </span>
                                ) : null}
                              </div>

                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                                <span>
                                  {outlay.vendor ? `${outlay.vendor} · ` : ""}
                                  {formatShortDate(outlay.purchasedAt)}
                                </span>
                                {outlay.tags.slice(0, 2).map((tag) => (
                                  <Badge
                                    key={tag}
                                    variant="outline"
                                    style={tagStyle(tag)}
                                    className="h-4 px-1.5 text-[10px]"
                                  >
                                    {tag}
                                  </Badge>
                                ))}
                                {outlay.tags.length > 2 ? (
                                  <span className="text-[10px]">
                                    +{outlay.tags.length - 2}
                                  </span>
                                ) : null}
                              </div>

                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 sm:hidden">
                                {renderStatusBadge(outlay)}
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="text-right tabular-nums">
                            <div className="flex flex-col items-end">
                              <span className="text-sm font-medium">
                                {formatNativeMoney(
                                  metrics.totalInvested,
                                  outlay.currency,
                                  privacyMode
                                )}
                              </span>
                              {outlay.currency !== displayCurrency &&
                              metrics.totalInvested > 0 ? (
                                <span className="text-[11px] text-muted-foreground">
                                  ≈{" "}
                                  {formatMoney(
                                    metrics.totalInvested,
                                    outlay.currency
                                  )}
                                </span>
                              ) : null}
                              {metrics.costTopupCount > 0 ? (
                                <span className="text-[11px] text-muted-foreground">
                                  +{metrics.costTopupCount}{" "}
                                  {metrics.costTopupCount === 1
                                    ? "top-up"
                                    : "top-ups"}
                                </span>
                              ) : null}
                            </div>
                          </TableCell>

                          <TableCell className="text-right tabular-nums">
                            <div className="flex flex-col items-end gap-1">
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                <span
                                  className={cn(
                                    "text-sm font-semibold",
                                    metrics.totalReturned > 0
                                      ? "text-success"
                                      : "text-muted-foreground"
                                  )}
                                >
                                  {formatNativeMoney(
                                    metrics.totalReturned,
                                    outlay.currency,
                                    privacyMode
                                  )}
                                </span>
                                {renderRoiBadge(metrics)}
                              </div>
                              <div className="flex w-24 items-center gap-1.5">
                                <Progress
                                  value={
                                    metrics.totalInvested === 0 &&
                                    metrics.totalReturned > 0
                                      ? 100
                                      : metrics.recoveryPct
                                  }
                                />
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="hidden sm:table-cell">
                            {renderStatusBadge(outlay)}
                          </TableCell>

                          <TableCell>
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() =>
                                  openEventDialog(outlay, "return")
                                }
                              >
                                <Plus data-icon="inline-start" />
                                ROI
                              </Button>

                              <DropdownMenu>
                                <DropdownMenuTrigger
                                  render={
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      aria-label="Outlay options"
                                    />
                                  }
                                >
                                  <MoreVertical />
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuGroup>
                                    <DropdownMenuItem
                                      onClick={() =>
                                        openEventDialog(outlay, "return")
                                      }
                                    >
                                      <ArrowUpRight className="text-success" />
                                      Log ROI Return
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() =>
                                        openEventDialog(outlay, "cost")
                                      }
                                    >
                                      <ArrowDownLeft className="text-destructive" />
                                      Add Renewal / Cost
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() => openEdit(outlay)}
                                    >
                                      <Pencil />
                                      Edit Outlay
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() => handleDuplicate(outlay)}
                                    >
                                      <Copy />
                                      Duplicate
                                    </DropdownMenuItem>
                                  </DropdownMenuGroup>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuGroup>
                                    {!isClosed ? (
                                      <>
                                        <DropdownMenuItem
                                          onClick={() =>
                                            updateStatus(outlay.id, "completed")
                                          }
                                        >
                                          <CheckCircle2 />
                                          Mark Completed
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                          onClick={() =>
                                            updateStatus(
                                              outlay.id,
                                              "written_off"
                                            )
                                          }
                                        >
                                          <TriangleAlert />
                                          Write Off (Sunk)
                                        </DropdownMenuItem>
                                      </>
                                    ) : (
                                      <DropdownMenuItem
                                        onClick={() =>
                                          updateStatus(
                                            outlay.id,
                                            metrics.totalInvested > 0 &&
                                              metrics.totalReturned >=
                                                metrics.totalInvested
                                              ? "paid_off"
                                              : "active"
                                          )
                                        }
                                      >
                                        <RefreshCw />
                                        Reopen
                                      </DropdownMenuItem>
                                    )}
                                  </DropdownMenuGroup>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuGroup>
                                    <DropdownMenuItem
                                      variant="destructive"
                                      onClick={() => deleteOutlay(outlay.id)}
                                    >
                                      <Trash2 />
                                      Delete
                                    </DropdownMenuItem>
                                  </DropdownMenuGroup>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          </TableCell>
                        </TableRow>

                        {isOpenRow ? (
                          <OutlayDetailRow
                            outlay={outlay}
                            metrics={metrics}
                            colSpan={6}
                            onAddEvent={openEventDialog}
                            onDeleteEvent={deleteEvent}
                          />
                        ) : null}
                      </React.Fragment>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {/* ==================== TAB 2: CATEGORY ROI & CHARTS ==================== */}
        <TabsContent value="breakdown" className="flex flex-col gap-4">
          {categoryRoi.length === 0 ? (
            <Empty className="rounded-xl border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Percent />
                </EmptyMedia>
                <EmptyTitle>No ROI breakdown yet</EmptyTitle>
                <EmptyDescription>
                  Once you log expenses and ROI returns, Artha automatically
                  compares Invested vs. Returned across every category here.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button size="sm" onClick={() => openCreate("one-time")}>
                  <Plus data-icon="inline-start" />
                  Log First Expense
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <>
              {/* Grouped BarChart: Invested vs Returned by Category */}
              <Card size="sm">
                <CardHeader>
                  <CardTitle>Invested vs. Returned by Category</CardTitle>
                  <CardDescription>
                    Side-by-side comparison converted to {displayCurrency} so
                    you can see which experiments pay back and which burn cash.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <BarChart
                    data={categoryChartData}
                    xDataKey="label"
                    className="w-full"
                    aspectRatio="8 / 3"
                    margin={{ top: 16, right: 16, bottom: 32, left: 16 }}
                    barGap={0.28}
                  >
                    <Grid horizontal />
                    <Bar dataKey="invested" fill={INVESTED_COLOR} />
                    <Bar dataKey="returned" fill={RETURNED_COLOR} />
                    <BarXAxis />
                    <ChartTooltip
                      rows={(point) => {
                        const investedUsd = Number(point.investedUsd ?? 0)
                        const returnedUsd = Number(point.returnedUsd ?? 0)
                        const netUsd = Number(point.netUsd ?? 0)
                        const roiPct = Number(point.roiPct ?? 0)
                        const multiple = Number(point.multiple ?? 0)
                        return [
                          {
                            color: INVESTED_COLOR,
                            label: "Invested",
                            value: formatMoney(investedUsd, "USD"),
                          },
                          {
                            color: RETURNED_COLOR,
                            label: "Returned",
                            value: formatMoney(returnedUsd, "USD"),
                          },
                          {
                            color: NET_COLOR,
                            label: "Net P&L",
                            value: fmtSignedUsd(netUsd),
                          },
                          {
                            color: "var(--chart-5)",
                            label: "ROI",
                            value: privacyMode
                              ? PRIVACY_MASK
                              : `${roiPct > 0 ? "+" : ""}${roiPct.toFixed(1)}% (${multiple.toFixed(2)}x)`,
                          },
                        ]
                      }}
                    />
                  </BarChart>

                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    {[
                      { color: INVESTED_COLOR, label: "Invested" },
                      { color: RETURNED_COLOR, label: "Returned" },
                    ].map((item) => (
                      <span
                        key={item.label}
                        className="flex items-center gap-1.5"
                      >
                        <span
                          aria-hidden
                          className="size-2.5 rounded-[3px]"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.label}
                      </span>
                    ))}
                  </div>
                </CardContent>
              </Card>

              {/* Top ROI Winners & Biggest Sunk Costs */}
              <div className="grid gap-4 lg:grid-cols-2">
                <Card size="sm">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <TrendingUp className="size-4 text-success" />
                      Top ROI Winners
                    </CardTitle>
                    <CardDescription>
                      Outlays that beat break-even and generated real profit.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {topWinners.length === 0 ? (
                      <p className="py-4 text-sm text-muted-foreground">
                        No profitable outlays yet — log an ROI return on any
                        expense to see winners climb here.
                      </p>
                    ) : (
                      <div className="flex flex-col divide-y">
                        {topWinners.map(({ outlay, metrics, netUsd }) => (
                          <div
                            key={outlay.id}
                            className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                          >
                            <div className="flex min-w-0 flex-col gap-0.5">
                              <button
                                type="button"
                                onClick={() => jumpToOutlay(outlay)}
                                className="truncate text-left text-sm font-medium hover:underline"
                              >
                                {outlay.title}
                              </button>
                              <span className="truncate text-xs text-muted-foreground tabular-nums">
                                {outlay.category} ·{" "}
                                {formatNativeMoney(
                                  metrics.totalInvested,
                                  outlay.currency,
                                  privacyMode
                                )}{" "}
                                →{" "}
                                {formatNativeMoney(
                                  metrics.totalReturned,
                                  outlay.currency,
                                  privacyMode
                                )}
                              </span>
                            </div>

                            <div className="flex shrink-0 flex-col items-end gap-1 tabular-nums">
                              <span className="text-sm font-semibold text-success">
                                {fmtSignedUsd(netUsd)}
                              </span>
                              {renderRoiBadge(metrics)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card size="sm">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <TrendingDown className="size-4 text-destructive" />
                      Biggest Sunk / Unrecovered Costs
                    </CardTitle>
                    <CardDescription>
                      Largest net unrecovered outlays — write off dead bets or
                      log new returns as they land.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {biggestSunk.length === 0 ? (
                      <p className="py-4 text-sm text-muted-foreground">
                        Every tracked outlay has broken even or turned a profit!
                      </p>
                    ) : (
                      <div className="flex flex-col divide-y">
                        {biggestSunk.map(({ outlay, metrics, netUsd }) => (
                          <div
                            key={outlay.id}
                            className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                          >
                            <div className="flex min-w-0 flex-col gap-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => jumpToOutlay(outlay)}
                                  className="truncate text-left text-sm font-medium hover:underline"
                                >
                                  {outlay.title}
                                </button>
                                {renderStatusBadge(outlay)}
                              </div>
                              <span className="truncate text-xs text-muted-foreground">
                                {outlay.category} · {metrics.recoveryPct}%
                                recovered
                              </span>
                            </div>

                            <div className="flex shrink-0 items-center gap-2 tabular-nums">
                              <span className="text-sm font-semibold text-destructive">
                                {fmtSignedUsd(netUsd)}
                              </span>
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() =>
                                  openEventDialog(outlay, "return")
                                }
                              >
                                <Plus data-icon="inline-start" />
                                ROI
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>

              {/* Category ROI Leaderboard Table */}
              <Card size="sm">
                <CardHeader>
                  <CardTitle>Category ROI Leaderboard</CardTitle>
                  <CardDescription>
                    Click any category to filter the main ledger by it.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Category</TableHead>
                          <TableHead className="text-right">Items</TableHead>
                          <TableHead className="text-right">Win Rate</TableHead>
                          <TableHead className="text-right">Spent</TableHead>
                          <TableHead className="text-right">Returned</TableHead>
                          <TableHead className="text-right">
                            Net P&amp;L
                          </TableHead>
                          <TableHead className="text-right">ROI %</TableHead>
                          <TableHead className="text-right">Multiple</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {categoryRoi.map((row) => {
                          const winRate =
                            row.count > 0
                              ? Math.round(
                                  (row.profitableCount / row.count) * 100
                                )
                              : 0
                          return (
                            <TableRow key={row.category}>
                              <TableCell className="font-medium">
                                <button
                                  type="button"
                                  onClick={() => jumpToCategory(row.category)}
                                  className="text-left hover:underline"
                                >
                                  {row.category}
                                </button>
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {row.count}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                <span className="text-xs text-muted-foreground">
                                  {row.profitableCount}/{row.count} ({winRate}%)
                                </span>
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {formatMoney(row.investedUsd, "USD")}
                              </TableCell>
                              <TableCell className="text-right text-success tabular-nums">
                                {formatMoney(row.returnedUsd, "USD")}
                              </TableCell>
                              <TableCell
                                className={cn(
                                  "text-right font-semibold tabular-nums",
                                  row.netUsd > 0
                                    ? "text-success"
                                    : row.netUsd < 0
                                      ? "text-destructive"
                                      : "text-foreground"
                                )}
                              >
                                {fmtSignedUsd(row.netUsd)}
                              </TableCell>
                              <TableCell
                                className={cn(
                                  "text-right font-medium tabular-nums",
                                  row.isPureUpside || row.roiPct > 0
                                    ? "text-success"
                                    : row.roiPct < 0
                                      ? "text-destructive"
                                      : "text-muted-foreground"
                                )}
                              >
                                {privacyMode
                                  ? PRIVACY_MASK
                                  : row.isPureUpside
                                    ? "Pure Upside"
                                    : `${row.roiPct > 0 ? "+" : ""}${row.roiPct.toFixed(1)}%`}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {privacyMode
                                  ? PRIVACY_MASK
                                  : row.isPureUpside
                                    ? "—"
                                    : `${row.multiple.toFixed(2)}x`}
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </>
          )}
        </TabsContent>

        {/* ==================== TAB 3: SUBSCRIPTIONS & BURN ==================== */}
        <TabsContent value="subscriptions" className="flex flex-col gap-4">
          {/* 3 Burn Summary Cards */}
          <div className="grid gap-4 sm:grid-cols-3">
            <Card size="sm">
              <CardHeader>
                <CardDescription className="text-[10px] font-medium tracking-[0.16em] uppercase">
                  Monthly Burn Rate
                </CardDescription>
                <CardTitle className="text-2xl font-semibold tabular-nums">
                  {formatMoney(subscriptionBurn.monthlyBurnUsd, "USD")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-xs text-muted-foreground">
                  Normalized monthly run-rate across active monthly &amp; yearly
                  subscriptions.
                </p>
              </CardContent>
            </Card>

            <Card size="sm">
              <CardHeader>
                <CardDescription className="text-[10px] font-medium tracking-[0.16em] uppercase">
                  Annualized Burn
                </CardDescription>
                <CardTitle className="text-2xl font-semibold tabular-nums">
                  {formatMoney(subscriptionBurn.yearlyBurnUsd, "USD")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-xs text-muted-foreground">
                  Projected 12-month spend if all active tools &amp; plans keep
                  renewing.
                </p>
              </CardContent>
            </Card>

            <Card size="sm">
              <CardHeader>
                <CardDescription className="text-[10px] font-medium tracking-[0.16em] uppercase">
                  Active Subscriptions
                </CardDescription>
                <CardTitle className="text-2xl font-semibold tabular-nums">
                  {subscriptionBurn.activeRecurringCount}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-xs text-muted-foreground">
                  {dueSoonRenewalCount > 0
                    ? `${dueSoonRenewalCount} due or renewing within the next 14 days.`
                    : "No renewals due in the next 14 days."}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Upcoming Renewals Strip */}
          {subscriptionBurn.upcomingRenewals.length > 0 ? (
            <Card size="sm">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Clock className="size-4 text-muted-foreground" />
                  Upcoming &amp; Due Renewals
                </CardTitle>
                <CardDescription>
                  Click Log Renewal to record the cycle charge and automatically
                  advance the next renewal date.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col divide-y">
                  {subscriptionBurn.upcomingRenewals.map(
                    ({ outlay, daysUntil, renewalCost }) => {
                      const isOverdue = daysUntil < 0
                      const isToday = daysUntil === 0
                      return (
                        <div
                          key={outlay.id}
                          className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                        >
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium">
                                {outlay.title}
                              </span>
                              <Badge variant="secondary">
                                {BILLING_SHORT[outlay.billingCycle]}
                              </Badge>
                              {isOverdue ? (
                                <Badge variant="destructive">
                                  {Math.abs(daysUntil)}d overdue
                                </Badge>
                              ) : isToday ? (
                                <Badge variant="destructive">Due today</Badge>
                              ) : (
                                <Badge variant="outline">In {daysUntil}d</Badge>
                              )}
                            </div>
                            <span className="text-xs text-muted-foreground">
                              {outlay.category}
                              {outlay.vendor ? ` · ${outlay.vendor}` : ""}
                              {outlay.nextRenewalDate
                                ? ` · Renews ${formatShortDate(outlay.nextRenewalDate)}`
                                : ""}
                            </span>
                          </div>

                          <div className="flex items-center gap-3 tabular-nums">
                            <span className="text-sm font-semibold">
                              {formatNativeMoney(
                                renewalCost,
                                outlay.currency,
                                privacyMode
                              )}
                            </span>
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() =>
                                handleQuickRenewal(outlay, renewalCost)
                              }
                            >
                              <Plus data-icon="inline-start" />
                              Log Renewal
                            </Button>
                          </div>
                        </div>
                      )
                    }
                  )}
                </div>
              </CardContent>
            </Card>
          ) : null}

          {/* Recurring Outlays Table */}
          {recurringOutlays.length === 0 ? (
            <Empty className="rounded-xl border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <CalendarClock />
                </EmptyMedia>
                <EmptyTitle>No recurring subscriptions tracked yet</EmptyTitle>
                <EmptyDescription>
                  Track Claude Max, ChatGPT Pro, proxy plans, VPS servers, or
                  alpha groups to monitor monthly burn alongside the ROI they
                  generate.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button size="sm" onClick={() => openCreate("monthly")}>
                  <Plus data-icon="inline-start" />
                  Log Monthly Subscription
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="overflow-x-auto rounded-xl border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Subscription / Tool</TableHead>
                    <TableHead>Cycle &amp; Renewal</TableHead>
                    <TableHead className="text-right">Per-Cycle Cost</TableHead>
                    <TableHead className="text-right">Total Spent</TableHead>
                    <TableHead className="text-right">
                      ROI Returned &amp; Net
                    </TableHead>
                    <TableHead className="hidden sm:table-cell">
                      Status
                    </TableHead>
                    <TableHead className="text-right">Quick Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recurringOutlays.map(({ outlay, metrics }) => {
                    const renewalCost = getOutlayRenewalCost(outlay)
                    const isStopped =
                      outlay.status === "written_off" ||
                      outlay.status === "completed"
                    return (
                      <TableRow key={outlay.id}>
                        <TableCell>
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <span className="font-medium">{outlay.title}</span>
                            <span className="truncate text-xs text-muted-foreground">
                              {outlay.category}
                              {outlay.vendor ? ` · ${outlay.vendor}` : ""}
                            </span>
                          </div>
                        </TableCell>

                        <TableCell>
                          <div className="flex flex-col gap-0.5">
                            <Badge variant="outline" className="w-fit">
                              {BILLING_SHORT[outlay.billingCycle]}
                            </Badge>
                            <span className="text-[11px] text-muted-foreground">
                              {outlay.nextRenewalDate
                                ? `Next: ${formatShortDate(outlay.nextRenewalDate)}`
                                : "No renewal date set"}
                            </span>
                          </div>
                        </TableCell>

                        <TableCell className="text-right tabular-nums">
                          <div className="flex flex-col items-end">
                            <span className="text-sm font-medium">
                              {formatNativeMoney(
                                renewalCost,
                                outlay.currency,
                                privacyMode
                              )}
                            </span>
                            {outlay.currency !== displayCurrency &&
                            renewalCost > 0 ? (
                              <span className="text-[11px] text-muted-foreground">
                                ≈ {formatMoney(renewalCost, outlay.currency)}
                              </span>
                            ) : null}
                          </div>
                        </TableCell>

                        <TableCell className="text-right tabular-nums">
                          <span className="text-sm font-medium">
                            {formatNativeMoney(
                              metrics.totalInvested,
                              outlay.currency,
                              privacyMode
                            )}
                          </span>
                        </TableCell>

                        <TableCell className="text-right tabular-nums">
                          <div className="flex flex-col items-end gap-0.5">
                            <span
                              className={cn(
                                "text-sm font-semibold",
                                metrics.totalReturned > 0
                                  ? "text-success"
                                  : "text-muted-foreground"
                              )}
                            >
                              {formatNativeMoney(
                                metrics.totalReturned,
                                outlay.currency,
                                privacyMode
                              )}
                            </span>
                            {renderRoiBadge(metrics)}
                          </div>
                        </TableCell>

                        <TableCell className="hidden sm:table-cell">
                          {renderStatusBadge(outlay)}
                        </TableCell>

                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              disabled={isStopped}
                              onClick={() =>
                                handleQuickRenewal(outlay, renewalCost)
                              }
                            >
                              <Plus data-icon="inline-start" />
                              Log Renewal
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => openEventDialog(outlay, "return")}
                            >
                              <Coins data-icon="inline-start" />
                              ROI
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Dialogs */}
      <OutlayFormDialog
        key={
          formOpen ? (editing?.id ?? `create-${defaultBillingCycle}`) : "closed"
        }
        outlay={editing}
        defaultBillingCycle={defaultBillingCycle}
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open)
          if (!open) setEditing(null)
        }}
        categoryOptions={categoryOptions}
        vendorOptions={vendorOptions}
        tagOptions={tagOptions}
        unitOptions={unitOptions}
        onSave={saveOutlay}
      />

      <OutlayEventDialog
        key={
          eventDialogState
            ? `${eventDialogState.outlay.id}-${eventDialogState.kind}`
            : "no-event"
        }
        outlay={eventDialogState?.outlay ?? null}
        defaultKind={eventDialogState?.kind ?? "return"}
        open={eventDialogState !== null}
        onOpenChange={(open) => {
          if (!open) setEventDialogState(null)
        }}
        onSubmit={addEvent}
      />
    </AppShell>
  )
}
