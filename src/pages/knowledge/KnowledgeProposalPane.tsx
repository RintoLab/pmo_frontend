import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ApiError } from '@/api/errors'
import { canonicalKnowledge, previewKnowledge, readKnowledgeExact, readManagementRecord, submitKnowledge,
  type KnowledgeProposal, type MarkdownDraft } from '@/api/knowledgeRevisions'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { readChainProblem, revisionRequestOwner, type KnowledgeObject } from '@/lib/businessRevision'
import { KnowledgeError, KnowledgeLoading } from './KnowledgeUI'

const empty: MarkdownDraft = { title: '', markdown: '' }
const sameDraft = (a: MarkdownDraft, b: MarkdownDraft) => a.title === b.title && a.markdown === b.markdown

async function readPremise(target: KnowledgeObject, signal: AbortSignal) {
  const meta = await readManagementRecord(target, signal)
  if (meta.format === 'legacy' || meta.archived || (meta.current === null && !meta.canResubmit)) return { meta, sides: null }
  const pair = await Promise.all([meta.current, meta.pending].map(rid => rid === null ? null : readKnowledgeExact({ ...target, revisionId: rid }, signal)))
  const [a, b] = pair
  // The pointer reads and both full reads must still describe the same target.
  const check = await readManagementRecord(target, signal)
  if (meta.current !== check.current || meta.pending !== check.pending || meta.contentSeq !== check.contentSeq ||
      meta.canResubmit !== check.canResubmit || check.archived || check.format !== 'dedicated' ||
      (a && (a.format !== 'dedicated' || a.archived || a.classification !== 'current_confirmed')) ||
      (b && (b.format !== 'dedicated' || b.archived || b.classification !== 'current_pending' || b.base !== meta.current ||
        (b.revision.source === 'habit' && b.revision.contentSeq !== meta.contentSeq)))) {
    throw new ApiError({ status: 409, code: 'knowledge_read_changed', message: 'Revision premises changed' })
  }
  return { meta, sides: { current: a?.format === 'dedicated' ? a.content : null, pending: b?.format === 'dedicated' ? b.content : null } }
}

type Preview = Awaited<ReturnType<typeof previewKnowledge>>
type Side = NonNullable<Preview['current']>

function SourceDiff({ side, title }: { side: Side | null; title: string }) {
  const t = useT()
  const field = (segments: Side['title'], label: string) => <div className="min-w-0 py-2">
    <strong className="text-xs">{label}</strong>
    <pre className="m-0 whitespace-pre-wrap wrap-anywhere font-mono text-sm">{segments.map(({ op, text }, i) => op === 'add'
      ? <ins key={i} className="bg-success-soft text-success no-underline"><span aria-hidden>+ </span>{text}</ins>
      : op === 'remove' ? <del key={i} className="bg-danger-soft text-danger"><span aria-hidden>− </span>{text}</del> : <span key={i}>{text}</span>)}</pre>
  </div>
  return <section className="min-w-0 rounded border border-border p-3" aria-label={title}>
    <h2 className="mb-2 text-base">{title} {side && <small className="wrap-anywhere font-mono">{side.revisionId}</small>}</h2>
    {side ? <>{field(side.title, t('knowledge.c.title'))}{field(side.markdown, t('knowledge.c.markdown'))}</> : <p>{t('knowledge.c.noSide')}</p>}
  </section>
}

