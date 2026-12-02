// Borrow & Lend calculation engine, counterparty netting, agreement drafting,
// formal printable IOU/statement HTML, and safe CSV export.

import { PRIVACY_MASK } from "@/lib/money"
import type {
  Currency,
  Loan,
  LoanDirection,
  LoanInterestPeriod,
  LoanInterestType,
  LoanStatus,
} from "@/lib/types"

const CURRENCY_LOCALES: Record<Currency, string> = {
  USD: "en-US",
  NPR: "en-IN",
  INR: "en-IN",
  EUR: "de-DE",
  GBP: "en-GB",
  AED: "en-AE",
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

/** Local calendar day ("YYYY-MM-DD"), immune to UTC+5:45 day-boundary shifts. */
export function localIsoDay(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

/** Integer calendar day difference (end - start). */
export function daysBetween(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.slice(0, 10).split("-").map(Number)
  const [ey, em, ed] = endIso.slice(0, 10).split("-").map(Number)
  if (!sy || !sm || !sd || !ey || !em || !ed) return 0
  const startUtc = Date.UTC(sy, sm - 1, sd)
  const endUtc = Date.UTC(ey, em - 1, ed)
  return Math.round((endUtc - startUtc) / 86_400_000)
}

export function addDaysIso(iso: string, delta: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + delta))
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`
}

/** Formats an amount in its original agreed currency without FX conversion. */
export function formatNativeMoney(
  amount: number,
  currency: Currency,
  privacy = false
): string {
  if (privacy) return PRIVACY_MASK
  const zeroDec = currency === "NPR" || currency === "INR"
  return new Intl.NumberFormat(CURRENCY_LOCALES[currency], {
    style: "currency",
    currency,
    maximumFractionDigits: zeroDec ? 0 : 2,
  }).format(amount)
}

export function formatShortDate(iso?: string): string {
  if (!iso) return "Open-ended"
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number)
  if (!y || !m || !d) return iso
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(y, m - 1, d))
}

export function isLoanOpen(status: LoanStatus): boolean {
  return status === "active" || status === "partially_paid"
}

/**
 * Computes interest accrued between startDate and asOfIso.
 * Uses 30-day months for monthly rates and 365-day years for annual rates,
 * matching everyday personal & Nepali monthly-rate ("sayakada") conventions.
 */
export function computeInterestForSpan(
  principal: number,
  interestType: LoanInterestType,
  interestRate: number,
  interestPeriod: LoanInterestPeriod,
  flatInterestAmount: number,
  elapsedDays: number
): number {
  if (principal <= 0 || interestType === "none") return 0
  if (interestType === "flat") return round2(Math.max(0, flatInterestAmount))
  if (interestRate <= 0 || elapsedDays <= 0) return 0

  const periodDays = interestPeriod === "monthly" ? 30 : 365
  const periods = Math.min(elapsedDays / periodDays, 1200)
  const rate = Math.min(interestRate, 1000) / 100

  if (interestType === "simple") {
    return round2(principal * rate * periods)
  }
  return round2(
    principal * (Math.exp(Math.min(periods * Math.log(1 + rate), 20)) - 1)
  )
}

/**
 * Piecewise interest accrual across chronological repayment intervals up to
 * `asOfIso`. Each repayment's `principalPart` reduces the interest-bearing
 * principal from its calendar date onward (and for compound loans,
 * `interestPart` reduces unpaid accrued interest before further compounding).
 */
export function computeAccruedInterest(
  loan: Loan,
  asOfIso = localIsoDay()
): number {
  if (loan.principal <= 0 || loan.interestType === "none") return 0
  if (loan.interestType === "flat") {
    return round2(Math.max(0, loan.flatInterestAmount))
  }
  if (loan.interestRate <= 0 || daysBetween(loan.startDate, asOfIso) <= 0) {
    return 0
  }

  const periodDays = loan.interestPeriod === "monthly" ? 30 : 365
  const rate = Math.min(Math.max(loan.interestRate, 0), 1000) / 100

  const sortedRepayments = loan.repayments
    .filter((r) => r.occurredAt.slice(0, 10) <= asOfIso)
    .slice()
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))

  let runningPrincipal = loan.principal
  let unpaidInterest = 0
  let totalAccrued = 0
  let cursorDate = loan.startDate

  const accrueSegment = (days: number) => {
    if (days <= 0) return
    const periods = Math.min(days / periodDays, 1200)
    if (loan.interestType === "simple") {
      if (runningPrincipal <= 0) return
      const seg = runningPrincipal * rate * periods
      totalAccrued += seg
      unpaidInterest += seg
    } else {
      const base = Math.max(0, runningPrincipal + unpaidInterest)
      if (base <= 0) return
      const seg =
        base * (Math.exp(Math.min(periods * Math.log(1 + rate), 20)) - 1)
      totalAccrued += seg
      unpaidInterest += seg
    }
  }

  for (const rep of sortedRepayments) {
    const repDay = rep.occurredAt.slice(0, 10)
    const eventDay = repDay < loan.startDate ? loan.startDate : repDay
    const segDays = Math.max(0, daysBetween(cursorDate, eventDay))
    accrueSegment(segDays)
    cursorDate = eventDay

    unpaidInterest = Math.max(0, unpaidInterest - Math.max(0, rep.interestPart))
    runningPrincipal = Math.max(
      0,
      runningPrincipal - Math.max(0, rep.principalPart)
    )
  }

  const tailDays = Math.max(0, daysBetween(cursorDate, asOfIso))
  accrueSegment(tailDays)

  return round2(totalAccrued)
}

export interface NextReminderInfo {
  date: string
  reason:
    "overdue" | "due_today" | "scheduled_date" | "monthly_day" | "due_soon"
  label: string
}

export function computeNextReminder(
  loan: Loan,
  todayIso = localIsoDay()
): NextReminderInfo | null {
  if (!isLoanOpen(loan.status) || !loan.reminderEnabled) return null

  const candidates: NextReminderInfo[] = []

  if (loan.dueDate) {
    if (loan.dueDate < todayIso) {
      return {
        date: todayIso,
        reason: "overdue",
        label: `Overdue since ${formatShortDate(loan.dueDate)}`,
      }
    }
    if (loan.dueDate === todayIso) {
      return {
        date: todayIso,
        reason: "due_today",
        label: "Due today",
      }
    }
    if (loan.reminderDaysBefore > 0) {
      const countdownDate = addDaysIso(loan.dueDate, -loan.reminderDaysBefore)
      if (countdownDate >= todayIso) {
        candidates.push({
          date: countdownDate,
          reason: "due_soon",
          label: `${loan.reminderDaysBefore}d before due`,
        })
      }
    }
    candidates.push({
      date: loan.dueDate,
      reason: "due_today",
      label: "On due date",
    })
  }

  if (loan.reminderDate && loan.reminderDate >= todayIso) {
    candidates.push({
      date: loan.reminderDate,
      reason: "scheduled_date",
      label: "Specific reminder date",
    })
  }

  if (loan.monthlyReminderDay && loan.monthlyReminderDay >= 1) {
    const [y, m, d] = todayIso.split("-").map(Number)
    const day = Math.min(28, loan.monthlyReminderDay)
    const nextMonth = d <= day ? m : m + 1
    const targetYear = nextMonth > 12 ? y + 1 : y
    const targetMonth = nextMonth > 12 ? 1 : nextMonth
    const monthlyDate = `${targetYear}-${String(targetMonth).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    candidates.push({
      date: monthlyDate,
      reason: "monthly_day",
      label: `Monthly check-in (day ${day})`,
    })
  }

  if (candidates.length === 0) return null
  candidates.sort((a, b) => a.date.localeCompare(b.date))
  return candidates[0]
}

