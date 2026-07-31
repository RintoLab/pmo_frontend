import { useMemo, useState } from 'react'
import { MessageSquarePlus, MessagesSquare } from 'lucide-react'
import { AnnotationCard } from '@/components/docs/AnnotationCard'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/i18n/context'
import { partitionAnnotations } from '@/lib/annotations'
import { cn } from '@/lib/utils'
import type { Annotation } from '@/types/docs'

export function AnnotationSidebar({
  annotations,
  closedRoundIds,
  loading,
  activeId,
  onSelectAnnotation,
  onHoverAnnotation,
  onCreateDocLevel,
  onResolve,
  onReject,
  onReply,
  onDeleteReply,
  onDelete,
  busyId,
  className,
}: {
  annotations: Annotation[]
  closedRoundIds: ReadonlySet<string>
  loading?: boolean
  activeId?: string | null
  onSelectAnnotation?: (ann: Annotation | null) => void
  onHoverAnnotation?: (ann: Annotation | null) => void
  /** 仅文档级批注（零锚点）；划选批注走正文就地输入框 */
  onCreateDocLevel?: (body: string) => Promise<void> | void
  onResolve?: (ann: Annotation) => void
  onReject?: (ann: Annotation) => void
  onReply?: (ann: Annotation, body: string) => Promise<void> | void
  onDeleteReply?: (ann: Annotation, replyId: string) => Promise<void> | void
  onDelete?: (ann: Annotation) => void
  busyId?: string | null
  className?: string
}) {
  const { t } = useI18n()
  const [showHidden, setShowHidden] = useState(false)
  const [composeOpen, setComposeOpen] = useState(false)
  const [body, setBody] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const { active, collapsed, hidden } = useMemo(
    () => partitionAnnotations(annotations, closedRoundIds),
    [annotations, closedRoundIds],
  )

  async function submitDocLevel() {
    if (!onCreateDocLevel || !body.trim()) return
    setSubmitting(true)
    try {
      await onCreateDocLevel(body.trim())
      setBody('')
      setComposeOpen(false)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <aside
      className={cn(
        'flex min-h-0 flex-col rounded-lg border border-border bg-card',
        className,
      )}
      aria-label={t('ann.sidebar.label')}
    >
      <header className="flex items-center gap-2 border-b border-border px-3.5 py-2.5">
        <MessagesSquare className="size-4 text-primary" />
        <h2 className="text-[0.95rem] font-semibold text-heading">
          {t('ann.sidebar.title')}
        </h2>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[0.75rem] font-semibold text-muted-foreground">
          {active.length + collapsed.length}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            onClick={() => setComposeOpen(true)}
            title={t('ann.compose.docLevel')}
            aria-label={t('ann.compose.docLevel')}
            className="size-8"
          >
            <MessageSquarePlus className="size-3.5" />
          </Button>
        </div>
      </header>

      {composeOpen ? (
        <div className="border-b border-border px-3.5 py-3">
          <p className="mb-1.5 text-[0.8rem] text-muted-foreground">
            {t('ann.compose.docLevelHint')}
          </p>
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={t('ann.compose.placeholder')}
            className="min-h-20 text-[0.9rem]"
            rows={3}
            autoFocus
          />
          <div className="mt-2 flex justify-end gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setComposeOpen(false)
                setBody('')
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!body.trim()}
              loading={submitting}
              onClick={() => void submitDocLevel()}
            >
              {t('ann.compose.submit')}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 py-3">
        {loading ? (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        ) : active.length === 0 && collapsed.length === 0 && !showHidden ? (
          <EmptyState
            title={t('ann.empty.title')}
            description={t('ann.empty.desc')}
          />
        ) : (
          <>
            {active.map((ann) => (
              <AnnotationCard
                key={ann.id}
                annotation={ann}
                active={activeId === ann.id}
                onFocus={onSelectAnnotation}
                onHover={onHoverAnnotation}
                onResolve={onResolve}
                onReject={onReject}
                onReply={onReply}
                onDeleteReply={onDeleteReply}
                onDelete={onDelete}
                busy={busyId === ann.id}
              />
            ))}

            {collapsed.length > 0 ? (
              <section className="mt-1">
                <h3 className="mb-1.5 px-0.5 text-[0.75rem] font-semibold tracking-wide text-muted-foreground uppercase">
                  {t('ann.section.collapsed', { n: collapsed.length })}
                </h3>
                <div className="flex flex-col gap-2">
                  {collapsed.map((ann) => (
                    <AnnotationCard
                      key={ann.id}
                      annotation={ann}
                      active={activeId === ann.id}
                      defaultCollapsed
                      onFocus={onSelectAnnotation}
                      onHover={onHoverAnnotation}
                      onResolve={onResolve}
                      onReject={onReject}
                      onReply={onReply}
                      onDeleteReply={onDeleteReply}
                      onDelete={onDelete}
                      busy={busyId === ann.id}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {hidden.length > 0 ? (
              <div className="mt-2 border-t border-border pt-2">
                <button
                  type="button"
                  className="w-full cursor-pointer rounded-md px-2 py-1.5 text-left text-[0.82rem] text-muted-foreground hover:bg-muted hover:text-heading"
                  onClick={() => setShowHidden((v) => !v)}
                >
                  {showHidden
                    ? t('ann.section.hideClosed')
                    : t('ann.section.showClosed', { n: hidden.length })}
                </button>
                {showHidden ? (
                  <div className="mt-2 flex flex-col gap-2">
                    {hidden.map((ann) => (
                      <AnnotationCard
                        key={ann.id}
                        annotation={ann}
                        active={activeId === ann.id}
                        defaultCollapsed
                        onFocus={onSelectAnnotation}
                        onHover={onHoverAnnotation}
                        onResolve={onResolve}
                        onReject={onReject}
                        onReply={onReply}
                        onDeleteReply={onDeleteReply}
                        onDelete={onDelete}
                        busy={busyId === ann.id}
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </div>
    </aside>
  )
}
