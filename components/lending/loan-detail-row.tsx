"use client"

import * as React from "react"

import {
  AlarmClock,
  Check,
  Coins,
  Copy,
  Paperclip,
  Phone,
  Plus,
  Printer,
  Quote,
  ShieldCheck,
  Trash2,
} from "@/components/icons"
import {
  LoanAttachmentPreview,
  LoanDocumentChip,
} from "@/components/lending/loan-attachment-item"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Progress } from "@/components/ui/progress"
import { TableCell, TableRow } from "@/components/ui/table"
import {
  describeInterest,
  describeReminderSchedule,
  formatNativeMoney,
  formatShortDate,
  type LoanMetrics,
} from "@/lib/loans"
import { useMoney } from "@/lib/use-money"
import type { Loan, LoanAttachment } from "@/lib/types"
import { cn } from "@/lib/utils"

interface LoanDetailRowProps {
  loan: Loan
  metrics: LoanMetrics
  colSpan: number
  onRecordPayment: (loan: Loan) => void
  onDeleteRepayment: (loanId: string, repaymentId: string) => void
  onPrintAgreement: (loan: Loan) => void
}

export function LoanDetailRow({
  loan,
  metrics,
  colSpan,
  onRecordPayment,
  onDeleteRepayment,
  onPrintAgreement,
}: LoanDetailRowProps) {
  const { formatMoney, displayCurrency, privacyMode } = useMoney()
  const [preview, setPreview] = React.useState<LoanAttachment | null>(null)
  const [copied, setCopied] = React.useState(false)

  const fmtNative = (n: number) =>
    formatNativeMoney(n, loan.currency, privacyMode)

  async function copyAgreement() {
    if (!loan.agreementText) return
    try {
      await navigator.clipboard.writeText(loan.agreementText)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard unavailable in restricted contexts.
    }
  }

  return (
    <>
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={colSpan} className="bg-muted/25 p-4 sm:p-5">
          <div className="flex flex-col gap-5">
            {/* Exact Verbatim Agreement Block */}
            <div className="flex flex-col gap-2.5 rounded-xl border bg-background p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                  <Quote className="size-3.5" />
                  Exact agreement words
                  {loan.agreementDate ? (
                    <span className="font-normal tracking-normal normal-case">
                      · confirmed {formatShortDate(loan.agreementDate)}
                    </span>
                  ) : null}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {loan.agreementText ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={copyAgreement}
                    >
                      {copied ? (
                        <Check data-icon="inline-start" />
                      ) : (
                        <Copy data-icon="inline-start" />
                      )}
                      {copied ? "Copied" : "Copy wording"}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => onPrintAgreement(loan)}
                  >
                    <Printer data-icon="inline-start" />
                    Print IOU / Agreement
                  </Button>
                </div>
              </div>

              {loan.agreementText ? (
                <blockquote className="border-l-2 border-foreground/30 pl-3.5 text-sm leading-relaxed whitespace-pre-wrap text-foreground">
                  {loan.agreementText}
                </blockquote>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No verbatim agreement text recorded yet. Edit this agreement
                  to add or auto-draft the exact terms.
                </p>
              )}

              {(loan.witnessName ||
                loan.collateralNote ||
                loan.counterpartyContact ||
                loan.paymentMethod ||
                loan.note) ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t pt-2.5 text-xs text-muted-foreground">
                  {loan.counterpartyContact ? (
                    <span className="flex items-center gap-1">
                      <Phone className="size-3" />
                      {loan.counterpartyContact}
                    </span>
                  ) : null}
                  {loan.paymentMethod ? (
                    <span>Method: {loan.paymentMethod}</span>
                  ) : null}
                  {loan.witnessName ? (
                    <span className="flex items-center gap-1">
                      <ShieldCheck className="size-3" />
                      Witness: {loan.witnessName}
                    </span>
                  ) : null}
                  {loan.collateralNote ? (
                    <span>Collateral: {loan.collateralNote}</span>
                  ) : null}
                  {loan.note ? <span>Note: {loan.note}</span> : null}
                </div>
              ) : null}
            </div>

            {/* Financial Breakdown + Alert Schedule */}
            <div className="grid gap-3 lg:grid-cols-[1.6fr_1fr]">
              <div className="flex flex-col gap-3 rounded-xl border bg-background p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                    Balance &amp; interest breakdown ({loan.currency})
                  </span>
                  <Badge variant="outline">
                    {describeInterest(loan, privacyMode)}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[11px] text-muted-foreground">
                      Principal
                    </span>
                    <span className="text-sm font-semibold tabular-nums">
                      {fmtNative(loan.principal)}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[11px] text-muted-foreground">
                      Accrued ({metrics.daysElapsed}d)
                    </span>
                    <span className="text-sm font-semibold tabular-nums">
                      {fmtNative(metrics.accruedInterest)}
                    </span>
                    {metrics.projectedInterest > metrics.accruedInterest ? (
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        Est. at due: {fmtNative(metrics.projectedInterest)}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[11px] text-muted-foreground">
                      Total paid
                    </span>
                    <span className="text-sm font-semibold text-success tabular-nums">
                      {fmtNative(metrics.paidTotal)}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[11px] text-muted-foreground">
                      Remaining
                    </span>
                    <span className="text-sm font-semibold tabular-nums">
                      {fmtNative(metrics.remainingBalance)}
                    </span>
                    {loan.currency !== displayCurrency &&
                    metrics.remainingBalance > 0 ? (
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        ≈ {formatMoney(metrics.remainingBalance, loan.currency)}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Repayment progress</span>
                    <span className="font-medium text-foreground tabular-nums">
                      {metrics.progressPct}%
                    </span>
                  </div>
                  <Progress value={metrics.progressPct} />
                </div>
              </div>

              <div className="flex flex-col justify-between gap-3 rounded-xl border bg-background p-4">
                <div className="flex flex-col gap-1.5">
                  <span className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                    <AlarmClock className="size-3.5" />
                    Alert &amp; email schedule
                  </span>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {describeReminderSchedule(loan)}
                  </p>
                </div>

                {metrics.nextReminder ? (
                  <div
                    className={cn(
                      "rounded-lg border px-3 py-2 text-xs",
                      metrics.nextReminder.reason === "overdue"
                        ? "border-destructive/30 bg-destructive/5 text-destructive"
                        : "bg-muted/40 text-foreground"
                    )}
                  >
                    <span className="font-medium">
                      {metrics.nextReminder.label}
                    </span>
                    <span className="text-muted-foreground">
                      {" · "}
                      {formatShortDate(metrics.nextReminder.date)}
                    </span>
                  </div>
                ) : (
                  <div className="rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                    {metrics.isOpen
                      ? "No upcoming specific-day email alert scheduled."
                      : "Agreement closed — alerts paused."}
                  </div>
                )}
              </div>
            </div>

            {/* Repayments & Attachments */}
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="flex flex-col gap-2.5 rounded-xl border bg-background p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                    <Coins className="size-3.5" />
                    Repayments ({loan.repayments.length})
                  </span>
                  {metrics.isOpen ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => onRecordPayment(loan)}
                    >
                      <Plus data-icon="inline-start" />
                      Record payment
                    </Button>
                  ) : null}
                </div>

                {loan.repayments.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No partial or full repayments logged yet.
                  </p>
                ) : (
                  <div className="flex flex-col divide-y">
                    {loan.repayments.map((rep) => (
                      <div
                        key={rep.id}
                        className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0"
                      >
                        <div className="flex min-w-0 flex-col">
                          <span className="text-xs font-medium">
                            {formatShortDate(rep.occurredAt.slice(0, 10))}
                            {rep.paymentMethod ? ` · ${rep.paymentMethod}` : ""}
                          </span>
                          <span className="truncate text-[11px] text-muted-foreground">
                            {rep.note
                              ? rep.note
                              : `Principal ${fmtNative(rep.principalPart)}${rep.interestPart > 0 ? ` · Interest ${fmtNative(rep.interestPart)}` : ""}`}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="text-xs font-semibold text-success tabular-nums">
                            +{fmtNative(rep.amount)}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label="Delete repayment"
                            onClick={() => onDeleteRepayment(loan.id, rep.id)}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2.5 rounded-xl border bg-background p-4">
                <span className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                  <Paperclip className="size-3.5" />
                  Attachments ({loan.attachments.length})
                </span>
                {loan.attachments.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No receipts, signed IOUs, or screenshots attached yet.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {loan.attachments.map((item) => (
                      <LoanDocumentChip
                        key={item.id}
                        item={item}
                        onPreviewImage={setPreview}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </TableCell>
      </TableRow>

      <Dialog
        open={preview !== null}
        onOpenChange={(open) => {
          if (!open) setPreview(null)
        }}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="truncate pr-6">
              {preview?.name}
            </DialogTitle>
            <DialogDescription>
              Stored privately in your Borrow &amp; Lend attachments bucket.
            </DialogDescription>
          </DialogHeader>
          {preview ? (
            <LoanAttachmentPreview
              item={preview}
              className="max-h-[70vh] w-full rounded-xl object-contain"
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  )
}
