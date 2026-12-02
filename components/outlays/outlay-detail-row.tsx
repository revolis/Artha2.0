"use client"

import * as React from "react"

import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  Clock,
  Layers,
  Link2,
  Paperclip,
  Plus,
  Store,
  Trash2,
} from "@/components/icons"
import {
  OutlayAttachmentPreview,
  OutlayDocumentChip,
} from "@/components/outlays/outlay-attachment-item"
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
import { externalHref, linkLabel } from "@/lib/links"
import { formatNativeMoney, formatShortDate } from "@/lib/loans"
import { PRIVACY_MASK } from "@/lib/money"
import type { OutlayMetrics } from "@/lib/outlays"
import { tagStyle } from "@/lib/tag-colors"
import type {
  Outlay,
  OutlayAttachment,
  OutlayBillingCycle,
  OutlayEventKind,
} from "@/lib/types"
import { useMoney } from "@/lib/use-money"
import { cn } from "@/lib/utils"

const BILLING_LABELS: Record<OutlayBillingCycle, string> = {
  "one-time": "One-time",
  monthly: "Monthly",
  yearly: "Yearly",
  custom: "Custom cycle",
}

interface OutlayDetailRowProps {
  outlay: Outlay
  metrics: OutlayMetrics
  colSpan: number
  onAddEvent: (outlay: Outlay, kind: OutlayEventKind) => void
  onDeleteEvent: (outlayId: string, eventId: string) => void
}

