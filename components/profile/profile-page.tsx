"use client"

import * as React from "react"
import Link from "next/link"
import {
  Check,
  Copy,
  ImagePlus,
  Link2,
  Plus,
  Trash2,
  Upload,
} from "@/components/icons"

import {
  AVATAR_PRESETS,
  PresetAvatar,
} from "@/components/profile/avatar-presets"
import { ProfileAvatar } from "@/components/profile/profile-avatar"
import { SocialIcon } from "@/components/profile/social-icons"
import { AppShell } from "@/components/layout/app-shell"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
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
import { Progress } from "@/components/ui/progress"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { useEntryData } from "@/lib/use-entry-data"
import { removeAvatar, uploadAvatar } from "@/lib/avatars"
import { useGoals } from "@/lib/use-goals"
import {
  formatMemberSince,
  getProfileCompletion,
  useProfile,
  validateUsername,
} from "@/lib/use-profile"
import { getEntryYear } from "@/lib/entry-math"
import type { SocialLink, UserProfile } from "@/lib/types"
import { newId } from "@/lib/id"
import { cn } from "@/lib/utils"

const TIMEZONES = [
  "Asia/Kathmandu",
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
  "Australia/Sydney",
  "UTC",
]

const SOCIAL_SUGGESTIONS = [
  "X",
  "GitHub",
  "LinkedIn",
  "Telegram",
  "Discord",
  "YouTube",
  "Instagram",
  "Reddit",
]

const BIO_LIMIT = 160

const emptySubscribe = () => () => {}

function useMounted() {
  return React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  )
}

