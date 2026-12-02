"use client"

import * as React from "react"

import { loansStore } from "@/lib/data/stores"
import { getLoanMetrics, localIsoDay } from "@/lib/loans"
import type { Loan, LoanRepayment, LoanStatus } from "@/lib/types"

const DEFAULT_RELATIONS = [
  "Friend",
  "Family",
  "Relative",
  "Colleague",
  "Business",
  "Client",
]

const DEFAULT_METHODS = [
  "Bank Transfer",
  "Cash",
  "eSewa",
  "Khalti",
  "Fonepay",
  "USDT / Crypto",
  "Cheque",
  "Wire",
]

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

export function useLoans() {
  const { items: loans, status, error } = loansStore.useItems()

  const setLoans = React.useCallback((update: (prev: Loan[]) => Loan[]) => {
    void loansStore.mutate(update).catch(() => {})
  }, [])

  const saveLoan = React.useCallback((loan: Loan) => {
    void loansStore
      .mutate((prev) => {
        const exists = prev.some((item) => item.id === loan.id)
        return exists
          ? prev.map((item) => (item.id === loan.id ? loan : item))
          : [loan, ...prev]
      })
      .catch(() => {})
  }, [])

  const deleteLoan = React.useCallback((loanId: string) => {
    void loansStore
      .mutate((prev) => prev.filter((item) => item.id !== loanId))
      .catch(() => {})
  }, [])

  const addRepayment = React.useCallback(
    async (
      loanId: string,
      repayment: LoanRepayment,
      markSettledIfPaid = true
    ): Promise<void> => {
      const repaymentDay = repayment.occurredAt.slice(0, 10) || localIsoDay()
      await loansStore.mutate((prev) =>
        prev.map((loan) => {
          if (loan.id !== loanId) return loan
          const nextRepayments = [repayment, ...loan.repayments].sort((a, b) =>
            b.occurredAt.localeCompare(a.occurredAt)
          )
          const previewLoan: Loan = { ...loan, repayments: nextRepayments }
          // Evaluate payoff as of the repayment date so backdated full payoffs
          // settle accurately instead of adding post-payoff interest.
          const metrics = getLoanMetrics(previewLoan, repaymentDay)
          let nextStatus: LoanStatus = loan.status
          let settledAt = loan.settledAt

          if (markSettledIfPaid && metrics.remainingBalance <= 0.01) {
            nextStatus = "settled"
            settledAt = repaymentDay
          } else if (nextRepayments.length > 0 && loan.status === "active") {
            nextStatus = "partially_paid"
          }

          return {
            ...previewLoan,
            status: nextStatus,
            settledAt,
          }
        })
      )
    },
    []
  )

  const deleteRepayment = React.useCallback(
    (loanId: string, repaymentId: string) => {
      const today = localIsoDay()
      void loansStore
        .mutate((prev) =>
          prev.map((loan) => {
            if (loan.id !== loanId) return loan
            const nextRepayments = loan.repayments.filter(
              (r) => r.id !== repaymentId
            )
            let nextStatus: LoanStatus = loan.status
            let settledAt = loan.settledAt
            if (loan.status === "settled" || loan.status === "partially_paid") {
              const candidateStatus: LoanStatus =
                nextRepayments.length > 0 ? "partially_paid" : "active"
              const recomputed = getLoanMetrics(
                {
                  ...loan,
                  repayments: nextRepayments,
                  status: candidateStatus,
                  settledAt: undefined,
                },
                today
              )
              if (
                loan.status === "settled" &&
                recomputed.remainingBalance <= 0.01
              ) {
                nextStatus = "settled"
                settledAt = loan.settledAt
              } else {
                nextStatus = candidateStatus
                settledAt = undefined
              }
            }
            return {
              ...loan,
              repayments: nextRepayments,
              status: nextStatus,
              settledAt,
            }
          })
        )
        .catch(() => {})
    },
    []
  )

  const updateLoanStatus = React.useCallback(
    (loanId: string, status: LoanStatus) => {
      const today = localIsoDay()
      void loansStore
        .mutate((prev) =>
          prev.map((loan) => {
            if (loan.id !== loanId) return loan
            return {
              ...loan,
              status,
              settledAt:
                status === "settled" ||
                status === "forgiven" ||
                status === "defaulted"
                  ? (loan.settledAt ?? today)
                  : undefined,
            }
          })
        )
        .catch(() => {})
    },
    []
  )

  const counterpartyOptions = React.useMemo(
    () => uniqueSorted(loans.map((l) => l.counterpartyName)),
    [loans]
  )

  const purposeOptions = React.useMemo(
    () => uniqueSorted(loans.map((l) => l.purpose)),
    [loans]
  )

  const relationOptions = React.useMemo(
    () =>
      uniqueSorted(
        loans.map((l) => l.counterpartyRelation),
        DEFAULT_RELATIONS
      ),
    [loans]
  )

  const paymentMethodOptions = React.useMemo(
    () =>
      uniqueSorted(
        [
          ...loans.map((l) => l.paymentMethod),
          ...loans.flatMap((l) => l.repayments.map((r) => r.paymentMethod)),
        ],
        DEFAULT_METHODS
      ),
    [loans]
  )

  const reload = React.useCallback(() => {
    loansStore.reset()
    void loansStore.load()
  }, [])

  return {
    loans,
    status,
    error,
    setLoans,
    saveLoan,
    deleteLoan,
    addRepayment,
    deleteRepayment,
    updateLoanStatus,
    reload,
    counterpartyOptions,
    purposeOptions,
    relationOptions,
    paymentMethodOptions,
  }
}
