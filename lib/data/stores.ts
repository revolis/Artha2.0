"use client"

// The collections, backed by Supabase.
//
// Each store keeps the hook shape the localStorage version had, so the pages
// reading them did not change. Writes go through diffById: the callers all
// hand back a whole new array (`prev => [...]`), and turning that into the
// inserts, updates and deletes it implies keeps every one of those call sites
// working untouched.

import {
  createRemoteStore,
  diffById,
  type RemoteStore,
} from "@/lib/data/remote-store"
import {
  entryFromRow,
  entryToRow,
  goalFromRow,
  goalToRow,
  loanFromRow,
  loanToRow,
  outlayFromRow,
  outlayToRow,
  sourceFromRow,
  sourceToRow,
} from "@/lib/data/mappers"
import {
  removeAttachmentObjects,
  removeLoanAttachmentObjects,
  removeOutlayAttachmentObjects,
} from "@/lib/attachments"
import { newId } from "@/lib/id"
import { createClient } from "@/lib/supabase/client"
import type { Entry, Goal, Loan, Outlay, Source } from "@/lib/types"

function fail(context: string, error: { message: string } | null) {
  if (error) throw new Error(`${context}: ${error.message}`)
}

/**
 * Safely reconciles an ID-keyed child collection without ever running a
 * destructive `DELETE ALL + INSERT ALL`:
 * 1. Returns immediately when the child list did not change.
 * 2. Upserts added/changed rows first (if this fails, existing DB rows remain
 *    100% intact).
 * 3. Deletes only explicitly removed IDs after the upsert succeeds.
 */
async function syncChildRows<TChild extends { id: string }>(options: {
  prev: TChild[]
  next: TChild[]
  upsert: (rows: TChild[]) => Promise<void>
  remove: (ids: string[]) => Promise<void>
}) {
  if (JSON.stringify(options.prev) === JSON.stringify(options.next)) return

  const prevById = new Map(options.prev.map((item) => [item.id, item]))
  const nextIds = new Set(options.next.map((item) => item.id))

  const toUpsert = options.next.filter((item) => {
    const existing = prevById.get(item.id)
    return !existing || JSON.stringify(existing) !== JSON.stringify(item)
  })
  const removedIds = options.prev
    .filter((item) => !nextIds.has(item.id))
    .map((item) => item.id)

  if (toUpsert.length > 0) {
    await options.upsert(toUpsert)
  }
  if (removedIds.length > 0) {
    await options.remove(removedIds)
  }
}

/** Every stored image an entry points at. */
function pathsOf(entries: Entry[]): string[] {
  return entries.flatMap((entry) =>
    (entry.attachments ?? [])
      .map((item) => item.path)
      .filter((path): path is string => Boolean(path))
  )
}

// ------------------------------------------------------------------ entries --

export const entriesStore: RemoteStore<Entry> = createRemoteStore<Entry>({
  async fetchAll() {
    const supabase = createClient()
    const { data, error } = await supabase
      .from("entries")
      .select("*, entry_attachments(id, name, storage_path)")
      .order("occurred_at", { ascending: false })
    fail("Could not load entries", error)
    return (data ?? []).map(entryFromRow)
  },

  async persist(next, prev) {
    const supabase = createClient()
    const { inserted, updated, deletedIds } = diffById(next, prev)
    const prevById = new Map(prev.map((item) => [item.id, item]))

    if (deletedIds.length > 0) {
      const { error } = await supabase
        .from("entries")
        .delete()
        .in("id", deletedIds)
      fail("Could not delete", error)
    }

    const written = [...inserted, ...updated]
    if (written.length > 0) {
      const { error } = await supabase
        .from("entries")
        .upsert(written.map(entryToRow))
      fail("Could not save entry", error)

      for (const entry of written) {
        const prevAttachments = prevById.get(entry.id)?.attachments ?? []
        const nextAttachments = entry.attachments ?? []
        if (
          JSON.stringify(prevAttachments) === JSON.stringify(nextAttachments)
        ) {
          continue
        }

        const keyOf = (item: { id?: string; path?: string; name: string }) =>
          item.id ?? item.path ?? item.name

        const prevMap = new Map(
          prevAttachments.map((item) => [keyOf(item), item])
        )
        const nextKeys = new Set(nextAttachments.map((item) => keyOf(item)))

        const toUpsert = nextAttachments.filter((item) => {
          const existing = prevMap.get(keyOf(item))
          return !existing || JSON.stringify(existing) !== JSON.stringify(item)
        })
        const removedIds = prevAttachments
          .filter((item) => !nextKeys.has(keyOf(item)) && Boolean(item.id))
          .map((item) => item.id!)

        if (toUpsert.length > 0) {
          const { error: addError } = await supabase
            .from("entry_attachments")
            .upsert(
              toUpsert.map((item) => ({
                id: item.id ?? newId(),
                entry_id: entry.id,
                name: item.name,
                storage_path: item.path ?? null,
              })),
              { onConflict: "id" }
            )
          fail("Could not save attachments", addError)
        }

        if (removedIds.length > 0) {
          const { error: clearError } = await supabase
            .from("entry_attachments")
            .delete()
            .eq("entry_id", entry.id)
            .in("id", removedIds)
          fail("Could not remove attachments", clearError)
        }
      }
    }

    // Rows in the child table went with the entry, but the images themselves
    // are in Storage and nothing cascades to them. Anything the new version of
    // the collection no longer mentions is deleted here — covering both an
    // image removed from an entry and an entry deleted outright.
    const stillUsed = new Set(pathsOf(next))
    const orphaned = pathsOf(prev).filter((path) => !stillUsed.has(path))
    await removeAttachmentObjects(orphaned)
  },
})

