"use client"

// Nothing is pushed from a server — the list is worked out from the data the
// app already has (goals, entries, rates) and filtered by the user's in-app
// notification preferences. Which ones have been read is stored per account in
// the notification_reads table, so marking one read on a phone leaves it read
// on a laptop.
//
// Only the read state is stored. The notifications themselves are derived, so
// they are always current — an entry deleted today takes its notification with
// it, and a row in notification_reads for an id nothing generates any more is
// simply never looked at.

import * as React from "react"

import { formatNativeMoney, getLoanMetrics } from "@/lib/loans"
import { getNetAmount } from "@/lib/entry-math"
import {
  createClient,
  hasSignedInUser,
  sessionReady,
} from "@/lib/supabase/client"
import type {
  AppSettings,
  Currency,
  Entry,
  Goal,
  Loan,
  NotificationKey,
} from "@/lib/types"
import { goalAchievedUsd } from "@/lib/use-goal-progress"
import { useMoney } from "@/lib/use-money"

export type NotificationKind =
  "goal" | "entry" | "report" | "rate" | "summary" | "news" | "loan"

export interface AppNotification {
  id: string
  kind: NotificationKind
  title: string
  body: string
  /** ISO date (or date + time) the notification is about. */
  datetime: string
  href: string
}

// A stable empty array: a fresh [] from the snapshot would look like new state
// on every render and spin useSyncExternalStore forever.
const EMPTY: string[] = []

let readCache: string[] = EMPTY
let loaded = false
let generation = 0
let inFlight: Promise<void> | null = null
const listeners = new Set<() => void>()

function publish() {
  for (const listener of listeners) listener()
}

function getReadSnapshot(): string[] {
  return readCache
}

function getServerReadSnapshot(): string[] {
  return EMPTY
}

async function load() {
  if (inFlight) return inFlight
  const gen = generation
  inFlight = (async () => {
    try {
      await sessionReady()
      if (gen !== generation) return
      const supabase = createClient()
      const { data, error } = await supabase
        .from("notification_reads")
        .select("notification_id")
      if (gen !== generation) return
      if (data) {
        readCache = data.map((row) => row.notification_id)
        publish()
      }
      if (!error) {
        loaded = true
      }
    } finally {
      if (gen === generation) {
        inFlight = null
      }
    }
  })()
  return inFlight
}

function subscribe(onChange: () => void) {
  listeners.add(onChange)
  if (!loaded) void load()
  return () => listeners.delete(onChange)
}

/**
 * Applies a change straight away and writes it behind the scenes.
 *
 * Marking something read is not worth a spinner or an error message — if the
 * write fails the badge is briefly wrong and corrects itself on the next load,
 * which is a fair trade for the panel staying instant.
 */
function writeRead(next: string[], persist: () => PromiseLike<unknown>) {
  readCache = next
  publish()
  void Promise.resolve(persist()).then(undefined, () => {})
}

/** Forgets the read state so the next account does not inherit it. */
export function resetNotificationReads() {
  generation += 1
  inFlight = null
  readCache = EMPTY
  loaded = false
  publish()
  if (listeners.size > 0 && hasSignedInUser()) {
    void load()
  }
}

/**
 * Which preference switch decides whether a kind of notification shows.
 * Every key in Settings → Notifications appears here — if one didn't, its
 * switch would silently do nothing.
 */
const KIND_PREFS: Record<NotificationKind, NotificationKey> = {
  goal: "goalMilestones",
  entry: "largeEntries",
  report: "monthlyReport",
  rate: "rateSync",
  summary: "weeklySummary",
  news: "productNews",
  loan: "loanReminders",
}

/** What's new in Artha. Fixed dates so the list doesn't shuffle about. */
const PRODUCT_NEWS: {
  id: string
  date: string
  title: string
  body: string
}[] = [
  {
    id: "news-live-rates",
    date: "2026-08-06",
    title: "Live exchange rates",
    body: "The Fiat Currency card now pulls today's market rates and applies them across the site.",
  },
  {
    id: "news-goal-gauge",
    date: "2026-08-04",
    title: "Goals got a new look",
    body: "Each goal now shows completed, remaining and anything past target on one arc.",
  },
]

