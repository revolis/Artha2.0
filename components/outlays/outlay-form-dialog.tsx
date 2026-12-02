"use client"

import * as React from "react"

import {
  CreatableCombobox,
  CreatableMultiCombobox,
} from "@/components/entries/creatable-combobox"
import { FilePdf, FileText, ImagePlus, Sparkles, X } from "@/components/icons"
import {
  isOutlayImageAttachment,
  OutlayAttachmentPreview,
} from "@/components/outlays/outlay-attachment-item"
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
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
  removeOutlayAttachmentObjects,
  uploadOutlayAttachment,
} from "@/lib/attachments"
import { newId } from "@/lib/id"
import { externalHref } from "@/lib/links"
import { addDaysIso, formatNativeMoney, localIsoDay, round2 } from "@/lib/loans"
import { PRIVACY_MASK } from "@/lib/money"
import { useMoney } from "@/lib/use-money"
import { CURRENCY_OPTIONS } from "@/lib/use-settings"
import type {
  Currency,
  Outlay,
  OutlayAttachment,
  OutlayBillingCycle,
  OutlayEvent,
  OutlayStatus,
} from "@/lib/types"
import { cn } from "@/lib/utils"

const STATUS_ITEMS: { value: OutlayStatus; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "paid_off", label: "Paid Off (ROI Covered)" },
  { value: "completed", label: "Completed" },
  { value: "written_off", label: "Written Off (Sunk)" },
]

const CURRENCY_CODE_ITEMS = CURRENCY_OPTIONS.map((c) => ({
  value: c.value,
  label: c.value,
}))

const CURRENCY_LOCALES: Record<Currency, string> = {
  USD: "en-US",
  NPR: "en-IN",
  INR: "en-IN",
  EUR: "de-DE",
  GBP: "en-GB",
  AED: "en-AE",
}

function round4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000
}

function formatUnitCost(
  amount: number,
  currency: Currency,
  privacy: boolean
): string {
  if (privacy) return PRIVACY_MASK
  const hasSubCent = Math.abs(amount - round2(amount)) > 1e-6
  const zeroDec = currency === "NPR" || currency === "INR"
  if (
    !hasSubCent &&
    (!zeroDec || Math.abs(amount - Math.round(amount)) <= 1e-6)
  ) {
    return formatNativeMoney(amount, currency, false)
  }
  return new Intl.NumberFormat(CURRENCY_LOCALES[currency], {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: hasSubCent ? 4 : 2,
  }).format(amount)
}

function parsePositiveNumber(text: string): number {
  const cleaned = text.replace(/[^0-9.]/g, "")
  if (!cleaned) return Number.NaN
  return Number(cleaned)
}

interface OutlayFormDialogProps {
  outlay: Outlay | null
  defaultBillingCycle?: OutlayBillingCycle
  open: boolean
  onOpenChange: (open: boolean) => void
  categoryOptions: string[]
  vendorOptions: string[]
  tagOptions: string[]
  unitOptions: string[]
  onSave: (outlay: Outlay) => void
}

