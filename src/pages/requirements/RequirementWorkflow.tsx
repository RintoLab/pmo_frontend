import { Link } from 'react-router-dom'
import { ArrowUpRight, Check, FileText, RefreshCw } from 'lucide-react'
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
  const analyze = shortcuts.find((item) => item.resource_type === 'requirement' && item.key === 'a4nv7c2m9q5k8xpr')
  const analyzeHeading = <>
    <span className="flex min-h-8 items-center gap-2 text-[0.82rem] font-medium text-heading">
      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[0.65rem] text-muted-foreground">4</span>
      {t('requirements.workflow.analyze')}
    </span>
    <span className="mt-2 block text-[0.72rem] text-muted-foreground">{t('requirements.workflow.analyzeDescription')}</span>
  </>
  return <section aria-label={t('requirements.workflow.title')} className="space-y-3">
    <div className="grid gap-2 sm:grid-cols-4">
      {stages.map((kind, index) => {
        const documents = requirement.documents.filter((doc) => doc.kind === kind && !doc.archived_at)
        const adopted = documents.length > 0 && documents.every((doc) => doc.status === 'formal' || doc.status === 'applied')
        const shortcut = shortcuts.find((item) => item.resource_type === 'requirement' && item.key === workflowShortcutKeys[kind])
        const followUp = kind === 'plan' ? undefined : shortcuts.find((item) => item.resource_type === 'requirement' && item.key === followUpShortcutKeys[kind])
        const canFollowUp = kind === 'spec' ? documents.length > 0 : documents.some((doc) => doc.status === 'formal' || doc.status === 'applied')
        const blockedReason = kind === 'spec' ? t('requirements.workflow.needsSpec') : t('requirements.workflow.needsAdoptedTasks')
        const singleDocument = documents.length === 1 ? documents[0] : undefined
        const heading = <>
          <span className="flex min-h-8 items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2 text-[0.82rem] font-medium text-heading">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[0.65rem] text-muted-foreground">{index + 1}</span>
              {singleDocument ? <Link to={`/documents/${encodeURIComponent(singleDocument.id)}`} onClick={onOpenDocument}
                title={documentTitle(singleDocument)}
                className="outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring">
                {t(`requirements.workflow.${kind}`)}
              </Link> : t(`requirements.workflow.${kind}`)}
            </span>
            {documents.length > 0 && followUp && onLaunch ? <Button variant="ghost" size="sm" disabled={disabled || !canFollowUp}
              className="relative z-10 size-8 shrink-0 p-0 text-muted-foreground hover:text-primary"
              aria-label={`${t(`requirements.workflow.${kind}`)}: ${followUp.label}`}
              title={canFollowUp ? followUp.label : blockedReason}
              data-chat-launch={followUp.key}
              onClick={() => onLaunch(followUp.prompt, followUp.key)}>
              <PromptShortcutIcon name={followUp.icon} className="size-4" />
            </Button> : null}
          </span>
          <span className="mt-2 flex items-center gap-1 text-[0.72rem] text-muted-foreground">
            {adopted ? <Check aria-hidden className="size-3" /> : null}
            {t(documents.length === 0 ? 'requirements.workflow.empty' : adopted ? 'requirements.workflow.adopted' : 'requirements.workflow.review')}
            {singleDocument ? <ArrowUpRight aria-hidden className="ml-auto size-3.5" /> : null}
          </span>
        </>
        return <div key={kind} className="relative flex min-w-0 flex-col rounded-lg border border-border bg-muted/20 transition-colors hover:bg-primary/5">
          {documents.length === 0 && shortcut && onLaunch ? <button type="button" disabled={disabled}
            aria-label={`${t(`requirements.workflow.${kind}`)}: ${shortcut.label}`}
            data-chat-launch={shortcut.key}
            onClick={() => onLaunch(shortcut.prompt, shortcut.key)}
            className="w-full flex-1 cursor-pointer rounded-lg p-3 text-left outline-none transition-colors hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50">
            {heading}
          </button> : <div className="flex-1 p-3">
            {heading}
            {documents.length > 1 ? <ul className="mt-3 space-y-2">
              {documents.map((doc, documentIndex) => <li key={doc.id}><Link to={`/documents/${encodeURIComponent(doc.id)}`} onClick={onOpenDocument}
                className={`flex items-center gap-1.5 rounded text-[0.75rem] text-muted-foreground outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring ${documentIndex === 0 ? 'after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring' : 'relative z-10'}`}>
                <FileText aria-hidden className="size-3 shrink-0" /><span className="min-w-0 break-words">{documentTitle(doc)}</span>
              </Link></li>)}
            </ul> : null}
          </div>}
          {documents.length > 0 && followUp && onLaunch && !canFollowUp ? <p className="px-3 pb-3 text-[0.7rem] text-muted-foreground">{blockedReason}</p> : null}
        </div>
      })}
      <div className="relative flex min-w-0 flex-col rounded-lg border border-border bg-muted/20 transition-colors hover:bg-primary/5">
        {analyze && onLaunch ? <button type="button" disabled={disabled}
          aria-label={`${t('requirements.workflow.analyze')}: ${analyze.label}`}
          data-chat-launch={analyze.key}
          onClick={() => onLaunch(analyze.prompt, analyze.key)}
          className="w-full flex-1 cursor-pointer rounded-lg p-3 text-left outline-none transition-colors hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50">
          {analyzeHeading}
        </button> : <div className="flex-1 p-3">{analyzeHeading}</div>}
      </div>
    </div>
    {actionsError && onLaunch ? <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {t('requirements.workflow.actionsFailed')}
      {onRetry ? <Button variant="ghost" size="sm" onClick={onRetry}><RefreshCw aria-hidden className="size-3.5" />{t('requirements.workflow.retry')}</Button> : null}
    </div> : null}
  </section>
}