// Local calendar day, not UTC. These dates are compared against goal dates and
// `entry.datetime`, which are wall-clock strings — east of Greenwich the UTC
// day is still yesterday until well into the morning, so a goal could read as
// overdue on the day it was actually due.
function isoDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

function buildNotifications(
  goals: Goal[],
  entries: Entry[],
  settings: AppSettings,
  rate: { updatedAt: string; isLive: boolean },
  now: Date,
  // Passed in rather than imported: amounts are formatted for the reader, and
  // that depends on settings this module has no business reaching for.
  formatMoney: (amount: number, from?: Currency) => string,
  convert: (amount: number, from: Currency, to?: Currency) => number,
  loans: Loan[] = []
): AppNotification[] {
  const items: AppNotification[] = []
  const today = isoDay(now)

  // ---- Goals -------------------------------------------------------------
  for (const goal of goals) {
    if (goal.completedAt) {
      items.push({
        id: `goal-done-${goal.id}`,
        kind: "goal",
        title: "Goal reached",
        body: `${goal.title} hit its ${formatMoney(goal.targetAmount, goal.currency)} target.`,
        datetime: goal.completedAt,
        href: "/goals",
      })
      continue
    }

    // Stored `current_amount` is 0 for real goals; derive live progress from
    // entries in the goal's currency so 50%/100%/expired alerts match the UI.
    const achieved = convert(
      goalAchievedUsd(goal, entries),
      "USD",
      goal.currency
    )
    const percent =
      goal.targetAmount > 0 ? (achieved / goal.targetAmount) * 100 : 0

    if (percent >= 100) {
      items.push({
        id: `goal-reached-${goal.id}`,
        kind: "goal",
        title: "Goal target reached",
        body: `${goal.title} reached ${Math.round(percent)}% of its ${formatMoney(goal.targetAmount, goal.currency)} target.`,
        datetime: goal.endDate && goal.endDate < today ? goal.endDate : today,
        href: "/goals",
      })
    } else if (goal.endDate && goal.endDate < today) {
      items.push({
        id: `goal-late-${goal.id}`,
        kind: "goal",
        title: "Goal timeframe ended",
        body: `${goal.title} finished at ${Math.round(percent)}% of its target.`,
        datetime: goal.endDate,
        href: "/goals",
      })
    } else if (percent >= 50) {
      items.push({
        id: `goal-half-${goal.id}`,
        kind: "goal",
        title: "Halfway there",
        body: `${goal.title} is ${Math.round(percent)}% of the way to its target.`,
        datetime: goal.startDate ?? today,
        href: "/goals",
      })
    }
  }

  // ---- Large entries -----------------------------------------------------
  const cutoff = isoDay(new Date(now.getTime() - 90 * 86_400_000))
  const bigWins = entries
    .filter((entry) => {
      const day = entry.datetime.slice(0, 10)
      return entry.type === "profit" && day >= cutoff && day <= today
    })
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 3)

  for (const entry of bigWins) {
    items.push({
      id: `entry-${entry.id}`,
      kind: "entry",
      title: "Large entry recorded",
      body: `${formatMoney(entry.amount, "USD")} from ${entry.category ?? "an entry"}.`,
      datetime: entry.datetime,
      href: "/entries",
    })
  }

  // ---- Weekly summary ----------------------------------------------------
  const weekStart = isoDay(new Date(now.getTime() - 7 * 86_400_000))
  const weekEntries = entries.filter((entry) => {
    const day = entry.datetime.slice(0, 10)
    return day >= weekStart && day <= today
  })
  const weekNet = weekEntries.reduce(
    (sum, entry) => sum + getNetAmount(entry),
    0
  )
  items.push({
    id: `summary-${weekStart}`,
    kind: "summary",
    title: "Your week in review",
    body:
      weekEntries.length === 0
        ? "No entries logged in the last seven days."
        : `${weekEntries.length} ${weekEntries.length === 1 ? "entry" : "entries"}, ${weekNet >= 0 ? "up" : "down"} ${formatMoney(Math.abs(weekNet), "USD")} on the week.`,
    datetime: today,
    href: "/analytics",
  })

  // ---- Monthly report ----------------------------------------------------
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
  items.push({
    id: `report-${isoDay(monthStart).slice(0, 7)}`,
    kind: "report",
    title: "Monthly report ready",
    body: `Your ${new Date(now.getFullYear(), now.getMonth() - 1, 1).toLocaleDateString("en-US", { month: "long" })} summary is ready to export.`,
    datetime: isoDay(monthStart),
    href: "/reports",
  })

  // ---- Exchange rates ----------------------------------------------------
  items.push({
    id: `rate-${rate.updatedAt}-${rate.isLive ? "live" : "seed"}`,
    kind: "rate",
    title: rate.isLive ? "Exchange rates updated" : "Rates not updated yet",
    body: rate.isLive
      ? `Market rates last fetched for ${rate.updatedAt}.`
      : "Still using the built-in rates — press Update on the Fiat Currency card.",
    datetime: rate.updatedAt,
    href: "/settings",
  })

  // ---- Borrow & Lend alerts ----------------------------------------------
  const dayOfMonth = now.getDate()
  for (const loan of loans) {
    if (!loan.reminderEnabled) continue
    const metrics = getLoanMetrics(loan, today)
    if (!metrics.isOpen) continue

    const bal = formatNativeMoney(
      metrics.remainingBalance,
      loan.currency,
      settings.privacyMode
    )
    const dirPhrase =
      loan.direction === "lent"
        ? `${loan.counterpartyName} owes you ${bal}`
        : `You owe ${loan.counterpartyName} ${bal}`

    if (metrics.isOverdue && loan.dueDate) {
      items.push({
        id: `loan-overdue-${loan.id}-${loan.dueDate}`,
        kind: "loan",
        title: "Overdue agreement",
        body: `${dirPhrase} — due ${loan.dueDate}.`,
        datetime: today,
        href: `/lending?q=${encodeURIComponent(loan.counterpartyName)}`,
      })
    } else if (metrics.isDueToday && loan.dueDate) {
      items.push({
        id: `loan-due-${loan.id}-${loan.dueDate}`,
        kind: "loan",
        title: "Agreement due today",
        body: `${dirPhrase} today.`,
        datetime: today,
        href: `/lending?q=${encodeURIComponent(loan.counterpartyName)}`,
      })
    } else if (loan.reminderDate === today) {
      items.push({
        id: `loan-date-${loan.id}-${today}`,
        kind: "loan",
        title: "Scheduled loan reminder",
        body: `${dirPhrase}.`,
        datetime: today,
        href: `/lending?q=${encodeURIComponent(loan.counterpartyName)}`,
      })
    } else if (loan.monthlyReminderDay === dayOfMonth) {
      items.push({
        id: `loan-monthly-${loan.id}-${today.slice(0, 7)}`,
        kind: "loan",
        title: "Monthly loan check-in",
        body: `${dirPhrase}.`,
        datetime: today,
        href: `/lending?q=${encodeURIComponent(loan.counterpartyName)}`,
      })
    } else if (
      metrics.daysUntilDue !== null &&
      metrics.daysUntilDue > 0 &&
      loan.reminderDaysBefore > 0 &&
      metrics.daysUntilDue <= loan.reminderDaysBefore
    ) {
      items.push({
        id: `loan-soon-${loan.id}-${loan.dueDate}`,
        kind: "loan",
        title: `Due in ${metrics.daysUntilDue} ${metrics.daysUntilDue === 1 ? "day" : "days"}`,
        body: `${dirPhrase}.`,
        datetime: today,
        href: `/lending?q=${encodeURIComponent(loan.counterpartyName)}`,
      })
    }
  }

  // ---- Product news ------------------------------------------------------
  for (const news of PRODUCT_NEWS) {
    items.push({
      id: news.id,
      kind: "news",
      title: news.title,
      body: news.body,
      datetime: news.date,
      href: "/about",
    })
  }

  return items
    .filter((item) => settings.notifications[KIND_PREFS[item.kind]].inApp)
    .sort((a, b) => b.datetime.localeCompare(a.datetime))
}

