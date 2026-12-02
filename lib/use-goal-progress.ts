"use client"

// How far along a goal is, worked out from the ledger.
//
// Progress used to be a number typed in by hand, and the form only offered the
// field when editing — so a new goal was created at zero and stayed there
// until someone went back in and typed a figure. A year with sixty entries
// against it still read 0%, which is not a goal so much as a decoration.
//
// It is derived now: everything earned, less everything lost, spent on fees
// and paid in tax, between the goal's start and end dates. Nothing to keep in
// step by hand, and adding an entry moves every goal whose period covers it.

import * as React from "react"

import { useEntries } from "@/lib/local-store"
import { getNetAmount } from "@/lib/entry-math"
import type { Currency, Entry, Goal } from "@/lib/types"
import { useMoney } from "@/lib/use-money"

/**
 * What the goal has achieved inside its period, in USD.
 *
 * A goal with no category is about coming out ahead — savings, a portfolio
 * target — so it counts net result: earned less lost, spent and taxed.
 *
 * A goal naming a category asks a different question, and which question
 * depends on what that category is for. There are two kinds, and the category
 * itself says which:
 *
 * A P&L category (any category with profit or loss entries — Freelance,
 * Launchpad, Prediction Market) makes the goal a target for net income, so it
 * counts net: profits less any loss, fee or tax booked against the same
 * category, floored at zero. Counting raw amounts on a loss-only period would
 * have turned a $2,000 loss into $2,000 of positive progress.
 *
 * A pure non-P&L cost or activity category (only fee, tax or P2P entries —
 * Income Tax, Cash Out) makes the goal a target for how much of that thing
 * happened, so it counts the gross amounts themselves. Net is useless on
 * these: tax and fees only subtract, so "set aside the annual tax" ran
 * backwards the more tax you actually paid, and P2P nets to nothing by design,
 * so "cash out $10,000" could never move off zero however much you cashed out.
 *
 * Transfers count for nothing either way. Moving money between your own
 * places is not progress toward having more of it.
 *
 * Floored at zero — a losing period has made no progress toward a target
 * rather than negative progress, and a gauge running backwards says nothing
 * worth reading.
 */
export function goalAchievedUsd(goal: Goal, entries: Entry[]): number {
  const inPeriod = (entry: Entry) => {
    const day = entry.datetime.slice(0, 10)
    if (goal.startDate && day < goal.startDate) return false
    if (goal.endDate && day > goal.endDate) return false
    return true
  }

  if (!goal.trackCategory) {
    const total = entries
      .filter(inPeriod)
      .reduce((sum, entry) => sum + getNetAmount(entry), 0)
    return Math.max(0, total)
  }

  // A goal watching one category ignores everything else. Without this every
  // goal covering the same dates showed an identical figure.
  const tracked = entries.filter(
    (entry) => inPeriod(entry) && entry.category === goal.trackCategory
  )
  // Classify whether a category is P&L across the full ledger history so a
  // fee/tax booked before the first profit/loss in a new goal period is never
  // miscounted as positive gross progress.
  const isPLCategory = entries.some(
    (entry) =>
      entry.category === goal.trackCategory &&
      (entry.type === "profit" || entry.type === "loss")
  )

  const total = tracked.reduce((sum, entry) => {
    if (isPLCategory) return sum + getNetAmount(entry)
    return entry.type === "transfer" ? sum : sum + entry.amount
  }, 0)
  return Math.max(0, total)
}

/**
 * The same goals, with progress filled in from the entries.
 *
 * Returning whole Goal objects means every card, gauge and dashboard tile
 * carries on reading `currentAmount` exactly as before — the number is simply
 * true now.
 */
export function useGoalsWithProgress(goals: Goal[]): Goal[] {
  const { items: entries } = useEntries()
  const { convert } = useMoney()

  return React.useMemo(
    () =>
      goals.map((goal) => ({
        ...goal,
        // Marked complete by hand stays complete. That is a statement about
        // the goal, not about the arithmetic, and it should not be argued
        // with by a period that happens to total less.
        currentAmount: goal.completedAt
          ? goal.targetAmount
          : convert(
              goalAchievedUsd(goal, entries),
              "USD" as Currency,
              goal.currency
            ),
      })),
    [goals, entries, convert]
  )
}
