"use client"

import * as React from "react"

import {
  ArrowDownLeft,
  ArrowUpRight,
  BadgeCheck,
  TrendingUp,
} from "@/components/icons"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group"
import { InteractiveHoverButton } from "@/components/ui/interactive-hover-button"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { newId } from "@/lib/id"
import { formatNativeMoney, round2 } from "@/lib/loans"
import { PRIVACY_MASK } from "@/lib/money"
import { getOutlayMetrics } from "@/lib/outlays"
import { useMoney } from "@/lib/use-money"
import type { Outlay, OutlayEvent, OutlayEventKind } from "@/lib/types"
import { cn } from "@/lib/utils"

function nowLocal(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

interface OutlayEventDialogProps {
  outlay: Outlay | null
  defaultKind?: OutlayEventKind
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (outlayId: string, event: OutlayEvent) => void
}

export function OutlayEventDialog({
  outlay,
  defaultKind = "return",
  open,
  onOpenChange,
  onSubmit,
}: OutlayEventDialogProps) {
  const { privacyMode } = useMoney()

  const currentMetrics = React.useMemo(
    () => (outlay ? getOutlayMetrics(outlay) : null),
    [outlay]
  )

  const [kind, setKind] = React.useState<OutlayEventKind>(defaultKind)
  const [amountText, setAmountText] = React.useState("")
  const [occurredAt, setOccurredAt] = React.useState(() => nowLocal())
  const [label, setLabel] = React.useState("")
  const [note, setNote] = React.useState("")

  const parsedAmount = Number(amountText.replace(/[^0-9.]/g, ""))
  const safeAmount =
    Number.isFinite(parsedAmount) && parsedAmount > 0 ? round2(parsedAmount) : 0

  const simulatedMetrics = React.useMemo(() => {
    if (!outlay || safeAmount <= 0) return null
    const draftEvent: OutlayEvent = {
      id: "__preview__",
      kind,
      occurredAt,
      amount: safeAmount,
      label: label.trim() || undefined,
      note: note.trim() || undefined,
    }
    return getOutlayMetrics({
      ...outlay,
      events: [draftEvent, ...outlay.events],
    })
  }, [outlay, kind, occurredAt, safeAmount, label, note])

  if (!outlay || !currentMetrics) return null

  const isReturn = kind === "return"
  const canSave = safeAmount > 0 && Boolean(occurredAt)

  const fmtNative = (n: number) =>
    formatNativeMoney(n, outlay.currency, privacyMode)

  const fmtSignedNative = (n: number) => {
    if (privacyMode) return PRIVACY_MASK
    const sign = n > 0 ? "+" : n < 0 ? "−" : ""
    return `${sign}${formatNativeMoney(Math.abs(n), outlay.currency, false)}`
  }

  let lastCostEvent: OutlayEvent | undefined
  for (const ev of outlay.events) {
    if (ev.kind !== "cost") continue
    if (
      !lastCostEvent ||
      ev.occurredAt.localeCompare(lastCostEvent.occurredAt) > 0
    ) {
      lastCostEvent = ev
    }
  }
  const twoXNeeded =
    currentMetrics.totalInvested > 0
      ? round2(
          Math.max(
            0,
            currentMetrics.totalInvested * 2 - currentMetrics.totalReturned
          )
        )
      : 0

  function handleSave() {
    if (!outlay || !canSave) return

    const event: OutlayEvent = {
      id: newId(),
      kind,
      occurredAt,
      amount: safeAmount,
      label: label.trim() || undefined,
      note: note.trim() || undefined,
    }

    onSubmit(outlay.id, event)
    onOpenChange(false)
  }

  const flipsToPaidOff =
    isReturn &&
    simulatedMetrics !== null &&
    currentMetrics.breakEvenRemaining > 0 &&
    simulatedMetrics.breakEvenRemaining === 0 &&
    simulatedMetrics.totalInvested > 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {isReturn ? "Log ROI Return" : "Add Extra Cost / Renewal"}
          </DialogTitle>
          <DialogDescription>
            {outlay.title} · {outlay.category}
          </DialogDescription>
        </DialogHeader>

        <FieldGroup className="max-h-[68vh] overflow-y-auto pr-1">
          {/* Event Kind Switcher */}
          <Field>
            <FieldLabel>Event Type</FieldLabel>
            <ToggleGroup
              variant="outline"
              className="w-full"
              value={[kind]}
              onValueChange={(value: string[]) => {
                if (value[0]) setKind(value[0] as OutlayEventKind)
              }}
            >
              <ToggleGroupItem value="return" className="flex-1">
                <ArrowUpRight className="text-success" />
                ROI Return
              </ToggleGroupItem>
              <ToggleGroupItem value="cost" className="flex-1">
                <ArrowDownLeft className="text-destructive" />
                Extra Cost / Renewal
              </ToggleGroupItem>
            </ToggleGroup>
          </Field>

          {/* Current Position Strip */}
          <div className="grid grid-cols-3 gap-2 rounded-xl border bg-muted/30 p-3 text-xs tabular-nums">
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground">Total Invested</span>
              <span className="text-sm font-semibold">
                {fmtNative(currentMetrics.totalInvested)}
              </span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground">Total Returned</span>
              <span className="text-sm font-semibold text-success">
                {fmtNative(currentMetrics.totalReturned)}
              </span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-muted-foreground">
                {currentMetrics.breakEvenRemaining > 0
                  ? "To Break-Even"
                  : "Current ROI"}
              </span>
              <span
                className={cn(
                  "text-sm font-semibold",
                  currentMetrics.breakEvenRemaining === 0 &&
                    currentMetrics.totalInvested > 0
                    ? "text-success"
                    : "text-foreground"
                )}
              >
                {currentMetrics.breakEvenRemaining > 0
                  ? fmtNative(currentMetrics.breakEvenRemaining)
                  : privacyMode
                    ? PRIVACY_MASK
                    : `+${currentMetrics.roiPct.toFixed(1)}% · ${currentMetrics.multiple.toFixed(2)}x`}
              </span>
            </div>
          </div>

          {/* Quick-fill shortcuts */}
          <div className="flex flex-wrap gap-1.5">
            {isReturn ? (
              <>
                {currentMetrics.breakEvenRemaining > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() =>
                      setAmountText(String(currentMetrics.breakEvenRemaining))
                    }
                  >
                    Fill Break-Even Amount (
                    {fmtNative(currentMetrics.breakEvenRemaining)})
                  </Button>
                ) : null}
                {twoXNeeded > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => setAmountText(String(twoXNeeded))}
                  >
                    Fill 2× Target ({fmtNative(twoXNeeded)})
                  </Button>
                ) : null}
              </>
            ) : (
              <>
                {outlay.initialCost > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => setAmountText(String(outlay.initialCost))}
                  >
                    Initial Cost ({fmtNative(outlay.initialCost)})
                  </Button>
                ) : null}
                {lastCostEvent &&
                lastCostEvent.amount !== outlay.initialCost ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => setAmountText(String(lastCostEvent.amount))}
                  >
                    Last Renewal ({fmtNative(lastCostEvent.amount)})
                  </Button>
                ) : null}
              </>
            )}
          </div>

          {/* Amount & Date */}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="event-amount">
                {isReturn ? "Return Amount" : "Additional Cost"} (
                {outlay.currency})
              </FieldLabel>
              <InputGroup>
                <InputGroupAddon>
                  <InputGroupText>{outlay.currency}</InputGroupText>
                </InputGroupAddon>
                <InputGroupInput
                  id="event-amount"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={amountText}
                  onChange={(e) => setAmountText(e.target.value)}
                />
              </InputGroup>
            </Field>

            <Field>
              <FieldLabel htmlFor="event-date">Date &amp; Time</FieldLabel>
              <Input
                id="event-date"
                type="datetime-local"
                value={occurredAt}
                onChange={(e) => setOccurredAt(e.target.value)}
              />
            </Field>
          </div>

          {/* Label / Source & Note */}
          <Field>
            <FieldLabel htmlFor="event-label">
              {isReturn ? "Source / Payout Label" : "Cost / Renewal Label"}
            </FieldLabel>
            <Input
              id="event-label"
              placeholder={
                isReturn
                  ? "e.g. Airdrop payout, Client gig revenue, Sold accounts, Rebate…"
                  : "e.g. Month 2 renewal, Extra proxies, API credit top-up…"
              }
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="event-note">Note (optional)</FieldLabel>
            <Textarea
              id="event-note"
              rows={2}
              placeholder={
                isReturn
                  ? "Tx hash, client milestone, wallet address, or breakdown…"
                  : "Invoice number, seat count, or reason for top-up…"
              }
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>

          {/* Live After-Event Impact Preview Card */}
          {simulatedMetrics ? (
            <div
              className={cn(
                "flex flex-col gap-3 rounded-xl border p-3.5 text-xs",
                isReturn
                  ? "border-success/30 bg-success/5"
                  : "border-border bg-muted/30"
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-semibold tracking-wider text-muted-foreground uppercase">
                  <TrendingUp className="size-3.5" />
                  {isReturn
                    ? "Live After-Return ROI Preview"
                    : "Updated Cost & Break-Even Preview"}
                </span>
                {flipsToPaidOff ? (
                  <Badge
                    variant="outline"
                    className="border-success/40 bg-success/10 text-success"
                  >
                    <BadgeCheck />
                    Breaks Even!
                  </Badge>
                ) : null}
              </div>

              {isReturn ? (
                <div className="grid grid-cols-3 gap-3 tabular-nums">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-muted-foreground">
                      New Total Returned
                    </span>
                    <span className="text-sm font-semibold text-success">
                      {fmtNative(simulatedMetrics.totalReturned)}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-muted-foreground">
                      New Net P&amp;L
                    </span>
                    <span
                      className={cn(
                        "text-sm font-semibold",
                        simulatedMetrics.netProfit > 0
                          ? "text-success"
                          : simulatedMetrics.netProfit < 0
                            ? "text-destructive"
                            : "text-foreground"
                      )}
                    >
                      {fmtSignedNative(simulatedMetrics.netProfit)}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-muted-foreground">
                      ROI &amp; Multiple
                    </span>
                    <span
                      className={cn(
                        "text-sm font-semibold",
                        simulatedMetrics.roiPct > 0
                          ? "text-success"
                          : simulatedMetrics.roiPct < 0
                            ? "text-destructive"
                            : "text-foreground"
                      )}
                    >
                      {privacyMode
                        ? PRIVACY_MASK
                        : `${simulatedMetrics.roiPct > 0 ? "+" : ""}${simulatedMetrics.roiPct.toFixed(1)}% · ${simulatedMetrics.multiple.toFixed(2)}x`}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-3 tabular-nums">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-muted-foreground">
                      New Total Invested
                    </span>
                    <span className="text-sm font-semibold">
                      {fmtNative(simulatedMetrics.totalInvested)}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-muted-foreground">
                      New Break-Even Target
                    </span>
                    <span className="text-sm font-semibold text-destructive">
                      {simulatedMetrics.breakEvenRemaining > 0
                        ? fmtNative(simulatedMetrics.breakEvenRemaining)
                        : "Covered"}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-muted-foreground">Updated ROI</span>
                    <span
                      className={cn(
                        "text-sm font-semibold",
                        simulatedMetrics.roiPct > 0
                          ? "text-success"
                          : simulatedMetrics.roiPct < 0
                            ? "text-destructive"
                            : "text-foreground"
                      )}
                    >
                      {privacyMode
                        ? PRIVACY_MASK
                        : `${simulatedMetrics.roiPct > 0 ? "+" : ""}${simulatedMetrics.roiPct.toFixed(1)}% · ${simulatedMetrics.multiple.toFixed(2)}x`}
                    </span>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </FieldGroup>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <InteractiveHoverButton disabled={!canSave} onClick={handleSave}>
            {isReturn ? "Log ROI Return" : "Add Cost / Renewal"}
          </InteractiveHoverButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
