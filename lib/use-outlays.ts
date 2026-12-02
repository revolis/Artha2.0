"use client"

import * as React from "react"

import { outlaysStore } from "@/lib/data/stores"
import { newId } from "@/lib/id"
import {
  addMonthsIso,
  addYearsIso,
  getOutlayMetrics,
  localIsoDay,
  OUTLAY_CATEGORIES,
  OUTLAY_UNIT_SUGGESTIONS,
} from "@/lib/outlays"
import type { Outlay, OutlayEvent, OutlayStatus } from "@/lib/types"

function uniqueSorted(values: (string | undefined)[], extras: string[] = []) {
  const map = new Map<string, string>()
  for (const raw of [...extras, ...values]) {
    const clean = raw?.trim()
    if (!clean) continue
    const key = clean.toLowerCase()
    if (!map.has(key)) map.set(key, clean)
  }
  return [...map.values()].sort((a, b) => a.localeCompare(b))
}

function localIsoDateTime(date = new Date()): string {
  const day = localIsoDay(date)
  const hh = String(date.getHours()).padStart(2, "0")
  const mm = String(date.getMinutes()).padStart(2, "0")
  return `${day}T${hh}:${mm}`
}

function sortEventsDesc(events: OutlayEvent[]): OutlayEvent[] {
  return events.slice().sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
}

export function useOutlays() {
  const { items: outlays, status, error } = outlaysStore.useItems()

  const saveOutlay = React.useCallback((outlay: Outlay) => {
    const normalized: Outlay = {
      ...outlay,
      events: sortEventsDesc(outlay.events),
    }
    void outlaysStore
      .mutate((prev) => {
        const exists = prev.some((item) => item.id === normalized.id)
        return exists
          ? prev.map((item) => (item.id === normalized.id ? normalized : item))
          : [normalized, ...prev]
      })
      .catch(() => {})
  }, [])

  const deleteOutlay = React.useCallback((outlayId: string) => {
    void outlaysStore
      .mutate((prev) => prev.filter((item) => item.id !== outlayId))
      .catch(() => {})
  }, [])

  const addEvent = React.useCallback((outlayId: string, event: OutlayEvent) => {
    void outlaysStore
      .mutate((prev) =>
        prev.map((outlay) => {
          if (outlay.id !== outlayId) return outlay
          const nextEvents = sortEventsDesc([event, ...outlay.events])
          const nextOutlay: Outlay = { ...outlay, events: nextEvents }
          const metrics = getOutlayMetrics(nextOutlay)

          let nextStatus: OutlayStatus = outlay.status
          if (
            event.kind === "return" &&
            outlay.status === "active" &&
            metrics.totalReturned >= metrics.totalInvested
          ) {
            nextStatus = "paid_off"
          } else if (
            event.kind === "cost" &&
            outlay.status === "paid_off" &&
            metrics.totalReturned < metrics.totalInvested
          ) {
            nextStatus = "active"
          }

          return {
            ...nextOutlay,
            status: nextStatus,
          }
        })
      )
      .catch(() => {})
  }, [])

  const deleteEvent = React.useCallback((outlayId: string, eventId: string) => {
    void outlaysStore
      .mutate((prev) =>
        prev.map((outlay) => {
          if (outlay.id !== outlayId) return outlay
          const nextEvents = outlay.events.filter((e) => e.id !== eventId)
          const nextOutlay: Outlay = { ...outlay, events: nextEvents }
          const metrics = getOutlayMetrics(nextOutlay)

          let nextStatus: OutlayStatus = outlay.status
          if (
            outlay.status === "paid_off" &&
            metrics.totalReturned < metrics.totalInvested
          ) {
            nextStatus = "active"
          }

          return {
            ...nextOutlay,
            status: nextStatus,
          }
        })
      )
      .catch(() => {})
  }, [])

  const logRenewal = React.useCallback(
    (outlayId: string, amount: number, label?: string) => {
      const occurredAt = localIsoDateTime()
      void outlaysStore
        .mutate((prev) =>
          prev.map((outlay) => {
            if (outlay.id !== outlayId) return outlay

            const event: OutlayEvent = {
              id: newId(),
              kind: "cost",
              occurredAt,
              amount,
              label:
                label?.trim() ||
                (outlay.billingCycle === "yearly"
                  ? "Annual renewal"
                  : outlay.billingCycle === "monthly"
                    ? "Monthly renewal"
                    : "Cycle renewal"),
            }

            const nextEvents = sortEventsDesc([event, ...outlay.events])
            let nextRenewalDate = outlay.nextRenewalDate
            if (nextRenewalDate) {
              if (outlay.billingCycle === "monthly") {
                nextRenewalDate = addMonthsIso(nextRenewalDate, 1)
              } else if (outlay.billingCycle === "yearly") {
                nextRenewalDate = addYearsIso(nextRenewalDate, 1)
              }
            }

            const nextOutlay: Outlay = {
              ...outlay,
              events: nextEvents,
              nextRenewalDate,
            }
            const metrics = getOutlayMetrics(nextOutlay)
            const nextStatus: OutlayStatus =
              outlay.status === "paid_off" &&
              metrics.totalReturned < metrics.totalInvested
                ? "active"
                : outlay.status

            return {
              ...nextOutlay,
              status: nextStatus,
            }
          })
        )
        .catch(() => {})
    },
    []
  )

  const updateStatus = React.useCallback(
    (outlayId: string, nextStatus: OutlayStatus) => {
      void outlaysStore
        .mutate((prev) =>
          prev.map((outlay) =>
            outlay.id === outlayId ? { ...outlay, status: nextStatus } : outlay
          )
        )
        .catch(() => {})
    },
    []
  )

  const reload = React.useCallback(() => {
    outlaysStore.reset()
    void outlaysStore.load()
  }, [])

  const categoryOptions = React.useMemo(
    () =>
      uniqueSorted(
        outlays.map((item) => item.category),
        OUTLAY_CATEGORIES
      ),
    [outlays]
  )

  const vendorOptions = React.useMemo(
    () => uniqueSorted(outlays.map((item) => item.vendor)),
    [outlays]
  )

  const tagOptions = React.useMemo(
    () => uniqueSorted(outlays.flatMap((item) => item.tags)),
    [outlays]
  )

  const unitOptions = React.useMemo(
    () =>
      uniqueSorted(
        outlays.map((item) => item.unitLabel),
        OUTLAY_UNIT_SUGGESTIONS
      ),
    [outlays]
  )

  return {
    outlays,
    status,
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
  }
}