function parseLocalDateTime(datetime: string): Date {
  // Date-only ISO strings ("YYYY-MM-DD") parse as UTC midnight per spec, which
  // shifts them to yesterday in negative UTC offsets. Anchor to local midnight.
  return /^\d{4}-\d{2}-\d{2}$/.test(datetime)
    ? new Date(`${datetime}T00:00:00`)
    : new Date(datetime)
}

/** "2h ago", "3 days ago", "12 Mar" — short and readable. */
export function timeAgo(datetime: string, now = new Date()): string {
  const date = parseLocalDateTime(datetime)
  const then = date.getTime()
  if (Number.isNaN(then)) return ""
  const minutes = Math.round((now.getTime() - then) / 60000)
  if (minutes < 1) return "just now"
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  if (days < 7) return `${days}d ago`
  if (days < 30) return `${Math.round(days / 7)}w ago`
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  })
}

/** Which bucket a notification falls into, for the panel's section headings. */
export function bucketOf(datetime: string, now = new Date()): string {
  const then = parseLocalDateTime(datetime).getTime()
  if (Number.isNaN(then)) return "Earlier"
  const days = (now.getTime() - then) / 86_400_000
  if (days < 1) return "Today"
  if (days < 7) return "This week"
  if (days < 30) return "This month"
  return "Earlier"
}