function ProfileForm({ profile }: { profile: UserProfile }) {
  const { saveProfile } = useProfile()
  const { entries, sources } = useEntryData()
  const { goals } = useGoals()

  const [draft, setDraft] = React.useState<UserProfile>(profile)
  const [uploadError, setUploadError] = React.useState<string | null>(null)
  const [saveError, setSaveError] = React.useState<string | null>(null)
  const [uploading, setUploading] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [copied, setCopied] = React.useState(false)
  const [saved, setSaved] = React.useState(false)
  const fileInputRef = React.useRef<HTMLInputElement>(null)

  // A photo goes to Storage as soon as it is picked, so that the preview shows
  // the stored image rather than a copy of it. Anything uploaded here that is
  // not saved has to be deleted — on discard, on replace, or on unmount — so
  // abandoned uploads never leak in Storage.
  const uploadedHere = React.useRef<string[]>([])
  const savedAvatarPathRef = React.useRef<string | undefined>(
    profile.avatarPath
  )
  const mountedRef = React.useRef(true)

  React.useEffect(() => {
    savedAvatarPathRef.current = profile.avatarPath
  }, [profile.avatarPath])

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      const abandoned = uploadedHere.current.filter(
        (path) => path !== savedAvatarPathRef.current
      )
      uploadedHere.current = []
      for (const path of abandoned) void removeAvatar(path)
    }
  }, [])

  const usernameError = validateUsername(draft.username)
  const completion = getProfileCompletion(draft)
  const dirty = JSON.stringify(draft) !== JSON.stringify(profile)
  const profileUrl = `artha.app/@${draft.username || "username"}`

  function update<K extends keyof UserProfile>(key: K, value: UserProfile[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }))
    setSaved(false)
    setSaveError(null)
  }

  function updateSocial(id: string, patch: Partial<SocialLink>) {
    update(
      "socials",
      draft.socials.map((link) =>
        link.id === id ? { ...link, ...patch } : link
      )
    )
  }

  async function handleUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    setUploadError(null)
    setUploading(true)
    try {
      const path = await uploadAvatar(file)
      if (!mountedRef.current) {
        void removeAvatar(path)
        return
      }
      uploadedHere.current.push(path)
      setDraft((prev) => ({ ...prev, avatarPath: path }))
      setSaved(false)
    } catch (error) {
      if (mountedRef.current) {
        setUploadError(
          error instanceof Error ? error.message : "Could not use that image."
        )
      }
    } finally {
      if (mountedRef.current) setUploading(false)
    }
  }

  async function handleSave() {
    if (usernameError || saving || uploading) return
    setSaving(true)
    setSaveError(null)
    try {
      await saveProfile({ ...draft, email: profile.email })
      if (!mountedRef.current) return
      // Whatever was uploaded and then replaced before saving is now unreachable.
      // The photo being saved is spared; the previous one is dealt with by
      // saveProfile, which is the only place that knows what it replaced.
      const abandoned = uploadedHere.current.filter(
        (path) => path !== draft.avatarPath
      )
      savedAvatarPathRef.current = draft.avatarPath
      uploadedHere.current = []
      for (const path of abandoned) void removeAvatar(path)
      setSaved(true)
    } catch (cause) {
      if (mountedRef.current) {
        setSaveError(
          cause instanceof Error ? cause.message : "Could not save profile."
        )
        setSaved(false)
      }
    } finally {
      if (mountedRef.current) setSaving(false)
    }
  }

  /** Puts the form back to the saved profile, throwing away unsaved uploads. */
  function handleDiscard() {
    const abandoned = uploadedHere.current.filter(
      (path) => path !== savedAvatarPathRef.current
    )
    uploadedHere.current = []
    for (const path of abandoned) void removeAvatar(path)
    setDraft(profile)
  }

  async function copyProfileUrl() {
    try {
      await navigator.clipboard.writeText(`https://${profileUrl}`)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }

  const activeYears = new Set(entries.map(getEntryYear)).size
  const memberSince = formatMemberSince(draft.createdAt)

  const stats = [
    { label: "Member since", value: memberSince },
    { label: "Entries logged", value: String(entries.length) },
    { label: "Years active", value: String(activeYears) },
    { label: "Sources tracked", value: String(sources.length) },
    { label: "Goals set", value: String(goals.length) },
  ]

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
            Account
          </span>
          <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
        </div>
        <div className="flex items-center gap-2">
          {dirty ? (
            <Button variant="ghost" disabled={saving} onClick={handleDiscard}>
              Discard
            </Button>
          ) : null}
          <Button
            onClick={() => void handleSave()}
            disabled={!dirty || !!usernameError || saving || uploading}
          >
            {saving ? "Saving…" : saved && !dirty ? "Saved" : "Save changes"}
          </Button>
        </div>
      </div>

      {saveError ? (
        <p className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-destructive">
          {saveError}
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Profile photo</CardTitle>
            <CardDescription>
              Upload your own, or pick one of the built-in avatars.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <div className="flex items-center gap-4">
              <ProfileAvatar
                avatarPath={draft.avatarPath}
                avatarId={draft.avatarId}
                className="size-20 rounded-full ring-2 ring-border"
              />
              <div className="flex flex-col gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload data-icon="inline-start" />
                  {uploading ? "Uploading…" : "Upload photo"}
                </Button>
                {draft.avatarPath ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => update("avatarPath", undefined)}
                  >
                    <Trash2 data-icon="inline-start" />
                    Remove photo
                  </Button>
                ) : null}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleUpload}
                />
              </div>
            </div>

            {uploadError ? (
              <p className="text-sm text-destructive">{uploadError}</p>
            ) : null}

            <Separator />

            <div className="flex flex-col gap-3">
              <span className="flex items-center gap-1.5 text-sm font-medium">
                <ImagePlus className="size-4" />
                Built-in avatars
              </span>
              <div className="grid grid-cols-6 gap-2">
                {AVATAR_PRESETS.map((preset) => {
                  const selected =
                    !draft.avatarPath && draft.avatarId === preset.id
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-label={preset.name}
                      aria-pressed={selected}
                      onClick={() => {
                        setDraft((prev) => ({
                          ...prev,
                          avatarId: preset.id,
                          avatarPath: undefined,
                        }))
                        setSaved(false)
                      }}
                      className={cn(
                        "rounded-full ring-offset-2 ring-offset-background transition-all hover:scale-105",
                        selected ? "ring-2 ring-ring" : "ring-1 ring-border"
                      )}
                    >
                      <PresetAvatar
                        preset={preset}
                        className="size-full rounded-full"
                      />
                    </button>
                  )
                })}
              </div>
              {draft.avatarPath ? (
                <p className="text-xs text-muted-foreground">
                  Remove your photo to use one of these instead.
                </p>
              ) : null}
            </div>
          </CardContent>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Identity</CardTitle>
              <CardDescription>How you appear across Artha.</CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <Field data-invalid={usernameError ? true : undefined}>
                  <FieldLabel htmlFor="username">Username</FieldLabel>
                  <InputGroup>
                    <InputGroupAddon>
                      <InputGroupText>@</InputGroupText>
                    </InputGroupAddon>
                    <InputGroupInput
                      id="username"
                      value={draft.username}
                      aria-invalid={usernameError ? true : undefined}
                      onChange={(event) =>
                        update("username", event.target.value.toLowerCase())
                      }
                    />
                  </InputGroup>
                  {usernameError ? (
                    <p className="text-sm text-destructive">{usernameError}</p>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-muted-foreground">
                        {profileUrl}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label="Copy profile link"
                        onClick={copyProfileUrl}
                      >
                        {copied ? <Check /> : <Copy />}
                      </Button>
                    </div>
                  )}
                </Field>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="full-name">Full name</FieldLabel>
                    <Input
                      id="full-name"
                      value={draft.name}
                      onChange={(event) => update("name", event.target.value)}
                    />
                  </Field>
                  <Field data-disabled>
                    <FieldLabel htmlFor="email">Email</FieldLabel>
                    <Input
                      id="email"
                      type="email"
                      value={profile.email}
                      readOnly
                      disabled
                    />
                    <FieldDescription>
                      Verified account email. Change it in{" "}
                      <Link href="/settings">Settings → Security</Link>.
                    </FieldDescription>
                  </Field>
                </div>

                <Field>
                  <FieldLabel htmlFor="bio">Bio</FieldLabel>
                  <Input
                    id="bio"
                    maxLength={BIO_LIMIT}
                    placeholder="A line about how you invest."
                    value={draft.bio ?? ""}
                    onChange={(event) => update("bio", event.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    {(draft.bio ?? "").length}/{BIO_LIMIT}
                  </p>
                </Field>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="location">Location</FieldLabel>
                    <Input
                      id="location"
                      placeholder="City, Country"
                      value={draft.location ?? ""}
                      onChange={(event) =>
                        update("location", event.target.value)
                      }
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="timezone">Timezone</FieldLabel>
                    <Select
                      items={TIMEZONES.map((zone) => ({
                        value: zone,
                        label: zone,
                      }))}
                      value={draft.timezone ?? "UTC"}
                      onValueChange={(value) =>
                        update("timezone", value as string)
                      }
                    >
                      <SelectTrigger id="timezone">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {TIMEZONES.map((zone) => (
                            <SelectItem key={zone} value={zone}>
                              {zone}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
              </FieldGroup>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Links</CardTitle>
              <CardDescription>
                Your website and the places people can find you.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <Field>
                <FieldLabel htmlFor="website">Website</FieldLabel>
                <InputGroup>
                  <InputGroupAddon>
                    <Link2 />
                  </InputGroupAddon>
                  <InputGroupInput
                    id="website"
                    placeholder="https://yoursite.com"
                    value={draft.website ?? ""}
                    onChange={(event) => update("website", event.target.value)}
                  />
                </InputGroup>
              </Field>

              <Separator />

              {draft.socials.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No social links yet.
                </p>
              ) : (
                <div className="flex flex-col gap-3">
                  {draft.socials.map((link) => (
                    <div
                      key={link.id}
                      className="grid gap-2 sm:grid-cols-[160px_1fr_auto]"
                    >
                      {/* The logo updates as the platform is typed, so it's
                          obvious the name was recognised. */}
                      <InputGroup>
                        <InputGroupAddon>
                          <SocialIcon
                            platform={link.platform}
                            className="size-4"
                          />
                        </InputGroupAddon>
                        <InputGroupInput
                          aria-label="Platform"
                          list="social-suggestions"
                          placeholder="Platform"
                          value={link.platform}
                          onChange={(event) =>
                            updateSocial(link.id, {
                              platform: event.target.value,
                            })
                          }
                        />
                      </InputGroup>
                      <Input
                        aria-label="Profile URL"
                        placeholder="https://…"
                        value={link.url}
                        onChange={(event) =>
                          updateSocial(link.id, { url: event.target.value })
                        }
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${link.platform || "link"}`}
                        onClick={() =>
                          update(
                            "socials",
                            draft.socials.filter((item) => item.id !== link.id)
                          )
                        }
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <datalist id="social-suggestions">
                {SOCIAL_SUGGESTIONS.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>

              <Button
                variant="outline"
                className="w-fit"
                onClick={() =>
                  update("socials", [
                    ...draft.socials,
                    { id: newId(), platform: "", url: "" },
                  ])
                }
              >
                <Plus data-icon="inline-start" />
                Add social link
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Profile strength</CardTitle>
            <CardDescription>
              {completion.done} of {completion.total} details filled in.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Progress value={completion.percent} />
            <div className="flex flex-wrap gap-2">
              {completion.checks.map((check) => (
                <Badge
                  key={check.label}
                  variant={check.done ? "secondary" : "outline"}
                  className={cn(!check.done && "text-muted-foreground")}
                >
                  {check.done ? <Check /> : null}
                  {check.label}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Account snapshot</CardTitle>
            <CardDescription>
              What you have built up in Artha so far.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col divide-y">
              {stats.map((stat) => (
                <div
                  key={stat.label}
                  className="flex items-baseline justify-between gap-4 py-2 first:pt-0 last:pb-0"
                >
                  <span className="text-sm text-muted-foreground">
                    {stat.label}
                  </span>
                  <span className="text-sm font-medium tabular-nums">
                    {stat.value}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </>
  )
}

export function ProfilePage() {
  const { profile, loaded, error, retryLoadProfile } = useProfile()
  const mounted = useMounted()

  return (
    <AppShell>
      {mounted && loaded ? (
        // The form seeds its draft from this profile once, on mount, so it
        // must not mount until the real profile has arrived — otherwise the
        // fields keep the placeholder even after the account loads.
        <ProfileForm key={profile.id} profile={profile} />
      ) : mounted && error ? (
        <Card>
          <CardHeader>
            <CardTitle>Could not load profile</CardTitle>
            <CardDescription>{error}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" onClick={retryLoadProfile}>
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-64 w-full" />
        </div>
      )}
    </AppShell>
  )
}
