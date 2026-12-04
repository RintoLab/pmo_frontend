import { useContext, useState } from 'react'
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom'
import { Archive, Check, Copy, FileText, Pencil, Plus, RotateCcw } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { archiveWorkset, createWorksetDocument, getWorkset, restoreWorkset, updateWorkset } from '@/api/worksets'
import { MarkdownContent } from '@/components/docs/MarkdownContent'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Field, TextInput } from '@/components/ui/field'
import { useFlash } from '@/components/ui/flashContext'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { worksetUri } from '@/lib/worksetLinks'
import { listPrototypes } from '@/api/worksetPrototypes'
import { PrototypePanel } from './PrototypePanel'
import { PrototypeUpload } from './PrototypeUpload'
import { WorksetDocumentPanel } from './WorksetDocumentPanel'
import { WorksetForm } from './WorksetForm'

export function WorksetPage() {
  const { worksetId = '' } = useParams()
  return <WorksetWorkspace key={worksetId} worksetId={worksetId} />
}

function WorksetWorkspace({ worksetId }: { worksetId: string }) {
  const { documentId, prototypeId } = useParams()
  const prototypes = useAsync(signal => listPrototypes(worksetId, signal), [worksetId])
  const selected = prototypes.data?.find(item => item.id === prototypeId)
  const [newPrototype, setNewPrototype] = useState(false)
  const { t } = useI18n()
  const workbench = useContext(WorkbenchContext)
  const flash = useFlash()
  const navigate = useNavigate()
  const query = useAsync(async (signal) => (await getWorkset(worksetId, signal)).data, [worksetId])
  const [editing, setEditing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [title, setTitle] = useState('')
  const workset = query.data

  async function toggleStatus() {
    if (!workset || busy || workset.archived_at) return
    setBusy(true)
    try {
      await updateWorkset(worksetId, { status: workset.status === 'completed' ? 'open' : 'completed' })
      await query.reload()
    } catch (err) { flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed')) }
    finally { setBusy(false) }
  }

  async function archive() {
    setBusy(true)
    try {
      if (workset?.archived_at) await restoreWorkset(worksetId)
      else await archiveWorkset(worksetId)
      setArchiving(false)
      await query.reload()
    } catch (err) {
      setArchiving(false)
      flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally { setBusy(false) }
  }

  if (!workset) return query.error
    ? <Alert variant="error">{query.error.summary}<Button onClick={() => void query.reload()}>{t('common.retry')}</Button></Alert>
    : <Spinner />

  const overviewPath = `/draft-books/${encodeURIComponent(worksetId)}`
  const worksetPath = `/worksets/${worksetId}`
  const currentDocument = workset.documents.find((document) => document.id === documentId)
  const documentMenuClick = (event: React.MouseEvent) => {
    if (!(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) workbench?.dismissMobilePanel()
  }

  return <div className="flex flex-col gap-5">
    <WorkbenchLocation ancestors={[
      { label: t('worksets.title'), to: '/worksets' },
      { label: workset.title, to: overviewPath },
    ]} current={prototypeId ? selected?.title ?? t('prototypes.title') : documentId ? currentDocument?.title ?? t('worksets.documentTitle') : t('worksets.overview')} />
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 flex-1">
        {!workbench && <div className="mb-2 text-sm text-muted-foreground"><Link to="/worksets">{t('worksets.title')}</Link></div>}
        <div className="flex flex-wrap items-center gap-3"><h1 className="min-w-0 break-words text-2xl font-semibold">
          <button type="button" title={t('worksets.copyReference')} aria-description={t('worksets.copyReference')}
            className="max-w-full cursor-pointer rounded-sm text-left hover:text-primary focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(worksetUri(workset.id))
                flash.success(t('worksets.referenceCopied'))
              } catch {
                flash.error(t('worksets.copyLinkFailed'))
              }
            }}>{workset.title}</button>
        </h1><Badge variant={workset.status === 'completed' ? 'success' : 'accent'}>{t(`worksets.status.${workset.status}`)}</Badge></div>
        <button type="button" title={t('worksets.copyLink')} aria-description={t('worksets.copyLink')}
          className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-sm text-xs text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(new URL(`/worksets/${encodeURIComponent(workset.id)}`, window.location.origin).href)
              flash.success(t('worksets.linkCopied'))
            } catch {
              flash.error(t('worksets.copyLinkFailed'))
            }
          }}><code className="break-all text-left">{workset.id}</code><Copy aria-hidden className="size-3 shrink-0" /></button>
      </div>
      <div className="flex flex-wrap gap-2">
        {!workset.archived_at ? <><Button variant={workset.status === 'open' ? 'primary' : 'secondary'} disabled={busy} onClick={() => void toggleStatus()}>{workset.status === 'completed' ? <RotateCcw className="size-4" /> : <Check className="size-4" />}{t(workset.status === 'completed' ? 'worksets.reopen' : 'worksets.complete')}</Button><Button disabled={busy} onClick={() => setEditing(true)}><Pencil className="size-4" />{t('common.edit')}</Button></> : null}
        <Button disabled={busy} onClick={() => workset.archived_at ? void archive() : setArchiving(true)}>{workset.archived_at ? <RotateCcw className="size-4" /> : <Archive className="size-4" />}{t(workset.archived_at ? 'worksets.restore' : 'worksets.archive')}</Button>
      </div>
    </header>
    {query.error ? <Alert variant="error">{query.error.summary}</Alert> : null}
    {workset.archived_at ? <Alert>{t('worksets.archivedHint')}</Alert> : null}
    <WorkbenchPanel>
      <div className="flex flex-col gap-1 p-2">
        <NavLink end to={overviewPath} className="workbench-filter" onClick={documentMenuClick}>{t('worksets.overview')}</NavLink>
        <div className="mt-1 flex items-center justify-between gap-1 border-t border-border px-2 pt-2">
          <h2 className="min-w-0 font-sans text-xs">{t('worksets.documents')}</h2>
          <Button size="icon" variant="ghost" aria-label={t('worksets.newDocument')} title={t('worksets.newDocument')} disabled={!!workset.archived_at}
            onClick={() => { setTitle(''); setError(''); setCreating(true) }}><Plus aria-hidden className="size-4" /></Button>
        </div>
        <nav aria-label={t('worksets.documents')} className="flex flex-col gap-0.5">
          {workset.documents.map((doc) => <NavLink key={doc.id} to={`${worksetPath}/documents/${doc.id}`} className="workbench-filter" onClick={documentMenuClick}>
            <FileText aria-hidden /><span className="min-w-0 break-words">{doc.title}</span>
          </NavLink>)}
        </nav>
        {workset.documents.length === 0 && <p className="px-2 py-2 text-muted-foreground">{t('worksets.noDocuments')}</p>}
        <div className="mt-1 flex items-center justify-between border-t border-border px-2 pt-2">
          <h2 className="text-xs">{t('prototypes.title')}</h2>
          <Button size="icon" variant="ghost" aria-label={t('prototypes.new')} title={t('prototypes.new')} disabled={!!workset.archived_at} onClick={() => setNewPrototype(true)}><Plus aria-hidden className="size-4" /></Button>
        </div>
        <nav aria-label={t('prototypes.title')} className="flex flex-col gap-0.5">
          {prototypes.data?.map(item => <NavLink key={item.id} to={`${worksetPath}/prototypes/${item.id}`} className="workbench-filter" onClick={documentMenuClick}>
            <FileText aria-hidden /><span className="min-w-0 break-words">{item.title}</span>
          </NavLink>)}
          {prototypes.error && <Alert variant="error">{prototypes.error.summary}<Button onClick={() => void prototypes.reload()}>{t('common.retry')}</Button></Alert>}
          {prototypes.status === 'success' && !prototypes.data.length && <p className="p-2 text-muted-foreground">{t('prototypes.empty')}</p>}
        </nav>
      </div>
    </WorkbenchPanel>
    {prototypeId ? selected ? <PrototypePanel key={selected.id} book={worksetId} prototype={selected} archived={!!workset.archived_at}
      onAppended={prototypes.reload} onClose={() => navigate(overviewPath)} />
      : prototypes.status === 'loading' ? <Spinner /> : <Alert>{prototypes.error?.summary ?? t('prototypes.missing')}</Alert>
      : documentId ? <WorksetDocumentPanel key={documentId} worksetId={worksetId} documentId={documentId} archived={!!workset.archived_at} onSaved={query.reload} />
      : <section className="min-w-0 rounded-xl border border-border bg-card p-6"><h2 className="mb-4 text-lg font-semibold">{t('worksets.overview')}</h2>{workset.description ? <MarkdownContent text={workset.description} /> : <p className="text-muted-foreground">{t('worksets.noDescription')}</p>}<p className="mt-6 text-sm text-muted-foreground">{t('worksets.contentHint')}</p></section>}
    {!workset.archived_at && newPrototype && <PrototypeUpload book={worksetId}
      onClose={() => setNewPrototype(false)} onSaved={item => {
        setNewPrototype(false)
        void prototypes.reload()
        navigate(`${worksetPath}/prototypes/${item.id}`)
      }} />}
    <Modal open={editing} title={t('worksets.edit')} onClose={() => { if (!busy) setEditing(false) }}>
      {editing ? <WorksetForm initial={workset} onBusyChange={setBusy} onCancel={() => setEditing(false)} onSubmit={async (input) => { await updateWorkset(worksetId, input); setEditing(false); await query.reload() }} /> : null}
    </Modal>
    <Modal open={creating} title={t('worksets.newDocument')} onClose={() => { if (!busy) setCreating(false) }}>
      <form className="flex flex-col gap-4" onSubmit={async (event) => {
        event.preventDefault()
        if (busy || !title.trim()) return
        setBusy(true); setError('')
        try {
          const { data } = await createWorksetDocument(worksetId, { title: title.trim(), markdown: '' })
          setCreating(false)
          await query.reload()
          navigate(`/worksets/${worksetId}/documents/${data.id}?edit=true`)
        } catch (err) { setError(err instanceof ApiError ? err.summary : t('common.saveFailed')) }
        finally { setBusy(false) }
      }}>
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Field label={t('worksets.documentTitle')}><TextInput value={title} onChange={(e) => setTitle(e.target.value)} maxLength={255} disabled={busy} required autoFocus /></Field>
        <Button type="submit" variant="primary" loading={busy} disabled={!title.trim()}>{t('common.create')}</Button>
      </form>
    </Modal>
    <ConfirmDialog open={archiving} title={t('worksets.archive')} loading={busy} onCancel={() => setArchiving(false)} onConfirm={() => void archive()}>{t('worksets.archiveConfirm')}</ConfirmDialog>
  </div>
}