export function useNotifications(
  goals: Goal[],
  entries: Entry[],
  settings: AppSettings,
  rateUpdatedAt: string,
  rateIsLive: boolean,
  loans: Loan[] = []
) {
  const read = React.useSyncExternalStore(
    subscribe,
    getReadSnapshot,
    getServerReadSnapshot
  )
  const { formatMoney, convert } = useMoney()

  const notifications = React.useMemo(
    () =>
      buildNotifications(
        goals,
        entries,
        settings,
        { updatedAt: rateUpdatedAt, isLive: rateIsLive },
        new Date(),
        formatMoney,
        convert,
        loans
      ),
    [
      goals,
      entries,
      settings,
      rateUpdatedAt,
      rateIsLive,
      formatMoney,
      convert,
      loans,
    ]
  )

  const readSet = React.useMemo(() => new Set(read), [read])
  const unreadCount = notifications.filter(
    (item) => !readSet.has(item.id)
  ).length

  const markAllRead = React.useCallback(() => {
    const current = new Set(getReadSnapshot())
    const missing = notifications
      .map((item) => item.id)
      .filter((id) => !current.has(id))
    if (missing.length === 0) return

    writeRead([...current, ...missing], () =>
      createClient()
        .from("notification_reads")
        // Ignoring duplicates rather than failing: another tab may have marked
        // some of these read already.
        .upsert(
          missing.map((id) => ({ notification_id: id })),
          { onConflict: "user_id,notification_id", ignoreDuplicates: true }
        )
    )
  }, [notifications])

  const markRead = React.useCallback((id: string) => {
    const current = getReadSnapshot()
    if (current.includes(id)) return

    writeRead([...current, id], () =>
      createClient()
        .from("notification_reads")
        .upsert(
          { notification_id: id },
          { onConflict: "user_id,notification_id", ignoreDuplicates: true }
        )
    )
  }, [])

  const markUnread = React.useCallback((id: string) => {
    writeRead(
      getReadSnapshot().filter((item) => item !== id),
      () =>
        createClient()
          .from("notification_reads")
          .delete()
          .eq("notification_id", id)
    )
  }, [])

  return {
    notifications,
    readSet,
    unreadCount,
    markAllRead,
    markRead,
    markUnread,
  }
}