export interface LoanMetrics {
  paidTotal: number
  paidPrincipal: number
  paidInterest: number
  accruedInterest: number
  projectedInterest: number
  totalDueNow: number
  totalAtDueDate: number
  remainingBalance: number
  remainingPrincipal: number
  remainingInterest: number
  progressPct: number
  daysElapsed: number
  daysUntilDue: number | null
  isOpen: boolean
  isOverdue: boolean
  isDueToday: boolean
  isDueSoon: boolean
  nextReminder: NextReminderInfo | null
}

export function getLoanMetrics(
  loan: Loan,
  todayIso = localIsoDay()
): LoanMetrics {
  const open = isLoanOpen(loan.status)
  const accrualEnd = !open && loan.settledAt ? loan.settledAt : todayIso
  const daysElapsed = Math.max(0, daysBetween(loan.startDate, accrualEnd))

  const accruedInterest = computeAccruedInterest(loan, accrualEnd)

  const projectedEnd =
    loan.dueDate && loan.dueDate > accrualEnd
      ? loan.dueDate
      : addDaysIso(
          loan.startDate,
          Math.max(daysElapsed, loan.interestPeriod === "monthly" ? 30 : 365)
        )

  const projectedInterest = computeAccruedInterest(loan, projectedEnd)

  const paidTotal = round2(
    loan.repayments.reduce((sum, r) => sum + r.amount, 0)
  )
  const paidPrincipal = round2(
    loan.repayments.reduce((sum, r) => sum + r.principalPart, 0)
  )
  const paidInterest = round2(
    loan.repayments.reduce((sum, r) => sum + r.interestPart, 0)
  )

  const totalDueNow = round2(loan.principal + accruedInterest)
  const totalAtDueDate = round2(loan.principal + projectedInterest)

  const rawRemaining = round2(Math.max(0, totalDueNow - paidTotal))
  const remainingBalance = open ? rawRemaining : 0
  const remainingInterest = open
    ? round2(Math.max(0, accruedInterest - paidInterest))
    : 0
  const remainingPrincipal = open
    ? round2(Math.max(0, remainingBalance - remainingInterest))
    : 0

  const progressPct =
    loan.status === "settled"
      ? 100
      : totalDueNow > 0
        ? Math.min(100, Math.round((paidTotal / totalDueNow) * 100))
        : 0

  const daysUntilDue = loan.dueDate ? daysBetween(todayIso, loan.dueDate) : null
  const isOverdue = open && daysUntilDue !== null && daysUntilDue < 0
  const isDueToday = open && daysUntilDue === 0
  const isDueSoon =
    open &&
    daysUntilDue !== null &&
    daysUntilDue > 0 &&
    daysUntilDue <= Math.max(loan.reminderDaysBefore || 7, 7)

  return {
    paidTotal,
    paidPrincipal,
    paidInterest,
    accruedInterest,
    projectedInterest,
    totalDueNow,
    totalAtDueDate,
    remainingBalance,
    remainingPrincipal,
    remainingInterest,
    progressPct,
    daysElapsed,
    daysUntilDue,
    isOpen: open,
    isOverdue,
    isDueToday,
    isDueSoon,
    nextReminder: computeNextReminder(loan, todayIso),
  }
}

