"use client"

// Years opened by hand on the dashboard, from the database.
//
// Only the empty ones need storing: a year that holds entries appears on its
// own, so this table exists for the case of opening next year to plan ahead
// before a single entry is in it.

import * as React from "react"

import { getEntryYear } from "@/lib/entry-math"
import {
  createClient,
  hasSignedInUser,
  sessionReady,
} from "@/lib/supabase/client"
import type { Entry } from "@/lib/types"

// A stable empty array. Returning a fresh `[]` from the snapshot would look
// like new state on every render and spin useSyncExternalStore forever.
const NO_YEARS: number[] = []

let cache: number[] = NO_YEARS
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

function getSnapshot(): number[] {
  return cache
}

function getServerSnapshot(): number[] {
  return NO_YEARS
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
        .from("dashboard_years")
        .select("year")
      if (gen !== generation) return
      if (!error && data) {
        if (mutationSeq === loadSeq && pendingWrites === 0) {
          cache = data.map((row) => row.year).sort((a, b) => a - b)
          publish()
        }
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

/** Forgets the loaded years so the next account does not inherit them. */
export function resetYears() {
  generation += 1
  mutationSeq += 1
  pendingWrites = 0
  needsResync = false
  writeQueue = Promise.resolve()
  inFlight = null
  cache = NO_YEARS
  loaded = false
  publish()
  if (listeners.size > 0 && hasSignedInUser()) {
    void load()
  }
}

function enqueueYearMutation(
  next: number[],
  persist: () => Promise<{ error: { code?: string; message: string } | null }>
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
    const { error } = await persist()
    if (error && error.code !== "23505") {
      throw new Error(error.message)
    }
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
 * Every year the dashboard should offer a tab for: this year, every year that
 * has entries, and anything the user opened by hand. Sorted oldest first.
 */
export function useDashboardYears(entries: Entry[], currentYear: number) {
  const added = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  )

  const years = React.useMemo(() => {
    const set = new Set<number>([currentYear, ...added])
    for (const entry of entries) set.add(getEntryYear(entry))
    return [...set].sort((a, b) => a - b)
  }, [entries, added, currentYear])

  const addYear = React.useCallback((year: number) => {
    if (cache.includes(year)) return
    const next = [...cache, year].sort((a, b) => a - b)
    enqueueYearMutation(next, async () =>
      createClient().from("dashboard_years").insert({ year })
    )
  }, [])

  // Called when a year is deleted. The entries go too, so dropping it from
  // this list is enough to make the tab disappear.
  const forgetYear = React.useCallback((year: number) => {
    if (!cache.includes(year)) return
    const next = cache.filter((item) => item !== year)
    enqueueYearMutation(next, async () =>
      createClient().from("dashboard_years").delete().eq("year", year)
    )
  }, [])

  return { years, addYear, forgetYear }
}
