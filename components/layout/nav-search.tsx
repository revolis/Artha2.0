"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Search, X } from "@/components/icons"
import {
  ArrowDataTransferHorizontalIcon,
  HandshakeIcon,
  HashIcon,
  Rocket01Icon,
  Store01Icon,
  Tag01Icon,
} from "@hugeicons/core-free-icons"
import type { IconSvgElement } from "@hugeicons/react"

import { NavIcon } from "@/components/layout/nav-icon"
import { NavIconButton } from "@/components/layout/nav-icon-button"
import { getEntryYear } from "@/lib/entry-math"
import { formatNativeMoney, getLoanMetrics } from "@/lib/loans"
import { NAV_ITEMS } from "@/lib/nav-config"
import { getOutlayMetrics } from "@/lib/outlays"
import { useEntryData } from "@/lib/use-entry-data"
import { useLoans } from "@/lib/use-loans"
import { useMoney } from "@/lib/use-money"
import { useOutlays } from "@/lib/use-outlays"
import { useSelectedYear } from "@/lib/use-selected-year"
import { cn } from "@/lib/utils"

interface SearchResult {
  id: string
  group: string
  title: string
  subtitle?: string
  href: string
  year?: number
  icon: IconSvgElement
}

const GROUP_ORDER = [
  "Pages",
  "Borrow & Lend",
  "Outlays & ROI",
  "Entries",
  "Categories",
  "Sources",
  "Tags",
]

/**
 * Mounted ONLY while the search bar is open so opening unrelated routes never
 * eagerly fetches `loans` or isolated `outlays` tables from Supabase.
 */
