"use client"

import * as React from "react"

import { Download, FilePdf, FileText, Paperclip } from "@/components/icons"
import { Skeleton } from "@/components/ui/skeleton"
import { outlayAttachmentUrl } from "@/lib/attachments"
import type { OutlayAttachment } from "@/lib/types"
import { useStoredUrl } from "@/lib/use-stored-url"
import { cn } from "@/lib/utils"

export function isOutlayImageAttachment(item: OutlayAttachment): boolean {
  if (item.mimeType?.startsWith("image/")) return true
  return /\.(jpe?g|png|webp|gif|bmp)$/i.test(item.name)
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return ""
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function OutlayAttachmentPreview({
  item,
  className,
}: {
  item: OutlayAttachment
  className?: string
}) {
  const { url, failed } = useStoredUrl(item.path, outlayAttachmentUrl)

  if (!item.path) {
    return (
      <div
        className={cn(
          "flex flex-col items-center justify-center gap-1 rounded-lg border bg-muted/40 p-2 text-center text-xs text-muted-foreground",
          className
        )}
      >
        <Paperclip className="size-4" />
        <span className="max-w-full truncate">{item.name}</span>
      </div>
    )
  }

  if (!url && !failed) {
    return <Skeleton className={cn("rounded-lg border", className)} />
  }

  if (!url) {
    return (
      <div
        className={cn(
          "flex flex-col items-center justify-center gap-1 rounded-lg border bg-muted/40 p-2 text-center text-xs text-muted-foreground",
          className
        )}
      >
        <Paperclip className="size-4" />
        <span className="max-w-full truncate">{item.name}</span>
      </div>
    )
  }

  // eslint-disable-next-line @next/next/no-img-element -- signed Supabase Storage URL
  return <img src={url} alt={item.name} className={className} />
}

export function OutlayDocumentChip({
  item,
  onPreviewImage,
}: {
  item: OutlayAttachment
  onPreviewImage?: (item: OutlayAttachment) => void
}) {
  const isImage = isOutlayImageAttachment(item)
  const { url } = useStoredUrl(item.path, outlayAttachmentUrl)
  const isPdf = item.mimeType === "application/pdf" || /\.pdf$/i.test(item.name)

  if (isImage) {
    return (
      <button
        type="button"
        onClick={() => onPreviewImage?.(item)}
        aria-label={`Preview ${item.name}`}
        className="group relative size-20 overflow-hidden rounded-lg border bg-muted/30 transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-md"
      >
        <OutlayAttachmentPreview
          item={item}
          className="size-full object-cover"
        />
      </button>
    )
  }

  const sizeText = formatBytes(item.sizeBytes)

  return (
    <a
      href={url ?? "#"}
      target="_blank"
      rel="noopener noreferrer"
      aria-disabled={!url}
      onClick={(event) => {
        if (!url) event.preventDefault()
      }}
      className={cn(
        "flex h-20 max-w-56 items-center gap-2.5 rounded-lg border bg-background px-3 py-2 text-left transition-colors hover:bg-accent/60",
        !url && "pointer-events-none opacity-60"
      )}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
        {isPdf ? (
          <FilePdf className="size-4" />
        ) : (
          <FileText className="size-4" />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-xs font-medium">{item.name}</span>
        <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <Download className="size-3" />
          {sizeText ? `${sizeText} · Open` : "Open document"}
        </span>
      </span>
    </a>
  )
}
