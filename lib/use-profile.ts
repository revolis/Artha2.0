"use client"

// The profile, from the database. Created alongside the account by the
// on_auth_user_created trigger, so a signed-in user always has one.
//
// Social links live in their own table but belong to the profile as far as the
// UI is concerned, so they are loaded and saved together. The set is small and
// reordering matters, so a save replaces them wholesale rather than diffing.

import * as React from "react"

import { removeAvatar } from "@/lib/avatars"
import { profileFromRow, profileToRow } from "@/lib/data/mappers"
import {
  createClient,
  hasSignedInUser,
  sessionReady,
} from "@/lib/supabase/client"
import type { UserProfile } from "@/lib/types"

/**
 * What the app shows before a profile has loaded, and what a signed-out
 * visitor gets on the public pages.
 *
 * Blank on purpose. This used to be `mockUser` from the design phase, which
 * meant an anonymous visitor to /contact found the owner's real email address
 * already filled into the reply-to box.
 */
const BLANK: UserProfile = {
  id: "",
  username: "",
  name: "",
  email: "",
  socials: [],
  createdAt: "",
}

/**
 * The profile and whether it has actually arrived yet.
 *
 * The `loaded` flag matters because forms seed their draft from the profile
 * once, when they mount. Under localStorage the profile was there on the first
 * client render, so that was safe. Coming from the network it is not: a form
 * that mounts too early keeps the placeholder for good. Screens with a draft
 * wait for this flag before rendering.
 */
interface ProfileState {
  profile: UserProfile
  loaded: boolean
  error: string | null
}

// One frozen object per state, so useSyncExternalStore sees a stable
// reference between changes instead of a fresh object every render.
const EMPTY: ProfileState = { profile: BLANK, loaded: false, error: null }

let cache: ProfileState = EMPTY
let generation = 0
let mutationSeq = 0
let pendingWrites = 0
let needsResync = false
let writeQueue: Promise<void> = Promise.resolve()
let inFlight: Promise<void> | null = null
const listeners = new Set<() => void>()

function publish() {
  for (const listener of listeners) listener()
}

function getSnapshot(): ProfileState {
  return cache
}

function getServerSnapshot(): ProfileState {
  return EMPTY
}

async function load() {
  if (inFlight) return inFlight
  const gen = generation
  const loadSeq = mutationSeq
  inFlight = (async () => {
    try {
      await sessionReady()
      if (gen !== generation) return
      const supabase = createClient()
      const [profileRes, socialsRes, authRes] = await Promise.all([
        supabase.from("profiles").select("*").maybeSingle(),
        supabase.from("social_links").select("*"),
        supabase.auth.getUser(),
      ])
      if (gen !== generation) return

      // Never mark `loaded: true` with a BLANK placeholder on transient DB
      // errors — doing so lets ProfileForm mount an empty draft and overwrite
      // real user data if saved.
      if (profileRes.error || socialsRes.error) {
        const message =
          profileRes.error?.message ??
          socialsRes.error?.message ??
          "Could not load profile."
        cache = { ...cache, error: message }
        publish()
        return
      }

      if (mutationSeq !== loadSeq || pendingWrites > 0) {
        return
      }

      const loadedProfile = profileRes.data
        ? profileFromRow(profileRes.data, socialsRes.data ?? [])
        : BLANK

      // The address someone signs in with is the one they expect to see. A
      // Google sign-up can land in the profiles table with this blank — the
      // provider carries the address in its own metadata and auth.users.email
      // is not always set by the time the row is written — and Settings then
      // showed "Signed in as" followed by nothing at all. Falling back to the
      // session means the screen is right even when the row is not yet.
      const signedInEmail = authRes.data?.user?.email ?? ""
      cache = {
        profile:
          loadedProfile.email.trim() === "" && signedInEmail
            ? { ...loadedProfile, email: signedInEmail }
            : loadedProfile,
        loaded: true,
        error: null,
      }
      publish()
    } catch (cause) {
      if (gen !== generation) return
      cache = {
        ...cache,
        error:
          cause instanceof Error ? cause.message : "Could not load profile.",
      }
      publish()
    } finally {
      if (gen === generation) {
        inFlight = null
      }
    }
  })()
  return inFlight
}

function subscribe(onChange: () => void) {
  listeners.add(onChange)
  if (!cache.loaded) void load()
  return () => listeners.delete(onChange)
}

