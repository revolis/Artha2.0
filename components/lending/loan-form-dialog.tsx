"use client"

import * as React from "react"

import {
  AlarmClock,
  ArrowDownLeft,
  ArrowUpRight,
  FilePdf,
  FileText,
  ImagePlus,
  Quote,
  Sparkles,
  X,
} from "@/components/icons"
import { CreatableCombobox } from "@/components/entries/creatable-combobox"
import {
  isImageAttachment,
  LoanAttachmentPreview,
} from "@/components/lending/loan-attachment-item"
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
  removeLoanAttachmentObjects,
  uploadLoanAttachment,
} from "@/lib/attachments"
import { newId } from "@/lib/id"
import {
  addDaysIso,
  computeInterestForSpan,
  daysBetween,
  draftFormalAgreement,
  formatNativeMoney,
  localIsoDay,
  round2,
} from "@/lib/loans"
import { useMoney } from "@/lib/use-money"
import { CURRENCY_OPTIONS } from "@/lib/use-settings"
import type {
  Currency,
  Loan,
  LoanAttachment,
  LoanDirection,
  LoanInterestPeriod,
  LoanInterestType,
  LoanStatus,
  LoanTerm,
} from "@/lib/types"

const PERIOD_ITEMS: { value: LoanInterestPeriod; label: string }[] = [
  { value: "monthly", label: "Per month (e.g. 1.5%/mo)" },
  { value: "annual", label: "Per year (e.g. 12%/yr)" },
]

const REMINDER_DAYS_ITEMS = [
  { value: "0", label: "On due date only" },
  { value: "1", label: "1 day before due" },
  { value: "3", label: "3 days before due" },
  { value: "7", label: "7 days before due" },
  { value: "14", label: "14 days before due" },
  { value: "30", label: "30 days before due" },
]

const MONTHLY_DAY_ITEMS = [
  { value: "none", label: "No recurring day" },
  ...Array.from({ length: 28 }, (_, idx) => {
    const day = idx + 1
    const suffix =
      day === 1 || day === 21
        ? "st"
        : day === 2 || day === 22
          ? "nd"
          : day === 3 || day === 23
            ? "rd"
            : "th"
    return { value: String(day), label: `${day}${suffix} of every month` }
  }),
]

const STATUS_ITEMS: { value: LoanStatus; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "partially_paid", label: "Partially paid" },
  { value: "settled", label: "Settled" },
  { value: "forgiven", label: "Forgiven / waived" },
  { value: "defaulted", label: "Defaulted / disputed" },
]

interface LoanFormDialogProps {
  loan: Loan | null
  defaultDirection?: LoanDirection
  open: boolean
  onOpenChange: (open: boolean) => void
  counterpartyOptions: string[]
  purposeOptions: string[]
  relationOptions: string[]
  paymentMethodOptions: string[]
  onSave: (loan: Loan) => void
}