// ------------------------------------------------------------------ sources --

export const sourcesStore: RemoteStore<Source> = createRemoteStore<Source>({
  async fetchAll() {
    const supabase = createClient()
    const { data, error } = await supabase
      .from("sources")
      .select("*")
      .order("created_at", { ascending: true })
    fail("Could not load sources", error)
    return (data ?? []).map(sourceFromRow)
  },

  async persist(next, prev) {
    const supabase = createClient()
    const { inserted, updated, deletedIds } = diffById(next, prev)

    if (deletedIds.length > 0) {
      const { error } = await supabase
        .from("sources")
        .delete()
        .in("id", deletedIds)
      fail("Could not delete source", error)
    }

    const written = [...inserted, ...updated]
    if (written.length > 0) {
      const { error } = await supabase
        .from("sources")
        .upsert(written.map(sourceToRow))
      fail("Could not save source", error)
    }
  },
})

// -------------------------------------------------------------------- goals --

export const goalsStore: RemoteStore<Goal> = createRemoteStore<Goal>({
  async fetchAll() {
    const supabase = createClient()
    const { data, error } = await supabase
      .from("goals")
      .select("*")
      .order("created_at", { ascending: true })
    fail("Could not load goals", error)
    return (data ?? []).map(goalFromRow)
  },

  async persist(next, prev) {
    const supabase = createClient()
    const { inserted, updated, deletedIds } = diffById(next, prev)

    if (deletedIds.length > 0) {
      const { error } = await supabase
        .from("goals")
        .delete()
        .in("id", deletedIds)
      fail("Could not delete goal", error)
    }

    const written = [...inserted, ...updated]
    if (written.length > 0) {
      const { error } = await supabase
        .from("goals")
        .upsert(written.map(goalToRow))
      fail("Could not save goal", error)
    }
  },
})

/** Clears every collection — on sign-out, so the next account starts clean. */
export function resetAllStores() {
  entriesStore.reset()
  sourcesStore.reset()
  goalsStore.reset()
  loansStore.reset()
  outlaysStore.reset()
}

// -------------------------------------------------------------------- loans --

function loanPathsOf(loans: Loan[]): string[] {
  return loans.flatMap((loan) =>
    loan.attachments
      .map((item) => item.path)
      .filter((path): path is string => Boolean(path))
  )
}

export const loansStore: RemoteStore<Loan> = createRemoteStore<Loan>({
  async fetchAll() {
    const supabase = createClient()
    const { data, error } = await supabase
      .from("loans")
      .select("*, loan_repayments(*), loan_attachments(*)")
      .order("start_date", { ascending: false })
    fail("Could not load Borrow & Lend records", error)
    return (data ?? []).map(loanFromRow)
  },

  async persist(next, prev) {
    const supabase = createClient()
    const { inserted, updated, deletedIds } = diffById(next, prev)
    const prevById = new Map(prev.map((item) => [item.id, item]))

    if (deletedIds.length > 0) {
      const { error } = await supabase
        .from("loans")
        .delete()
        .in("id", deletedIds)
      fail("Could not delete agreement", error)
    }

    const written = [...inserted, ...updated]
    if (written.length > 0) {
      const { error } = await supabase
        .from("loans")
        .upsert(written.map(loanToRow))
      fail("Could not save agreement", error)

      for (const loan of written) {
        const prevLoan = prevById.get(loan.id)

        await syncChildRows({
          prev: prevLoan?.repayments ?? [],
          next: loan.repayments,
          async upsert(rows) {
            const { error: upsertErr } = await supabase
              .from("loan_repayments")
              .upsert(
                rows.map((rep) => ({
                  id: rep.id,
                  loan_id: loan.id,
                  occurred_at: rep.occurredAt,
                  amount: rep.amount,
                  principal_part: rep.principalPart,
                  interest_part: rep.interestPart,
                  payment_method: rep.paymentMethod ?? null,
                  note: rep.note ?? null,
                })),
                { onConflict: "id" }
              )
            fail("Could not save repayments", upsertErr)
          },
          async remove(ids) {
            const { error: removeErr } = await supabase
              .from("loan_repayments")
              .delete()
              .eq("loan_id", loan.id)
              .in("id", ids)
            fail("Could not remove repayments", removeErr)
          },
        })

        await syncChildRows({
          prev: prevLoan?.attachments ?? [],
          next: loan.attachments,
          async upsert(rows) {
            const { error: upsertErr } = await supabase
              .from("loan_attachments")
              .upsert(
                rows.map((att) => ({
                  id: att.id,
                  loan_id: loan.id,
                  name: att.name,
                  storage_path: att.path ?? null,
                  mime_type: att.mimeType ?? null,
                  size_bytes: att.sizeBytes ?? null,
                })),
                { onConflict: "id" }
              )
            fail("Could not save loan attachments", upsertErr)
          },
          async remove(ids) {
            const { error: removeErr } = await supabase
              .from("loan_attachments")
              .delete()
              .eq("loan_id", loan.id)
              .in("id", ids)
            fail("Could not remove loan attachments", removeErr)
          },
        })
      }
    }

    const stillUsed = new Set(loanPathsOf(next))
    const orphaned = loanPathsOf(prev).filter((path) => !stillUsed.has(path))
    await removeLoanAttachmentObjects(orphaned)
  },
})

