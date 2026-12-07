import { useRef } from 'react'
import { documentLabelCandidates, librarySorts, type DocumentLibraryQuery } from '@/api/documentLibrary'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, Select } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { RequirementLabelFilter } from '@/pages/requirements/RequirementLabelFilter'
import { DOCUMENT_KINDS } from '@/types/docs'
import type { changeLibrarySearch } from './documentLibrarySearch'

function Pills({ label, value, options, onChange }: {
  label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void
}) {
  return <div role="group" aria-label={label} className="space-y-1">
    <span className="text-xs font-semibold">{label}</span>
    <div className="flex rounded-full border border-border bg-muted p-0.5">{options.map(option => <button type="button"
      key={option.value} aria-pressed={value === option.value} onClick={() => onChange(option.value)}
      className="flex-1 rounded-full px-1 py-1 text-xs aria-pressed:bg-card aria-pressed:font-semibold aria-pressed:shadow-sm">{option.label}</button>)}</div>
  </div>
}

export function DocumentLibraryFilters({ query, change, candidateVersion }: {
  query: DocumentLibraryQuery; change: (changes: Parameters<typeof changeLibrarySearch>[1]) => void; candidateVersion: number
}) {
  const t = useT()
  const nameInput = useRef<HTMLInputElement>(null)
  const candidates = useAsync(signal => documentLabelCandidates(signal), [candidateVersion])
  const all = { value: '', label: t('docs.filter.all') }
  return <div className="space-y-4 p-3">
    <section className="space-y-3">
      <div className="flex items-center justify-between"><h2 className="text-sm">{t('docs.library.basic')}</h2>
        <Button size="sm" variant="ghost" disabled={!query.status && query.pin === undefined && !query.name && !query.kind}
          onClick={() => { change({ status: '', pin: '', q: '', kind: '' }); nameInput.current?.focus() }}>{t('docs.filter.clear')}</Button></div>
      <Pills label={t('docs.filter.stage.label')} value={query.status ?? ''} onChange={status => change({ status })}
        options={[all, ...(['formal', 'draft'] as const).map(value => ({ value, label: t(`docs.filter.stage.${value}`) }))]} />
      <Pills label={t('docs.library.pin')} value={String(query.pin ?? '')} onChange={pin => change({ pin })}
        options={[all, { value: 'true', label: t('docs.library.pinned') }, { value: 'false', label: t('docs.library.unpinned') }]} />
      <Field label={t('docs.filter.name')}><Input ref={nameInput} type="search" placeholder={t('docs.filter.namePlaceholder')}
        value={query.name} onChange={e => change({ q: e.target.value })} /></Field>
      <Field label={t('docs.kind.label')}><Select aria-label={t('docs.kind.label')} value={query.kind ?? ''} onValueChange={kind => change({ kind })}
        options={[{ value: '', label: t('docs.kind.all') }, ...DOCUMENT_KINDS.map(value => ({ value, label: t(`docs.kind.${value}`) }))]} /></Field>
    </section>
    {candidates.status === 'success' ? <RequirementLabelFilter candidates={candidates.data.data} ids={query.labelIds} mode={query.labelMatch}
      onIds={ids => change({ label_ids: ids.join(','), label_match: ids.length > 1 ? query.labelMatch : '' })}
      onMode={mode => change({ label_match: mode })} /> : candidates.error ? <Alert variant="error" title={t('requirements.labels.title')}>
        {candidates.error.summary} <Button size="sm" onClick={() => void candidates.reload()}>{t('common.retry')}</Button></Alert> : <Spinner />}
    <Field label={t('docs.library.sort')} hint={t('docs.library.sortHint')}><Select aria-label={t('docs.library.sort')}
      value={query.sort} onValueChange={sort => change({ sort })} options={librarySorts.map(value => ({ value, label: t(`docs.library.${value}`) }))} /></Field>
  </div>
}
