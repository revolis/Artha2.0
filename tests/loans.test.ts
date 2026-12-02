import { describe, expect, it } from "vitest"

import {
  buildLoanAgreementHTML,
  computeAccruedInterest,
  getLoanMetrics,
  loansToCSV,
} from "@/lib/loans"
import type { Loan } from "@/lib/types"

function makeLoan(overrides: Partial<Loan> = {}): Loan {
  return {
    id: "loan-1",
    direction: "lent",
    counterpartyName: "Aarav Sharma",
    term: "long-term",
    currency: "USD",
    principal: 1000,
    interestType: "simple",
    interestRate: 2,
    interestPeriod: "monthly",
    flatInterestAmount: 0,
    startDate: "2026-01-01",
    dueDate: "2026-07-01",
    status: "active",
    includeInMonthlyDigest: true,
    reminderEnabled: true,
    reminderDaysBefore: 3,
    repayments: [],
    attachments: [],
    ...overrides,
  }
}

describe("computeAccruedInterest (piecewise accrual)", () => {
  it("returns 0 for interest-free loans and fixed amount for flat loans", () => {
    expect(
      computeAccruedInterest(makeLoan({ interestType: "none" }), "2026-04-01")
    ).toBe(0)
    expect(
      computeAccruedInterest(
        makeLoan({ interestType: "flat", flatInterestAmount: 150 }),
        "2026-01-02"
      )
    ).toBe(150)
  })

  it("accrues simple interest accurately with no repayments", () => {
    // 60 days = 2 x 30-day monthly periods at 2%/mo on 1000 => 40
    const loan = makeLoan({
      principal: 1000,
      interestType: "simple",
      interestRate: 2,
      interestPeriod: "monthly",
      startDate: "2026-01-01",
    })
    expect(computeAccruedInterest(loan, "2026-03-02")).toBe(40)
  })

  it("reduces interest-bearing principal chronologically after mid-term repayments", () => {
    // Days 0..30 (Jan 1 -> Jan 31): principal 1000 @ 2%/mo => 20.00
    // On Jan 31: repays 500 principal + 20 interest
    // Days 30..60 (Jan 31 -> Mar 2): principal 500 @ 2%/mo => 10.00
    // Total accrued interest = 30.00 (not 40.00!)
    const loan = makeLoan({
      principal: 1000,
      interestType: "simple",
      interestRate: 2,
      interestPeriod: "monthly",
      startDate: "2026-01-01",
      repayments: [
        {
          id: "rep-1",
          occurredAt: "2026-01-31T10:00",
          amount: 520,
          principalPart: 500,
          interestPart: 20,
        },
      ],
    })
    expect(computeAccruedInterest(loan, "2026-03-02")).toBe(30)
  })

  it("compounds unpaid interest and reduces compounding base after repayments", () => {
    // Period 1 (30d): 1000 * 10% = 100 unpaid interest
    // Period 2 (30d): (1000 + 100) * 10% = 110 => total 210
    const noPay = makeLoan({
      principal: 1000,
      interestType: "compound",
      interestRate: 10,
      interestPeriod: "monthly",
      startDate: "2026-01-01",
    })
    expect(computeAccruedInterest(noPay, "2026-03-02")).toBe(210)

    // Paying off the 100 interest at day 30 prevents interest-on-interest in period 2 => total 200
    const paidInt = makeLoan({
      ...noPay,
      repayments: [
        {
          id: "rep-int",
          occurredAt: "2026-01-31T12:00",
          amount: 100,
          principalPart: 0,
          interestPart: 100,
        },
      ],
    })
    expect(computeAccruedInterest(paidInt, "2026-03-02")).toBe(200)
  })

  it("clamps extreme rates and durations so interest remains finite", () => {
    const extreme = makeLoan({
      principal: 1000,
      interestType: "compound",
      interestRate: 50000,
      interestPeriod: "monthly",
      startDate: "1900-01-01",
    })
    const accrued = computeAccruedInterest(extreme, "2026-12-01")
    expect(Number.isFinite(accrued)).toBe(true)
    expect(accrued).toBeGreaterThan(0)
  })
})

describe("getLoanMetrics", () => {
  it("freezes interest accrual at settledAt when defaulted or settled", () => {
    const defaulted = makeLoan({
      status: "defaulted",
      startDate: "2026-01-01",
      settledAt: "2026-01-31",
    })
    // Even queried months later, accrual stops at Jan 31 (30 days => 20.00)
    const metrics = getLoanMetrics(defaulted, "2026-12-01")
    expect(metrics.accruedInterest).toBe(20)
    expect(metrics.daysElapsed).toBe(30)
    expect(metrics.remainingBalance).toBe(0)
    expect(metrics.isOpen).toBe(false)
  })

  it("flags overdue open loans accurately", () => {
    const loan = makeLoan({
      startDate: "2026-01-01",
      dueDate: "2026-02-01",
    })
    const metrics = getLoanMetrics(loan, "2026-02-10")
    expect(metrics.isOverdue).toBe(true)
    expect(metrics.daysUntilDue).toBe(-9)
    expect(metrics.nextReminder?.reason).toBe("overdue")
  })
})

describe("buildLoanAgreementHTML and loansToCSV", () => {
  it("omits private notes from printable IOU HTML and escapes untrusted fields", () => {
    const loan = makeLoan({
      counterpartyName: `<script>alert("xss")</script>`,
      purpose: "Rent & utilities",
      agreementText: "Repay in 6 months.",
      note: "TOP_SECRET_PRIVATE_NOTE_DO_NOT_PRINT",
    })
    const metrics = getLoanMetrics(loan, "2026-02-01")
    const html = buildLoanAgreementHTML(loan, metrics, "Owner")
    expect(html).not.toContain("TOP_SECRET_PRIVATE_NOTE_DO_NOT_PRINT")
    expect(html).not.toContain("<script>")
    expect(html).toContain(
      "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;"
    )
  })

  it("neutralizes CSV formula injection characters", () => {
    const loan = makeLoan({
      counterpartyName: '=HYPERLINK("http://evil.com","click")',
      purpose: "+cmd|' /C calc'!A0",
    })
    const csv = loansToCSV([loan], "2026-02-01")
    expect(csv).toContain(`"'=HYPERLINK(""http://evil.com"",""click"")"`)
    expect(csv).toContain(`'+cmd|' /C calc'!A0`)
  })
})