// ------------------------------------------------------------------ outlays --

function outlayPathsOf(outlays: Outlay[]): string[] {
  return outlays.flatMap((outlay) =>
    outlay.attachments
      .map((item) => item.path)
      .filter((path): path is string => Boolean(path))
  )
}

export const outlaysStore: RemoteStore<Outlay> = createRemoteStore<Outlay>({
  async fetchAll() {
    const supabase = createClient()
    const { data, error } = await supabase
      .from("outlays")
      .select("*, outlay_events(*), outlay_attachments(*)")
      .order("purchased_at", { ascending: false })
      .order("created_at", { ascending: false })
    fail("Could not load Outlays & ROI records", error)
    return (data ?? []).map(outlayFromRow)
  },

  async persist(next, prev) {
    const supabase = createClient()
    const { inserted, updated, deletedIds } = diffById(next, prev)
    const prevById = new Map(prev.map((item) => [item.id, item]))

    if (deletedIds.length > 0) {
      const { error } = await supabase
        .from("outlays")
        .delete()
        .in("id", deletedIds)
      fail("Could not delete outlay", error)
    }

    const written = [...inserted, ...updated]
    if (written.length > 0) {
      const { error } = await supabase
        .from("outlays")
        .upsert(written.map(outlayToRow))
      fail("Could not save outlay", error)

      for (const outlay of written) {
        const prevOutlay = prevById.get(outlay.id)

        await syncChildRows({
          prev: prevOutlay?.events ?? [],
          next: outlay.events,
          async upsert(rows) {
            const { error: upsertErr } = await supabase
              .from("outlay_events")
              .upsert(
                rows.map((ev) => ({
                  id: ev.id,
                  outlay_id: outlay.id,
                  kind: ev.kind,
                  occurred_at: ev.occurredAt,
                  amount: ev.amount,
                  label: ev.label?.trim() || null,
                  note: ev.note ?? null,
                })),
                { onConflict: "id" }
              )
            fail("Could not save outlay events", upsertErr)
          },
          async remove(ids) {
            const { error: removeErr } = await supabase
              .from("outlay_events")
              .delete()
              .eq("outlay_id", outlay.id)
              .in("id", ids)
            fail("Could not remove outlay events", removeErr)
          },
        })

        await syncChildRows({
          prev: prevOutlay?.attachments ?? [],
          next: outlay.attachments,
          async upsert(rows) {
            const { error: upsertErr } = await supabase
              .from("outlay_attachments")
              .upsert(
                rows.map((att) => ({
                  id: att.id,
                  outlay_id: outlay.id,
                  name: att.name,
                  storage_path: att.path ?? null,
                  mime_type: att.mimeType ?? null,
                  size_bytes: att.sizeBytes ?? null,
                })),
                { onConflict: "id" }
              )
            fail("Could not save outlay attachments", upsertErr)
          },
          async remove(ids) {
            const { error: removeErr } = await supabase
              .from("outlay_attachments")
              .delete()
              .eq("outlay_id", outlay.id)
              .in("id", ids)
            fail("Could not remove outlay attachments", removeErr)
          },
        })
      }
    }

    const stillUsed = new Set(outlayPathsOf(next))
    const orphaned = outlayPathsOf(prev).filter((path) => !stillUsed.has(path))
    await removeOutlayAttachmentObjects(orphaned)
  },
})
