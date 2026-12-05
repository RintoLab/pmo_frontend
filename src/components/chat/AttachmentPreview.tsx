import { useEffect, useState, type ReactNode } from 'react'
import { Image as ImageIcon, Loader2, RefreshCw } from 'lucide-react'
import { getAttachmentContent } from '@/api/attachments'
import { ApiError } from '@/api/errors'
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
  layout = 'thumbnail',
}: {
  attachmentId?: string
  src?: string
  alt?: string
  className?: string
  /** Optional inline trigger; thumbnails remain the default for chat surfaces. */
  trigger?: ReactNode
  /** Document images keep their intrinsic aspect ratio instead of using a square crop. */
  layout?: 'thumbnail' | 'document'
}) {
  const t = useT()
  const [remoteSrc, setRemoteSrc] = useState<string | null>(null)
  const [failure, setFailure] = useState<'processing' | 'failed' | null>(null)
  const [open, setOpen] = useState(false)
  // 失败后允许用户点击重试；作为 effect 依赖，变化时重新拉取。
  const [attempt, setAttempt] = useState(0)
  const imageSrc = src ?? remoteSrc
  const hasCustomTrigger = trigger !== undefined
  const isDocumentImage = layout === 'document' && !hasCustomTrigger

  useEffect(() => {
    if (src || !attachmentId || (hasCustomTrigger && !open)) return
    const controller = new AbortController()
    let objectUrl: string | null = null
    let cancelled = false
    setRemoteSrc(null)
    setFailure(null)
    getAttachmentContent(attachmentId, controller.signal)
      .then((blob) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(blob)
        setRemoteSrc(objectUrl)
      })
      .catch((error: unknown) => {
        if (!cancelled) setFailure(error instanceof ApiError && error.status === 409 && error.code === 'attachment_processing' ? 'processing' : 'failed')
      })
    return () => {
      cancelled = true
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [attachmentId, hasCustomTrigger, open, src, attempt])

  const label = alt?.trim() || t('conv.image.preview')
  const failed = failure !== null
  const failureLabel = t(failure === 'processing' ? 'conv.image.processing' : 'conv.image.loadFailed')
  const retry = () => {
    setFailure(null)
    setAttempt((n) => n + 1)
  }

  return (
    <>
      <button
        type="button"
        className={cn(
          hasCustomTrigger
            ? 'inline-flex max-w-full cursor-zoom-in items-baseline text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary'
            : isDocumentImage
              ? 'group relative inline-flex max-w-full cursor-zoom-in items-center justify-center overflow-hidden rounded-lg'
            : 'group relative flex aspect-square size-16 shrink-0 cursor-zoom-in items-center justify-center overflow-hidden rounded-lg border border-border bg-muted/50',
          className,
        )}
        disabled={!hasCustomTrigger && !imageSrc && !failed}
        aria-label={failed && !hasCustomTrigger ? `${failureLabel} · ${t('common.retry')}` : label}
        // 文档内嵌大图本身已自明，hover 时不再弹原生 title 气泡
        title={isDocumentImage ? undefined : label}
        onClick={() => {
          if (!hasCustomTrigger && failed) {
            retry()
            return
          }
          setOpen(true)
        }}
      >
        {hasCustomTrigger ? (
          trigger
        ) : imageSrc && !failed ? (
          <img
            src={imageSrc}
            alt={alt ?? ''}
            className={cn(
              isDocumentImage
                ? 'h-auto max-h-[70vh] max-w-full rounded-lg object-contain'
                : 'size-full object-cover transition-transform group-hover:scale-105',
            )}
            onError={() => setFailure('failed')}
          />
        ) : failed ? (
          <span className={cn('flex flex-col items-center gap-1 px-1 text-[0.62rem] leading-tight', failure === 'processing' ? 'text-muted-foreground' : 'text-destructive')}>
            <ImageIcon className="size-4" />
            {failureLabel}
            <span className="inline-flex items-center gap-1 rounded border border-destructive/30 bg-destructive-soft/40 px-1.5 py-0.5 text-[0.6rem] font-medium">
              <RefreshCw className="size-3" />
              {t('common.retry')}
            </span>
          </span>
        ) : (
          <span
            className={cn(
              'flex items-center justify-center',
              isDocumentImage && 'size-32 rounded-lg border border-border bg-muted/50',
            )}
          >
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          </span>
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
          <button
            type="button"
            onClick={retry}
            className="flex min-h-40 w-full flex-col items-center justify-center gap-2 text-sm text-destructive"
          >
            <ImageIcon className="size-6" />
            {failureLabel}
            <span className="inline-flex items-center gap-1 rounded border border-destructive/30 bg-destructive-soft/40 px-2 py-1 text-xs font-medium">
              <RefreshCw className="size-3.5" />
              {t('common.retry')}
            </span>
          </button>
        ) : (
          <div role="status" className="flex min-h-40 items-center justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        )}
      </Modal>
    </>
  )
}