export function describeInterest(loan: Loan, privacy = false): string {
  if (loan.interestType === "none") return "0% · Interest-free"
  if (loan.interestType === "flat") {
    return `Fixed +${formatNativeMoney(loan.flatInterestAmount, loan.currency, privacy)}`
  }
  const periodLabel = loan.interestPeriod === "monthly" ? "/mo" : "/yr"
  const kindLabel = loan.interestType === "compound" ? "compound" : "simple"
  return `${loan.interestRate}%${periodLabel} (${kindLabel})`
}

export function describeReminderSchedule(loan: Loan): string {
  const parts: string[] = []
  if (loan.includeInMonthlyDigest) parts.push("Monthly statement")
  if (loan.reminderEnabled) {
    if (loan.reminderDate)
      parts.push(`On ${formatShortDate(loan.reminderDate)}`)
    if (loan.monthlyReminderDay) {
      parts.push(`Every month day ${loan.monthlyReminderDay}`)
    }
    if (loan.dueDate && loan.reminderDaysBefore > 0) {
      parts.push(`${loan.reminderDaysBefore}d before due`)
    } else if (loan.dueDate) {
      parts.push("On due date")
    }
  }
  return parts.length > 0 ? parts.join(" · ") : "Alerts off"
}

export interface CounterpartySummary {
  key: string
  name: string
  contact?: string
  relation?: string
  lentOutstandingUsd: number
  borrowedOutstandingUsd: number
  /** Positive = they owe you net; Negative = you owe them net. */
  netUsd: number
  activeCount: number
  settledCount: number
  overdueCount: number
  totalCount: number
  currencies: Currency[]
  loans: Loan[]
}