function NavSearchOpen({ onClose }: { onClose: () => void }) {
  const router = useRouter()
  const { formatMoney, privacyMode } = useMoney()
  const { entries, sources, categoryOptions, tagOptions } = useEntryData()
  const { loans } = useLoans()
  const { outlays } = useOutlays()
  const [, setSelectedYear] = useSelectedYear()

  const [query, setQuery] = React.useState("")
  const [active, setActive] = React.useState(0)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const listId = React.useId()

  const sourceById = React.useMemo(
    () => new Map(sources.map((source) => [source.id, source])),
    [sources]
  )

  const results = React.useMemo<SearchResult[]>(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []

    const found: SearchResult[] = []

    for (const item of NAV_ITEMS) {
      if (item.title.toLowerCase().includes(q)) {
        found.push({
          id: `page-${item.href}`,
          group: "Pages",
          title: item.title,
          subtitle: "Go to page",
          href: item.href,
          icon: item.icon,
        })
      }
    }

    for (const category of categoryOptions) {
      if (category.toLowerCase().includes(q)) {
        found.push({
          id: `cat-${category}`,
          group: "Categories",
          title: category,
          subtitle: "Category",
          href: `/entries?q=${encodeURIComponent(category)}`,
          icon: HashIcon,
        })
      }
    }

    for (const source of sources) {
      if (
        source.name.toLowerCase().includes(q) ||
        source.socialHandle?.toLowerCase().includes(q)
      ) {
        found.push({
          id: `src-${source.id}`,
          group: "Sources",
          title: source.name,
          subtitle: source.socialHandle ?? "Source",
          href: `/entries?q=${encodeURIComponent(source.name)}`,
          icon: Store01Icon,
        })
      }
    }

    for (const tag of tagOptions) {
      if (tag.toLowerCase().includes(q)) {
        found.push({
          id: `tag-${tag}`,
          group: "Tags",
          title: tag,
          subtitle: "Tag",
          href: `/entries?q=${encodeURIComponent(tag)}`,
          icon: Tag01Icon,
        })
      }
    }

    for (const entry of entries) {
      const source = entry.sourceId ? sourceById.get(entry.sourceId) : undefined
      const haystack = [
        entry.note,
        entry.category,
        entry.type,
        source?.name,
        ...entry.tags,
        ...(privacyMode ? [] : [String(entry.amount)]),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()

      if (!haystack.includes(q)) continue

      const entryYear = getEntryYear(entry)
      const term = entry.note || entry.category || entry.type
      found.push({
        id: `entry-${entry.id}`,
        group: "Entries",
        title: entry.note || entry.category || "Entry",
        subtitle: `${entry.datetime.slice(0, 10)} · ${formatMoney(entry.amount, "USD")}${source ? ` · ${source.name}` : ""}`,
        href: `/entries?q=${encodeURIComponent(term)}&year=${entryYear}`,
        year: entryYear,
        icon: ArrowDataTransferHorizontalIcon,
      })
    }

    for (const loan of loans) {
      const haystack = [
        loan.counterpartyName,
        loan.counterpartyContact,
        loan.purpose,
        loan.agreementText,
        loan.direction,
        loan.currency,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
      if (!haystack.includes(q)) continue

      const metrics = getLoanMetrics(loan)
      found.push({
        id: `loan-${loan.id}`,
        group: "Borrow & Lend",
        title: loan.counterpartyName,
        subtitle: `${loan.direction === "lent" ? "Lent" : "Borrowed"} · ${formatNativeMoney(metrics.remainingBalance, loan.currency, privacyMode)}${loan.purpose ? ` · ${loan.purpose}` : ""}`,
        href: `/lending?q=${encodeURIComponent(loan.counterpartyName)}`,
        icon: HandshakeIcon,
      })
    }

    for (const outlay of outlays) {
      const haystack = [
        outlay.title,
        outlay.category,
        outlay.vendor,
        ...outlay.tags,
        outlay.note,
        outlay.currency,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
      if (!haystack.includes(q)) continue

      const metrics = getOutlayMetrics(outlay)
      let financialLabel: string
      if (metrics.breakEvenRemaining > 0 && outlay.status === "active") {
        financialLabel = `${formatNativeMoney(metrics.breakEvenRemaining, outlay.currency, privacyMode)} to break even`
      } else if (privacyMode) {
        financialLabel = `Net ${formatNativeMoney(metrics.netProfit, outlay.currency, true)}`
      } else if (metrics.totalInvested === 0 && metrics.totalReturned > 0) {
        financialLabel = `Pure Upside · +${formatNativeMoney(metrics.totalReturned, outlay.currency, false)}`
      } else {
        const netSign = metrics.netProfit > 0 ? "+" : ""
        const roiSign = metrics.roiPct > 0 ? "+" : ""
        financialLabel = `Net ${netSign}${formatNativeMoney(metrics.netProfit, outlay.currency, false)} (${roiSign}${metrics.roiPct}%)`
      }

      found.push({
        id: `outlay-${outlay.id}`,
        group: "Outlays & ROI",
        title: outlay.title,
        subtitle: `${outlay.category} · ${financialLabel}${outlay.vendor ? ` · ${outlay.vendor}` : ""}`,
        href: `/outlays?q=${encodeURIComponent(outlay.title)}`,
        icon: Rocket01Icon,
      })
    }

    return GROUP_ORDER.flatMap((group) =>
      found.filter((item) => item.group === group).slice(0, 5)
    )
  }, [
    query,
    entries,
    loans,
    outlays,
    sources,
    sourceById,
    categoryOptions,
    tagOptions,
    formatMoney,
    privacyMode,
  ])

  function go(result: SearchResult) {
    if (result.year !== undefined) {
      setSelectedYear(result.year)
    }
    onClose()
    router.push(result.href)
  }

  React.useEffect(() => {
    inputRef.current?.focus()

    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) onClose()
    }
    document.addEventListener("pointerdown", onPointerDown)
    return () => document.removeEventListener("pointerdown", onPointerDown)
  }, [onClose])

  function onInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      onClose()
      return
    }
    if (results.length === 0) return
    if (event.key === "ArrowDown") {
      event.preventDefault()
      setActive((index) => (index + 1) % results.length)
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      setActive((index) => (index - 1 + results.length) % results.length)
    } else if (event.key === "Enter") {
      event.preventDefault()
      const result = results[Math.min(active, results.length - 1)]
      if (result) go(result)
    }
  }

  const groups = GROUP_ORDER.map((group) => ({
    group,
    items: results
      .map((result, index) => ({ result, index }))
      .filter((entry) => entry.result.group === group),
  })).filter((section) => section.items.length > 0)

  const showResults = query.trim().length > 0

  return (
    <div
      ref={rootRef}
      className="fixed inset-x-3 top-2.5 z-50 sm:relative sm:inset-auto sm:top-auto sm:z-auto"
    >
      <div
        data-open="true"
        className="flex h-9 w-full items-center overflow-hidden rounded-xl border bg-background pr-1 pl-2.5 shadow-sm sm:w-[min(24rem,46vw)] sm:bg-muted/50"
      >
        <Search className="size-[18px] shrink-0 text-muted-foreground" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={showResults}
          aria-controls={showResults ? listId : undefined}
          aria-autocomplete="list"
          value={query}
          placeholder="Search entries, categories, pages…"
          aria-label="Search"
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={onInputKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent px-2 text-sm outline-none placeholder:text-muted-foreground"
        />
        <button
          type="button"
          aria-label="Close search"
          onClick={onClose}
          className="flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </div>

      {showResults ? (
        <div
          id={listId}
          role="listbox"
          className="absolute top-11 right-0 left-0 z-50 animate-in overflow-hidden rounded-xl border bg-popover p-1 shadow-lg duration-200 fade-in-0 zoom-in-95 sm:left-auto sm:w-[min(26rem,80vw)]"
        >
          {results.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">
              Nothing matches “{query.trim()}”.
            </p>
          ) : (
            <div className="max-h-80 overflow-y-auto">
              {groups.map((section) => (
                <div key={section.group}>
                  <div className="px-3 pt-2 pb-1 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
                    {section.group}
                  </div>
                  {section.items.map(({ result, index }) => (
                    <button
                      key={result.id}
                      type="button"
                      role="option"
                      aria-selected={index === active}
                      onMouseEnter={() => setActive(index)}
                      onClick={() => go(result)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors",
                        index === active ? "bg-accent" : "hover:bg-accent/60"
                      )}
                    >
                      <span className="size-4 shrink-0 text-muted-foreground">
                        <NavIcon icon={result.icon} />
                      </span>
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-sm">{result.title}</span>
                        {result.subtitle ? (
                          <span className="truncate text-xs text-muted-foreground">
                            {result.subtitle}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}

/** Search that lives in the header and opens out over the breadcrumb. */
export function NavSearch() {
  const [open, setOpen] = React.useState(false)

  const close = React.useCallback(() => setOpen(false), [])

  // ⌘K / Ctrl+K toggles search from anywhere in the app.
  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        setOpen((prev) => !prev)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  if (open) {
    return <NavSearchOpen onClose={close} />
  }

  return (
    <div className="relative">
      <div className="flex h-9 w-9 items-center overflow-hidden rounded-xl">
        <NavIconButton label="Search" onClick={() => setOpen(true)}>
          <Search />
        </NavIconButton>
      </div>
    </div>
  )
}
