"use client"

import * as React from "react"

import {
  AlarmClock,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Coins,
  Copy,
  Download,
  FilterX,
  Handshake,
  Mail,
  MoreVertical,
  Paperclip,
  Pencil,
  Phone,
  Plus,
  Printer,
  Quote,
  Search,
  Trash2,
  TriangleAlert,
  Users,
} from "@/components/icons"
import { AppShell } from "@/components/layout/app-shell"
import { QueryParamSync } from "@/components/layout/query-param-sync"
import { LoanDetailRow } from "@/components/lending/loan-detail-row"
import { LoanFormDialog } from "@/components/lending/loan-form-dialog"
import { RepaymentDialog } from "@/components/lending/repayment-dialog"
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
import { Switch } from "@/components/ui/switch"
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
  buildLoanAgreementHTML,
  describeInterest,
  describeReminderSchedule,
  formatNativeMoney,
  formatShortDate,
  getLoanMetrics,
  groupByCounterparty,
  loansToCSV,
  localIsoDay,
  round2,
  type LoanMetrics,
} from "@/lib/loans"
import { trendOf } from "@/lib/stat-series"
import { useLoans } from "@/lib/use-loans"
import { useMoney } from "@/lib/use-money"
import { useProfile } from "@/lib/use-profile"
import { CURRENCY_OPTIONS, useSettings } from "@/lib/use-settings"
import type {
  Currency,
  Loan,
  LoanDirection,
  LoanStatus,
  LoanTerm,
} from "@/lib/types"
import { cn } from "@/lib/utils"

type StatusFilter = "open" | "all" | "overdue" | LoanStatus
type SortKey = "urgent" | "newest" | "balance" | "person"

const DIRECTION_FILTER_ITEMS = [
  { value: "all", label: "All directions" },
  { value: "lent", label: "Lent Out (Owed to me)" },
  { value: "borrowed", label: "Borrowed (I owe)" },
]

const STATUS_FILTER_ITEMS: { value: StatusFilter; label: string }[] = [
  { value: "open", label: "Open (Active & Partial)" },
  { value: "all", label: "All statuses" },
  { value: "overdue", label: "Overdue only" },
  { value: "active", label: "Active" },
  { value: "partially_paid", label: "Partially paid" },
  { value: "settled", label: "Settled" },
  { value: "forgiven", label: "Forgiven / waived" },
  { value: "defaulted", label: "Defaulted" },
]

const TERM_FILTER_ITEMS = [
  { value: "all", label: "All terms" },
  { value: "short-term", label: "Short-term" },
  { value: "long-term", label: "Long-term" },
]

const CURRENCY_FILTER_ITEMS = [
  { value: "all", label: "All currencies" },
  ...CURRENCY_OPTIONS.map((c) => ({ value: c.value, label: c.value })),
]

const SORT_ITEMS: { value: SortKey; label: string }[] = [
  { value: "urgent", label: "Urgent / Due soonest" },
  { value: "newest", label: "Newest first" },
  { value: "balance", label: "Highest balance" },
  { value: "person", label: "Person (A–Z)" },
]

const STATUS_LABELS: Record<LoanStatus, string> = {
  active: "Active",
  partially_paid: "Partial",
  settled: "Settled",
  forgiven: "Forgiven",
  defaulted: "Defaulted",
}

function buildMonthlySparkline(
  loans: Loan[],
  valueOf: (loan: Loan) => number
): { date: Date; value: number }[] {
  const byMonth = new Map<string, number>()
  for (const loan of loans) {
    const key = loan.startDate.slice(0, 7)
    byMonth.set(key, round2((byMonth.get(key) ?? 0) + valueOf(loan)))
  }
  const keys = [...byMonth.keys()].sort()
  if (keys.length === 0) return []
  return keys.map((key) => {
    const [y, m] = key.split("-").map(Number)
    return { date: new Date(y, m - 1, 1), value: byMonth.get(key) ?? 0 }
  })
}