export function groupByCounterparty(
  loans: Loan[],
  toUsd: (amount: number, currency: Currency) => number,
  todayIso = localIsoDay()
): CounterpartySummary[] {
  const map = new Map<string, CounterpartySummary>()

  for (const loan of loans) {
    const key = loan.counterpartyName.trim().toLowerCase()
    const metrics = getLoanMetrics(loan, todayIso)
    const remainingUsd = toUsd(metrics.remainingBalance, loan.currency)

    let entry = map.get(key)
    if (!entry) {
      entry = {
        key,
        name: loan.counterpartyName.trim(),
        contact: loan.counterpartyContact,
        relation: loan.counterpartyRelation,
        lentOutstandingUsd: 0,
        borrowedOutstandingUsd: 0,
        netUsd: 0,
        activeCount: 0,
        settledCount: 0,
        overdueCount: 0,
        totalCount: 0,
        currencies: [],
        loans: [],
      }
      map.set(key, entry)
    }

    if (!entry.contact && loan.counterpartyContact) {
      entry.contact = loan.counterpartyContact
    }
    if (!entry.relation && loan.counterpartyRelation) {
      entry.relation = loan.counterpartyRelation
    }
    if (!entry.currencies.includes(loan.currency)) {
      entry.currencies.push(loan.currency)
    }

    entry.totalCount += 1
    entry.loans.push(loan)
    if (metrics.isOpen) entry.activeCount += 1
    if (loan.status === "settled") entry.settledCount += 1
    if (metrics.isOverdue) entry.overdueCount += 1

    if (loan.direction === "lent") {
      entry.lentOutstandingUsd = round2(entry.lentOutstandingUsd + remainingUsd)
    } else {
      entry.borrowedOutstandingUsd = round2(
        entry.borrowedOutstandingUsd + remainingUsd
      )
    }
    entry.netUsd = round2(
      entry.lentOutstandingUsd - entry.borrowedOutstandingUsd
    )
  }

  return [...map.values()].sort(
    (a, b) =>
      b.overdueCount - a.overdueCount ||
      Math.abs(b.netUsd) - Math.abs(a.netUsd) ||
      a.name.localeCompare(b.name)
  )
}

