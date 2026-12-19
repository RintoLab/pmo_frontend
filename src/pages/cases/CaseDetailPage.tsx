import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { CaseDetail, CaseLinkTargetKind, PeerItem } from '@/api/cases'
import { ResourceLabels } from '@/components/labels/ResourceLabels'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n/context'
import { LibraryPanel } from '../knowledge/LibraryPanel'
import { CaseDeleteDialog } from './CaseDeleteDialog'
import { CaseForm } from './CaseForm'
import { CaseBody, EditTrace, More, panel, Peer, Pending } from './CaseViews'
import { LinkPicker } from './LinkPicker'
import { useCaseDetail, type UseCaseDetailResult } from './useCaseDetail'

function Relations({ page, type }: { page: UseCaseDetailResult; type: CaseLinkTargetKind }) {
  const t = useT()
  const [picking, setPicking] = useState(false)
  const group = page.links[type]
  const remove = (item: PeerItem) => {
    if (item.target_kind !== 'case') return page.removeKnowledgeLink(item.target_kind, item.target_id)
    return item.direction === 'outbound' ? page.removeCaseLink(page.caseId, item.target_id, item.kind) :
      page.removeCaseLink(item.target_id, page.caseId, item.kind)
  }
  return <section className="space-y-2 border-t border-border pt-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3>{t(`cases.${type}`)}</h3>
      {!picking && <Button disabled={page.mutating || group.status !== 'ready'} onClick={() => setPicking(true)}>{t('cases.link')} · {t(`cases.${type}`)}</Button>}
    </div>
    {picking && <LinkPicker type={type} sourceId={page.caseId} busy={page.mutating}
      existing={type === 'case' ? [] : group.items.map(item => item.target_id)} peers={page.links.case.items}
      onCancel={() => setPicking(false)} onPick={async link => {
        const ok = link.targetKind === 'case' ? await page.addCaseLink(link.targetId, link.kind) :
          await page.addKnowledgeLink(link.targetKind, link.targetId)
        if (ok) setPicking(false)
      }} />}
    {group.status === 'error' ? <p role="alert">{group.error?.summary} <Button onClick={page.reload}>{t('common.retry')}</Button></p> :
      group.status !== 'ready' ? <p role="status">{t('common.loading')}</p> : !group.items.length ? <p>{t('cases.none')}</p> : <>
        {group.items.map(item => <div key={item.edge_id} className="flex flex-wrap items-center justify-between gap-2">
          <Peer item={item} />
          <Button disabled={page.mutating} onClick={() => void remove(item)}>{t('cases.unlink')}</Button>
        </div>)}
        <More page={group} onMore={() => page.loadMoreLinks(type)} />
      </>}
  </section>
}

function CaseDetailShell({ caseId }: { caseId: string }) {
  const t = useT()
  const [editing, setEditing] = useState<CaseDetail | null>(null)
  const [saved, setSaved] = useState<boolean>()
  const [confirming, setConfirming] = useState(false)
  const page = useCaseDetail(caseId, { pauseFocusRevalidate: !!editing || confirming })
  const { detail, edits, feedback, returnTarget } = page
  const reload = page.reload
  useEffect(() => {
    // A no-op may mean another client already made the requested change.
    if (feedback && 'changed' in feedback && !feedback.changed) void reload()
  }, [feedback, reload])
  const back = returnTarget.label ?? t('common.backToList')
  return <div className="mx-auto max-w-4xl space-y-4 [overflow-wrap:anywhere]">
    <LibraryPanel />
    <WorkbenchLocation ancestors={[{ to: '/cases', label: t('cases.case') }]} current={detail?.title || t('cases.case')} />
    <Link to={returnTarget.to}>← {back}</Link>
    {page.status === 'loading' ? <p role="status">{t('common.loading')}</p> :
      page.status !== 'ready' || !detail ? <p role="alert">{page.status === 'not_found' ? t('cases.notFound') : page.error?.summary}
        <Button onClick={page.reload}>{t('common.retry')}</Button></p> : <>
        <header className="space-y-2">
          <h1>{detail.title}</h1>
          <div className="text-muted-foreground">{caseId} · #{detail.seq}</div>
          {detail.pending_delete && <div><Pending /> {detail.pending_delete.actor_id} ({detail.pending_delete.channel}) · {detail.pending_delete.at}</div>}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" disabled={page.mutating} onClick={() => { setEditing(detail); setSaved(undefined); page.clearFeedback() }}>{t('cases.correct')}</Button>
            <Button disabled={page.mutating} onClick={detail.pending_delete ? page.clearPendingDelete : page.markPendingDelete}>
              {t(detail.pending_delete ? 'cases.unmark' : 'cases.mark')}
            </Button>
            {!detail.pending_delete && <span>{t('cases.markHint')}</span>}
          </div>
          {saved !== undefined && !feedback && <p role="status">{t(saved ? 'cases.saved' : 'cases.unchanged')}</p>}
          {feedback && ('error' in feedback ? <p role="alert">{feedback.kind === 'unknown' ? t('cases.unknown') : feedback.error.summary}</p> :
            <p role="status">{t(feedback.changed ? `cases.${feedback.kind}` : 'cases.unchanged')}</p>)}
        </header>
        <CaseBody detail={detail} />
        <div className={panel}>
          <h2>{t('cases.record')}</h2>
          <p>{detail.created_by} ({detail.channel}) · {detail.created_at}</p>
          {detail.last_edit && <><h3>{t('cases.latest')}</h3><EditTrace edit={detail.last_edit} /></>}
          <details onToggle={e => { if (e.currentTarget.open) void page.loadEdits(true) }}>
            <summary className="cursor-pointer">{t('cases.history')}</summary>
            {edits.status === 'loading' && <p role="status">{t('common.loading')}</p>}
            {edits.error && <p role="alert">{edits.error.summary} <Button onClick={() => page.loadEdits(true)}>{t('common.retry')}</Button></p>}
            {edits.status === 'ready' && <div className="space-y-3 py-3">
              {!edits.items.length && <p>{t('cases.none')}</p>}
              {edits.items.map(edit => <EditTrace key={edit.seq} edit={edit} />)}
              <More page={edits} onMore={() => page.loadEdits()} />
            </div>}
          </details>
        </div>
        <section className={panel}>
          <ResourceLabels kind="cases" id={caseId} title={detail.title} editable={!page.mutating} />
          <h2>{t('cases.links')}</h2>
          {(['fact', 'habit', 'case'] as const).map(type => <Relations key={type} type={type} page={page} />)}
        </section>
        <CaseDeleteDialog id={caseId} seq={detail.seq} disabled={page.mutating} refresh={page.reload} onConfirming={setConfirming} />
        {editing && <CaseForm initial={editing} onClose={() => { setEditing(null); void page.reload() }} onSaved={(_, changed) => {
          setEditing(null)
          setSaved(changed)
          void page.reload()
        }} />}
      </>}
  </div>
}

export function CaseDetailPage() {
  const { caseId = '' } = useParams()
  return <CaseDetailShell key={caseId} caseId={caseId} />
}