export function OutlayFormDialog({
  outlay,
  defaultBillingCycle = "one-time",
  open,
  onOpenChange,
  categoryOptions,
  vendorOptions,
  tagOptions,
  unitOptions,
  onSave,
}: OutlayFormDialogProps) {
  const { displayCurrency, formatMoney, privacyMode } = useMoney()

  const [title, setTitle] = React.useState(outlay?.title ?? "")
  const [category, setCategory] = React.useState<string | null>(
    outlay?.category ?? categoryOptions[0] ?? "Side Experiments"
  )
  const [vendor, setVendor] = React.useState<string | null>(
    outlay?.vendor ?? null
  )
  const [vendorUrl, setVendorUrl] = React.useState(outlay?.vendorUrl ?? "")

  const [currency, setCurrency] = React.useState<Currency>(
    outlay?.currency ?? displayCurrency ?? "USD"
  )
  const [itemized, setItemized] = React.useState(
    Boolean(outlay?.quantity && outlay.unitCost !== undefined)
  )
  const [initialCostText, setInitialCostText] = React.useState(
    outlay ? String(outlay.initialCost) : ""
  )
  const [quantityText, setQuantityText] = React.useState(
    outlay?.quantity ? String(outlay.quantity) : ""
  )
  const [unitCostText, setUnitCostText] = React.useState(
    outlay?.unitCost !== undefined ? String(outlay.unitCost) : ""
  )
  const [unitLabel, setUnitLabel] = React.useState<string | null>(
    outlay?.unitLabel ?? null
  )

  const [billingCycle, setBillingCycle] = React.useState<OutlayBillingCycle>(
    outlay?.billingCycle ?? defaultBillingCycle
  )
  const [purchasedAt, setPurchasedAt] = React.useState(
    outlay?.purchasedAt ?? localIsoDay()
  )
  const [nextRenewalDate, setNextRenewalDate] = React.useState(
    outlay?.nextRenewalDate ?? ""
  )

  // Optional initial ROI return when creating a new outlay
  const [initialReturnText, setInitialReturnText] = React.useState("")
  const [initialReturnLabel, setInitialReturnLabel] = React.useState("")

  const [tags, setTags] = React.useState<string[]>(outlay?.tags ?? [])
  const [status, setStatus] = React.useState<OutlayStatus>(
    outlay?.status ?? "active"
  )
  const [note, setNote] = React.useState(outlay?.note ?? "")

  // Attachments (images + PDFs/docs)
  const [attachments, setAttachments] = React.useState<OutlayAttachment[]>(
    outlay?.attachments ?? []
  )
  const [attachError, setAttachError] = React.useState<string | null>(null)
  const [uploading, setUploading] = React.useState(false)
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const uploadedHere = React.useRef<string[]>([])
  const wasSaved = React.useRef(false)
  const mountedRef = React.useRef(true)

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (!wasSaved.current && uploadedHere.current.length > 0) {
        void removeOutlayAttachmentObjects(uploadedHere.current)
        uploadedHere.current = []
      }
    }
  }, [])

  const parsedInitial = parsePositiveNumber(initialCostText)
  const parsedQty = parsePositiveNumber(quantityText)
  const parsedUnitCost = parsePositiveNumber(unitCostText)
  const parsedInitialReturn = parsePositiveNumber(initialReturnText)

  const safeQty =
    Number.isFinite(parsedQty) && parsedQty > 0 ? round4(parsedQty) : 0
  const safeUnitCost =
    Number.isFinite(parsedUnitCost) && parsedUnitCost >= 0
      ? round4(parsedUnitCost)
      : 0
  const safeInitialCost = itemized
    ? safeQty > 0 &&
      unitCostText.trim().length > 0 &&
      Number.isFinite(parsedUnitCost)
      ? round2(safeQty * safeUnitCost)
      : Number.NaN
    : initialCostText.trim().length > 0 &&
        Number.isFinite(parsedInitial) &&
        parsedInitial >= 0
      ? round2(parsedInitial)
      : Number.NaN

  const hasValidCost = Number.isFinite(safeInitialCost) && safeInitialCost >= 0
  const safeInitialReturn =
    !outlay && Number.isFinite(parsedInitialReturn) && parsedInitialReturn > 0
      ? round2(parsedInitialReturn)
      : 0

  const urlInvalid =
    vendorUrl.trim().length > 0 && externalHref(vendorUrl) === null
  const renewalInvalid = Boolean(
    billingCycle !== "one-time" &&
    nextRenewalDate &&
    purchasedAt &&
    nextRenewalDate < purchasedAt
  )

  const canSave =
    Boolean(title.trim()) &&
    hasValidCost &&
    Boolean(purchasedAt) &&
    !urlInvalid &&
    !renewalInvalid &&
    !uploading

  function handleToggleItemized(next: boolean) {
    if (next && !itemized) {
      if (!quantityText.trim()) setQuantityText("1")
      if (!unitCostText.trim() && initialCostText.trim()) {
        setUnitCostText(initialCostText)
      }
    } else if (!next && itemized && Number.isFinite(safeInitialCost)) {
      setInitialCostText(String(safeInitialCost))
    }
    setItemized(next)
  }

  function applyRenewalPreset(days: number | null) {
    if (days === null) {
      setNextRenewalDate("")
      return
    }
    const base = purchasedAt || localIsoDay()
    setNextRenewalDate(addDaysIso(base, days))
  }

  async function handleAttach(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ""
    if (files.length === 0) return

    setAttachError(null)
    setUploading(true)
    const added: OutlayAttachment[] = []
    for (const file of files) {
      try {
        const uploaded = await uploadOutlayAttachment(file)
        if (!mountedRef.current) {
          if (uploaded.path) void removeOutlayAttachmentObjects([uploaded.path])
          continue
        }
        added.push(uploaded)
        if (uploaded.path) uploadedHere.current.push(uploaded.path)
      } catch (err) {
        if (mountedRef.current) {
          setAttachError(
            err instanceof Error
              ? err.message
              : "Could not upload that attachment."
          )
        }
      }
    }
    if (!mountedRef.current) return
    setUploading(false)
    if (added.length === 0) return

    setAttachments((prev) => {
      const byId = new Map(prev.map((item) => [item.id, item]))
      for (const item of added) byId.set(item.id, item)
      return [...byId.values()]
    })
  }

  function handleRemoveAttachment(target: OutlayAttachment) {
    setAttachments((prev) => prev.filter((item) => item.id !== target.id))
    if (target.path && uploadedHere.current.includes(target.path)) {
      uploadedHere.current = uploadedHere.current.filter(
        (path) => path !== target.path
      )
      void removeOutlayAttachmentObjects([target.path])
    }
  }

  function handleOpenChange(next: boolean) {
    if (!next && !wasSaved.current && uploadedHere.current.length > 0) {
      void removeOutlayAttachmentObjects(uploadedHere.current)
      uploadedHere.current = []
    }
    onOpenChange(next)
  }

  function handleSave() {
    if (!canSave || !Number.isFinite(safeInitialCost)) return
    wasSaved.current = true

    const initialEvents: OutlayEvent[] = outlay ? [...outlay.events] : []
    let resolvedStatus: OutlayStatus = outlay ? status : "active"

    if (!outlay && safeInitialReturn > 0) {
      initialEvents.unshift({
        id: newId(),
        kind: "return",
        occurredAt: `${purchasedAt}T12:00`,
        amount: safeInitialReturn,
        label: initialReturnLabel.trim() || "Initial ROI return",
      })
      if (safeInitialCost > 0 && safeInitialReturn >= safeInitialCost) {
        resolvedStatus = "paid_off"
      }
    }

    const nextOutlay: Outlay = {
      id: outlay?.id ?? newId(),
      title: title.trim(),
      category: category?.trim() || "Side Experiments",
      vendor: vendor?.trim() || undefined,
      vendorUrl: vendorUrl.trim() || undefined,
      currency,
      initialCost: safeInitialCost,
      quantity: itemized && safeQty > 0 ? safeQty : undefined,
      unitCost: itemized ? safeUnitCost : undefined,
      unitLabel: itemized ? unitLabel?.trim() || undefined : undefined,
      billingCycle,
      purchasedAt,
      nextRenewalDate:
        billingCycle !== "one-time" && nextRenewalDate
          ? nextRenewalDate
          : undefined,
      status: resolvedStatus,
      tags,
      note: note.trim() || undefined,
      events: initialEvents,
      attachments,
    }

    onSave(nextOutlay)
    onOpenChange(false)
  }

  const previewNet =
    hasValidCost && safeInitialReturn > 0
      ? round2(safeInitialReturn - safeInitialCost)
      : 0
  const previewRoiPct =
    hasValidCost && safeInitialCost > 0 && safeInitialReturn > 0
      ? round2((previewNet / safeInitialCost) * 100)
      : 0
  const previewMultiple =
    hasValidCost && safeInitialCost > 0 && safeInitialReturn > 0
      ? round2(safeInitialReturn / safeInitialCost)
      : 0

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {outlay ? "Edit Outlay" : "Log Operational Outlay"}
          </DialogTitle>
          <DialogDescription>
            Strictly isolated from your main Artha dashboard, entries,
            portfolio, and reports. Track costs, batches, subscriptions, and
            real ROI.
          </DialogDescription>
        </DialogHeader>

        <FieldGroup className="max-h-[68vh] overflow-y-auto pr-1">
          {/* 1. Title, Category, Vendor & Link */}
          <Field>
            <FieldLabel htmlFor="outlay-title">Title / Item</FieldLabel>
            <Input
              id="outlay-title"
              placeholder="e.g. Claude Max Plan, 100 Telegram Accounts, $30 KYC Doc…"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="outlay-category">Category</FieldLabel>
              <CreatableCombobox
                id="outlay-category"
                value={category}
                onValueChange={setCategory}
                options={categoryOptions}
                placeholder="Pick or create category…"
                createLabel="category"
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="outlay-vendor">
                Vendor / Platform (optional)
              </FieldLabel>
              <CreatableCombobox
                id="outlay-vendor"
                value={vendor}
                onValueChange={setVendor}
                options={vendorOptions}
                placeholder="Anthropic, Fragment, Oxylabs…"
                createLabel="vendor"
              />
            </Field>
          </div>

          <Field data-invalid={urlInvalid || undefined}>
            <FieldLabel htmlFor="outlay-vendor-url">
              Vendor / Reference URL (optional)
            </FieldLabel>
            <Input
              id="outlay-vendor-url"
              type="url"
              aria-invalid={urlInvalid || undefined}
              placeholder="https://claude.ai or invoice / provider link"
              value={vendorUrl}
              onChange={(e) => setVendorUrl(e.target.value)}
            />
            {urlInvalid ? (
              <FieldDescription className="text-destructive">
                Enter a valid http:// or https:// URL.
              </FieldDescription>
            ) : null}
          </Field>

          <Separator />

          {/* 2. Currency & Cost / Itemized Quantity × Unit Cost */}
          <div className="flex flex-col gap-3 rounded-xl border bg-muted/20 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col">
                <span className="text-sm font-medium">
                  Itemized Quantity × Unit Cost
                </span>
                <span className="text-xs text-muted-foreground">
                  Great for account batches (e.g. 100 × $1.20 / accounts),
                  proxies, or KYC docs.
                </span>
              </div>
              <Switch
                checked={itemized}
                onCheckedChange={handleToggleItemized}
              />
            </div>

            {itemized ? (
              <div className="grid gap-3 pt-1 sm:grid-cols-4">
                <Field>
                  <FieldLabel htmlFor="outlay-currency-itemized">
                    Currency
                  </FieldLabel>
                  <Select
                    items={CURRENCY_CODE_ITEMS}
                    value={currency}
                    disabled={Boolean(outlay && outlay.events.length > 0)}
                    onValueChange={(v) => setCurrency(v as Currency)}
                  >
                    <SelectTrigger
                      id="outlay-currency-itemized"
                      className="w-full"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {CURRENCY_CODE_ITEMS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  {outlay && outlay.events.length > 0 ? (
                    <FieldDescription>
                      Locked once events are logged.
                    </FieldDescription>
                  ) : null}
                </Field>

                <Field>
                  <FieldLabel htmlFor="outlay-qty">Quantity</FieldLabel>
                  <Input
                    id="outlay-qty"
                    inputMode="decimal"
                    placeholder="100"
                    value={quantityText}
                    onChange={(e) => setQuantityText(e.target.value)}
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="outlay-unit-cost">
                    Unit Cost ({currency})
                  </FieldLabel>
                  <InputGroup>
                    <InputGroupAddon>
                      <InputGroupText>{currency}</InputGroupText>
                    </InputGroupAddon>
                    <InputGroupInput
                      id="outlay-unit-cost"
                      inputMode="decimal"
                      placeholder="1.20"
                      value={unitCostText}
                      onChange={(e) => setUnitCostText(e.target.value)}
                    />
                  </InputGroup>
                </Field>

                <Field>
                  <FieldLabel htmlFor="outlay-unit-label">Unit</FieldLabel>
                  <CreatableCombobox
                    id="outlay-unit-label"
                    value={unitLabel}
                    onValueChange={setUnitLabel}
                    options={unitOptions}
                    placeholder="accounts…"
                    createLabel="unit"
                  />
                </Field>
              </div>
            ) : (
              <div className="grid gap-4 pt-1 sm:grid-cols-3">
                <Field>
                  <FieldLabel htmlFor="outlay-currency">Currency</FieldLabel>
                  <Select
                    items={CURRENCY_OPTIONS}
                    value={currency}
                    disabled={Boolean(outlay && outlay.events.length > 0)}
                    onValueChange={(v) => setCurrency(v as Currency)}
                  >
                    <SelectTrigger id="outlay-currency" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {CURRENCY_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  {outlay && outlay.events.length > 0 ? (
                    <FieldDescription>
                      Locked once events are logged.
                    </FieldDescription>
                  ) : null}
                </Field>

                <Field className="sm:col-span-2">
                  <FieldLabel htmlFor="outlay-initial-cost">
                    Initial Cost ({currency})
                  </FieldLabel>
                  <InputGroup>
                    <InputGroupAddon>
                      <InputGroupText>{currency}</InputGroupText>
                    </InputGroupAddon>
                    <InputGroupInput
                      id="outlay-initial-cost"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={initialCostText}
                      onChange={(e) => setInitialCostText(e.target.value)}
                    />
                  </InputGroup>
                </Field>
              </div>
            )}

            {hasValidCost ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2 text-xs">
                <span className="text-muted-foreground">
                  {itemized && safeQty > 0
                    ? `${safeQty} ${unitLabel || "units"} × ${formatUnitCost(safeUnitCost, currency, privacyMode)}`
                    : "Computed initial outlay"}
                </span>
                <div className="flex items-baseline gap-2 tabular-nums">
                  <span className="text-sm font-semibold">
                    {formatNativeMoney(safeInitialCost, currency, privacyMode)}
                  </span>
                  {currency !== displayCurrency && safeInitialCost > 0 ? (
                    <span className="text-[11px] text-muted-foreground">
                      ≈ {formatMoney(safeInitialCost, currency)}
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>

          {/* 3. Billing Cycle & Dates */}
          <Field>
            <FieldLabel>Billing Cycle</FieldLabel>
            <ToggleGroup
              variant="outline"
              className="w-full flex-wrap sm:flex-nowrap"
              value={[billingCycle]}
              onValueChange={(value: string[]) => {
                if (value[0]) {
                  setBillingCycle(value[0] as OutlayBillingCycle)
                }
              }}
            >
              <ToggleGroupItem value="one-time" className="flex-1">
                One-time
              </ToggleGroupItem>
              <ToggleGroupItem value="monthly" className="flex-1">
                Monthly
              </ToggleGroupItem>
              <ToggleGroupItem value="yearly" className="flex-1">
                Yearly
              </ToggleGroupItem>
              <ToggleGroupItem value="custom" className="flex-1">
                Custom
              </ToggleGroupItem>
            </ToggleGroup>
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="outlay-purchased-at">
                Purchase Date
              </FieldLabel>
              <Input
                id="outlay-purchased-at"
                type="date"
                value={purchasedAt}
                onChange={(e) => setPurchasedAt(e.target.value)}
              />
            </Field>

            {billingCycle !== "one-time" ? (
              <Field data-invalid={renewalInvalid || undefined}>
                <FieldLabel htmlFor="outlay-next-renewal">
                  Next Renewal Date (optional)
                </FieldLabel>
                <Input
                  id="outlay-next-renewal"
                  type="date"
                  aria-invalid={renewalInvalid || undefined}
                  value={nextRenewalDate}
                  onChange={(e) => setNextRenewalDate(e.target.value)}
                />
                {renewalInvalid ? (
                  <FieldDescription className="text-destructive">
                    Renewal date cannot be earlier than purchase date.
                  </FieldDescription>
                ) : null}
              </Field>
            ) : null}
          </div>

          {billingCycle !== "one-time" ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">
                Quick renewal:
              </span>
              {[
                { label: "+30d", days: 30 },
                { label: "+90d", days: 90 },
                { label: "+1y", days: 365 },
                { label: "Clear", days: null },
              ].map((preset) => (
                <Button
                  key={preset.label}
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => applyRenewalPreset(preset.days)}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          ) : null}

          {/* 4. Quick Initial ROI Return (Create mode only) */}
          {!outlay ? (
            <>
              <Separator />
              <div className="flex flex-col gap-3 rounded-xl border bg-muted/20 p-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  <Sparkles className="size-3.5" />
                  Already made ROI back? (optional)
                </div>
                <p className="text-xs text-muted-foreground">
                  Log an initial return right now — e.g. an airdrop claim,
                  client gig revenue from an AI tool, or resold batch.
                </p>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="outlay-init-return">
                      Initial Return ({currency})
                    </FieldLabel>
                    <InputGroup>
                      <InputGroupAddon>
                        <InputGroupText>{currency}</InputGroupText>
                      </InputGroupAddon>
                      <InputGroupInput
                        id="outlay-init-return"
                        inputMode="decimal"
                        placeholder="0.00"
                        value={initialReturnText}
                        onChange={(e) => setInitialReturnText(e.target.value)}
                      />
                    </InputGroup>
                  </Field>

                  <Field>
                    <FieldLabel htmlFor="outlay-init-return-label">
                      Return Source / Label
                    </FieldLabel>
                    <Input
                      id="outlay-init-return-label"
                      placeholder="e.g. Airdrop payout, Client gig…"
                      value={initialReturnLabel}
                      onChange={(e) => setInitialReturnLabel(e.target.value)}
                    />
                  </Field>
                </div>

                {hasValidCost && safeInitialReturn > 0 ? (
                  <div className="grid grid-cols-3 gap-2 rounded-lg border bg-background p-3 text-xs tabular-nums">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-muted-foreground">Net P&amp;L</span>
                      <span
                        className={cn(
                          "font-semibold",
                          previewNet > 0
                            ? "text-success"
                            : previewNet < 0
                              ? "text-destructive"
                              : "text-foreground"
                        )}
                      >
                        {privacyMode
                          ? PRIVACY_MASK
                          : `${previewNet > 0 ? "+" : previewNet < 0 ? "−" : ""}${formatNativeMoney(
                              Math.abs(previewNet),
                              currency,
                              false
                            )}`}
                      </span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-muted-foreground">ROI %</span>
                      <span
                        className={cn(
                          "font-semibold",
                          previewRoiPct > 0
                            ? "text-success"
                            : previewRoiPct < 0
                              ? "text-destructive"
                              : "text-foreground"
                        )}
                      >
                        {privacyMode
                          ? PRIVACY_MASK
                          : `${previewRoiPct > 0 ? "+" : ""}${previewRoiPct.toFixed(1)}%`}
                      </span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-muted-foreground">Multiple</span>
                      <span className="font-semibold">
                        {privacyMode
                          ? PRIVACY_MASK
                          : `${previewMultiple.toFixed(2)}x`}
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>
            </>
          ) : null}

          <Separator />

          {/* 5. Tags, Status (Edit mode) & Notes */}
          <div className={cn("grid gap-4", outlay ? "sm:grid-cols-2" : "")}>
            <Field>
              <FieldLabel htmlFor="outlay-tags">Tags (optional)</FieldLabel>
              <CreatableMultiCombobox
                id="outlay-tags"
                values={tags}
                onValuesChange={setTags}
                options={tagOptions}
                placeholder="ai, farming, kyc, experiment…"
                createLabel="tag"
              />
            </Field>

            {outlay ? (
              <Field>
                <FieldLabel htmlFor="outlay-status">Status</FieldLabel>
                <Select
                  items={STATUS_ITEMS}
                  value={status}
                  onValueChange={(v) => setStatus(v as OutlayStatus)}
                >
                  <SelectTrigger id="outlay-status" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {STATUS_ITEMS.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
          </div>

          <Field>
            <FieldLabel htmlFor="outlay-note">Notes (optional)</FieldLabel>
            <Textarea
              id="outlay-note"
              rows={3}
              placeholder="Account batch details, proxy provider info, strategy, or ROI expectation…"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>

          <Separator />

          {/* 6. Supporting Receipts & Documents */}
          <Field>
            <FieldLabel>Receipts &amp; Proof (Images &amp; PDFs)</FieldLabel>
            <FieldDescription>
              Attach invoices, subscription receipts, crypto tx screenshots, or
              verification PDFs (up to 10 MB each, stored privately).
            </FieldDescription>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                <ImagePlus data-icon="inline-start" />
                {uploading ? "Uploading…" : "Attach receipts or PDFs"}
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,.pdf,.doc,.docx"
                multiple
                className="hidden"
                onChange={handleAttach}
              />
            </div>

            {attachError ? (
              <p className="text-xs text-destructive">{attachError}</p>
            ) : null}

            {attachments.length > 0 ? (
              <div className="flex flex-wrap gap-2 pt-1">
                {attachments.map((item) => {
                  const isImg = isOutlayImageAttachment(item)
                  const isPdf =
                    item.mimeType === "application/pdf" ||
                    /\.pdf$/i.test(item.name)
                  return (
                    <div
                      key={item.id}
                      className="group relative flex h-16 items-center overflow-hidden rounded-lg border bg-muted/40"
                    >
                      {isImg ? (
                        <div className="size-16">
                          <OutlayAttachmentPreview
                            item={item}
                            className="size-full object-cover"
                          />
                        </div>
                      ) : (
                        <div className="flex max-w-44 items-center gap-2 px-3 pr-7">
                          {isPdf ? (
                            <FilePdf className="size-4 shrink-0 text-muted-foreground" />
                          ) : (
                            <FileText className="size-4 shrink-0 text-muted-foreground" />
                          )}
                          <span className="truncate text-xs">{item.name}</span>
                        </div>
                      )}
                      <button
                        type="button"
                        aria-label={`Remove ${item.name}`}
                        onClick={() => handleRemoveAttachment(item)}
                        className="absolute top-0.5 right-0.5 flex size-5 items-center justify-center rounded-md bg-background/90 text-muted-foreground transition-opacity hover:text-foreground"
                      >
                        <X className="size-3" />
                      </button>
                    </div>
                  )
                })}
              </div>
            ) : null}
          </Field>
        </FieldGroup>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenChange(false)}
          >
            Cancel
          </Button>
          <InteractiveHoverButton disabled={!canSave} onClick={handleSave}>
            {outlay ? "Save Changes" : "Save Outlay"}
          </InteractiveHoverButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
