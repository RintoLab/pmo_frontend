import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Archive, Plus, Star } from 'lucide-react'
import { listNativeDocumentLibrary } from '@/api/documentLibrary'
import { archiveDocument, listDocumentCategories, setDocumentPin } from '@/api/documents'
import { ApiError } from '@/api/errors'
import { nativeStatusKey } from '@/components/docs/documentProjection'
import { DocumentChangesBadge } from '@/components/docs/DocumentChangesBadge'
import { DocumentImportModal } from '@/components/docs/DocumentImportModal'
import { MarkdownSummary } from '@/components/docs/MarkdownContent'
import { WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { workbenchListState } from '@/components/layout/workbenchListReturn'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { useFlash } from '@/components/ui/flashContext'
import { Spinner } from '@/components/ui/spinner'
import { useLabelRevision } from '@/hooks/useLabelRevision'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { DocumentProjection } from '@/types/documentPolicy'
import { DocumentCategories } from '@/components/docs/DocumentCategories'
import { DocumentLibraryFilters } from './DocumentLibraryFilters'
import { changeLibrarySearch, nativeLibrarySearch } from './documentLibrarySearch'

export function DocumentListPage() {
  const { t, locale } = useI18n()
  const flash = useFlash()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const listState = workbenchListState(useLocation())
  const query = useMemo(() => nativeLibrarySearch(params), [params])
  const categories = useAsync(async signal => (await listDocumentCategories(signal)).data, [])
  function documentTitle(doc: DocumentProjection) {
    return doc.latest_revision.title || t('pub.untitled')
  }
  const [pinBusy, setPinBusy] = useState(() => new Set<string>())
  const revision = useLabelRevision()
  const docs = useAsync(async signal => ({ query, ...await listNativeDocumentLibrary(query, signal) }), [query, revision])
  // During a pin refresh only, keep the last page for this exact query until the server replaces it.
  const refreshing = docs.status === 'loading' && pinBusy.size > 0
  const result = (docs.status === 'success' || refreshing) && docs.data?.query === query ? docs.data : null
  const page = query.offset / query.limit + 1
  const pages = result && Math.max(1, Math.ceil(result.total / query.limit))
  useEffect(() => {
    const next = new URLSearchParams(params)
    next.delete('project'); next.delete('requirements')
    for (const key of ['kind', 'status', 'fleeting']) next.delete(key)
    // Never correct the page number from a retained (pre-mutation) total.
    if (docs.status === 'success' && pages !== null && page > pages) {
      if (pages === 1) next.delete('page')
      else next.set('page', String(pages))
    }
    if (next.toString() !== params.toString()) setParams(next, { replace: true })
  }, [params, page, pages, docs.status, setParams])
  function change(changes: Parameters<typeof changeLibrarySearch>[1]) {
    setParams(previous => changeLibrarySearch(previous, changes), { replace: true })
  }

  const [importOpen, setImportOpen] = useState(false)
  const [archiving, setArchiving] = useState<DocumentProjection | null>(null)
  const [archiveBusy, setArchiveBusy] = useState(false)
  const [candidateVersion, setCandidateVersion] = useState(0)
  async function confirmArchive() {
    if (!archiving || archiveBusy || archiving.pin || pinBusy.has(archiving.id)) return
    setArchiveBusy(true)
    try {
      await archiveDocument(archiving.id)
      flash.success(t('docs.archived', { title: documentTitle(archiving) }))
      setCandidateVersion(v => v + 1)
      await docs.reload()
    } catch (err) {
      flash.error(err instanceof ApiError ? err.summary : t('docs.archiveFailed'))
    } finally { setArchiving(null); setArchiveBusy(false) }
  }
  async function togglePin(doc: DocumentProjection) {
    if (pinBusy.has(doc.id) || archiving?.id === doc.id) return
    setPinBusy(prev => new Set(prev).add(doc.id))
    try {
      const { data } = await setDocumentPin(doc.id, !doc.pin)
      flash.success(t(data.pin ? 'docs.pin.success' : 'docs.pin.removed', { title: documentTitle(doc) }))
      await docs.reload()
    } catch (err) {
      flash.error(err instanceof ApiError ? err.summary : t('docs.pin.failed'))
    } finally { setPinBusy(prev => { const next = new Set(prev); next.delete(doc.id); return next }) }
  }
  const restricted = query.q || query.archived || query.categoryId !== undefined || query.locked !== undefined || query.pin !== undefined || query.labelIds.length > 0
  return <div className="flex flex-col gap-5">
    <PageHeader title={t('docs.title')} description={t('docs.desc')} actions={
      <div className="flex flex-wrap gap-2">
        <DocumentCategories categories={categories.data ?? []} reload={categories.reload} />
        <Button onClick={() => setImportOpen(true)}><Plus className="size-4" />{t('docs.import')}</Button>
      </div>} />
    {categories.error && <Alert variant="error">{categories.error.summary} <Button onClick={categories.reload}>{t('common.retry')}</Button></Alert>}
    <WorkbenchPanel><DocumentLibraryFilters categories={categories.data ?? []} query={query} change={change} candidateVersion={candidateVersion + revision} /></WorkbenchPanel>
    {docs.error ? <Alert variant="error" title={t('common.loadFailed')}>{docs.error.summary}
      <Button size="sm" onClick={() => void docs.reload()}>{t('common.retry')}</Button></Alert>
      : !result || !pages || page > pages ? <Spinner /> : <section className="space-y-3" aria-labelledby="document-list-heading" aria-busy={refreshing || undefined}>
        <div className="flex flex-wrap items-baseline gap-2"><h2 id="document-list-heading" className="font-sans text-sm font-semibold">{t('docs.library.list')}</h2>
          <span className="text-xs text-muted-foreground">{t('docs.library.total', { total: result.total })}</span></div>
        {!result.total ? <EmptyState title={t(restricted ? 'docs.filter.noMatches' : 'docs.emptyTitle')}
          description={t(restricted ? 'docs.filter.noMatchesDesc' : 'docs.emptyDesc')} /> : <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {result.data.map(doc => <li key={doc.id} className={cn('relative flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-4 shadow-card',
            doc.locked ? 'border-primary/40' : 'border-border hover:border-input')}>
            <h3 className="min-w-0 pr-8 font-serif text-base"><Link className="line-clamp-2 text-heading no-underline after:absolute after:inset-0 after:rounded-xl"
              to={`/documents/${doc.id}`} state={listState} aria-label={`${documentTitle(doc)} · ${t(nativeStatusKey(doc))}`}>{documentTitle(doc)}</Link></h3>
            {!doc.archived_at && <Button variant="ghost" size="sm" className="absolute right-2 top-2" aria-pressed={doc.pin} aria-busy={pinBusy.has(doc.id)}
              disabled={pinBusy.has(doc.id) || archiving?.id === doc.id} onClick={() => void togglePin(doc)}
              aria-label={t(doc.pin ? 'docs.pin.unsetLabel' : 'docs.pin.setLabel', { title: documentTitle(doc) })}>
              <Star aria-hidden className="size-4" stroke="#b77900" fill={doc.pin ? '#facc15' : 'none'} /></Button>}
            <div className="flex flex-wrap items-center gap-1"><Badge variant="muted">{doc.category_id === null ? t('pub.none') : categories.data?.find(c => c.id === doc.category_id)?.name ?? doc.category_id}</Badge>
              {doc.archived_at && <Badge variant="muted">{t('pub.archived')}</Badge>}
              <span className="relative empty:hidden"><DocumentChangesBadge state={listState} key={doc.latest_revision.id} documentId={doc.id} /></span></div>
            {doc.latest_revision.change_summary && <div className="line-clamp-1 text-xs text-muted-foreground"><MarkdownSummary text={doc.latest_revision.change_summary} /></div>}
            <div className="mt-auto flex items-center justify-between gap-1 text-xs text-muted-foreground"><span>{t(nativeStatusKey(doc))}
              {doc.latest_revision.inserted_at && <> · <time dateTime={doc.latest_revision.inserted_at}>{t('docs.updatedAt', { time: formatDateTime(doc.latest_revision.inserted_at, locale) })}</time></>}</span>
              {!doc.archived_at && !doc.pin && <Button size="sm" variant="ghost" className="relative" aria-label={t('docs.archive')} disabled={pinBusy.has(doc.id)}
                onClick={() => setArchiving(doc)}><Archive className="size-4" /></Button>}</div>
          </li>)}
        </ul>}
        {result.total > 0 && <nav className="flex flex-wrap items-center justify-center gap-3" aria-label={t('docs.pagination.label')}>
          <Button size="sm" disabled={page === 1} onClick={() => change({ page: page === 2 ? '' : String(page - 1) })}>{t('docs.pagination.previous')}</Button>
          <span className="text-sm">{t('docs.pagination.page', { page, total: pages })}</span>
          <Button size="sm" disabled={page >= pages} onClick={() => change({ page: String(page + 1) })}>{t('docs.pagination.next')}</Button></nav>}
      </section>}
    <DocumentImportModal open={importOpen} categories={categories.data ?? []} initialCategory={query.categoryId} onClose={() => setImportOpen(false)}
      onImported={doc => { setImportOpen(false); navigate(`/documents/${doc.id}`, { state: listState }) }} />
    <ConfirmDialog open={!!archiving} title={t('docs.archiveConfirmTitle')} confirmLabel={t('docs.archive')} loading={archiveBusy} danger
      onConfirm={() => void confirmArchive()} onCancel={() => { if (!archiveBusy) setArchiving(null) }}>
      {archiving && t('docs.archiveConfirm', { title: documentTitle(archiving) })}</ConfirmDialog>
  </div>
}