export function OutlayDetailRow({
  outlay,
  metrics,
  colSpan,
  onAddEvent,
  onDeleteEvent,
}: OutlayDetailRowProps) {
  const { formatMoney, displayCurrency, privacyMode } = useMoney()
  const [preview, setPreview] = React.useState<OutlayAttachment | null>(null)

  const fmtNative = (n: number) =>
    formatNativeMoney(n, outlay.currency, privacyMode)

  const fmtSignedNative = (n: number) => {
    if (privacyMode) return PRIVACY_MASK
    const sign = n > 0 ? "+" : n < 0 ? "−" : ""
    return `${sign}${formatNativeMoney(Math.abs(n), outlay.currency, false)}`
  }

  const safeVendorHref = externalHref(outlay.vendorUrl)
  const hasMetadata = Boolean(
    outlay.vendor ||
    outlay.vendorUrl ||
    outlay.tags.length > 0 ||
    outlay.note ||
    outlay.nextRenewalDate
  )

  return (
    <>
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={colSpan} className="bg-muted/25 p-4 sm:p-5">
          <div className="flex flex-col gap-5">
            {/* Financial & ROI Breakdown Strip */}
            <div className="flex flex-col gap-3.5 rounded-xl border bg-background p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                  Financial &amp; ROI breakdown ({outlay.currency})
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline">
                    {BILLING_LABELS[outlay.billingCycle]}
                  </Badge>
                  {outlay.quantity && metrics.unitCostEffective !== null ? (
                    <Badge variant="secondary" className="tabular-nums">
                      <Layers />
                      {outlay.quantity} {outlay.unitLabel || "units"} ·{" "}
                      {fmtNative(metrics.unitCostEffective)}/
                      {outlay.unitLabel || "unit"}
                    </Badge>
                  ) : null}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] text-muted-foreground">
                    Total Invested
                  </span>
                  <span className="text-sm font-semibold tabular-nums">
                    {fmtNative(metrics.totalInvested)}
                  </span>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {metrics.additionalCosts > 0
                      ? `${fmtNative(metrics.initialCost)} + ${fmtNative(metrics.additionalCosts)} top-ups`
                      : "Initial cost only"}
                  </span>
                </div>

                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] text-muted-foreground">
                    Total Returned
                  </span>
                  <span
                    className={cn(
                      "text-sm font-semibold tabular-nums",
                      metrics.totalReturned > 0
                        ? "text-success"
                        : "text-muted-foreground"
                    )}
                  >
                    {fmtNative(metrics.totalReturned)}
                  </span>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {metrics.returnCount}{" "}
                    {metrics.returnCount === 1
                      ? "return event"
                      : "return events"}
                  </span>
                </div>

                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] text-muted-foreground">
                    Net P&amp;L
                  </span>
                  <span
                    className={cn(
                      "text-sm font-semibold tabular-nums",
                      metrics.netProfit > 0
                        ? "text-success"
                        : metrics.netProfit < 0
                          ? "text-destructive"
                          : "text-foreground"
                    )}
                  >
                    {fmtSignedNative(metrics.netProfit)}
                  </span>
                  {outlay.currency !== displayCurrency &&
                  metrics.netProfit !== 0 ? (
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      ≈{" "}
                      {privacyMode
                        ? PRIVACY_MASK
                        : `${metrics.netProfit > 0 ? "+" : "−"}${formatMoney(Math.abs(metrics.netProfit), outlay.currency)}`}
                    </span>
                  ) : null}
                </div>

                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] text-muted-foreground">
                    ROI &amp; Multiple
                  </span>
                  <span
                    className={cn(
                      "text-sm font-semibold tabular-nums",
                      metrics.isPureUpside || metrics.roiPct > 0
                        ? "text-success"
                        : metrics.roiPct < 0
                          ? "text-destructive"
                          : "text-foreground"
                    )}
                  >
                    {privacyMode
                      ? PRIVACY_MASK
                      : metrics.isPureUpside
                        ? "Pure Upside"
                        : `${metrics.roiPct > 0 ? "+" : ""}${metrics.roiPct.toFixed(1)}%`}
                  </span>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {privacyMode
                      ? PRIVACY_MASK
                      : metrics.isPureUpside
                        ? "Zero cost basis"
                        : `${metrics.multiple.toFixed(2)}x return multiple`}
                  </span>
                </div>

                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] text-muted-foreground">
                    {metrics.paybackDays !== null
                      ? "Payback Speed"
                      : "To Break-Even"}
                  </span>
                  <span
                    className={cn(
                      "text-sm font-semibold tabular-nums",
                      metrics.paybackDays !== null
                        ? "text-success"
                        : "text-foreground"
                    )}
                  >
                    {metrics.paybackDays !== null
                      ? metrics.paybackDays === 0
                        ? "Same day"
                        : `${metrics.paybackDays}d payback`
                      : metrics.totalInvested === 0
                        ? "Zero cost"
                        : fmtNative(metrics.breakEvenRemaining)}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {metrics.paybackDays !== null
                      ? `From ${formatShortDate(outlay.purchasedAt)}`
                      : "Remaining to recover"}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Cost recovery progress</span>
                  <span className="font-medium text-foreground tabular-nums">
                    {metrics.recoveryPct}%
                    {metrics.isProfitable
                      ? " · Profitable"
                      : metrics.isBreakEven
                        ? " · Break-even"
                        : ""}
                  </span>
                </div>
                <Progress
                  value={
                    metrics.totalInvested === 0 && metrics.totalReturned > 0
                      ? 100
                      : metrics.recoveryPct
                  }
                />
              </div>
            </div>

            {/* Vendor, Dates, Tags & Notes */}
            {hasMetadata ? (
              <div className="flex flex-col gap-3 rounded-xl border bg-background p-4">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <Clock className="size-3" />
                    Purchased {formatShortDate(outlay.purchasedAt)}
                  </span>
                  {outlay.nextRenewalDate ? (
                    <span className="flex items-center gap-1">
                      <CalendarClock className="size-3" />
                      Next renewal {formatShortDate(outlay.nextRenewalDate)}
                    </span>
                  ) : null}
                  {outlay.vendor ? (
                    <span className="flex items-center gap-1 text-foreground">
                      <Store className="size-3 text-muted-foreground" />
                      {outlay.vendor}
                    </span>
                  ) : null}
                  {outlay.vendorUrl ? (
                    <span className="flex items-center gap-1">
                      <Link2 className="size-3" />
                      {safeVendorHref ? (
                        <a
                          href={safeVendorHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-foreground underline underline-offset-4 hover:text-primary"
                        >
                          {linkLabel(outlay.vendorUrl)}
                        </a>
                      ) : (
                        <span>{outlay.vendorUrl}</span>
                      )}
                    </span>
                  ) : null}
                </div>

                {outlay.tags.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {outlay.tags.map((tag) => (
                      <Badge key={tag} variant="outline" style={tagStyle(tag)}>
                        {tag}
                      </Badge>
                    ))}
                  </div>
                ) : null}

                {outlay.note ? (
                  <p className="max-w-3xl text-sm leading-relaxed whitespace-pre-wrap text-foreground">
                    {outlay.note}
                  </p>
                ) : null}
              </div>
            ) : null}

            {/* Chronological ROI Returns & Cost Events Timeline + Attachments */}
            <div className="grid gap-4 lg:grid-cols-[1.45fr_1fr]">
              <div className="flex flex-col gap-3 rounded-xl border bg-background p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                    ROI Returns &amp; Cost Timeline ({outlay.events.length})
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => onAddEvent(outlay, "return")}
                    >
                      <Plus data-icon="inline-start" />
                      Log ROI Return
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => onAddEvent(outlay, "cost")}
                    >
                      <Plus data-icon="inline-start" />
                      Add Cost / Renewal
                    </Button>
                  </div>
                </div>

                {outlay.events.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No ROI payouts, renewals, or extra cost events logged yet.
                  </p>
                ) : (
                  <div className="flex flex-col divide-y">
                    {outlay.events.map((ev) => {
                      const isReturn = ev.kind === "return"
                      return (
                        <div
                          key={ev.id}
                          className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                        >
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {isReturn ? (
                                <Badge
                                  variant="outline"
                                  className="border-success/40 bg-success/10 text-success"
                                >
                                  <ArrowUpRight />
                                  ROI Return
                                </Badge>
                              ) : (
                                <Badge variant="secondary">
                                  <ArrowDownLeft className="text-destructive" />
                                  Cost / Renewal
                                </Badge>
                              )}
                              <span className="truncate text-xs font-medium">
                                {ev.label ||
                                  (isReturn ? "ROI payout" : "Additional cost")}
                              </span>
                            </div>
                            <span className="truncate text-[11px] text-muted-foreground">
                              {formatShortDate(ev.occurredAt.slice(0, 10))}
                              {ev.note ? ` · ${ev.note}` : ""}
                            </span>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            <span
                              className={cn(
                                "text-xs font-semibold tabular-nums",
                                isReturn ? "text-success" : "text-destructive"
                              )}
                            >
                              {privacyMode
                                ? PRIVACY_MASK
                                : `${isReturn ? "+" : "−"}${fmtNative(ev.amount)}`}
                            </span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label="Delete event"
                              onClick={() => onDeleteEvent(outlay.id, ev.id)}
                            >
                              <Trash2 />
                            </Button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2.5 rounded-xl border bg-background p-4">
                <span className="flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                  <Paperclip className="size-3.5" />
                  Attachments ({outlay.attachments.length})
                </span>
                {outlay.attachments.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No receipts, invoices, or proof screenshots attached yet.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {outlay.attachments.map((item) => (
                      <OutlayDocumentChip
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
            <DialogTitle className="truncate pr-6">{preview?.name}</DialogTitle>
            <DialogDescription>
              Stored privately in your isolated Outlays attachments bucket.
            </DialogDescription>
          </DialogHeader>
          {preview ? (
            <OutlayAttachmentPreview
              item={preview}
              className="max-h-[70vh] w-full rounded-xl object-contain"
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  )
}
