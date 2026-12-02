"use client"

// Entry attachments: taking an image off the file picker into Storage, and
// getting it back out again.
//
// The images used to live in the database as base64 data URLs. They are in a
// private bucket now, so what an entry carries is a path — the bytes are
// fetched only when a picture is actually on screen.

import { resizeToJpeg } from "@/lib/images"
import { newId } from "@/lib/id"
import {
  removeObjects,
  signedUrl,
  uploadBinaryObject,
  uploadObject,
} from "@/lib/storage"
import type {
  EntryAttachment,
  LoanAttachment,
  OutlayAttachment,
} from "@/lib/types"

const BUCKET = "entry-attachments"
const LOAN_BUCKET = "loan-attachments"
export const OUTLAY_BUCKET = "outlay-attachments"
const MAX_LOAN_FILE_BYTES = 10 * 1024 * 1024

const ALLOWED_DOCUMENT_TYPES = new Set([
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
])

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
])

function resolveAllowedDocumentType(file: File): string {
  const mime = file.type.trim().toLowerCase()
  if (ALLOWED_DOCUMENT_TYPES.has(mime)) return mime
  const ext = file.name.split(".").pop()?.toLowerCase()
  if (ext === "pdf") return "application/pdf"
  if (ext === "txt") return "text/plain"
  if (ext === "csv") return "text/csv"
  throw new Error(
    `${file.name} is not a supported file type. Upload an image (JPG, PNG, WebP) or document (PDF, TXT, CSV, DOC, XLS).`
  )
}

/**
 * Attachments used to be plain file names, and later gained an inline image.
 * Anything read back is coerced rather than trusted, so a row from either era
 * still renders.
 */
export function normaliseAttachments(raw: unknown): EntryAttachment[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item): EntryAttachment | null => {
      if (typeof item === "string") return { name: item }
      if (item && typeof item === "object" && "name" in item) {
        const { id, name, path } = item as EntryAttachment
        return typeof name === "string"
          ? {
              ...(typeof id === "string" ? { id } : {}),
              name,
              path,
            }
          : null
      }
      return null
    })
    .filter((item): item is EntryAttachment => item !== null)
}

/**
 * Uploads a picked image and returns what the entry should hold.
 *
 * Uploaded when picked rather than when the entry is saved, so that what an
 * entry carries stays plain JSON. The store compares entries by serialising
 * them, and a File does not survive that — an edit that only changed an image
 * would look like no change at all.
 *
 * The cost is that abandoning the dialog leaves the object behind, which is
 * why the dialog deletes what it uploaded when it is cancelled.
 */
export async function uploadAttachment(file: File): Promise<EntryAttachment> {
  const blob = await resizeToJpeg(file, {
    mode: "fit",
    maxEdge: 900,
    quality: 0.82,
  })

  try {
    const path = await uploadObject(BUCKET, blob)
    return { id: newId(), name: file.name, path }
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : "upload failed"
    throw new Error(`Could not upload ${file.name}: ${reason}`)
  }
}

/** Deletes attachment images nothing points at any more. */
export function removeAttachmentObjects(paths: string[]): Promise<void> {
  return removeObjects(BUCKET, paths)
}

/** A displayable URL for a stored attachment, or null if it cannot be read. */
export function attachmentUrl(path: string): Promise<string | null> {
  return signedUrl(BUCKET, path)
}

/**
 * Uploads an image (compressed to JPEG) or document (PDF, etc. up to 10 MiB)
 * to the private loan-attachments bucket.
 */
export async function uploadLoanAttachment(
  file: File
): Promise<LoanAttachment> {
  const isImage = ALLOWED_IMAGE_TYPES.has(file.type.trim().toLowerCase())
  try {
    if (isImage) {
      const blob = await resizeToJpeg(file, {
        mode: "fit",
        maxEdge: 1400,
        quality: 0.85,
      })
      if (blob.size > MAX_LOAN_FILE_BYTES) {
        throw new Error(
          `${file.name} exceeds the 10 MB limit after compression.`
        )
      }
      const path = await uploadBinaryObject(
        LOAN_BUCKET,
        blob,
        "jpg",
        "image/jpeg"
      )
      return {
        id: newId(),
        name: file.name,
        path,
        mimeType: "image/jpeg",
        sizeBytes: blob.size,
      }
    }

    if (file.size > MAX_LOAN_FILE_BYTES) {
      throw new Error(`${file.name} exceeds the 10 MB limit.`)
    }
    const contentType = resolveAllowedDocumentType(file)
    const ext = file.name.includes(".")
      ? file.name.split(".").pop() || "pdf"
      : "pdf"
    const path = await uploadBinaryObject(LOAN_BUCKET, file, ext, contentType)
    return {
      id: newId(),
      name: file.name,
      path,
      mimeType: contentType,
      sizeBytes: file.size,
    }
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : "upload failed"
    throw new Error(`Could not upload ${file.name}: ${reason}`)
  }
}

export function removeLoanAttachmentObjects(paths: string[]): Promise<void> {
  return removeObjects(LOAN_BUCKET, paths)
}

export function loanAttachmentUrl(path: string): Promise<string | null> {
  return signedUrl(LOAN_BUCKET, path)
}

/**
 * Uploads an image (compressed to JPEG) or document (PDF, etc. up to 10 MiB)
 * to the private outlay-attachments bucket.
 */
export async function uploadOutlayAttachment(
  file: File
): Promise<OutlayAttachment> {
  const isImage = ALLOWED_IMAGE_TYPES.has(file.type.trim().toLowerCase())
  try {
    if (isImage) {
      const blob = await resizeToJpeg(file, {
        mode: "fit",
        maxEdge: 1400,
        quality: 0.85,
      })
      if (blob.size > MAX_LOAN_FILE_BYTES) {
        throw new Error(
          `${file.name} exceeds the 10 MB limit after compression.`
        )
      }
      const path = await uploadBinaryObject(
        OUTLAY_BUCKET,
        blob,
        "jpg",
        "image/jpeg"
      )
      return {
        id: newId(),
        name: file.name,
        path,
        mimeType: "image/jpeg",
        sizeBytes: blob.size,
      }
    }

    if (file.size > MAX_LOAN_FILE_BYTES) {
      throw new Error(`${file.name} exceeds the 10 MB limit.`)
    }
    const contentType = resolveAllowedDocumentType(file)
    const ext = file.name.includes(".")
      ? file.name.split(".").pop() || "pdf"
      : "pdf"
    const path = await uploadBinaryObject(OUTLAY_BUCKET, file, ext, contentType)
    return {
      id: newId(),
      name: file.name,
      path,
      mimeType: contentType,
      sizeBytes: file.size,
    }
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : "upload failed"
    throw new Error(`Could not upload ${file.name}: ${reason}`)
  }
}

export function removeOutlayAttachmentObjects(paths: string[]): Promise<void> {
  return removeObjects(OUTLAY_BUCKET, paths)
}

export function outlayAttachmentUrl(path: string): Promise<string | null> {
  return signedUrl(OUTLAY_BUCKET, path)
}
