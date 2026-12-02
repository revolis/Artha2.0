import { describe, expect, it } from "vitest"

import {
  convertCurrency,
  formatCash,
  formatMoney,
  formatPlain,
  PRIVACY_MASK,
  type MoneyContext,
} from "@/lib/money"
import { SEED_RATES } from "@/lib/rate-data"
import { formatAmountNumber, formatRateNumber } from "@/lib/rates"

const baseCtx: MoneyContext = {
  display: "USD",
  rates: SEED_RATES,
  privacy: false,
}

describe("money conversion and privacy masking", () => {
  it("converts cross-currencies accurately and leaves same-currency untouched", () => {
    expect(convertCurrency(100, "USD", "USD", SEED_RATES)).toBe(100)
    expect(convertCurrency(100, "USD", "NPR", SEED_RATES)).toBeCloseTo(
      100 * SEED_RATES.NPR,
      6
    )
    expect(
      convertCurrency(100 * SEED_RATES.NPR, "NPR", "USD", SEED_RATES)
    ).toBeCloseTo(100, 6)
  })

  it("guards against invalid or non-positive rates without returning NaN or Infinity", () => {
    const brokenRates = { ...SEED_RATES, NPR: 0, EUR: Number.NaN }
    expect(convertCurrency(50, "NPR", "USD", brokenRates)).toBe(50)
    expect(convertCurrency(50, "USD", "EUR", brokenRates)).toBe(50)
  })

  it("masks every formatter when privacyMode is enabled", () => {
    const privateCtx: MoneyContext = { ...baseCtx, privacy: true }
    expect(formatMoney(1234.56, "USD", privateCtx)).toBe(PRIVACY_MASK)
    expect(formatPlain(138.5, privateCtx)).toBe(PRIVACY_MASK)
    expect(formatCash(50000, "NPR", privateCtx)).toBe(PRIVACY_MASK)
  })

  it("formats visible money, plain numbers, and cash cleanly", () => {
    expect(formatMoney(1250.5, "USD", baseCtx)).toBe("$1,250.50")
    expect(formatPlain(138.456, baseCtx)).toBe("138.46")
    expect(formatCash(50000, "NPR", baseCtx)).toBe("NPR 50,000")
  })
})

describe("rate and amount formatting", () => {
  it("preserves sub-unit precision for weak-to-strong currency pairs (e.g. NPR -> USD)", () => {
    // Previously rounded 0.00725 to "0.01"
    expect(formatRateNumber(0.00725, "USD")).toBe("0.00725")
    expect(formatRateNumber(0.625, "INR")).toBe("0.6250")
    expect(formatRateNumber(138.45, "NPR")).toBe("138.45")
    expect(formatRateNumber(Number.NaN, "USD")).toBe("0.00")
  })

  it("handles non-finite amount inputs safely", () => {
    expect(formatAmountNumber(Number.POSITIVE_INFINITY)).toBe("0")
    expect(formatAmountNumber(1234.567)).toBe("1,234.57")
    expect(formatAmountNumber(12.3456)).toBe("12.3456")
  })
})
