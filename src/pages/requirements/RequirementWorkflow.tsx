import { Link } from 'react-router-dom'
import { Check, FileText } from 'lucide-react'
import { useI18n } from '@/i18n/context'
import { documentTitle } from '@/types/docs'
import type { RequirementDetail } from '@/types/requirements'

const stages = ['spec', 'plan', 'task'] as const

/** Document presence and adoption only; never claims source revisions are current. */
export function RequirementWorkflow({ requirement, onOpenDocument }: { requirement: RequirementDetail; onOpenDocument: () => void }) {
  const { t } = useI18n()
  return <section aria-label={t('requirements.workflow.title')} className="space-y-3">
    <div className="grid gap-2 sm:grid-cols-3">
      {stages.map((kind, index) => {
        const documents = requirement.documents.filter((doc) => doc.kind === kind && !doc.archived_at)
        const adopted = documents.length > 0 && documents.every((doc) => doc.status === 'formal' || doc.status === 'applied')
        return <div key={kind} className="min-w-0 rounded-lg border border-border bg-muted/20 p-3">
          <div className="flex items-center gap-2 text-[0.82rem] font-medium text-heading">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[0.65rem] text-muted-foreground">{index + 1}</span>
            {t(`requirements.workflow.${kind}`)}
          </div>
          <p className="my-2 flex items-center gap-1 text-[0.72rem] text-muted-foreground">
            {adopted ? <Check aria-hidden className="size-3" /> : null}
            {t(documents.length === 0 ? 'requirements.workflow.empty' : adopted ? 'requirements.workflow.adopted' : 'requirements.workflow.review')}
          </p>
          <ul className="space-y-1">
            {documents.map((doc) => <li key={doc.id}><Link to={`/documents/${encodeURIComponent(doc.id)}`} onClick={onOpenDocument}
              className="flex items-center gap-1.5 rounded text-[0.75rem] text-muted-foreground outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring">
              <FileText aria-hidden className="size-3 shrink-0" /><span className="truncate">{documentTitle(doc)}</span>
            </Link></li>)}
          </ul>
        </div>
      })}
    </div>
    <p className="text-[0.75rem] leading-relaxed text-muted-foreground">{t(requirement.child_count > 0 ? 'requirements.workflow.parentHint' : 'requirements.workflow.hint')}</p>
  </section>
}
