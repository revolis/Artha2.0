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
import { DEFAULT_SETTINGS as mockSettings } from "@/lib/entry-math"
import {
  createClient,
  hasSignedInUser,
  sessionReady,
} from "@/lib/supabase/client"
import type { Json, TablesUpdate } from "@/lib/supabase/database.types"
import type { AppSettings, Currency, NotificationKey } from "@/lib/types"

let cache: AppSettings = mockSettings
let loaded = false
let generation = 0
let mutationSeq = 0
let pendingWrites = 0
let needsResync = false
let writeQueue: Promise<void> = Promise.resolve()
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
  const loadSeq = mutationSeq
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
      if (!error && data) {
        if (mutationSeq === loadSeq && pendingWrites === 0) {
          cache = settingsFromRow(data, mockSettings)
          publish()
        }
        loaded = true
      } else if (!error) {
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
 * Builds a partial DB update payload from only the fields the caller changed.
 * Deliberately excludes `login_method` and `has_password` so toggling UI
 * preferences (like Privacy Mode or Display Currency) before initial load
 * finishes can never overwrite auth flags or unrelated settings with defaults.
 */
function buildPartialRow(
  patch: Partial<AppSettings>
): TablesUpdate<"settings"> {
  const row: TablesUpdate<"settings"> = {}
  if (patch.displayCurrency !== undefined) {
    row.display_currency = patch.displayCurrency
  }
  if (patch.language !== undefined) row.language = patch.language
  if (patch.timezone !== undefined) row.timezone = patch.timezone
  if (patch.timeFormat !== undefined) row.time_format = patch.timeFormat
  if (patch.privacyMode !== undefined) row.privacy_mode = patch.privacyMode
  if (patch.notifications !== undefined) {
    const full = settingsToRow({ ...cache, notifications: patch.notifications })
    row.notifications = full.notifications as Json
  }
  return row
}

function enqueueSettingsWrite(
  next: AppSettings,
  persist: (gen: number) => Promise<void>
) {
  const gen = generation
  const previous = cache
  const seq = ++mutationSeq
  pendingWrites += 1
  cache = next
  publish()

  const run = async () => {
    if (gen !== generation) return
    await sessionReady()
    if (gen !== generation) return
    await persist(gen)
  }

  const task = writeQueue.then(run, run)
  writeQueue = task.then(
    () => {},
    () => {}
  )

  void task
    .catch(() => {
      if (gen !== generation) return
      if (seq === mutationSeq) {
        cache = previous
        publish()
      } else {
        needsResync = true
      }
    })
    .finally(() => {
      if (gen === generation) {
        pendingWrites = Math.max(0, pendingWrites - 1)
        if (pendingWrites === 0 && needsResync) {
          needsResync = false
          void load()
        }
      }
    })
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
  const rowPatch = buildPartialRow(patch)
  if (Object.keys(rowPatch).length === 0) return
  const next = { ...cache, ...patch }
  enqueueSettingsWrite(next, async () => {
    const supabase = createClient()
    const { error } = await supabase
      .from("settings")
      .update(rowPatch)
      // The row belongs to the signed-in user; RLS makes this the only one
      // reachable, and the filter keeps PostgREST from refusing a blanket update.
      .not("user_id", "is", null)
    if (error) throw new Error(error.message)
  })
}

export function setNotification(
  key: NotificationKey,
  channel: "inApp" | "email",
  value: boolean
) {
  const nextNotifications = {
    ...cache.notifications,
    [key]: { ...cache.notifications[key], [channel]: value },
  }
  const next = { ...cache, notifications: nextNotifications }
  enqueueSettingsWrite(next, async (gen) => {
    const supabase = createClient()
    let baseNotifications = cache.notifications

    // If the user toggled a notification before initial load finished, merge
    // only this single channel onto the authoritative DB row so the other six
    // preferences are never overwritten with mockSettings defaults.
    if (!loaded) {
      const { data, error: fetchErr } = await supabase
        .from("settings")
        .select("*")
        .maybeSingle()
      if (fetchErr) throw new Error(fetchErr.message)
      if (gen !== generation) return
      if (data) {
        const authoritative = settingsFromRow(data, mockSettings)
        baseNotifications = authoritative.notifications
        loaded = true
      }
    }

    const merged = {
      ...baseNotifications,
      [key]: { ...baseNotifications[key], [channel]: value },
    }
    const row = settingsToRow({ ...cache, notifications: merged })
    const { error } = await supabase
      .from("settings")
      .update({ notifications: row.notifications })
      .not("user_id", "is", null)
    if (error) throw new Error(error.message)
    if (gen === generation) {
      cache = { ...cache, notifications: merged }
      publish()
    }
  })
}

/** Forgets the loaded row so the next account does not inherit it. */
export function resetSettings() {
  generation += 1
  mutationSeq += 1
  pendingWrites = 0
  needsResync = false
  writeQueue = Promise.resolve()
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
