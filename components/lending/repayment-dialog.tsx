"use client"

import * as React from "react"

import { CreatableCombobox } from "@/components/entries/creatable-combobox"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group"
import { InteractiveHoverButton } from "@/components/ui/interactive-hover-button"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { newId } from "@/lib/id"
import { formatNativeMoney, getLoanMetrics, round2 } from "@/lib/loans"
import { useEntryData } from "@/lib/use-entry-data"
import { useMoney } from "@/lib/use-money"
import type { Loan, LoanRepayment } from "@/lib/types"

function nowLocal(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

interface RepaymentDialogProps {
  loan: Loan | null
  open: boolean
  onOpenChange: (open: boolean) => void
  paymentMethodOptions: string[]
  onSubmit: (
    loanId: string,
    repayment: LoanRepayment,
    markSettledIfPaid: boolean
  ) => Promise<void> | void
}

export function RepaymentDialog({
  loan,
  open,
  onOpenChange,
  paymentMethodOptions,
  onSubmit,
}: RepaymentDialogProps) {
  const { convert, privacyMode } = useMoney()
  const { saveEntry } = useEntryData()

  const [occurredAt, setOccurredAt] = React.useState(() => nowLocal())

  const asOfDay = occurredAt ? occurredAt.slice(0, 10) : undefined
  const metrics = React.useMemo(
    () => (loan ? getLoanMetrics(loan, asOfDay) : null),
    [loan, asOfDay]
  )

  const [amountText, setAmountText] = React.useState(() => {
    const initial = loan ? getLoanMetrics(loan) : null
    return initial && initial.remainingBalance > 0
      ? String(initial.remainingBalance)
      : ""
  })
  const [customSplit, setCustomSplit] = React.useState(false)
  const [interestPartText, setInterestPartText] = React.useState("")
  const [method, setMethod] = React.useState<string | null>(
    loan?.paymentMethod ?? null
  )
  const [note, setNote] = React.useState("")
  const [markSettled, setMarkSettled] = React.useState(true)
  const [syncInterestToLedger, setSyncInterestToLedger] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [saveError, setSaveError] = React.useState<string | null>(null)

  if (!loan || !metrics) return null

  const amount = Number(amountText.replace(/[^0-9.]/g, ""))
  const safeAmount = Number.isFinite(amount) && amount > 0 ? round2(amount) : 0

  // Default allocation settles accrued interest first, then reduces principal.
  const autoInterestPart = round2(
    Math.min(safeAmount, Math.max(0, metrics.remainingInterest))
  )
  const parsedInterest = Number(interestPartText.replace(/[^0-9.]/g, ""))
  const interestPart = customSplit
    ? round2(
        Math.min(
          safeAmount,
          Number.isFinite(parsedInterest) && parsedInterest >= 0
            ? parsedInterest
            : 0
        )
      )
    : autoInterestPart
  const principalPart = round2(Math.max(0, safeAmount - interestPart))

  const remainingAfter = round2(
    Math.max(0, metrics.remainingBalance - safeAmount)
  )
  const canSave = safeAmount > 0 && Boolean(occurredAt) && !saving

  function applyQuickAmount(value: number) {
    setAmountText(String(round2(Math.max(0, value))))
    setCustomSplit(false)
  }

  async function handleSave() {
    if (!loan || !canSave) return

    const repayment: LoanRepayment = {
      id: newId(),
      occurredAt,
      amount: safeAmount,
      principalPart,
      interestPart,
      paymentMethod: method ?? undefined,
      note: note.trim() || undefined,
    }

    setSaving(true)
    setSaveError(null)
    try {
      await onSubmit(loan.id, repayment, markSettled)
    } catch (cause) {
      setSaveError(
        cause instanceof Error ? cause.message : "Could not save repayment."
      )
      setSaving(false)
      return
    }

    if (syncInterestToLedger && interestPart > 0) {
      const usdInterest = round2(convert(interestPart, loan.currency, "USD"))
      if (usdInterest > 0) {
        saveEntry({
          id: newId(),
          datetime: occurredAt,
          type: loan.direction === "lent" ? "profit" : "fee",
          category: "Loan Interest",
          tags: [loan.direction === "lent" ? "lending" : "borrowing"],
          amount: usdInterest,
          note: `${loan.direction === "lent" ? "Interest received from" : "Interest paid to"} ${loan.counterpartyName} (${formatNativeMoney(interestPart, loan.currency, false)})`,
        })
      }
    }

    setSaving(false)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Record repayment</DialogTitle>
          <DialogDescription>
            {loan.direction === "lent"
              ? `Log money ${loan.counterpartyName} returned to you.`
              : `Log money you paid back to ${loan.counterpartyName}.`}
          </DialogDescription>
        </DialogHeader>

        <FieldGroup className="max-h-[65vh] overflow-y-auto pr-1">
          <div className="grid grid-cols-3 gap-2 rounded-xl border bg-muted/30 p-3 text-xs">
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground">Remaining</span>
              <span className="text-sm font-semibold tabular-nums">
                {formatNativeMoney(
                  metrics.remainingBalance,
                  loan.currency,
                  privacyMode
                )}
              </span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground">Principal left</span>
              <span className="text-sm font-medium tabular-nums">
                {formatNativeMoney(
                  metrics.remainingPrincipal,
                  loan.currency,
                  privacyMode
                )}
              </span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground">Accrued interest</span>
              <span className="text-sm font-medium tabular-nums">
                {formatNativeMoney(
                  metrics.remainingInterest,
                  loan.currency,
                  privacyMode
                )}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {metrics.remainingBalance > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => applyQuickAmount(metrics.remainingBalance)}
              >
                Full balance
              </Button>
            ) : null}
            {metrics.remainingBalance > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => applyQuickAmount(metrics.remainingBalance / 2)}
              >
                Half (50%)
              </Button>
            ) : null}
            {metrics.remainingInterest > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => applyQuickAmount(metrics.remainingInterest)}
              >
                Interest only
              </Button>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="repay-amount">
                Amount ({loan.currency})
              </FieldLabel>
              <InputGroup>
                <InputGroupAddon>
                  <InputGroupText>{loan.currency}</InputGroupText>
                </InputGroupAddon>
                <InputGroupInput
                  id="repay-amount"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={amountText}
                  onChange={(e) => setAmountText(e.target.value)}
                />
              </InputGroup>
            </Field>

            <Field>
              <FieldLabel htmlFor="repay-date">Date &amp; Time</FieldLabel>
              <Input
                id="repay-date"
                type="datetime-local"
                value={occurredAt}
                onChange={(e) => setOccurredAt(e.target.value)}
              />
            </Field>
          </div>

          {loan.interestType !== "none" ? (
            <div className="flex flex-col gap-3 rounded-xl border p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-col">
                  <span className="text-xs font-medium">
                    Principal &amp; interest allocation
                  </span>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    Principal:{" "}
                    {formatNativeMoney(
                      principalPart,
                      loan.currency,
                      privacyMode
                    )}{" "}
                    · Interest:{" "}
                    {formatNativeMoney(
                      interestPart,
                      loan.currency,
                      privacyMode
                    )}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setCustomSplit((prev) => !prev)
                    setInterestPartText(String(autoInterestPart))
                  }}
                >
                  {customSplit ? "Auto split" : "Custom split"}
                </Button>
              </div>

              {customSplit ? (
                <Field>
                  <FieldLabel htmlFor="repay-interest-part">
                    Interest portion ({loan.currency})
                  </FieldLabel>
                  <Input
                    id="repay-interest-part"
                    inputMode="decimal"
                    value={interestPartText}
                    onChange={(e) => setInterestPartText(e.target.value)}
                  />
                  <FieldDescription>
                    The rest (
                    {formatNativeMoney(
                      principalPart,
                      loan.currency,
                      privacyMode
                    )}
                    ) reduces principal.
                  </FieldDescription>
                </Field>
              ) : null}
            </div>
          ) : null}

          <Field>
            <FieldLabel htmlFor="repay-method">Payment method</FieldLabel>
            <CreatableCombobox
              id="repay-method"
              value={method}
              onValueChange={setMethod}
              options={paymentMethodOptions}
              placeholder="Cash, Bank Transfer, eSewa…"
              createLabel="method"
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="repay-note">Receipt / note</FieldLabel>
            <Textarea
              id="repay-note"
              rows={2}
              placeholder="Transfer reference, partial installment note…"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>

          <div className="flex flex-col gap-3 rounded-xl border bg-muted/20 p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-col">
                <span className="text-xs font-medium">
                  Auto-settle when balance reaches zero
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Balance after payment:{" "}
                  {formatNativeMoney(
                    remainingAfter,
                    loan.currency,
                    privacyMode
                  )}
                </span>
              </div>
              <Switch checked={markSettled} onCheckedChange={setMarkSettled} />
            </div>

            {interestPart > 0 ? (
              <div className="flex items-center justify-between gap-3 border-t pt-3">
                <div className="flex flex-col">
                  <span className="text-xs font-medium">
                    Also log interest in main Entries ledger
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    Records{" "}
                    {formatNativeMoney(
                      interestPart,
                      loan.currency,
                      privacyMode
                    )}{" "}
                    as a {loan.direction === "lent" ? "Profit" : "Fee"} under
                    &ldquo;Loan Interest&rdquo;.
                  </span>
                </div>
                <Switch
                  checked={syncInterestToLedger}
                  onCheckedChange={setSyncInterestToLedger}
                />
              </div>
            ) : null}
          </div>
        </FieldGroup>

        {saveError ? (
          <p className="text-xs text-destructive">{saveError}</p>
        ) : null}

        <DialogFooter>
          <InteractiveHoverButton
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </InteractiveHoverButton>
          <InteractiveHoverButton
            disabled={!canSave}
            onClick={() => void handleSave()}
          >
            {saving ? "Saving…" : "Save Repayment"}
          </InteractiveHoverButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