/** Generates a crisp verbatim agreement paragraph from structured form fields. */
export function draftFormalAgreement(input: {
  direction: LoanDirection
  counterpartyName: string
  currency: Currency
  principal: number
  interestType: LoanInterestType
  interestRate: number
  interestPeriod: LoanInterestPeriod
  flatInterestAmount: number
  term: "short-term" | "long-term"
  purpose?: string
  paymentMethod?: string
  startDate: string
  dueDate?: string
  witnessName?: string
  collateralNote?: string
}): string {
  const person = input.counterpartyName.trim() || "[Counterparty Name]"
  const amountText =
    input.principal > 0
      ? formatNativeMoney(input.principal, input.currency, false)
      : `${input.currency} [Amount]`
  const dateText = formatShortDate(input.startDate)
  const methodText = input.paymentMethod?.trim()
    ? ` via ${input.paymentMethod.trim()}`
    : ""
  const purposeText = input.purpose?.trim()
    ? ` for the purpose of ${input.purpose.trim()}`
    : ""

  const intro =
    input.direction === "lent"
      ? `On ${dateText}, I lent ${amountText} (${input.term}) to ${person}${methodText}${purposeText}.`
      : `On ${dateText}, I borrowed ${amountText} (${input.term}) from ${person}${methodText}${purposeText}.`

  let interestClause =
    "This arrangement is strictly interest-free (0% interest); only the exact principal amount is to be repaid."
  if (input.interestType === "simple" && input.interestRate > 0) {
    interestClause = `Simple interest applies at ${input.interestRate}% per ${input.interestPeriod === "monthly" ? "month" : "year"} from ${dateText} until full settlement.`
  } else if (input.interestType === "compound" && input.interestRate > 0) {
    interestClause = `Compound interest applies at ${input.interestRate}% compounded ${input.interestPeriod === "monthly" ? "monthly" : "annually"} from ${dateText} until full settlement.`
  } else if (input.interestType === "flat" && input.flatInterestAmount > 0) {
    const flatText = formatNativeMoney(
      input.flatInterestAmount,
      input.currency,
      false
    )
    const totalText = formatNativeMoney(
      input.principal + input.flatInterestAmount,
      input.currency,
      false
    )
    interestClause = `A fixed agreed interest/return of ${flatText} applies, making the total agreed repayment ${totalText}.`
  }

  const repaymentClause = input.dueDate
    ? `${input.direction === "lent" ? person : "I"} agreed to repay the full balance in ${input.currency} on or before ${formatShortDate(input.dueDate)}.`
    : `No fixed maturity date was set; repayment will be made in ${input.currency} upon mutual agreement or prior notice.`

  const extras: string[] = []
  if (input.collateralNote?.trim()) {
    extras.push(`Security / collateral noted: ${input.collateralNote.trim()}.`)
  }
  if (input.witnessName?.trim()) {
    extras.push(`Witnessed / confirmed by: ${input.witnessName.trim()}.`)
  }

  return [intro, interestClause, repaymentClause, ...extras].join(" ")
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/**
 * Generates a print-ready A4 formal Loan Agreement & Repayment Statement.
 * Always shows exact agreed native amounts (never privacy-redacted) because
 * printing an IOU requires real figures.
 */
export function buildLoanAgreementHTML(
  loan: Loan,
  metrics: LoanMetrics,
  ownerName: string
): string {
  const me = ownerName.trim() || "Account Holder"
  const lender = loan.direction === "lent" ? me : loan.counterpartyName
  const borrower = loan.direction === "lent" ? loan.counterpartyName : me
  const fmt = (n: number) => formatNativeMoney(n, loan.currency, false)
  const generated = new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date())

  const repaymentRows =
    loan.repayments.length === 0
      ? `<tr><td colspan="5" style="padding:14px;text-align:center;color:#6b7280;font-size:12px">No repayments recorded yet.</td></tr>`
      : loan.repayments
          .map(
            (rep) => `<tr>
              <td style="padding:9px 10px;border-bottom:1px solid #e5e7eb;font-size:12px">${escapeHtml(formatShortDate(rep.occurredAt.slice(0, 10)))}</td>
              <td style="padding:9px 10px;border-bottom:1px solid #e5e7eb;font-size:12px">${escapeHtml(rep.paymentMethod || "—")}</td>
              <td style="padding:9px 10px;border-bottom:1px solid #e5e7eb;font-size:12px;color:#4b5563">${escapeHtml(rep.note || "—")}</td>
              <td style="padding:9px 10px;border-bottom:1px solid #e5e7eb;font-size:12px;text-align:right;font-variant-numeric:tabular-nums">${fmt(rep.principalPart)} / ${fmt(rep.interestPart)}</td>
              <td style="padding:9px 10px;border-bottom:1px solid #e5e7eb;font-size:12px;text-align:right;font-weight:600;font-variant-numeric:tabular-nums">${fmt(rep.amount)}</td>
            </tr>`
          )
          .join("")

  const attachmentList =
    loan.attachments.length > 0
      ? `<div style="margin-top:20px">
          <div style="font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#6b7280;margin-bottom:6px">Supporting Attachments (${loan.attachments.length})</div>
          <ul style="margin:0;padding-left:18px;font-size:12px;color:#374151;line-height:1.7">
            ${loan.attachments.map((a) => `<li>${escapeHtml(a.name)}</li>`).join("")}
          </ul>
        </div>`
      : ""

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Loan Agreement — ${escapeHtml(loan.counterpartyName)}</title>
  <style>
    @page { size: A4; margin: 18mm; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; margin: 0; padding: 24px; background: #fff; }
    .sheet { max-width: 760px; margin: 0 auto; }
    .toolbar { display: flex; justify-content: flex-end; gap: 8px; margin-bottom: 18px; }
    .btn { padding: 8px 14px; border-radius: 8px; border: 1px solid #d1d5db; background: #111827; color: #fff; font-size: 13px; font-weight: 600; cursor: pointer; }
    @media print { .toolbar { display: none; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="toolbar">
      <button class="btn" onclick="window.print()">Print / Save PDF</button>
    </div>

    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111827;padding-bottom:14px">
      <div>
        <div style="font-size:11px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:#6b7280">ARTHA &middot; BORROW &amp; LEND RECORD</div>
        <h1 style="margin:6px 0 2px 0;font-size:22px;letter-spacing:-.01em">Personal Loan Agreement &amp; Statement</h1>
        <div style="font-size:12px;color:#6b7280">Reference ID: ${escapeHtml(loan.id.slice(0, 8).toUpperCase())} &middot; Generated ${escapeHtml(generated)}</div>
      </div>
      <div style="text-align:right">
        <span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;background:#f3f4f6;color:#111827">
          ${escapeHtml(loan.status.replace("_", " "))}
        </span>
        <div style="font-size:12px;color:#6b7280;margin-top:6px">${loan.term === "long-term" ? "Long-term" : "Short-term"} &middot; ${escapeHtml(loan.currency)}</div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:18px">
      <div style="padding:12px 14px;border:1px solid #e5e7eb;border-radius:10px">
        <div style="font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#6b7280">Lender (Gave Money)</div>
        <div style="font-size:15px;font-weight:700;margin-top:4px">${escapeHtml(lender)}</div>
        ${loan.direction === "borrowed" && loan.counterpartyContact ? `<div style="font-size:12px;color:#6b7280;margin-top:2px">${escapeHtml(loan.counterpartyContact)}</div>` : ""}
      </div>
      <div style="padding:12px 14px;border:1px solid #e5e7eb;border-radius:10px">
        <div style="font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#6b7280">Borrower (Received Money)</div>
        <div style="font-size:15px;font-weight:700;margin-top:4px">${escapeHtml(borrower)}</div>
        ${loan.direction === "lent" && loan.counterpartyContact ? `<div style="font-size:12px;color:#6b7280;margin-top:2px">${escapeHtml(loan.counterpartyContact)}</div>` : ""}
      </div>
    </div>

    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:16px">
      <div style="padding:12px;background:#f9fafb;border-radius:10px;border:1px solid #e5e7eb">
        <div style="font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:#6b7280">Principal</div>
        <div style="font-size:16px;font-weight:700;margin-top:4px">${fmt(loan.principal)}</div>
      </div>
      <div style="padding:12px;background:#f9fafb;border-radius:10px;border:1px solid #e5e7eb">
        <div style="font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:#6b7280">Accrued Interest</div>
        <div style="font-size:16px;font-weight:700;margin-top:4px">${fmt(metrics.accruedInterest)}</div>
      </div>
      <div style="padding:12px;background:#f9fafb;border-radius:10px;border:1px solid #e5e7eb">
        <div style="font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:#6b7280">Total Paid</div>
        <div style="font-size:16px;font-weight:700;color:#047857;margin-top:4px">${fmt(metrics.paidTotal)}</div>
      </div>
      <div style="padding:12px;background:#f9fafb;border-radius:10px;border:1px solid #e5e7eb">
        <div style="font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:#6b7280">Remaining Balance</div>
        <div style="font-size:16px;font-weight:800;margin-top:4px">${fmt(metrics.remainingBalance)}</div>
      </div>
    </div>

    <table style="width:100%;border-collapse:collapse;margin-top:16px;font-size:12px">
      <tr>
        <td style="padding:7px 0;color:#6b7280;width:28%">Purpose</td>
        <td style="padding:7px 0;font-weight:600">${escapeHtml(loan.purpose || "—")}</td>
        <td style="padding:7px 0;color:#6b7280;width:22%">Payment Method</td>
        <td style="padding:7px 0;font-weight:600">${escapeHtml(loan.paymentMethod || "—")}</td>
      </tr>
      <tr>
        <td style="padding:7px 0;color:#6b7280">Start Date</td>
        <td style="padding:7px 0;font-weight:600">${escapeHtml(formatShortDate(loan.startDate))}</td>
        <td style="padding:7px 0;color:#6b7280">Due Date</td>
        <td style="padding:7px 0;font-weight:600">${escapeHtml(formatShortDate(loan.dueDate))}</td>
      </tr>
      <tr>
        <td style="padding:7px 0;color:#6b7280">Interest Terms</td>
        <td style="padding:7px 0;font-weight:600">${escapeHtml(describeInterest(loan, false))}</td>
        <td style="padding:7px 0;color:#6b7280">Witness / Security</td>
        <td style="padding:7px 0;font-weight:600">${escapeHtml([loan.witnessName, loan.collateralNote].filter(Boolean).join(" · ") || "—")}</td>
      </tr>
    </table>

    <div style="margin-top:18px;padding:16px 18px;border:1px solid #d1d5db;border-left:4px solid #111827;border-radius:0 10px 10px 0;background:#fafafa">
      <div style="font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#6b7280;margin-bottom:6px">
        Exact Agreement Words${loan.agreementDate ? ` (Confirmed ${escapeHtml(formatShortDate(loan.agreementDate))})` : ""}
      </div>
      <div style="font-size:13px;line-height:1.7;white-space:pre-wrap;color:#111827">${escapeHtml(loan.agreementText || "No written agreement text recorded.")}</div>
    </div>

    <div style="margin-top:22px">
      <div style="font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#6b7280;margin-bottom:8px">Repayment History</div>
      <table style="width:100%;border-collapse:collapse;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden">
        <thead>
          <tr style="background:#f9fafb;text-align:left">
            <th style="padding:9px 10px;font-size:11px;color:#6b7280;border-bottom:1px solid #e5e7eb">Date</th>
            <th style="padding:9px 10px;font-size:11px;color:#6b7280;border-bottom:1px solid #e5e7eb">Method</th>
            <th style="padding:9px 10px;font-size:11px;color:#6b7280;border-bottom:1px solid #e5e7eb">Note</th>
            <th style="padding:9px 10px;font-size:11px;color:#6b7280;border-bottom:1px solid #e5e7eb;text-align:right">Principal / Interest</th>
            <th style="padding:9px 10px;font-size:11px;color:#6b7280;border-bottom:1px solid #e5e7eb;text-align:right">Amount</th>
          </tr>
        </thead>
        <tbody>${repaymentRows}</tbody>
      </table>
    </div>

    ${attachmentList}

    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:24px;margin-top:46px">
      <div>
        <div style="border-top:1px solid #9ca3af;padding-top:6px;font-size:11px;color:#4b5563">Lender Signature (${escapeHtml(lender)})</div>
      </div>
      <div>
        <div style="border-top:1px solid #9ca3af;padding-top:6px;font-size:11px;color:#4b5563">Borrower Signature (${escapeHtml(borrower)})</div>
      </div>
      <div>
        <div style="border-top:1px solid #9ca3af;padding-top:6px;font-size:11px;color:#4b5563">Witness${loan.witnessName ? ` (${escapeHtml(loan.witnessName)})` : ""}</div>
      </div>
    </div>
  </div>
</body>
</html>`
}

function csvCell(raw: string | number | undefined | null): string {
  const str = String(raw ?? "")
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str
  if (/[",\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`
  return safe
}

export function loansToCSV(loans: Loan[], todayIso = localIsoDay()): string {
  const headers = [
    "Direction",
    "Counterparty",
    "Contact",
    "Relation",
    "Status",
    "Term",
    "Purpose",
    "Method",
    "Currency",
    "Principal",
    "Interest Terms",
    "Accrued Interest",
    "Total Paid",
    "Remaining Balance",
    "Start Date",
    "Due Date",
    "Exact Agreement",
    "Reminder Schedule",
    "Witness",
    "Collateral",
    "Attachments",
  ]
  const rows = loans.map((loan) => {
    const m = getLoanMetrics(loan, todayIso)
    return [
      loan.direction === "lent" ? "Lent Out" : "Borrowed",
      loan.counterpartyName,
      loan.counterpartyContact ?? "",
      loan.counterpartyRelation ?? "",
      loan.status,
      loan.term,
      loan.purpose ?? "",
      loan.paymentMethod ?? "",
      loan.currency,
      loan.principal,
      describeInterest(loan, false),
      m.accruedInterest,
      m.paidTotal,
      m.remainingBalance,
      loan.startDate,
      loan.dueDate ?? "",
      loan.agreementText ?? "",
      describeReminderSchedule(loan),
      loan.witnessName ?? "",
      loan.collateralNote ?? "",
      loan.attachments.map((a) => a.name).join("; "),
    ]
      .map(csvCell)
      .join(",")
  })
  return [headers.join(","), ...rows].join("\n")
}