export function LoanFormDialog({
  loan,
  defaultDirection = "lent",
  open,
  onOpenChange,
  counterpartyOptions,
  purposeOptions,
  relationOptions,
  paymentMethodOptions,
  onSave,
}: LoanFormDialogProps) {
  const { displayCurrency, formatMoney, privacyMode } = useMoney()

  const [direction, setDirection] = React.useState<LoanDirection>(
    loan?.direction ?? defaultDirection
  )
  const [term, setTerm] = React.useState<LoanTerm>(loan?.term ?? "short-term")
  const [counterpartyName, setCounterpartyName] = React.useState<string | null>(
    loan?.counterpartyName ?? null
  )
  const [counterpartyContact, setCounterpartyContact] = React.useState(
    loan?.counterpartyContact ?? ""
  )
  const [counterpartyRelation, setCounterpartyRelation] = React.useState<
    string | null
  >(loan?.counterpartyRelation ?? null)
  const [purpose, setPurpose] = React.useState<string | null>(
    loan?.purpose ?? null
  )
  const [paymentMethod, setPaymentMethod] = React.useState<string | null>(
    loan?.paymentMethod ?? null
  )
  const [currency, setCurrency] = React.useState<Currency>(
    loan?.currency ?? displayCurrency ?? "NPR"
  )
  const [principalText, setPrincipalText] = React.useState(
    loan ? String(loan.principal) : ""
  )
  const [interestType, setInterestType] = React.useState<LoanInterestType>(
    loan?.interestType ?? "none"
  )
  const [interestRateText, setInterestRateText] = React.useState(
    loan && loan.interestRate > 0 ? String(loan.interestRate) : ""
  )
  const [interestPeriod, setInterestPeriod] =
    React.useState<LoanInterestPeriod>(loan?.interestPeriod ?? "monthly")
  const [flatInterestText, setFlatInterestText] = React.useState(
    loan && loan.flatInterestAmount > 0 ? String(loan.flatInterestAmount) : ""
  )
  const [startDate, setStartDate] = React.useState(
    loan?.startDate ?? localIsoDay()
  )
  const [dueDate, setDueDate] = React.useState(loan?.dueDate ?? "")
  const [status, setStatus] = React.useState<LoanStatus>(
    loan?.status ?? "active"
  )

  // Agreement & extra legal/personal context
  const [agreementText, setAgreementText] = React.useState(
    loan?.agreementText ?? ""
  )
  const [agreementDate, setAgreementDate] = React.useState(
    loan?.agreementDate ?? loan?.startDate ?? localIsoDay()
  )
  const [witnessName, setWitnessName] = React.useState(loan?.witnessName ?? "")
  const [collateralNote, setCollateralNote] = React.useState(
    loan?.collateralNote ?? ""
  )
  const [note, setNote] = React.useState(loan?.note ?? "")

  // Email & specific-day alert schedule
  const [includeInMonthlyDigest, setIncludeInMonthlyDigest] = React.useState(
    loan?.includeInMonthlyDigest ?? true
  )
  const [reminderEnabled, setReminderEnabled] = React.useState(
    loan?.reminderEnabled ?? true
  )
  const [reminderDaysBefore, setReminderDaysBefore] = React.useState(
    String(loan?.reminderDaysBefore ?? 3)
  )
  const [reminderDate, setReminderDate] = React.useState(
    loan?.reminderDate ?? ""
  )
  const [monthlyReminderDay, setMonthlyReminderDay] = React.useState(
    loan?.monthlyReminderDay ? String(loan.monthlyReminderDay) : "none"
  )

  // Attachments (images + PDFs)
  const [attachments, setAttachments] = React.useState<LoanAttachment[]>(
    loan?.attachments ?? []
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
        void removeLoanAttachmentObjects(uploadedHere.current)
        uploadedHere.current = []
      }
    }
  }, [])

  const principal = Number(principalText.replace(/[^0-9.]/g, ""))
  const safePrincipal =
    Number.isFinite(principal) && principal > 0 ? round2(principal) : 0
  const interestRateRaw = interestRateText.replace(/[^0-9.]/g, "")
  const interestRate = interestRateRaw ? Number(interestRateRaw) : 0
  const rateInBounds =
    Number.isFinite(interestRate) && interestRate >= 0 && interestRate <= 1000
  const safeRate = rateInBounds ? interestRate : 0
  const flatInterestRaw = flatInterestText.replace(/[^0-9.]/g, "")
  const flatInterest = flatInterestRaw ? Number(flatInterestRaw) : 0
  const flatInBounds = Number.isFinite(flatInterest) && flatInterest >= 0
  const safeFlat = flatInBounds ? round2(flatInterest) : 0

  const dateInvalid = Boolean(dueDate && startDate && dueDate < startDate)
  const interestValid =
    interestType === "none" ||
    (interestType === "flat" ? flatInBounds : rateInBounds)

  const canSave =
    Boolean(counterpartyName?.trim()) &&
    safePrincipal > 0 &&
    Boolean(startDate) &&
    !dateInvalid &&
    interestValid &&
    !uploading

  // Live interest & payoff projection preview
  const spanDays = dueDate
    ? Math.max(0, daysBetween(startDate, dueDate))
    : interestPeriod === "monthly"
      ? 30
      : 365

  const previewInterest = computeInterestForSpan(
    safePrincipal,
    interestType,
    safeRate,
    interestPeriod,
    safeFlat,
    spanDays
  )
  const previewTotal = round2(safePrincipal + previewInterest)

  function applyDurationPreset(days: number | null) {
    if (days === null) {
      setDueDate("")
      return
    }
    const base = startDate || localIsoDay()
    setDueDate(addDaysIso(base, days))
    setTerm(days > 90 ? "long-term" : "short-term")
  }

  function handleDraftAgreement() {
    const drafted = draftFormalAgreement({
      direction,
      counterpartyName: counterpartyName ?? "",
      currency,
      principal: safePrincipal,
      interestType,
      interestRate: safeRate,
      interestPeriod,
      flatInterestAmount: safeFlat,
      term,
      purpose: purpose ?? undefined,
      paymentMethod: paymentMethod ?? undefined,
      startDate,
      dueDate: dueDate || undefined,
      witnessName: witnessName || undefined,
      collateralNote: collateralNote || undefined,
    })
    setAgreementText(drafted)
    if (!agreementDate) setAgreementDate(startDate)
  }

  async function handleAttach(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ""
    if (files.length === 0) return

    setAttachError(null)
    setUploading(true)
    const added: LoanAttachment[] = []
    for (const file of files) {
      try {
        const uploaded = await uploadLoanAttachment(file)
        if (!mountedRef.current) {
          if (uploaded.path) void removeLoanAttachmentObjects([uploaded.path])
          continue
        }
        added.push(uploaded)
        if (uploaded.path) uploadedHere.current.push(uploaded.path)
      } catch (error) {
        if (mountedRef.current) {
          setAttachError(
            error instanceof Error
              ? error.message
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

  function handleRemoveAttachment(target: LoanAttachment) {
    setAttachments((prev) => prev.filter((item) => item.id !== target.id))
    if (target.path && uploadedHere.current.includes(target.path)) {
      uploadedHere.current = uploadedHere.current.filter(
        (path) => path !== target.path
      )
      void removeLoanAttachmentObjects([target.path])
    }
  }

  function handleOpenChange(next: boolean) {
    if (!next && !wasSaved.current && uploadedHere.current.length > 0) {
      void removeLoanAttachmentObjects(uploadedHere.current)
      uploadedHere.current = []
    }
    onOpenChange(next)
  }

  function handleSave() {
    if (!canSave || !counterpartyName) return
    wasSaved.current = true

    const nextLoan: Loan = {
      id: loan?.id ?? newId(),
      direction,
      counterpartyName: counterpartyName.trim(),
      counterpartyContact: counterpartyContact.trim() || undefined,
      counterpartyRelation: counterpartyRelation?.trim() || undefined,
      term,
      purpose: purpose?.trim() || undefined,
      paymentMethod: paymentMethod?.trim() || undefined,
      currency,
      principal: safePrincipal,
      interestType,
      interestRate:
        interestType === "simple" || interestType === "compound" ? safeRate : 0,
      interestPeriod,
      flatInterestAmount: interestType === "flat" ? safeFlat : 0,
      startDate,
      dueDate: dueDate || undefined,
      settledAt:
        status === "settled" || status === "forgiven" || status === "defaulted"
          ? (loan?.settledAt ?? localIsoDay())
          : undefined,
      status,
      agreementText: agreementText.trim() || undefined,
      agreementDate: agreementDate || undefined,
      witnessName: witnessName.trim() || undefined,
      collateralNote: collateralNote.trim() || undefined,
      note: note.trim() || undefined,
      reminderEnabled,
      reminderDaysBefore: Number(reminderDaysBefore) || 0,
      reminderDate: reminderDate || undefined,
      monthlyReminderDay:
        monthlyReminderDay !== "none" ? Number(monthlyReminderDay) : undefined,
      includeInMonthlyDigest,
      lastRemindedOn: loan?.lastRemindedOn,
      repayments: loan?.repayments ?? [],
      attachments,
    }

    onSave(nextLoan)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {loan ? "Edit Borrow & Lend agreement" : "New Borrow & Lend record"}
          </DialogTitle>
          <DialogDescription>
            Log money lent out or borrowed, exact agreement words, interest
            terms, email reminders, and proof attachments.
          </DialogDescription>
        </DialogHeader>

        <FieldGroup className="max-h-[68vh] overflow-y-auto pr-1">
          {/* 1. Direction & Term */}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel>Direction</FieldLabel>
              <ToggleGroup
                variant="outline"
                value={[direction]}
                onValueChange={(value: string[]) => {
                  if (value[0]) setDirection(value[0] as LoanDirection)
                }}
              >
                <ToggleGroupItem value="lent" className="flex-1">
                  <ArrowUpRight className="text-success" />
                  Lent Out
                </ToggleGroupItem>
                <ToggleGroupItem value="borrowed" className="flex-1">
                  <ArrowDownLeft className="text-destructive" />
                  Borrowed
                </ToggleGroupItem>
              </ToggleGroup>
              <FieldDescription>
                {direction === "lent"
                  ? "Someone asked you for money; they will repay you."
                  : "You borrowed money from someone; you will repay them."}
              </FieldDescription>
            </Field>

            <Field>
              <FieldLabel>Term</FieldLabel>
              <ToggleGroup
                variant="outline"
                value={[term]}
                onValueChange={(value: string[]) => {
                  if (value[0]) setTerm(value[0] as LoanTerm)
                }}
              >
                <ToggleGroupItem value="short-term" className="flex-1">
                  Short-term
                </ToggleGroupItem>
                <ToggleGroupItem value="long-term" className="flex-1">
                  Long-term
                </ToggleGroupItem>
              </ToggleGroup>
              <FieldDescription>
                Short-term for quick help; long-term for structured loans.
              </FieldDescription>
            </Field>
          </div>

          <Separator />

          {/* 2. Counterparty & Purpose */}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="loan-counterparty">
                {direction === "lent" ? "Borrower (Person)" : "Lender (Person)"}
              </FieldLabel>
              <CreatableCombobox
                id="loan-counterparty"
                value={counterpartyName}
                onValueChange={setCounterpartyName}
                options={counterpartyOptions}
                placeholder="Type name or pick existing…"
                createLabel="person"
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="loan-relation">Relationship</FieldLabel>
              <CreatableCombobox
                id="loan-relation"
                value={counterpartyRelation}
                onValueChange={setCounterpartyRelation}
                options={relationOptions}
                placeholder="Friend, Family, Business…"
                createLabel="relation"
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="loan-contact">Contact (optional)</FieldLabel>
              <Input
                id="loan-contact"
                placeholder="+977-98… / @handle"
                value={counterpartyContact}
                onChange={(e) => setCounterpartyContact(e.target.value)}
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="loan-purpose">Purpose</FieldLabel>
              <CreatableCombobox
                id="loan-purpose"
                value={purpose}
                onValueChange={setPurpose}
                options={purposeOptions}
                placeholder="Medical, rent, business…"
                createLabel="purpose"
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="loan-method">Payment method</FieldLabel>
              <CreatableCombobox
                id="loan-method"
                value={paymentMethod}
                onValueChange={setPaymentMethod}
                options={paymentMethodOptions}
                placeholder="Cash, Bank, eSewa…"
                createLabel="method"
              />
            </Field>
          </div>

          <Separator />

          {/* 3. Principal, Currency, Dates & Interest */}
          <div className="grid gap-4 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="loan-currency">Currency</FieldLabel>
              <Select
                items={CURRENCY_OPTIONS}
                value={currency}
                disabled={Boolean(loan && loan.repayments.length > 0)}
                onValueChange={(v) => setCurrency(v as Currency)}
              >
                <SelectTrigger id="loan-currency">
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
              {loan && loan.repayments.length > 0 ? (
                <FieldDescription>
                  Locked once repayments are recorded.
                </FieldDescription>
              ) : null}
            </Field>

            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="loan-principal">
                Principal Amount ({currency})
              </FieldLabel>
              <InputGroup>
                <InputGroupAddon>
                  <InputGroupText>{currency}</InputGroupText>
                </InputGroupAddon>
                <InputGroupInput
                  id="loan-principal"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={principalText}
                  onChange={(e) => setPrincipalText(e.target.value)}
                />
              </InputGroup>
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="loan-start-date">
                {direction === "lent" ? "Date Given" : "Date Taken"}
              </FieldLabel>
              <Input
                id="loan-start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </Field>

            <Field data-invalid={dateInvalid || undefined}>
              <FieldLabel htmlFor="loan-due-date">
                Expected Return Date (optional)
              </FieldLabel>
              <Input
                id="loan-due-date"
                type="date"
                aria-invalid={dateInvalid || undefined}
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
              {dateInvalid ? (
                <FieldDescription className="text-destructive">
                  Return date cannot be earlier than start date.
                </FieldDescription>
              ) : null}
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted-foreground">Quick term:</span>
            {[
              { label: "+7d", days: 7 },
              { label: "+30d", days: 30 },
              { label: "+90d", days: 90 },
              { label: "+6m", days: 180 },
              { label: "+1y", days: 365 },
              { label: "Open-ended", days: null },
            ].map((preset) => (
              <Button
                key={preset.label}
                type="button"
                variant="outline"
                size="xs"
                onClick={() => applyDurationPreset(preset.days)}
              >
                {preset.label}
              </Button>
            ))}
          </div>

          <Field>
            <FieldLabel>Interest Terms</FieldLabel>
            <ToggleGroup
              variant="outline"
              value={[interestType]}
              onValueChange={(value: string[]) => {
                if (value[0]) setInterestType(value[0] as LoanInterestType)
              }}
            >
              <ToggleGroupItem value="none">No Interest (0%)</ToggleGroupItem>
              <ToggleGroupItem value="simple">Simple</ToggleGroupItem>
              <ToggleGroupItem value="compound">Compound</ToggleGroupItem>
              <ToggleGroupItem value="flat">Fixed Amount</ToggleGroupItem>
            </ToggleGroup>
          </Field>

          {interestType === "simple" || interestType === "compound" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="loan-rate">Interest Rate (%)</FieldLabel>
                <InputGroup>
                  <InputGroupInput
                    id="loan-rate"
                    inputMode="decimal"
                    placeholder={interestPeriod === "monthly" ? "1.5" : "12"}
                    value={interestRateText}
                    onChange={(e) => setInterestRateText(e.target.value)}
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupText>%</InputGroupText>
                  </InputGroupAddon>
                </InputGroup>
              </Field>

              <Field>
                <FieldLabel htmlFor="loan-period">Rate Basis</FieldLabel>
                <Select
                  items={PERIOD_ITEMS}
                  value={interestPeriod}
                  onValueChange={(v) =>
                    setInterestPeriod(v as LoanInterestPeriod)
                  }
                >
                  <SelectTrigger id="loan-period">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {PERIOD_ITEMS.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </div>
          ) : null}

          {interestType === "flat" ? (
            <Field>
              <FieldLabel htmlFor="loan-flat-interest">
                Fixed Agreed Interest ({currency})
              </FieldLabel>
              <InputGroup>
                <InputGroupAddon>
                  <InputGroupText>{currency}</InputGroupText>
                </InputGroupAddon>
                <InputGroupInput
                  id="loan-flat-interest"
                  inputMode="decimal"
                  placeholder="e.g. 5000"
                  value={flatInterestText}
                  onChange={(e) => setFlatInterestText(e.target.value)}
                />
              </InputGroup>
            </Field>
          ) : null}

          {safePrincipal > 0 ? (
            <div className="grid grid-cols-3 gap-3 rounded-xl border bg-muted/30 p-3.5 text-xs">
              <div className="flex flex-col gap-0.5">
                <span className="text-muted-foreground">Principal</span>
                <span className="text-sm font-semibold tabular-nums">
                  {formatNativeMoney(safePrincipal, currency, privacyMode)}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-muted-foreground">
                  {dueDate
                    ? `Interest (${spanDays}d)`
                    : interestPeriod === "monthly"
                      ? "Est. (1 month)"
                      : "Est. (1 year)"}
                </span>
                <span className="text-sm font-semibold tabular-nums">
                  {formatNativeMoney(previewInterest, currency, privacyMode)}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-muted-foreground">Total expected</span>
                <span className="text-sm font-semibold tabular-nums">
                  {formatNativeMoney(previewTotal, currency, privacyMode)}
                </span>
                {currency !== displayCurrency ? (
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    ≈ {formatMoney(previewTotal, currency)}
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}

          {loan ? (
            <Field>
              <FieldLabel htmlFor="loan-status">Status</FieldLabel>
              <Select
                items={STATUS_ITEMS}
                value={status}
                onValueChange={(v) => setStatus(v as LoanStatus)}
              >
                <SelectTrigger id="loan-status">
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

          <Separator />

          {/* 4. Exact Verbatim Agreement */}
          <Field>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <FieldLabel
                htmlFor="loan-agreement"
                className="flex items-center gap-1.5"
              >
                <Quote className="size-3.5 text-muted-foreground" />
                Exact Agreement Words
              </FieldLabel>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={handleDraftAgreement}
              >
                <Sparkles data-icon="inline-start" />
                Draft formal wording
              </Button>
            </div>
            <Textarea
              id="loan-agreement"
              rows={4}
              placeholder="Write the exact words agreed upon (e.g., currency, payback schedule, late-fee terms, verbal or WhatsApp confirmation)…"
              value={agreementText}
              onChange={(e) => setAgreementText(e.target.value)}
            />
            <FieldDescription>
              Saved verbatim and included in printable IOU statements and email
              reminder alerts.
            </FieldDescription>
          </Field>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="loan-agreement-date">
                Agreement Date
              </FieldLabel>
              <Input
                id="loan-agreement-date"
                type="date"
                value={agreementDate}
                onChange={(e) => setAgreementDate(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="loan-witness">
                Witness / Guarantor
              </FieldLabel>
              <Input
                id="loan-witness"
                placeholder="Optional name"
                value={witnessName}
                onChange={(e) => setWitnessName(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="loan-collateral">
                Collateral / Security
              </FieldLabel>
              <Input
                id="loan-collateral"
                placeholder="Cheque, asset, none…"
                value={collateralNote}
                onChange={(e) => setCollateralNote(e.target.value)}
              />
            </Field>
          </div>

          <Field>
            <FieldLabel htmlFor="loan-note">Private Note (optional)</FieldLabel>
            <Input
              id="loan-note"
              placeholder="Personal reminder or context not part of the agreement"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>

          <Separator />

          {/* 5. Monthly Email & Specific-Day Reminders */}
          <div className="flex flex-col gap-3.5 rounded-xl border bg-muted/20 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              <AlarmClock className="size-3.5" />
              Email &amp; In-App Alert Schedule
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="flex flex-col">
                <span className="text-sm font-medium">
                  Include in Monthly Email Statement
                </span>
                <span className="text-xs text-muted-foreground">
                  Summarizes this open agreement in your 1st-of-month Artha
                  email.
                </span>
              </div>
              <Switch
                checked={includeInMonthlyDigest}
                onCheckedChange={setIncludeInMonthlyDigest}
              />
            </div>

            <div className="flex items-center justify-between gap-4 border-t pt-3">
              <div className="flex flex-col">
                <span className="text-sm font-medium">
                  Specific-Day &amp; Due-Date Alerts
                </span>
                <span className="text-xs text-muted-foreground">
                  Send targeted email &amp; bell alerts on exact dates, monthly
                  check-ins, or before maturity.
                </span>
              </div>
              <Switch
                checked={reminderEnabled}
                onCheckedChange={setReminderEnabled}
              />
            </div>

            {reminderEnabled ? (
              <div className="grid gap-3 pt-1 sm:grid-cols-3">
                <Field>
                  <FieldLabel htmlFor="loan-reminder-date">
                    Specific Alert Date
                  </FieldLabel>
                  <Input
                    id="loan-reminder-date"
                    type="date"
                    value={reminderDate}
                    onChange={(e) => setReminderDate(e.target.value)}
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="loan-monthly-day">
                    Monthly Alert Day
                  </FieldLabel>
                  <Select
                    items={MONTHLY_DAY_ITEMS}
                    value={monthlyReminderDay}
                    onValueChange={(v) => setMonthlyReminderDay(v ?? "none")}
                  >
                    <SelectTrigger id="loan-monthly-day">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {MONTHLY_DAY_ITEMS.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>

                <Field>
                  <FieldLabel htmlFor="loan-days-before">
                    Before Due Date
                  </FieldLabel>
                  <Select
                    items={REMINDER_DAYS_ITEMS}
                    value={reminderDaysBefore}
                    onValueChange={(v) => setReminderDaysBefore(v ?? "3")}
                  >
                    <SelectTrigger id="loan-days-before">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {REMINDER_DAYS_ITEMS.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
            ) : null}
          </div>

          <Separator />

          {/* 6. Supporting Attachments */}
          <Field>
            <FieldLabel>Supporting Attachments (Images &amp; PDFs)</FieldLabel>
            <FieldDescription>
              Attach bank/eSewa/Khalti receipts, signed paper IOUs, cheques, or
              PDF agreements (up to 10 MB each, stored privately).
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
                {uploading ? "Uploading…" : "Attach photos or PDFs"}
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
                  const isImg = isImageAttachment(item)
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
                          <LoanAttachmentPreview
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
          <InteractiveHoverButton onClick={() => handleOpenChange(false)}>
            Cancel
          </InteractiveHoverButton>
          <InteractiveHoverButton disabled={!canSave} onClick={handleSave}>
            {loan ? "Save Changes" : "Save Agreement"}
          </InteractiveHoverButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
