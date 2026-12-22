import { useContext, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ScrollText } from 'lucide-react'
import type { SkillSource } from '@/api/knowledge'
import { knowledgeRevisionPath } from '@/api/knowledgeRevisions'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { Badge } from '@/components/ui/badge'
import { useT } from '@/i18n/context'
import { diffWords, type WordSegment } from '@/lib/lineDiff'
import { KnowledgeError, KnowledgeLoading } from './KnowledgeUI'
import { skillSourcePath } from './skillSourceVersions'
import type { SourceState } from './useSkillSources'

export function SourceReviewBadge() {
  const t = useT()
  return <Badge variant="warning" className="shrink-0">{t('knowledge.skill.sourceReview')}</Badge>
}

export function SkillSourceMenu({ path, sources, rows, selected }: {
  path: string; sources: readonly SkillSource[]; rows?: ReadonlyMap<string, SourceState>; selected?: SkillSource
}) {
  const t = useT()
  const dismiss = useContext(WorkbenchContext)?.dismissMobilePanel
  return <WorkbenchPanel>
    <nav aria-label={t('knowledge.skill.menu')} className="space-y-2 p-2">
      <Link className="workbench-filter" to={path} aria-current={!selected ? 'page' : undefined} onClick={dismiss}>
        <ScrollText aria-hidden />{t('knowledge.skill.content')}
      </Link>
      <div className="border-t border-border pt-2.5">
        <h2 className="m-0 flex flex-wrap items-baseline gap-x-2 px-2.5 pb-1.5 font-sans text-sm font-semibold text-heading">
          {t('knowledge.skill.review')}
          {sources.length > 0 && <span className="text-xs font-normal text-muted-foreground">
            {t('knowledge.skill.sourceCount', { count: sources.length })}
          </span>}
        </h2>
        {sources.length === 0 ? <p className="m-0 px-2.5 py-1 text-xs text-muted-foreground">{t('knowledge.skill.noSources')}</p> :
          <ul className="m-0 list-none space-y-0.5 p-0">
            {sources.map(source => {
              const row = rows?.get(source.habit_id)
              const data = row?.status === 'success' ? row.data : undefined
              const label = data?.label ?? source.habit_id
              const version = `v${source.content_seq} → ${data?.current ? `v${data.current.content_seq}` : '—'}`
              return <li key={source.habit_id}>
                <Link to={skillSourcePath(path, source.habit_id)} onClick={dismiss} title={label}
                  aria-current={selected === source ? 'page' : undefined}
                  className="workbench-filter flex-col items-stretch gap-1 border-s-2 py-2 pl-4 aria-[current=page]:border-s-primary">
                  <span className="flex items-start justify-between gap-1.5">
                    <span className="line-clamp-2 min-w-0 font-normal text-heading [overflow-wrap:anywhere]">{label}</span>
                    {source.review_needed && <SourceReviewBadge />}
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5 text-xs font-normal text-muted-foreground">
                    <span>{version}</span>
                    {data?.archived && <Badge variant="muted">{t('knowledge.archived')}</Badge>}
                  </span>
                </Link>
              </li>
            })}
          </ul>}
      </div>
    </nav>
  </WorkbenchPanel>
}

function ComparisonColumn({ title, version, missing, body, segments, side }: {
  title: string; version?: number; missing: string; body?: string; segments?: WordSegment[]; side: 'old' | 'current'
}) {
  const t = useT()
  return <section className="min-w-0">
    <h2 className="m-0 flex items-start justify-between gap-2 border-b border-border bg-muted/60 px-3 py-2 font-sans text-sm font-medium text-heading sm:px-4">
      {title}
      {version !== undefined && <Badge variant="muted" className="shrink-0 border border-border bg-card font-mono text-heading">v{version}</Badge>}
    </h2>
    <div className="whitespace-pre-wrap px-3 py-4 text-[0.95rem] leading-relaxed [overflow-wrap:anywhere] sm:px-4">
      {body === undefined ? <p className="m-0 text-muted-foreground">{missing}</p> : body === '' ?
        <p className="m-0 text-muted-foreground">{t('knowledge.notProvided')}</p> : !segments ? body :
        segments.map(({ text, changed }, index) => !changed ? text : side === 'old'
          ? <del key={index} className="bg-danger-soft text-danger">{text}</del>
          : <ins key={index} className="bg-success-soft text-success underline">{text}</ins>)}
    </div>
  </section>
}

export function SkillSourceReview({ source, row, retry }: { source: SkillSource; row?: SourceState; retry: () => void }) {
  const t = useT()
  const data = row?.status === 'success' ? row.data : undefined
  const before = data?.covered?.body
  const after = data?.current?.body
  const diff = useMemo(() => before !== undefined && after !== undefined && before !== after
    ? diffWords(before, after) : undefined, [before, after])

  return <div className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h1 className="m-0 min-w-0 font-sans text-xl font-semibold [overflow-wrap:anywhere] sm:text-2xl">{data?.label ?? source.habit_id}</h1>
        {source.review_needed && <SourceReviewBadge />}
        {data?.archived && <Badge variant="muted">{t('knowledge.archived')}</Badge>}
      </div>
      {data && <Link className="text-sm" to={knowledgeRevisionPath(data.covered.revision)}>
        {t('knowledge.c.fixedHabit')}
      </Link>}
    </div>
    {(!row || row.status === 'loading') && <KnowledgeLoading />}
    {row?.status === 'error' && <KnowledgeError error={row.error} retry={retry} />}
    {data && <div className="grid divide-y divide-border overflow-hidden rounded border border-border bg-card min-[641px]:grid-cols-2 min-[641px]:divide-x min-[641px]:divide-y-0">
      <ComparisonColumn title={t('knowledge.skill.coveredBody')} version={source.content_seq}
        body={before} segments={diff?.before} missing={t('knowledge.skill.missingHistory')} side="old" />
      <ComparisonColumn title={t('knowledge.skill.currentBody')} version={data.current?.content_seq}
        body={after} segments={diff?.after} missing={t('knowledge.skill.missingCurrent')} side="current" />
    </div>}
  </div>
}
