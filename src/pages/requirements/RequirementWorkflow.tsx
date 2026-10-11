import { useId } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Check, Clock3, FileText, RefreshCw, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PromptShortcutIcon } from '@/components/chat/PromptShortcutIcon'
import { useI18n } from '@/i18n/context'
import { documentTitle } from '@/types/docs'
import type { RequirementDetail } from '@/types/requirements'
import type { PromptShortcut } from '@/types/promptShortcuts'

const stages = ['spec', 'plan', 'task'] as const

// Preset identities returned by the shortcuts API; labels and prompts remain editable.
const workflowShortcutKeys = {
  spec: 'q3xv5na2kh7up4zd',
  plan: 'd7kw3n5p2r8v6xac',
  task: 't8vn4c6x2m5q7pka',
} as const

const followUpShortcutKeys = {
  spec: 'c6m2q8v7pk4r9xan',
  task: 's9pr4m6v2k8x5nca',
} as const

/** Document presence and adoption only; never claims source revisions are current. */
export function RequirementWorkflow({ requirement, onOpenDocument, shortcuts = [], disabled = false, onLaunch, actionsError = false, onRetry }: {
  requirement: RequirementDetail
  onOpenDocument: () => void
  shortcuts?: PromptShortcut[]
  disabled?: boolean
  onLaunch?: (prompt: string, focusKey: string) => void
  actionsError?: boolean
  onRetry?: () => void
}) {
  const { t } = useI18n()
  const descriptionId = useId()
  const analyze = shortcuts.find((item) => item.resource_type === 'requirement' && item.key === 'a4nv7c2m9q5k8xpr')
  const analyzeHeading = <>
    <Sparkles aria-hidden className="size-3.5" />
    {t('requirements.workflow.analyze')}
  </>
  return <section aria-label={t('requirements.workflow.title')} className="space-y-3">
    <h2 className="font-[family-name:var(--ui)] text-[0.72rem] font-semibold tracking-wide text-muted-foreground uppercase">{t('requirements.workflow.title')}</h2>
    <ol className="m-0 list-none p-0">
      {stages.map((kind, index) => {
        const documents = requirement.documents.filter((doc) => doc.kind === kind && !doc.archived_at)
        const adopted = documents.length > 0 && documents.every((doc) => doc.status === 'formal' || doc.status === 'applied')
        const shortcut = shortcuts.find((item) => item.resource_type === 'requirement' && item.key === workflowShortcutKeys[kind])
        const followUp = kind === 'plan' ? undefined : shortcuts.find((item) => item.resource_type === 'requirement' && item.key === followUpShortcutKeys[kind])
        const canFollowUp = kind === 'spec' ? documents.length > 0 : documents.some((doc) => doc.status === 'formal' || doc.status === 'applied')
        const blockedReason = kind === 'spec' ? t('requirements.workflow.needsSpec') : t('requirements.workflow.needsAdoptedTasks')
        const singleDocument = documents.length === 1 ? documents[0] : undefined
        const status = t(documents.length === 0 ? 'requirements.workflow.empty' : adopted ? 'requirements.workflow.adopted' : 'requirements.workflow.review')
        const stateClass = documents.length === 0 ? 'border-dashed text-workflow-empty' : adopted ? 'bg-workflow-reviewed/10 text-workflow-reviewed' : 'bg-workflow-review/10 text-workflow-review'
        const actionHint = !canFollowUp ? blockedReason : disabled ? t('requirements.workflow.busy') : followUp?.label
        const hintId = `${descriptionId}-${kind}`
        return <li key={kind} className="relative grid min-h-11 min-w-0 grid-cols-[20px_minmax(0,1fr)] gap-x-2.5 pb-4 last:pb-0">
          {index < stages.length - 1 ? <span aria-hidden className="absolute top-7 bottom-0 left-[9.5px] w-px bg-border" /> : null}
          <span role="img" aria-label={status} title={status}
            className={`mt-1 flex size-5 items-center justify-center rounded-full border border-current text-[0.65rem] leading-none ${stateClass}`}>
            {documents.length === 0 ? <span aria-hidden>{index + 1}</span> : adopted ? <Check aria-hidden className="size-3" /> : <Clock3 aria-hidden className="size-3" />}
          </span>
          <div className="min-w-0">
            <div className="relative flex min-h-7 items-center justify-between gap-1.5">
              {documents.length === 0 && shortcut && onLaunch ? <button type="button" disabled={disabled}
                aria-label={`${t(`requirements.workflow.${kind}`)}: ${shortcut.label}`}
                title={disabled ? t('requirements.workflow.busy') : shortcut.label}
                data-chat-launch={shortcut.key}
                onClick={() => onLaunch(shortcut.prompt, shortcut.key)}
                className="flex min-h-7 w-full cursor-pointer items-center justify-between gap-1.5 rounded text-left text-[0.82rem] font-medium text-heading outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50">
                {t(`requirements.workflow.${kind}`)}
              </button> : <span className="flex min-w-0 items-center gap-1 text-[0.82rem] font-medium text-heading">
                {singleDocument ? <Link to={`/documents/${encodeURIComponent(singleDocument.id)}`} onClick={onOpenDocument}
                  title={documentTitle(singleDocument)}
                  className="outline-none after:absolute after:inset-0 after:rounded focus-visible:after:ring-2 focus-visible:after:ring-ring">
                  {t(`requirements.workflow.${kind}`)}
                </Link> : t(`requirements.workflow.${kind}`)}
                {singleDocument ? <ArrowUpRight aria-hidden className="size-3 shrink-0 text-muted-foreground" /> : null}
              </span>}
              {documents.length > 0 && followUp && onLaunch ? <span className="relative z-10 inline-flex shrink-0" title={actionHint}>
                <Button variant="secondary" size="sm" disabled={disabled || !canFollowUp}
                  className="size-7 rounded-md p-0 text-muted-foreground disabled:pointer-events-none"
                  aria-label={`${t(`requirements.workflow.${kind}`)}: ${followUp.label}`}
                  aria-describedby={hintId}
                  title={actionHint}
                  data-chat-launch={followUp.key}
                  onClick={() => onLaunch(followUp.prompt, followUp.key)}>
                  <PromptShortcutIcon name={followUp.icon} className="size-3.5" />
                </Button>
                <span id={hintId} className="sr-only">{actionHint}</span>
              </span> : null}
            </div>
            {documents.length > 1 ? <ul className="mt-1 space-y-2">
              {documents.map((doc) => <li key={doc.id}><Link to={`/documents/${encodeURIComponent(doc.id)}`} onClick={onOpenDocument}
                className="flex items-center gap-1.5 rounded text-[0.75rem] text-muted-foreground outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring">
                <FileText aria-hidden className="size-3 shrink-0" /><span className="min-w-0 break-words">{documentTitle(doc)}</span>
              </Link></li>)}
            </ul> : null}
          </div>
        </li>
      })}
    </ol>
    {analyze && onLaunch ? <Button variant="secondary" size="sm" disabled={disabled}
      aria-label={`${t('requirements.workflow.analyze')}: ${analyze.label}`}
      title={disabled ? t('requirements.workflow.busy') : t('requirements.workflow.analyzeDescription')}
      data-chat-launch={analyze.key}
      onClick={() => onLaunch(analyze.prompt, analyze.key)}
      className="h-8 w-full gap-2 rounded-md text-xs">
      {analyzeHeading}
    </Button> : <div title={t('requirements.workflow.analyzeDescription')} className="flex h-8 items-center justify-center gap-2 rounded-md border border-border text-xs text-muted-foreground">{analyzeHeading}</div>}
    {actionsError && onLaunch ? <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {t('requirements.workflow.actionsFailed')}
      {onRetry ? <Button variant="ghost" size="sm" onClick={onRetry}><RefreshCw aria-hidden className="size-3.5" />{t('requirements.workflow.retry')}</Button> : null}
    </div> : null}
  </section>
}