export function KnowledgeProposalPane({ target, onDirty, onLost }: { target: KnowledgeObject; onDirty: (dirty: boolean) => void; onLost: (committed: boolean, error?: ApiError) => void }) {
  const t = useT()
  const access = useRef(revisionRequestOwner()).current
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  const [input, setInput] = useState<MarkdownDraft | null>(null)
  const [dirty, setDirty] = useState(false)
  const [review, setReview] = useState<{ preview: Preview; input: KnowledgeProposal; editor: MarkdownDraft } | null>(null)
  const [unknown, setUnknown] = useState<KnowledgeProposal | null>(null)
  const [normal, setNormal] = useState<MarkdownDraft | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [notice, setNotice] = useState<'submitted' | 'unchanged' | 'changed' | 'unknown' | null>(null)
  const premise = useAsync(signal => readPremise(target, signal), [target.source, target.id], { clearOnError: true,
    onError: err => { if (readChainProblem(err) === 'access-lost') onLost(false, err) } })
  useLayoutEffect(() => () => access.clear(), [access])
  useLayoutEffect(() => { onDirty(dirty || pending || !!unknown); return () => onDirty(false) }, [onDirty, dirty, pending, unknown])
  useEffect(() => {
    if (premise.status === 'success' && premise.data.sides) setInput(before => before ?? premise.data.sides?.current ?? empty)
  }, [premise.status, premise.data])

  function edit(next: MarkdownDraft) { setInput(next); setReview(null); setNormal(null); setError(null); setNotice(null); setDirty(true) }
  async function reload() { setReview(null); setNormal(null); setError(null); await premise.reload() }
  async function recheckRead() {
    // Action authorization is decided by the server; don't confuse write-only loss with read loss.
    await premise.reload()
  }
  async function stage() {
    if (busy.current || !input?.markdown.trim() || premise.status !== 'success' || !premise.data.sides) return
    const { meta, sides } = premise.data
    const lease = access.begin()
    const proposal = { ...input, request_id: crypto.randomUUID(), base_revision_id: meta.current, expected_pending_revision_id: meta.pending }
    busy.current = true; setPending(true); setReview(null); setError(null); setNotice(null); setNormal(null)
    try {
      const preview = await previewKnowledge(target, proposal, sides, meta.contentSeq, lease.signal)
      if (lease.isCurrent()) setReview({ preview, input: { ...proposal, ...preview.canonical }, editor: input })
    } catch (e) {
      if (!lease.isCurrent()) return
      if (e instanceof ApiError) {
        const normalized = canonicalKnowledge(e)
        if (normalized) setNormal(normalized)
        else if (e.status === 409) { setNotice('changed'); await reload() }
        else { setError(e); if (readChainProblem(e) === 'access-lost') await recheckRead() }
      } else setNotice('changed')
    } finally { if (lease.isCurrent()) { busy.current = false; setPending(false) } }
  }

  async function send(request: KnowledgeProposal, recheck: boolean) {
    if (busy.current || (!recheck && (!review || !input || !sameDraft(input, review.editor)))) return
    const lease = access.begin()
    busy.current = true; setPending(true); setReview(null); setError(null); setNotice(null); setNormal(null)
    let dispatched = false
    try {
      if (recheck) await readManagementRecord(target, lease.signal)
      if (!lease.isCurrent()) return
      dispatched = true
      const receipt = await submitKnowledge(target, request)
      if (!lease.isCurrent()) return
      setUnknown(null)
      if (receipt.result === 'committed') { onLost(true); return }
      setNotice(receipt.result === 'unchanged' ? 'unchanged' : 'submitted')
      setInput(null); setDirty(false)
      await premise.reload()
    } catch (e) {
      if (!lease.isCurrent()) return
      if (dispatched && (!(e instanceof ApiError) || e.status === 0 || e.status >= 500 || e.status < 400)) {
        setUnknown(request); setNotice('unknown')
        return
      }
      if (e instanceof ApiError && !dispatched && readChainProblem(e) === 'access-lost') { onLost(false, e); return }
      setUnknown(null)
      const normalized = canonicalKnowledge(e)
      if (normalized) setNormal(normalized)
      else if (e instanceof ApiError) {
        if (e.status === 409 && e.code !== 'request_id_conflict') { setNotice('changed'); await reload() }
        else { setError(e); if (readChainProblem(e) === 'access-lost') await recheckRead() }
      }
    } finally { if (lease.isCurrent()) { busy.current = false; setPending(false) } }
  }

  const sides = premise.status === 'success' ? premise.data.sides : null
  return <div className="min-h-0 flex-1 space-y-3 overflow-auto px-4 py-5">
    <h1>{t('knowledge.c.propose')}</h1>
    {notice && <Alert>{t(`knowledge.c.${notice}`)}</Alert>}
    {error && <KnowledgeError error={error} />}
    {premise.status === 'loading' && <KnowledgeLoading />}
    {premise.status === 'error' && <KnowledgeError error={premise.error} retry={() => void reload()} />}
    {premise.status === 'success' && !sides && <Alert>{t(premise.data.meta.format === 'legacy' ? 'knowledge.c.legacy' : 'knowledge.c.prerequisite')}</Alert>}
    {normal && <Alert><p>{t('knowledge.c.normalizeHint')}</p><pre className="whitespace-pre-wrap wrap-anywhere">{normal.title}{'\n'}{normal.markdown}</pre>
      <Button onClick={() => edit(normal)}>{t('knowledge.c.useNormalized')}</Button></Alert>}
    {input && <form className="space-y-3" onSubmit={e => { e.preventDefault(); void stage() }}>
      <label className="block">{t('knowledge.c.title')}<Input value={input.title} disabled={pending || !!review || !!unknown} onChange={e => edit({ ...input, title: e.target.value })} /></label>
      <label className="block">{t('knowledge.c.markdown')}<Textarea rows={10} value={input.markdown} disabled={pending || !!review || !!unknown} onChange={e => edit({ ...input, markdown: e.target.value })} /></label>
      {!review && !unknown && sides && <div className="flex flex-wrap gap-2">
        {sides.pending && <Button disabled={pending} onClick={() => { if (window.confirm(t('knowledge.c.copyWarning')) && sides.pending) edit(sides.pending) }}>{t('knowledge.c.copyPending')}</Button>}
        <Button type="submit" loading={pending} disabled={!input.markdown.trim()}>{t('knowledge.c.preview')}</Button>
      </div>}
    </form>}
    {review && sides && !pending && <>
      <div className="grid min-w-0 gap-3 min-[900px]:grid-cols-2">
        <SourceDiff side={review.preview.current} title={t('knowledge.c.fromCurrent')} />
        <SourceDiff side={review.preview.pending} title={t('knowledge.c.fromPending')} />
      </div>
      <div className="flex flex-wrap gap-2"><Button onClick={() => setReview(null)}>{t('knowledge.c.continueEditing')}</Button>
        <Button variant="primary" onClick={() => void send(review.input, false)}>{review.input.expected_pending_revision_id
          ? t('knowledge.c.replace', { id: review.input.expected_pending_revision_id }) : t('knowledge.c.submit')}</Button></div>
    </>}
    {unknown && <Button loading={pending} onClick={() => void send(unknown, true)}>{t('knowledge.c.check')}</Button>}
  </div>
}
