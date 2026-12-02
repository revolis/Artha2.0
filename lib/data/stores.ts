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
import { createClient } from "@/lib/supabase/client"
import type { Entry, Goal, Loan, Outlay, Source } from "@/lib/types"

function fail(context: string, error: { message: string } | null) {
  if (error) throw new Error(`${context}: ${error.message}`)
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
      .select("*, entry_attachments(name, storage_path)")
      .order("occurred_at", { ascending: false })
    fail("Could not load entries", error)
    return (data ?? []).map(entryFromRow)
  },

  async persist(next, prev) {
    const supabase = createClient()
    const { inserted, updated, deletedIds } = diffById(next, prev)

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

      // Attachments are a child table, and an entry's set of them is small, so
      // replacing them wholesale is simpler than diffing and just as cheap.
      for (const entry of written) {
        const { error: clearError } = await supabase
          .from("entry_attachments")
          .delete()
          .eq("entry_id", entry.id)
        fail("Could not update attachments", clearError)

        if (entry.attachments && entry.attachments.length > 0) {
          const { error: addError } = await supabase
            .from("entry_attachments")
            .insert(
              entry.attachments.map((item) => ({
                entry_id: entry.id,
                name: item.name,
                storage_path: item.path ?? null,
              }))
            )
          fail("Could not save attachments", addError)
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
        const { error: clearRepaymentsErr } = await supabase
          .from("loan_repayments")
          .delete()
          .eq("loan_id", loan.id)
        fail("Could not update repayments", clearRepaymentsErr)

        if (loan.repayments.length > 0) {
          const { error: insertRepaymentsErr } = await supabase
            .from("loan_repayments")
            .insert(
              loan.repayments.map((rep) => ({
                id: rep.id,
                loan_id: loan.id,
                occurred_at: rep.occurredAt,
                amount: rep.amount,
                principal_part: rep.principalPart,
                interest_part: rep.interestPart,
                payment_method: rep.paymentMethod ?? null,
                note: rep.note ?? null,
              }))
            )
          fail("Could not save repayments", insertRepaymentsErr)
        }

        const { error: clearAttachErr } = await supabase
          .from("loan_attachments")
          .delete()
          .eq("loan_id", loan.id)
        fail("Could not update loan attachments", clearAttachErr)

        if (loan.attachments.length > 0) {
          const { error: insertAttachErr } = await supabase
            .from("loan_attachments")
            .insert(
              loan.attachments.map((att) => ({
                id: att.id,
                loan_id: loan.id,
                name: att.name,
                storage_path: att.path ?? null,
                mime_type: att.mimeType ?? null,
                size_bytes: att.sizeBytes ?? null,
              }))
            )
          fail("Could not save loan attachments", insertAttachErr)
        }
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
        const { error: clearEventsErr } = await supabase
          .from("outlay_events")
          .delete()
          .eq("outlay_id", outlay.id)
        fail("Could not update outlay events", clearEventsErr)

        if (outlay.events.length > 0) {
          const { error: insertEventsErr } = await supabase
            .from("outlay_events")
            .insert(
              outlay.events.map((ev) => ({
                id: ev.id,
                outlay_id: outlay.id,
                kind: ev.kind,
                occurred_at: ev.occurredAt,
                amount: ev.amount,
                label: ev.label?.trim() || null,
                note: ev.note ?? null,
              }))
            )
          fail("Could not save outlay events", insertEventsErr)
        }

        const { error: clearAttachErr } = await supabase
          .from("outlay_attachments")
          .delete()
          .eq("outlay_id", outlay.id)
        fail("Could not update outlay attachments", clearAttachErr)

        if (outlay.attachments.length > 0) {
          const { error: insertAttachErr } = await supabase
            .from("outlay_attachments")
            .insert(
              outlay.attachments.map((att) => ({
                id: att.id,
                outlay_id: outlay.id,
                name: att.name,
                storage_path: att.path ?? null,
                mime_type: att.mimeType ?? null,
                size_bytes: att.sizeBytes ?? null,
              }))
            )
          fail("Could not save outlay attachments", insertAttachErr)
        }
      }
    }

    const stillUsed = new Set(outlayPathsOf(next))
    const orphaned = outlayPathsOf(prev).filter((path) => !stillUsed.has(path))
    await removeOutlayAttachmentObjects(orphaned)
  },
})
