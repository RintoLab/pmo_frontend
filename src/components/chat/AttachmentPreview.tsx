import { useEffect, useState, type ReactNode } from 'react'
import { Image as ImageIcon, Loader2 } from 'lucide-react'
import { getAttachmentContent } from '@/api/attachments'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'

/** Thumbnail backed by a local object URL or by the authenticated attachment endpoint. */
export function AttachmentPreview({
  attachmentId,
  src,
  alt,
  className,
  trigger,
}: {
  attachmentId?: string
  src?: string
  alt?: string
  className?: string
  /** Optional inline trigger; thumbnails remain the default for chat surfaces. */
  trigger?: ReactNode
}) {
  const t = useT()
  const [remoteSrc, setRemoteSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const imageSrc = src ?? remoteSrc
  const hasCustomTrigger = trigger !== undefined

  useEffect(() => {
    if (src || !attachmentId || (hasCustomTrigger && !open)) return
    const controller = new AbortController()
    let objectUrl: string | null = null
    let cancelled = false
    setRemoteSrc(null)
    setFailed(false)
    getAttachmentContent(attachmentId, controller.signal)
      .then((blob) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(blob)
        setRemoteSrc(objectUrl)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [attachmentId, hasCustomTrigger, open, src])

  const label = alt?.trim() || t('conv.image.preview')

  return (
    <>
      <button
        type="button"
        className={cn(
          hasCustomTrigger
            ? 'inline-flex max-w-full cursor-zoom-in items-baseline text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary'
            : 'group relative flex aspect-square size-16 shrink-0 cursor-zoom-in items-center justify-center overflow-hidden rounded-lg border border-border bg-muted/50',
          className,
        )}
        disabled={!hasCustomTrigger && (!imageSrc || failed)}
        aria-label={label}
        title={label}
        onClick={() => setOpen(true)}
      >
        {hasCustomTrigger ? (
          trigger
        ) : imageSrc && !failed ? (
          <img
            src={imageSrc}
            alt={alt ?? ''}
            className="size-full object-cover transition-transform group-hover:scale-105"
            onError={() => setFailed(true)}
          />
        ) : failed ? (
          <span className="flex flex-col items-center gap-1 px-1 text-[0.62rem] leading-tight text-destructive">
            <ImageIcon className="size-4" />
            {t('conv.image.loadFailed')}
          </span>
        ) : (
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        )}
      </button>

      <Modal open={open} title={label} wide onClose={() => setOpen(false)}>
        {imageSrc && !failed ? (
          <img
            src={imageSrc}
            alt={alt ?? ''}
            className="mx-auto max-h-[68vh] max-w-full rounded-lg object-contain"
          />
        ) : failed ? (
          <div role="alert" className="flex min-h-40 flex-col items-center justify-center gap-2 text-sm text-destructive">
            <ImageIcon className="size-6" />
            {t('conv.image.loadFailed')}
          </div>
        ) : (
          <div role="status" className="flex min-h-40 items-center justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        )}
      </Modal>
    </>
  )
}
