"use client"

// A small store that hydrates from Supabase once and then serves from memory.
//
// The shape is deliberately the same as the localStorage stores it replaces —
// useSyncExternalStore over a module-level cache — so the twenty-odd call sites
// did not have to change. What changed is that the first snapshot is empty and
// the real one arrives a moment later, which every page already handles because
// an empty ledger was always a possible state.
//
// Writes are optimistic: the cache updates and the screen redraws immediately,
// then the request goes out. If it fails the cache is rolled back and the error
// is surfaced, because silently keeping a change that was never saved is worse
// than showing it disappear.

import * as React from "react"

import { hasSignedInUser, sessionReady } from "@/lib/supabase/client"

export type Status = "idle" | "loading" | "ready" | "error"

interface StoreState<T> {
  items: T[]
  status: Status
  error: string | null
}

export interface RemoteStore<T> {
  useItems: () => StoreState<T>
  /** Replace the whole collection, persisting the difference. */
  mutate: (updater: (prev: T[]) => T[]) => Promise<void>
  /** Update the in-memory snapshot without writing back to the database. */
  patchLocal: (updater: (prev: T[]) => T[]) => void
  /** Ensures the collection is loaded once without reloading ready data. */
  ensureLoaded: () => Promise<void>
  /** Drop everything and reload — used on sign-in and sign-out. */
  reset: () => void
  load: () => Promise<void>
}

export function createRemoteStore<T extends { id: string }>(options: {
  /** Reads the whole collection for the signed-in user. */
  fetchAll: () => Promise<T[]>
  /**
   * Works out what changed between two versions of the collection and writes
   * it. Given both so it can tell an insert from an update from a delete.
   */
  persist: (next: T[], prev: T[]) => Promise<void>
}): RemoteStore<T> {
  const EMPTY: T[] = []

  let items: T[] = EMPTY
  let status: Status = "idle"
  let error: string | null = null
  let inFlight: Promise<void> | null = null
  let generation = 0
  let mutationSeq = 0
  let pendingWrites = 0
  let needsResync = false
  let writeQueue: Promise<void> = Promise.resolve()

  const listeners = new Set<() => void>()
  // A new object per change, so useSyncExternalStore sees a new snapshot.
  let snapshot: StoreState<T> = { items, status, error }

  function publish() {
    snapshot = { items, status, error }
    for (const listener of listeners) listener()
  }

  function getSnapshot() {
    return snapshot
  }

  // The server has no session, so it always renders the empty state. Held as
  // one frozen object: returning a fresh one would loop the store forever.
  const SERVER_SNAPSHOT: StoreState<T> = {
    items: EMPTY,
    status: "loading",
    error: null,
  }
  function getServerSnapshot() {
    return SERVER_SNAPSHOT
  }

  async function load() {
    if (inFlight) return inFlight
    const gen = generation
    const loadMutationSeq = mutationSeq
    status = "loading"
    error = null
    publish()

    inFlight = (async () => {
      try {
        // Never race the session. An unauthenticated read returns no rows
        // rather than failing, and this store would file that as a good load.
        await sessionReady()
        if (gen !== generation) return
        let fetched = await options.fetchAll()
        if (gen !== generation) return

        // If an optimistic mutation started while fetchAll() was in flight,
        // applying `fetched` would clobber newer client writes. Wait for the
        // queued writes to settle and refetch once if nothing else queued.
        if (mutationSeq !== loadMutationSeq || pendingWrites > 0) {
          await writeQueue
          if (gen !== generation) return
          if (pendingWrites === 0) {
            const settledSeq = mutationSeq
            fetched = await options.fetchAll()
            if (gen !== generation) return
            if (mutationSeq === settledSeq && pendingWrites === 0) {
              items = fetched
            }
          }
        } else {
          items = fetched
        }
        status = "ready"
      } catch (cause) {
        if (gen !== generation) return
        error = cause instanceof Error ? cause.message : "Could not load."
        status = "error"
      } finally {
        if (gen === generation) {
          inFlight = null
          publish()
        }
      }
    })()

    return inFlight
  }

  async function ensureLoaded() {
    if (status === "ready") return
    await load()
  }

  function subscribe(onChange: () => void) {
    listeners.add(onChange)
    // First subscriber pulls the data down.
    if (status === "idle") void load()
    return () => listeners.delete(onChange)
  }

  async function mutate(updater: (prev: T[]) => T[]) {
    const gen = generation
    const previous = items
    const next = updater(previous)
    if (next === previous) return
    const seq = ++mutationSeq
    pendingWrites += 1
    items = next
    error = null
    publish()

    // Serialize writes per store so rapid back-to-back mutations (e.g. double
    // clicks or bulk actions) cannot overlap DB requests or collide on PKs.
    const runPersist = async () => {
      if (gen !== generation) return
      await options.persist(next, previous)
    }

    const task = writeQueue.then(runPersist, runPersist)
    writeQueue = task.then(
      () => {},
      () => {}
    )

    try {
      await task
    } catch (cause) {
      if (gen !== generation) throw cause
      error = cause instanceof Error ? cause.message : "Could not save."
      if (seq === mutationSeq) {
        items = previous
        publish()
      } else {
        // A newer mutation ran on top of this optimistic snapshot; rolling back
        // to `previous` would clobber it. Resync authoritative state once the
        // queued writes drain.
        needsResync = true
        publish()
      }
      throw cause
    } finally {
      if (gen === generation) {
        pendingWrites = Math.max(0, pendingWrites - 1)
        if (pendingWrites === 0 && needsResync) {
          needsResync = false
          void load()
        }
      }
    }
  }

  function patchLocal(updater: (prev: T[]) => T[]) {
    const next = updater(items)
    if (next === items) return
    items = next
    publish()
  }

  function reset() {
    generation += 1
    mutationSeq += 1
    pendingWrites = 0
    needsResync = false
    writeQueue = Promise.resolve()
    inFlight = null
    items = EMPTY
    status = "idle"
    error = null
    publish()
    if (listeners.size > 0 && hasSignedInUser()) {
      void load()
    }
  }

  function useItems() {
    return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  }

  return { useItems, mutate, patchLocal, ensureLoaded, reset, load }
}

/** Splits two versions of a collection into what has to be written. */
export function diffById<T extends { id: string }>(next: T[], prev: T[]) {
  const before = new Map(prev.map((item) => [item.id, item]))
  const after = new Map(next.map((item) => [item.id, item]))

  const inserted = next.filter((item) => !before.has(item.id))
  const updated = next.filter((item) => {
    const old = before.get(item.id)
    return old !== undefined && JSON.stringify(old) !== JSON.stringify(item)
  })
  const deletedIds = prev
    .filter((item) => !after.has(item.id))
    .map((item) => item.id)

  return { inserted, updated, deletedIds }
}
