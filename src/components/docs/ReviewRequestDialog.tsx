import { useEffect, useMemo, useRef, useState } from 'react'
import { ScanSearch } from 'lucide-react'
import { listDocuments } from '@/api/documents'
import { ApiError } from '@/api/errors'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { useI18n } from '@/i18n/context'
import { documentTitle } from '@/types/docs'
import { REVIEW_MAX_DOCUMENTS } from '@/types/docs'
import { cn } from '@/lib/utils'

type DocRow = { id: string; title: string; status: string; archived: boolean }

/**
 * 「让 AI 通读」的文档选择器：默认当前这篇，可再勾几篇一起评（上限 8）。
 * 提交只负责把 id 交给 onSubmit；排队结果与终态事件由页面处理。
 */
export function ReviewRequestDialog({
  open,
  currentDocumentId,
  onOpenChange,
  onSubmit,
}: {
  open: boolean
  currentDocumentId: string
  onOpenChange: (open: boolean) => void
  /** 抛错时留在弹层内展示；成功后由页面关闭弹层 */
  onSubmit: (documentIds: string[]) => Promise<void>
}) {
  const { t } = useI18n()
  const [docs, setDocs] = useState<DocRow[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const openedRef = useRef(false)

  // 每次打开都重取列表（文档可能刚建/刚归档），并回到默认选中当前篇
  useEffect(() => {
    if (!open) {
      openedRef.current = false
      return
    }
    if (openedRef.current) return
    openedRef.current = true
    setSearch('')
    setSubmitError(null)
    setSelected(new Set([currentDocumentId]))
    setDocs(null)
    setLoadError(null)
    let cancelled = false
    listDocuments({ scope: 'all' })
      .then((res) => {
        if (cancelled) return
        setDocs(
          res.data.map((doc) => ({
            id: doc.id,
            title: documentTitle(doc),
            status: doc.status,
            archived: doc.archived_at != null,
          })),
        )
      })
      .catch((err) => {
        if (cancelled) return
        setLoadError(
          err instanceof ApiError
            ? err.summary
            : t('docs.review.dialog.loadFailed'),
        )
      })
    return () => {
      cancelled = true
    }
  }, [open, currentDocumentId, t])

  const filtered = useMemo(() => {
    const rows = docs ?? []
    const needle = search.trim().toLowerCase()
    const sorted = [...rows].sort((a, b) => {
      if (a.id === currentDocumentId) return -1
      if (b.id === currentDocumentId) return 1
      return a.title.localeCompare(b.title)
    })
    if (!needle) return sorted
    return sorted.filter((row) => row.title.toLowerCase().includes(needle))
  }, [docs, search, currentDocumentId])

  const limitReached = selected.size >= REVIEW_MAX_DOCUMENTS

  function toggle(id: string) {
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else if (!limitReached) next.add(id)
      return next
    })
  }

  async function submit() {
    if (selected.size === 0 || submitting) return
    setSubmitting(true)
    setSubmitError(null)
    try {
      await onSubmit([...selected])
      onOpenChange(false)
    } catch (err) {
      setSubmitError(
        err instanceof ApiError
          ? err.summary
          : err instanceof Error
            ? err.message
            : t('docs.review.failed'),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{t('docs.review.dialog.title')}</DialogTitle>
          <DialogDescription>
            {t('docs.review.dialog.desc', { limit: REVIEW_MAX_DOCUMENTS })}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="min-h-0 space-y-3">
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('docs.review.dialog.search')}
          />

          {loadError ? (
            <Alert variant="warning" title={t('docs.review.dialog.loadFailed')}>
              {loadError}
            </Alert>
          ) : null}
          {submitError ? (
            <Alert variant="warning" title={t('docs.review.failed')}>
              {submitError}
            </Alert>
          ) : null}

          <div className="max-h-[46vh] min-h-32 overflow-y-auto rounded-lg border border-border">
            {docs === null && !loadError ? (
              <div className="flex justify-center py-8">
                <Spinner />
              </div>
            ) : filtered.length === 0 ? (
              <p className="px-3 py-6 text-center text-[0.85rem] text-muted-foreground">
                {t('docs.review.dialog.empty')}
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {filtered.map((row) => {
                  const checked = selected.has(row.id)
                  const blocked = !checked && (row.archived || limitReached)
                  return (
                    <li key={row.id}>
                      <label
                        className={cn(
                          'flex cursor-pointer items-start gap-2.5 px-3 py-2.5 transition-colors hover:bg-muted/35',
                          blocked && 'cursor-not-allowed opacity-55 hover:bg-transparent',
                        )}
                      >
                        <input
                          type="checkbox"
                          className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]"
                          checked={checked}
                          disabled={blocked}
                          onChange={() => toggle(row.id)}
                          aria-label={row.title}
                        />
                        <span className="min-w-0 flex-1 text-[0.88rem] leading-snug">
                          <span className="line-clamp-2 text-heading">{row.title}</span>
                          {row.archived ? (
                            <span className="mt-0.5 block text-[0.75rem] text-muted-foreground">
                              {t('docs.review.dialog.archived')}
                            </span>
                          ) : null}
                        </span>
                        {row.id === currentDocumentId ? (
                          <Badge variant="accent">{t('docs.review.dialog.currentBadge')}</Badge>
                        ) : row.status === 'draft' ? (
                          <Badge variant="muted">{t('docs.status.draft')}</Badge>
                        ) : row.status === 'formal' ? (
                          <Badge variant="muted">{t('docs.status.formal')}</Badge>
                        ) : null}
                      </label>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <div className="flex items-center gap-2 text-[0.8rem] text-muted-foreground">
            <ScanSearch className="size-3.5 shrink-0" />
            <span>
              {t('docs.review.dialog.selected', {
                n: selected.size,
                limit: REVIEW_MAX_DOCUMENTS,
              })}
            </span>
            {limitReached ? (
              <span className="text-warning">
                {t('docs.review.dialog.limitReached', { limit: REVIEW_MAX_DOCUMENTS })}
              </span>
            ) : null}
          </div>
        </DialogBody>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            loading={submitting}
            disabled={selected.size === 0 || submitting}
            onClick={() => void submit()}
          >
            {t('docs.review.dialog.submit', { n: selected.size })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
