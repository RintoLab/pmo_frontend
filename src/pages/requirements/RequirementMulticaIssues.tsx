import { menuRow, RequirementMenuGroup } from './RequirementMenuGroup'
import { ExternalLink } from 'lucide-react'
import { useI18n } from '@/i18n/context'
import type { RequirementDetail } from '@/types/requirements'

export function RequirementMulticaIssues({ issues, inNavigation = false }: { issues: RequirementDetail['multica_issues']; inNavigation?: boolean }) {
  const { t } = useI18n()

  if (inNavigation) return <RequirementMenuGroup title={t('requirements.workbench.issues')} count={issues.length} empty={t('requirements.workbench.emptyIssues')}>
    {issues.map(({ issue_id, url }) => <li key={issue_id}>{url === null
      ? <div className="px-2 py-1 text-[13px] [overflow-wrap:anywhere]">{issue_id}
        <p className="text-xs text-muted-foreground">{t('requirements.multicaIssues.notConfigured')}</p>
      </div>
      : <a href={url} target="_blank" rel="noopener noreferrer" aria-description={t('requirements.multicaIssues.opensInNewTab')} className={menuRow}>
        <span className="min-w-0 [overflow-wrap:anywhere]">{issue_id}</span><ExternalLink aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      </a>}</li>)}
  </RequirementMenuGroup>

  return <section aria-labelledby="requirement-multica-issues" className="space-y-3 border-t border-border pt-5">
    <h2 id="requirement-multica-issues" className="font-[family-name:var(--ui)] text-[0.72rem] font-semibold tracking-wide text-muted-foreground">
      {t('requirements.multicaIssues.title')}
    </h2>
    {issues.length === 0
      ? <p className="text-[0.82rem] leading-relaxed text-muted-foreground">{t('requirements.multicaIssues.empty')}</p>
      : <ul className="divide-y divide-border/70">
        {issues.map(({ issue_id, url }) => <li key={issue_id}>
          {url === null
            ? <div className="space-y-1 py-2.5 text-[0.82rem]">
              <p className="[overflow-wrap:anywhere]">{issue_id}</p>
              <p className="text-xs text-muted-foreground">{t('requirements.multicaIssues.notConfigured')}</p>
            </div>
            : <a href={url} target="_blank" rel="noopener noreferrer" aria-description={t('requirements.multicaIssues.opensInNewTab')}
              className="inline-flex max-w-full items-center gap-2 rounded-sm py-2.5 text-[0.82rem] text-primary underline decoration-primary/40 underline-offset-2 outline-none hover:decoration-primary focus-visible:ring-2 focus-visible:ring-primary">
              <span className="min-w-0 [overflow-wrap:anywhere]">{issue_id}</span>
              <ExternalLink aria-hidden className="size-3.5 shrink-0" />
            </a>}
        </li>)}
      </ul>}
  </section>
}