export async function saveProfile(profile: UserProfile): Promise<void> {
  const gen = generation
  const previous = cache
  const seq = ++mutationSeq
  pendingWrites += 1
  cache = { profile, loaded: true, error: null }
  publish()

  const runPersist = async () => {
    if (gen !== generation) return
    const supabase = createClient()
    const { data: user, error: authError } = await supabase.auth.getUser()
    if (authError) throw new Error(authError.message)
    const id = user.user?.id
    if (!id) throw new Error("Sign in again to save your profile.")
    if (gen !== generation) return

    const { error: profileError } = await supabase
      .from("profiles")
      .update(profileToRow(profile))
      .eq("id", id)
    if (profileError) throw new Error(profileError.message)

    // Reconcile social links safely (upsert added/updated first, then delete
    // only explicitly removed IDs) so a failed write can never wipe existing
    // social links.
    const nextSocials = profile.socials
      .filter((link) => link.platform.trim() !== "" || link.url.trim() !== "")
      .map((link, index) => ({
        id: link.id,
        platform: link.platform,
        url: link.url,
        position: index,
      }))
    const prevSocials = previous.profile.socials.map((link, index) => ({
      id: link.id,
      platform: link.platform,
      url: link.url,
      position: index,
    }))

    if (JSON.stringify(prevSocials) !== JSON.stringify(nextSocials)) {
      const nextIds = new Set(nextSocials.map((item) => item.id))
      const removedIds = prevSocials
        .filter((item) => !nextIds.has(item.id))
        .map((item) => item.id)

      if (nextSocials.length > 0) {
        const { error: upsertErr } = await supabase
          .from("social_links")
          .upsert(nextSocials, { onConflict: "id" })
        if (upsertErr) throw new Error(upsertErr.message)
      }

      if (removedIds.length > 0) {
        const { error: removeErr } = await supabase
          .from("social_links")
          .delete()
          .eq("user_id", id)
          .in("id", removedIds)
        if (removeErr) throw new Error(removeErr.message)
      }
    }

    // The photo that was just replaced is now unreachable. Deleted only after
    // every DB write succeeds, so a failed save never destroys the active avatar.
    const replaced = previous.profile.avatarPath
    if (replaced && replaced !== profile.avatarPath) {
      void removeAvatar(replaced)
    }
  }

  const task = writeQueue.then(runPersist, runPersist)
  writeQueue = task.then(
    () => {},
    () => {}
  )

  try {
    await task
  } catch (cause) {
    if (gen !== generation) throw cause
    const message =
      cause instanceof Error ? cause.message : "Could not save profile."
    if (seq === mutationSeq) {
      cache = { ...previous, error: message }
      publish()
    } else {
      needsResync = true
      cache = { ...cache, error: message }
      publish()
    }
    throw cause
  } finally {
    if (gen === generation) {
      pendingWrites = Math.max(0, pendingWrites - 1)
      if (pendingWrites === 0 && needsResync) {
        needsResync = false
        void load()
      }
    }
  }
}

/** Forgets the loaded profile so the next account does not inherit it. */
export function resetProfile() {
  generation += 1
  mutationSeq += 1
  pendingWrites = 0
  needsResync = false
  writeQueue = Promise.resolve()
  inFlight = null
  cache = EMPTY
  publish()
  if (listeners.size > 0 && hasSignedInUser()) {
    void load()
  }
}

export function retryLoadProfile() {
  void load()
}

export function useProfile() {
  const state = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  )
  return {
    profile: state.profile,
    loaded: state.loaded,
    error: state.error,
    saveProfile,
    retryLoadProfile,
  }
}

/**
 * "January 2024" for the Member since stat.
 *
 * Guarded because the join date is genuinely unknown until the profile loads,
 * and on a signed-out visit it never arrives at all. Formatting a blank date
 * throws rather than producing something odd-looking, which is enough to take
 * a whole page down.
 */
export function formatMemberSince(createdAt: string): string {
  if (!createdAt) return "—"
  const date = new Date(`${createdAt}T00:00:00`)
  if (Number.isNaN(date.getTime())) return "—"
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
  }).format(date)
}

const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/

export function validateUsername(value: string): string | null {
  if (value.trim() === "") return "Pick a username."
  if (!USERNAME_PATTERN.test(value)) {
    return "3–20 characters, lowercase letters, numbers and underscores only."
  }
  return null
}

/** Which profile fields are filled in, for the completeness meter. */
export function getProfileCompletion(profile: UserProfile) {
  const checks: { label: string; done: boolean }[] = [
    { label: "Username", done: validateUsername(profile.username) === null },
    { label: "Full name", done: profile.name.trim().length > 0 },
    { label: "Email", done: profile.email.trim().length > 0 },
    {
      label: "Profile photo",
      done: Boolean(profile.avatarPath || profile.avatarId),
    },
    { label: "Bio", done: (profile.bio ?? "").trim().length > 0 },
    { label: "Location", done: (profile.location ?? "").trim().length > 0 },
    { label: "Website", done: (profile.website ?? "").trim().length > 0 },
    { label: "A social link", done: profile.socials.length > 0 },
  ]
  const done = checks.filter((check) => check.done).length
  return {
    checks,
    done,
    total: checks.length,
    percent: (done / checks.length) * 100,
  }
}
