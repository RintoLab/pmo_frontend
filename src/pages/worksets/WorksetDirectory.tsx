import { useMemo, useState, type MouseEvent } from 'react'
import { NavLink } from 'react-router-dom'
import { FileText } from 'lucide-react'
import { listWorksetDocuments, readWorksetDirectory } from '@/api/worksets'
import type { ApiError } from '@/api/errors'
import type { Label } from '@/api/labels'
import type { WorksetDocumentSummary } from '@/types/worksets'
import { Button } from '@/components/ui/button'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { orderedLabels } from '@/lib/labelFilterPresentation'

export function WorksetDirectory({ bookId, rows, ready, linkClass, listState, onSelect, onError, onReload }: {
  bookId: string; rows: WorksetDocumentSummary[]; ready: boolean; linkClass: string; listState: unknown
  onSelect: (event: MouseEvent) => void; onError: (error: ApiError) => void; onReload: () => void
}) {
  const { t, locale } = useI18n()
  const [ids, setIds] = useState<string[]>([])
  const [match, setMatch] = useState<'any' | 'all'>('any')
  const [input, setInput] = useState('')
  const [q, setQ] = useState('')
  const source = useMemo(() => {
    if (!ready) return { kind: 'pending' } as const
    try {
      const result = readWorksetDirectory(rows, bookId)
      return result ? { kind: 'ready', rows: result } as const : { kind: 'legacy' } as const
    } catch { return { kind: 'invalid' } as const }
  }, [bookId, ready, rows])
  const active = !!(q || ids.length)
  const criteria = JSON.stringify([bookId, q, ids, match])
  const filtered = useAsync(async signal => {
    if (!active || source.kind !== 'ready') return null
    const { data } = await listWorksetDocuments(bookId, { q, labelIds: ids, match }, signal)
    return { criteria, source, data }
  }, [criteria, source], { clearOnError: true, onError })
  const result = active && source.kind === 'ready' && filtered.status === 'success' &&
    filtered.data?.criteria === criteria && filtered.data.source === source ? filtered.data.data : null
  const catalogue = new Map<string, Label>()
  if (source.kind === 'ready') for (const row of source.rows) {
    for (const label of row.content_labels) catalogue.set(label.id, label)
  }
  const available = orderedLabels([...catalogue.values()].filter(label => !ids.includes(label.id)), locale)
  const links = active && source.kind !== 'legacy' && source.kind !== 'invalid' ? result ?? [] : rows
  const fullLabels = active ? result : source.kind === 'ready' ? source.rows : null
  const labelsByDraft = new Map(fullLabels?.map(row => [row.id, row.content_labels]))
  function clear() { setIds([]); setMatch('any'); setInput(''); setQ('') }

  return <>
    {source.kind === 'ready' && <details className="my-1 rounded-sm border border-border p-2 text-xs" open={active || undefined}>
      <summary className="cursor-pointer">{t('worksets.documentFilters')}</summary>
      <form className="mt-2 flex gap-1" onSubmit={event => { event.preventDefault(); setQ(input.trim()) }}>
        <input type="search" className="w-full min-w-0 rounded border border-border px-1" aria-label={t('worksets.documentQuery')}
          value={input} onChange={event => {
            const value = event.target.value
            setInput(value)
            if (!value) setQ('')
          }} />
        <Button type="submit" size="sm">{t('worksets.searchDocuments')}</Button>
      </form>
      <label className="mt-2 block">{t('worksets.addDocumentLabel')}
        <select className="block w-full rounded border border-border bg-card" value="" disabled={!available.length || ids.length >= 50}
          onChange={event => { const id = event.target.value; if (catalogue.has(id)) setIds(previous => [...new Set([...previous, id])]) }}>
          <option value="">{t('worksets.chooseDocumentLabel')}</option>
          {available.map(label => <option key={label.id} value={label.id}>{label.name}: {label.value}</option>)}
        </select>
      </label>
      {ids.length > 0 && <>
        <label className="mt-2 block">{t('worksets.matchDocumentLabels')}
          <select className="ml-1 rounded border border-border bg-card" value={match}
            onChange={e => setMatch(e.target.value === 'all' ? 'all' : 'any')}>
            <option value="any">{t('worksets.matchAny')}</option>
            <option value="all">{t('worksets.matchAll')}</option>
          </select>
        </label>
        <ul className="mt-1 space-y-1">{ids.map(id => {
          const label = catalogue.get(id)
          const caption = label ? `${label.name}: ${label.value}` : t('requirements.labels.unavailable')
          return <li key={id}><button type="button" aria-label={t('requirements.labels.remove', { label: caption })}
            className="rounded border border-border px-1 text-start break-words" onClick={() => setIds(ids.filter(value => value !== id))}>{caption} ×</button></li>
        })}</ul>
      </>}
      {active && <Button size="sm" variant="ghost" onClick={clear}>{t('worksets.clearDocumentFilters')}</Button>}
    </details>}
    {(source.kind === 'legacy' || source.kind === 'invalid') && <p role="status" className="px-2 text-xs">
      {t('worksets.documentLabelsUnavailable')} <Button size="sm" onClick={onReload}>{t('common.retry')}</Button>
    </p>}
    {active && source.kind === 'ready' && result === null && (filtered.error ?
      <p role="alert" className="px-2 text-xs">{filtered.error.summary} <Button size="sm" onClick={filtered.reload}>{t('common.retry')}</Button></p> :
      <p role="status" className="px-2 text-xs">{t('common.loading')}</p>)}
    {active && source.kind === 'pending' && <p role="status" className="px-2 text-xs">{t('common.loading')}</p>}
    {links.map(doc => <NavLink end key={doc.id} to={`/worksets/${encodeURIComponent(bookId)}/documents/${encodeURIComponent(doc.id)}`}
      state={listState} className={linkClass} onClick={onSelect}>
      <FileText aria-hidden /><span className="min-w-0 break-words">
        {doc.title}
        {(labelsByDraft.get(doc.id)?.length ?? 0) > 0 && <span className="mt-1 flex flex-wrap gap-1">
          {labelsByDraft.get(doc.id)?.map(label => <span key={label.id} className="rounded bg-muted px-1 text-xs">{label.name}: {label.value}</span>)}
        </span>}
      </span>
    </NavLink>)}
    {result?.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">{t('worksets.noMatchingDocuments')}</p>}
    {!active && ready && rows.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">{t('worksets.noDocuments')}</p>}
  </>
}