export function LendingPage() {
  const { formatMoney, convert, displayCurrency, privacyMode } = useMoney()
  const { profile } = useProfile()
  const { settings, setNotification } = useSettings()
  const {
    loans,
    error,
    reload,
    saveLoan,
    deleteLoan,
    addRepayment,
    deleteRepayment,
    updateLoanStatus,
    counterpartyOptions,
    purposeOptions,
    relationOptions,
    paymentMethodOptions,
  } = useLoans()

  const [tab, setTab] = React.useState<"agreements" | "people" | "reminders">(
    "agreements"
  )
  const [search, setSearch] = React.useState("")
  const [directionFilter, setDirectionFilter] = React.useState<
    "all" | LoanDirection
  >("all")
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("open")
  const [termFilter, setTermFilter] = React.useState<"all" | LoanTerm>("all")
  const [currencyFilter, setCurrencyFilter] = React.useState<"all" | Currency>(
    "all"
  )
  const [sortBy, setSortBy] = React.useState<SortKey>("urgent")

  const [expanded, setExpanded] = React.useState<string | null>(null)
  const [formOpen, setFormOpen] = React.useState(false)
  const [editing, setEditing] = React.useState<Loan | null>(null)
  const [defaultDirection, setDefaultDirection] =
    React.useState<LoanDirection>("lent")
  const [repayingLoan, setRepayingLoan] = React.useState<Loan | null>(null)

  const today = React.useMemo(() => localIsoDay(), [])

  const enriched = React.useMemo(() => {
    return loans.map((loan) => ({
      loan,
      metrics: getLoanMetrics(loan, today),
    }))
  }, [loans, today])

  const toUsd = React.useCallback(
    (amount: number, currency: Currency) => convert(amount, currency, "USD"),
    [convert]
  )

  // Aggregate KPI totals (in USD so StatCard converts cleanly via useMoney).
  const kpis = React.useMemo(() => {
    let lentUsd = 0
    let borrowedUsd = 0
    let netInterestUsd = 0
    let openCount = 0
    let overdueCount = 0
    let dueSoonCount = 0

    for (const { loan, metrics } of enriched) {
      if (!metrics.isOpen) continue
      openCount += 1
      if (metrics.isOverdue) overdueCount += 1
      else if (metrics.isDueToday || metrics.isDueSoon) dueSoonCount += 1

      const remUsd = toUsd(metrics.remainingBalance, loan.currency)
      const intUsd = toUsd(metrics.accruedInterest, loan.currency)
      if (loan.direction === "lent") {
        lentUsd += remUsd
        netInterestUsd += intUsd
      } else {
        borrowedUsd += remUsd
        netInterestUsd -= intUsd
      }
    }

    const lentSeries = buildMonthlySparkline(loans, (l) =>
      l.direction === "lent" ? toUsd(l.principal, l.currency) : 0
    )
    const borrowedSeries = buildMonthlySparkline(loans, (l) =>
      l.direction === "borrowed" ? toUsd(l.principal, l.currency) : 0
    )
    const netSeries = buildMonthlySparkline(loans, (l) =>
      l.direction === "lent"
        ? toUsd(l.principal, l.currency)
        : -toUsd(l.principal, l.currency)
    )
    const interestSeries = buildMonthlySparkline(loans, (l) => {
      const m = getLoanMetrics(l, today)
      const val = toUsd(m.accruedInterest, l.currency)
      return l.direction === "lent" ? val : -val
    })
    const countSeries = buildMonthlySparkline(loans, () => 1)

    return {
      lentUsd: round2(lentUsd),
      borrowedUsd: round2(borrowedUsd),
      netUsd: round2(lentUsd - borrowedUsd),
      netInterestUsd: round2(netInterestUsd),
      openCount,
      overdueCount,
      dueSoonCount,
      series: {
        lent: { data: lentSeries, trend: trendOf(lentSeries) },
        borrowed: { data: borrowedSeries, trend: trendOf(borrowedSeries) },
        net: { data: netSeries, trend: trendOf(netSeries) },
        interest: { data: interestSeries, trend: trendOf(interestSeries) },
        count: { data: countSeries, trend: trendOf(countSeries) },
      },
    }
  }, [enriched, loans, toUsd, today])

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase()

    const list = enriched.filter(({ loan, metrics }) => {
      if (directionFilter !== "all" && loan.direction !== directionFilter) {
        return false
      }
      if (termFilter !== "all" && loan.term !== termFilter) return false
      if (currencyFilter !== "all" && loan.currency !== currencyFilter) {
        return false
      }
      if (statusFilter === "open" && !metrics.isOpen) return false
      else if (statusFilter === "overdue" && !metrics.isOverdue) return false
      else if (
        statusFilter !== "all" &&
        statusFilter !== "open" &&
        statusFilter !== "overdue" &&
        loan.status !== statusFilter
      ) {
        return false
      }

      if (q) {
        const hay = [
          loan.counterpartyName,
          loan.counterpartyContact,
          loan.counterpartyRelation,
          loan.purpose,
          loan.paymentMethod,
          loan.agreementText,
          loan.witnessName,
          loan.collateralNote,
          loan.note,
          loan.currency,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
        if (!hay.includes(q)) return false
      }

      return true
    })

    return list.sort((a, b) => {
      if (sortBy === "person") {
        return a.loan.counterpartyName.localeCompare(b.loan.counterpartyName)
      }
      if (sortBy === "newest") {
        return b.loan.startDate.localeCompare(a.loan.startDate)
      }
      if (sortBy === "balance") {
        const aUsd = toUsd(a.metrics.remainingBalance, a.loan.currency)
        const bUsd = toUsd(b.metrics.remainingBalance, b.loan.currency)
        return bUsd - aUsd
      }
      // "urgent": overdue first, then due soonest, then open before closed
      if (a.metrics.isOverdue !== b.metrics.isOverdue) {
        return a.metrics.isOverdue ? -1 : 1
      }
      if (a.metrics.isOpen !== b.metrics.isOpen) {
        return a.metrics.isOpen ? -1 : 1
      }
      const aDue = a.loan.dueDate ?? "9999-12-31"
      const bDue = b.loan.dueDate ?? "9999-12-31"
      if (aDue !== bDue) return aDue.localeCompare(bDue)
      return b.loan.startDate.localeCompare(a.loan.startDate)
    })
  }, [
    enriched,
    search,
    directionFilter,
    termFilter,
    currencyFilter,
    statusFilter,
    sortBy,
    toUsd,
  ])

  const counterparties = React.useMemo(
    () => groupByCounterparty(loans, toUsd, today),
    [loans, toUsd, today]
  )

  const upcomingSchedule = React.useMemo(() => {
    return enriched
      .filter(
        ({ loan, metrics }) =>
          metrics.isOpen &&
          (metrics.nextReminder !== null || Boolean(loan.dueDate))
      )
      .sort((a, b) => {
        if (a.metrics.isOverdue !== b.metrics.isOverdue) {
          return a.metrics.isOverdue ? -1 : 1
        }
        const aNext =
          a.metrics.nextReminder?.date ?? a.loan.dueDate ?? "9999-12-31"
        const bNext =
          b.metrics.nextReminder?.date ?? b.loan.dueDate ?? "9999-12-31"
        return aNext.localeCompare(bNext)
      })
  }, [enriched])

  const hasActiveFilters =
    Boolean(search.trim()) ||
    directionFilter !== "all" ||
    statusFilter !== "open" ||
    termFilter !== "all" ||
    currencyFilter !== "all"

  function resetFilters() {
    setSearch("")
    setDirectionFilter("all")
    setStatusFilter("open")
    setTermFilter("all")
    setCurrencyFilter("all")
  }

  function openCreate(direction: LoanDirection) {
    setEditing(null)
    setDefaultDirection(direction)
    setFormOpen(true)
  }

  function openEdit(loan: Loan) {
    setEditing(loan)
    setDefaultDirection(loan.direction)
    setFormOpen(true)
  }

  function handleDuplicate(loan: Loan) {
    saveLoan({
      ...loan,
      id: newId(),
      status: "active",
      settledAt: undefined,
      lastRemindedOn: undefined,
      repayments: [],
      attachments: [],
    })
  }

  function handlePrintAgreement(loan: Loan) {
    const metrics = getLoanMetrics(loan, today)
    const html = buildLoanAgreementHTML(loan, metrics, profile.name)
    // Passing noopener,noreferrer to window.open("", ...) makes browsers return
    // null so document.write() never runs. Opening a Blob URL preserves full
    // opener isolation while rendering the printable agreement cleanly.
    const blob = new Blob([html], { type: "text/html;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    window.open(url, "_blank", "noopener,noreferrer")
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  function handleExportCsv() {
    const csv = loansToCSV(
      filtered.map((item) => item.loan),
      today
    )
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `artha-borrow-lend-${today}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  function renderDueBadge(loan: Loan, metrics: LoanMetrics) {
    if (!metrics.isOpen) {
      return (
        <span className="text-xs text-muted-foreground">
          {loan.settledAt ? formatShortDate(loan.settledAt) : "Closed"}
        </span>
      )
    }
    if (!loan.dueDate) {
      return <span className="text-xs text-muted-foreground">Open-ended</span>
    }
    if (metrics.isOverdue && metrics.daysUntilDue !== null) {
      return (
        <div className="flex flex-col">
          <span className="text-xs font-semibold text-destructive">
            {Math.abs(metrics.daysUntilDue)}d overdue
          </span>
          <span className="text-[11px] text-muted-foreground">
            {formatShortDate(loan.dueDate)}
          </span>
        </div>
      )
    }
    if (metrics.isDueToday) {
      return (
        <div className="flex flex-col">
          <span className="text-xs font-semibold text-foreground">
            Due today
          </span>
          <span className="text-[11px] text-muted-foreground">
            {formatShortDate(loan.dueDate)}
          </span>
        </div>
      )
    }
    return (
      <div className="flex flex-col">
        <span className="text-xs font-medium">
          {formatShortDate(loan.dueDate)}
        </span>
        {metrics.daysUntilDue !== null ? (
          <span className="text-[11px] text-muted-foreground">
            in {metrics.daysUntilDue}d
          </span>
        ) : null}
      </div>
    )
  }

  function renderStatusBadge(loan: Loan, metrics: LoanMetrics) {
    if (metrics.isOverdue) {
      return <Badge variant="destructive">Overdue</Badge>
    }
    if (loan.status === "settled") {
      return (
        <Badge
          variant="outline"
          className="border-success/40 bg-success/10 text-success"
        >
          Settled
        </Badge>
      )
    }
    if (loan.status === "partially_paid") {
      return <Badge variant="secondary">Partial ({metrics.progressPct}%)</Badge>
    }
    if (loan.status === "forgiven") {
      return <Badge variant="outline">Forgiven</Badge>
    }
    if (loan.status === "defaulted") {
      return <Badge variant="destructive">Defaulted</Badge>
    }
    return <Badge variant="outline">{STATUS_LABELS[loan.status]}</Badge>
  }

  const handleSearchParam = React.useCallback((value: string) => {
    if (!value) return
    setSearch(value)
    setStatusFilter("all")
    setTab("agreements")
  }, [])

  return (
    <AppShell>
      <React.Suspense fallback={null}>
        <QueryParamSync name="q" onChange={handleSearchParam} />
      </React.Suspense>

      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
            Overview
          </span>
          <h1 className="text-2xl font-semibold tracking-tight">
            Borrow &amp; Lend
          </h1>
          <p className="text-sm text-muted-foreground">
            Track money lent out or borrowed, exact agreed words, interest,
            repayments, attachments, and email reminders.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {loans.length > 0 ? (
            <Button variant="outline" size="sm" onClick={handleExportCsv}>
              <Download data-icon="inline-start" />
              Export CSV
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            onClick={() => openCreate("borrowed")}
          >
            <ArrowDownLeft data-icon="inline-start" />
            Log Borrowed
          </Button>
          <InteractiveHoverButton onClick={() => openCreate("lent")}>
            Log Lent Out
          </InteractiveHoverButton>
        </div>
      </div>

      {/* Graceful setup / error banner if migration isn't applied yet */}
      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <div className="flex items-start gap-2.5">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
            <div className="flex flex-col gap-0.5">
              <span className="font-medium">
                Could not sync Borrow &amp; Lend data
              </span>
              <span className="text-xs text-muted-foreground">
                {error} — if you just added this feature, apply migration{" "}
                <code>20261202000000_add_lending_and_reminders.sql</code> to
                your Supabase project.
              </span>
            </div>
          </div>
          <Button variant="outline" size="xs" onClick={reload}>
            Retry
          </Button>
        </div>
      ) : null}

      {/* 5 KPI Stat Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          title="Owed to You (Lent)"
          data={kpis.series.lent.data}
          value={kpis.lentUsd}
          restLabel="Outstanding"
          trend={kpis.series.lent.trend}
          color="var(--chart-1)"
          gradientId="lending-lent"
        />
        <StatCard
          title="You Owe (Borrowed)"
          data={kpis.series.borrowed.data}
          value={kpis.borrowedUsd}
          restLabel="Outstanding"
          trend={kpis.series.borrowed.trend}
          color="var(--chart-3)"
          gradientId="lending-borrowed"
        />
        <StatCard
          title="Net Position"
          data={kpis.series.net.data}
          value={kpis.netUsd}
          restLabel={kpis.netUsd >= 0 ? "Net Lender" : "Net Borrower"}
          trend={kpis.series.net.trend}
          color="var(--chart-5)"
          gradientId="lending-net"
        />
        <StatCard
          title="Net Accrued Interest"
          data={kpis.series.interest.data}
          value={kpis.netInterestUsd}
          restLabel="Accrued"
          trend={kpis.series.interest.trend}
          color="var(--chart-2)"
          gradientId="lending-interest"
        />
        <StatCard
          title="Open Agreements"
          data={kpis.series.count.data}
          value={kpis.openCount}
          restLabel={
            kpis.overdueCount > 0 ? `${kpis.overdueCount} overdue` : "Active"
          }
          trend={kpis.series.count.trend}
          color="var(--chart-4)"
          gradientId="lending-open"
          formatOptions={{ maximumFractionDigits: 0, style: "decimal" }}
        />
      </div>

      {/* Urgent Overdue / Due Soon Strip */}
      {kpis.overdueCount > 0 || kpis.dueSoonCount > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 px-4 py-3 text-sm">
          <div className="flex items-center gap-2.5">
            <AlarmClock
              className={cn(
                "size-4 shrink-0",
                kpis.overdueCount > 0
                  ? "text-destructive"
                  : "text-muted-foreground"
              )}
            />
            <span>
              {kpis.overdueCount > 0 ? (
                <>
                  <strong className="text-destructive">
                    {kpis.overdueCount} overdue
                  </strong>
                  {kpis.dueSoonCount > 0
                    ? ` and ${kpis.dueSoonCount} due soon`
                    : ""}{" "}
                  need attention.
                </>
              ) : (
                <>
                  <strong>{kpis.dueSoonCount}</strong>{" "}
                  {kpis.dueSoonCount === 1 ? "agreement is" : "agreements are"}{" "}
                  coming due soon.
                </>
              )}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {kpis.overdueCount > 0 ? (
              <Button
                variant="outline"
                size="xs"
                onClick={() => {
                  setTab("agreements")
                  setStatusFilter("overdue")
                }}
              >
                Show overdue
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="xs"
              onClick={() => setTab("reminders")}
            >
              View alert schedule
            </Button>
          </div>
        </div>
      ) : null}

      {/* Main Workspace Tabs */}
      <Tabs
        value={tab}
        onValueChange={(v) =>
          setTab(v as "agreements" | "people" | "reminders")
        }
        className="flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="agreements">
              <Handshake className="size-3.5" />
              Agreements
              <span className="ml-1 text-xs tabular-nums opacity-65">
                {loans.length}
              </span>
            </TabsTrigger>
            <TabsTrigger value="people">
              <Users className="size-3.5" />
              By Person
              <span className="ml-1 text-xs tabular-nums opacity-65">
                {counterparties.length}
              </span>
            </TabsTrigger>
            <TabsTrigger value="reminders">
              <AlarmClock className="size-3.5" />
              Reminders &amp; Alerts
              <span className="ml-1 text-xs tabular-nums opacity-65">
                {upcomingSchedule.length}
              </span>
            </TabsTrigger>
          </TabsList>
        </div>

        {/* ==================== TAB 1: AGREEMENTS LEDGER ==================== */}
        <TabsContent value="agreements" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-52 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search person, purpose, exact agreement words…"
                className="pl-9"
              />
            </div>

            <Select
              items={DIRECTION_FILTER_ITEMS}
              value={directionFilter}
              onValueChange={(v) =>
                setDirectionFilter(v as "all" | LoanDirection)
              }
            >
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {DIRECTION_FILTER_ITEMS.map((item) => (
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
              <SelectTrigger className="w-44">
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
              items={TERM_FILTER_ITEMS}
              value={termFilter}
              onValueChange={(v) => setTermFilter(v as "all" | LoanTerm)}
            >
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {TERM_FILTER_ITEMS.map((item) => (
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
              <SelectTrigger className="w-36">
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
                  <Handshake />
                </EmptyMedia>
                <EmptyTitle>
                  {loans.length === 0
                    ? "No Borrow & Lend agreements yet"
                    : "No agreements match these filters"}
                </EmptyTitle>
                <EmptyDescription>
                  {loans.length === 0
                    ? "Log money you lent to someone or borrowed from others — with exact agreement words, interest terms, proof attachments, and email reminders."
                    : "Try switching status to All statuses or clearing your search."}
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <div className="flex flex-wrap justify-center gap-2">
                  {loans.length === 0 ? (
                    <>
                      <Button size="sm" onClick={() => openCreate("lent")}>
                        <Plus data-icon="inline-start" />
                        Log Lent Out
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openCreate("borrowed")}
                      >
                        <Plus data-icon="inline-start" />
                        Log Borrowed
                      </Button>
                    </>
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
                    <TableHead>Person &amp; Agreement</TableHead>
                    <TableHead className="hidden md:table-cell">
                      Direction &amp; Term
                    </TableHead>
                    <TableHead className="text-right">
                      Original &amp; Interest
                    </TableHead>
                    <TableHead className="text-right">
                      Remaining Balance
                    </TableHead>
                    <TableHead className="hidden lg:table-cell">
                      Due &amp; Alert
                    </TableHead>
                    <TableHead className="hidden sm:table-cell">
                      Status
                    </TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map(({ loan, metrics }) => {
                    const isOpenRow = expanded === loan.id
                    const isLent = loan.direction === "lent"
                    return (
                      <React.Fragment key={loan.id}>
                        <TableRow>
                          <TableCell className="px-1 sm:pr-0 sm:pl-3">
                            <button
                              type="button"
                              aria-expanded={isOpenRow}
                              aria-label={
                                isOpenRow
                                  ? "Hide agreement details"
                                  : "Show agreement details"
                              }
                              onClick={() =>
                                setExpanded(isOpenRow ? null : loan.id)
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
                            <div className="flex min-w-0 flex-col gap-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpanded(isOpenRow ? null : loan.id)
                                  }
                                  className="text-left font-medium hover:underline"
                                >
                                  {loan.counterpartyName}
                                </button>
                                {loan.counterpartyRelation ? (
                                  <Badge
                                    variant="outline"
                                    className="px-1.5 py-0 text-[10px]"
                                  >
                                    {loan.counterpartyRelation}
                                  </Badge>
                                ) : null}
                                {loan.agreementText ? (
                                  <span
                                    title="Has verbatim agreement text"
                                    className="text-muted-foreground"
                                  >
                                    <Quote className="size-3" />
                                  </span>
                                ) : null}
                                {loan.attachments.length > 0 ? (
                                  <span className="flex items-center gap-0.5 text-[11px] text-muted-foreground">
                                    <Paperclip className="size-3" />
                                    {loan.attachments.length}
                                  </span>
                                ) : null}
                              </div>

                              <span className="max-w-xs truncate text-xs text-muted-foreground">
                                {loan.purpose ||
                                  (loan.agreementText
                                    ? loan.agreementText
                                    : `Started ${formatShortDate(loan.startDate)}`)}
                              </span>

                              {/* Compact mobile metadata */}
                              <div className="mt-1 flex flex-wrap items-center gap-1 md:hidden">
                                <Badge variant="secondary">
                                  {isLent ? (
                                    <ArrowUpRight className="text-success" />
                                  ) : (
                                    <ArrowDownLeft className="text-destructive" />
                                  )}
                                  {isLent ? "Lent" : "Borrowed"}
                                </Badge>
                                <span className="sm:hidden">
                                  {renderStatusBadge(loan, metrics)}
                                </span>
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="hidden md:table-cell">
                            <div className="flex flex-col items-start gap-1">
                              <Badge variant="secondary">
                                {isLent ? (
                                  <ArrowUpRight className="text-success" />
                                ) : (
                                  <ArrowDownLeft className="text-destructive" />
                                )}
                                {isLent ? "Lent Out" : "Borrowed"}
                              </Badge>
                              <span className="text-[11px] text-muted-foreground">
                                {loan.term === "long-term"
                                  ? "Long-term"
                                  : "Short-term"}
                                {loan.paymentMethod
                                  ? ` · ${loan.paymentMethod}`
                                  : ""}
                              </span>
                            </div>
                          </TableCell>

                          <TableCell className="text-right tabular-nums">
                            <div className="flex flex-col items-end">
                              <span className="text-sm font-medium">
                                {formatNativeMoney(
                                  loan.principal,
                                  loan.currency,
                                  privacyMode
                                )}
                              </span>
                              <span className="text-[11px] text-muted-foreground">
                                {describeInterest(loan, privacyMode)}
                              </span>
                            </div>
                          </TableCell>

                          <TableCell className="text-right tabular-nums">
                            <div className="flex flex-col items-end gap-1">
                              <span
                                className={cn(
                                  "text-sm font-semibold",
                                  !metrics.isOpen
                                    ? "text-muted-foreground"
                                    : isLent
                                      ? "text-success"
                                      : "text-destructive"
                                )}
                              >
                                {formatNativeMoney(
                                  metrics.remainingBalance,
                                  loan.currency,
                                  privacyMode
                                )}
                              </span>
                              {loan.currency !== displayCurrency &&
                              metrics.remainingBalance > 0 ? (
                                <span className="text-[11px] text-muted-foreground">
                                  ≈{" "}
                                  {formatMoney(
                                    metrics.remainingBalance,
                                    loan.currency
                                  )}
                                </span>
                              ) : null}
                              <div className="flex w-20 items-center gap-1.5">
                                <Progress value={metrics.progressPct} />
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="hidden lg:table-cell">
                            <div className="flex flex-col gap-0.5">
                              {renderDueBadge(loan, metrics)}
                              {metrics.nextReminder &&
                              metrics.nextReminder.reason !== "overdue" ? (
                                <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                                  <AlarmClock className="size-3" />
                                  {formatShortDate(metrics.nextReminder.date)}
                                </span>
                              ) : null}
                            </div>
                          </TableCell>

                          <TableCell className="hidden sm:table-cell">
                            {renderStatusBadge(loan, metrics)}
                          </TableCell>

                          <TableCell>
                            <DropdownMenu>
                              <DropdownMenuTrigger
                                render={
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label="Agreement options"
                                  />
                                }
                              >
                                <MoreVertical />
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuGroup>
                                  {metrics.isOpen ? (
                                    <DropdownMenuItem
                                      onClick={() => setRepayingLoan(loan)}
                                    >
                                      <Coins />
                                      Record Repayment
                                    </DropdownMenuItem>
                                  ) : null}
                                  <DropdownMenuItem
                                    onClick={() => openEdit(loan)}
                                  >
                                    <Pencil />
                                    Edit Agreement
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() => handlePrintAgreement(loan)}
                                  >
                                    <Printer />
                                    Print IOU / Agreement
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() => handleDuplicate(loan)}
                                  >
                                    <Copy />
                                    Duplicate
                                  </DropdownMenuItem>
                                </DropdownMenuGroup>
                                <DropdownMenuSeparator />
                                <DropdownMenuGroup>
                                  {metrics.isOpen ? (
                                    <>
                                      <DropdownMenuItem
                                        onClick={() =>
                                          updateLoanStatus(loan.id, "settled")
                                        }
                                      >
                                        <CheckCircle2 />
                                        Mark Settled
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        onClick={() =>
                                          updateLoanStatus(loan.id, "forgiven")
                                        }
                                      >
                                        <Handshake />
                                        Mark Forgiven / Waived
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        onClick={() =>
                                          updateLoanStatus(loan.id, "defaulted")
                                        }
                                      >
                                        <TriangleAlert />
                                        Mark Defaulted
                                      </DropdownMenuItem>
                                    </>
                                  ) : (
                                    <DropdownMenuItem
                                      onClick={() =>
                                        updateLoanStatus(
                                          loan.id,
                                          loan.repayments.length > 0
                                            ? "partially_paid"
                                            : "active"
                                        )
                                      }
                                    >
                                      <CheckCircle2 />
                                      Reopen Agreement
                                    </DropdownMenuItem>
                                  )}
                                </DropdownMenuGroup>
                                <DropdownMenuSeparator />
                                <DropdownMenuGroup>
                                  <DropdownMenuItem
                                    variant="destructive"
                                    onClick={() => deleteLoan(loan.id)}
                                  >
                                    <Trash2 />
                                    Delete
                                  </DropdownMenuItem>
                                </DropdownMenuGroup>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        </TableRow>

                        {isOpenRow ? (
                          <LoanDetailRow
                            loan={loan}
                            metrics={metrics}
                            colSpan={8}
                            onRecordPayment={(target) =>
                              setRepayingLoan(target)
                            }
                            onDeleteRepayment={deleteRepayment}
                            onPrintAgreement={handlePrintAgreement}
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

        {/* ==================== TAB 2: BY PERSON (NETTING) ==================== */}
        <TabsContent value="people" className="flex flex-col gap-4">
          {counterparties.length === 0 ? (
            <Empty className="rounded-xl border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Users />
                </EmptyMedia>
                <EmptyTitle>No people tracked yet</EmptyTitle>
                <EmptyDescription>
                  When you lend to or borrow from the same person multiple
                  times, Artha automatically nets your balance with them here.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {counterparties.map((person) => {
                const netPositive = person.netUsd > 0.01
                const netNegative = person.netUsd < -0.01
                return (
                  <Card
                    key={person.key}
                    className="flex flex-col justify-between"
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-col gap-1">
                          <CardTitle className="truncate text-base">
                            {person.name}
                          </CardTitle>
                          <CardDescription className="flex flex-wrap items-center gap-2 text-xs">
                            {person.relation ? (
                              <span>{person.relation}</span>
                            ) : null}
                            {person.contact ? (
                              <span className="flex items-center gap-1">
                                <Phone className="size-3" />
                                {person.contact}
                              </span>
                            ) : null}
                          </CardDescription>
                        </div>
                        {person.overdueCount > 0 ? (
                          <Badge variant="destructive">
                            {person.overdueCount} overdue
                          </Badge>
                        ) : person.activeCount > 0 ? (
                          <Badge variant="secondary">
                            {person.activeCount} open
                          </Badge>
                        ) : (
                          <Badge variant="outline">All settled</Badge>
                        )}
                      </div>
                    </CardHeader>

                    <CardContent className="flex flex-col gap-4">
                      <div className="rounded-xl border bg-muted/30 p-3">
                        <span className="text-[11px] text-muted-foreground">
                          {netPositive
                            ? "Net owed to you"
                            : netNegative
                              ? "Net you owe"
                              : "Net balance"}
                        </span>
                        <div
                          className={cn(
                            "text-xl font-semibold tabular-nums",
                            netPositive
                              ? "text-success"
                              : netNegative
                                ? "text-destructive"
                                : "text-muted-foreground"
                          )}
                        >
                          {formatMoney(Math.abs(person.netUsd), "USD")}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div className="flex flex-col gap-0.5">
                          <span className="text-muted-foreground">
                            Lent out (open)
                          </span>
                          <span className="font-medium tabular-nums">
                            {formatMoney(person.lentOutstandingUsd, "USD")}
                          </span>
                        </div>
                        <div className="flex flex-col gap-0.5">
                          <span className="text-muted-foreground">
                            Borrowed (open)
                          </span>
                          <span className="font-medium tabular-nums">
                            {formatMoney(person.borrowedOutstandingUsd, "USD")}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t pt-3">
                        <div className="flex flex-wrap gap-1">
                          {person.currencies.map((cur) => (
                            <Badge
                              key={cur}
                              variant="outline"
                              className="px-1.5 py-0 text-[10px]"
                            >
                              {cur}
                            </Badge>
                          ))}
                          <span className="text-[11px] text-muted-foreground">
                            {person.totalCount}{" "}
                            {person.totalCount === 1
                              ? "agreement"
                              : "agreements"}
                          </span>
                        </div>
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => {
                            setSearch(person.name)
                            setStatusFilter("all")
                            setTab("agreements")
                          }}
                        >
                          View all
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </TabsContent>

        {/* ==================== TAB 3: REMINDERS & ALERTS ==================== */}
        <TabsContent value="reminders" className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Mail className="size-4" />
                Email Alert Channels
              </CardTitle>
              <CardDescription>
                Control how Artha alerts your verified inbox ({profile.email})
                for monthly summaries and specific-day Borrow &amp; Lend
                reminders.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col divide-y">
              <div className="flex items-center justify-between gap-4 py-3 first:pt-0">
                <div className="flex flex-col">
                  <span className="text-sm font-medium">
                    Specific-Day &amp; Due-Date Loan Emails
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Checked daily at 07:55 NPT (02:10 UTC). Fires on exact
                    reminder dates, monthly recurring day-of-month check-ins,
                    due-date countdowns, and overdue follow-ups.
                  </span>
                </div>
                <Switch
                  checked={settings.notifications.loanReminders.email}
                  onCheckedChange={(checked) =>
                    setNotification("loanReminders", "email", checked)
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-4 py-3">
                <div className="flex flex-col">
                  <span className="text-sm font-medium">
                    Include in Monthly Email Statement (1st of Month)
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Adds an open Borrow &amp; Lend recap section to your monthly
                    Artha statement email.
                  </span>
                </div>
                <Switch
                  checked={settings.notifications.monthlyReport.email}
                  onCheckedChange={(checked) =>
                    setNotification("monthlyReport", "email", checked)
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-4 py-3 last:pb-0">
                <div className="flex flex-col">
                  <span className="text-sm font-medium">
                    In-App Bell Alerts
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Highlights overdue, due-today, and scheduled-date reminders
                    inside the header bell panel.
                  </span>
                </div>
                <Switch
                  checked={settings.notifications.loanReminders.inApp}
                  onCheckedChange={(checked) =>
                    setNotification("loanReminders", "inApp", checked)
                  }
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Scheduled &amp; Upcoming Alerts
              </CardTitle>
              <CardDescription>
                Active agreements sorted by next email/in-app alert date.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {upcomingSchedule.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  No upcoming alerts scheduled. Set a due date, specific
                  reminder date, or monthly day on any open agreement.
                </p>
              ) : (
                <div className="flex flex-col divide-y">
                  {upcomingSchedule.map(({ loan, metrics }) => {
                    const isLent = loan.direction === "lent"
                    return (
                      <div
                        key={loan.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">
                              {loan.counterpartyName}
                            </span>
                            <Badge variant="secondary">
                              {isLent ? "Lent" : "Borrowed"}
                            </Badge>
                            {metrics.isOverdue ? (
                              <Badge variant="destructive">Overdue</Badge>
                            ) : metrics.nextReminder ? (
                              <Badge variant="outline">
                                {metrics.nextReminder.label} ·{" "}
                                {formatShortDate(metrics.nextReminder.date)}
                              </Badge>
                            ) : null}
                          </div>
                          <span className="text-xs text-muted-foreground">
                            {describeReminderSchedule(loan)}
                          </span>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="text-sm font-semibold tabular-nums">
                            {formatNativeMoney(
                              metrics.remainingBalance,
                              loan.currency,
                              privacyMode
                            )}
                          </span>
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => setRepayingLoan(loan)}
                          >
                            Record payment
                          </Button>
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => openEdit(loan)}
                          >
                            Edit alert
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Dialogs */}
      <LoanFormDialog
        key={
          formOpen ? (editing?.id ?? `create-${defaultDirection}`) : "closed"
        }
        loan={editing}
        defaultDirection={defaultDirection}
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open)
          if (!open) setEditing(null)
        }}
        counterpartyOptions={counterpartyOptions}
        purposeOptions={purposeOptions}
        relationOptions={relationOptions}
        paymentMethodOptions={paymentMethodOptions}
        onSave={saveLoan}
      />

      <RepaymentDialog
        key={repayingLoan?.id ?? "no-repay"}
        loan={repayingLoan}
        open={repayingLoan !== null}
        onOpenChange={(open) => {
          if (!open) setRepayingLoan(null)
        }}
        paymentMethodOptions={paymentMethodOptions}
        onSubmit={addRepayment}
      />
    </AppShell>
  )
}
