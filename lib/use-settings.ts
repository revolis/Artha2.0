"use client"

// App settings, from the database. One row per user, created alongside the
// account by the on_auth_user_created trigger, so it always exists by the time
// anything reads it.
//
// The hook keeps the shape the localStorage version had. What changed is that
// the first snapshot is the defaults and the stored row arrives a moment later
// — which is also what fixes the tearing the audit found, because the update
// now comes through React rather than a module variable nobody re-read.

import * as React from "react"

import { settingsFromRow, settingsToRow } from "@/lib/data/mappers"
import { mockSettings } from "@/lib/mock-data"
import {
  createClient,
  hasSignedInUser,
  sessionReady,
} from "@/lib/supabase/client"
import type { AppSettings, Currency, NotificationKey } from "@/lib/types"

let cache: AppSettings = mockSettings
let loaded = false
let generation = 0
let inFlight: Promise<void> | null = null
const listeners = new Set<() => void>()

function publish() {
  for (const listener of listeners) listener()
}

function getSnapshot(): AppSettings {
  return cache
}

function getServerSnapshot(): AppSettings {
  return mockSettings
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
        .from("settings")
        .select("*")
        .maybeSingle()
      if (gen !== generation) return
      if (data) {
        cache = settingsFromRow(data, mockSettings)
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

async function write(next: AppSettings) {
  const gen = generation
  const previous = cache
  cache = next
  publish()

  const supabase = createClient()
  const { error } = await supabase
    .from("settings")
    .update(settingsToRow(next))
    // The row belongs to the signed-in user; RLS makes this the only one
    // reachable, and the filter keeps PostgREST from refusing a blanket update.
    .not("user_id", "is", null)

  if (error && gen === generation) {
    cache = previous
    publish()
  }
}

/**
 * Updates the in-memory settings cache when a direct database update happened
 * outside this module (for example setting or changing a password).
 */
export function patchSettingsCache(patch: Partial<AppSettings>) {
  cache = { ...cache, ...patch }
  publish()
}

export function updateSettings(patch: Partial<AppSettings>) {
  void write({ ...cache, ...patch })
}

export function setNotification(
  key: NotificationKey,
  channel: "inApp" | "email",
  value: boolean
) {
  void write({
    ...cache,
    notifications: {
      ...cache.notifications,
      [key]: { ...cache.notifications[key], [channel]: value },
    },
  })
}

/** Forgets the loaded row so the next account does not inherit it. */
export function resetSettings() {
  generation += 1
  inFlight = null
  cache = mockSettings
  loaded = false
  publish()
  if (listeners.size > 0 && hasSignedInUser()) {
    void load()
  }
}

export function useSettings() {
  const settings = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  )
  return { settings, updateSettings, setNotification }
}

export const CURRENCY_OPTIONS: { value: Currency; label: string }[] = [
  { value: "USD", label: "USD — US Dollar" },
  { value: "NPR", label: "NPR — Nepalese Rupee" },
  { value: "INR", label: "INR — Indian Rupee" },
  { value: "EUR", label: "EUR — Euro" },
  { value: "GBP", label: "GBP — British Pound" },
  { value: "AED", label: "AED — UAE Dirham" },
]

export const LANGUAGE_OPTIONS = [
  { value: "en", label: "English" },
  { value: "ne", label: "नेपाली (Nepali)" },
  { value: "hi", label: "हिन्दी (Hindi)" },
  { value: "es", label: "Español" },
  { value: "fr", label: "Français" },
]

export const TIMEZONE_OPTIONS = [
  "Asia/Kathmandu",
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
  "Australia/Sydney",
  "UTC",
]

export const NOTIFICATION_ITEMS: {
  key: NotificationKey
  title: string
  description: string
  /**
   * Whether this one can actually arrive by email.
   *
   * Only the two summaries are sent — a scheduled job works them out from the
   * ledger and mails them. The rest are worked out in the browser from data
   * already on screen, so there is nothing on a server to notice them and
   * nothing to send. Their email switch stays off rather than quietly saving a
   * preference no job will ever read.
   */
  emailable: boolean
}[] = [
  {
    key: "goalMilestones",
    title: "Goal milestones",
    description: "When a goal hits 50%, 100%, or its deadline passes.",
    emailable: false,
  },
  {
    key: "weeklySummary",
    title: "Weekly summary",
    description: "A short recap of the week's entries every Monday.",
    emailable: true,
  },
  {
    key: "monthlyReport",
    title: "Monthly report",
    description:
      "Your full month in review plus open Borrow & Lend balances, on the 1st.",
    emailable: true,
  },
  {
    key: "loanReminders",
    title: "Borrow & lend reminders",
    description:
      "Specific-day, monthly check-in, due-date, and overdue alerts for open loans.",
    emailable: true,
  },
  {
    key: "largeEntries",
    title: "Large entries",
    description: "When a single entry is unusually big for you.",
    emailable: false,
  },
  {
    key: "rateSync",
    title: "Exchange rate updates",
    description: "When the daily USD to NPR rate refreshes.",
    emailable: false,
  },
  {
    key: "productNews",
    title: "Product news",
    description: "New Artha features and improvements. No marketing.",
    emailable: false,
  },
]
