import { useRef } from 'react'
import { Search } from 'lucide-react'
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

const filterRow = 'grid grid-cols-[3.25rem_minmax(0,1fr)] items-center gap-1.5'
const fieldControl = 'min-h-8 max-[640px]:min-h-11'

function Pills({ label, value, options, onChange }: {
  label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void
}) {
  return <div role="group" aria-label={label} className={filterRow}>
    <span>{label}</span>
    <div className="flex rounded-full border border-border bg-muted p-0.5">{options.map(option => <button type="button"
      key={option.value} aria-pressed={value === option.value} onClick={() => onChange(option.value)}
      className="min-h-7 min-w-0 flex-1 rounded-full border border-transparent px-0.5 py-1 text-xs leading-tight text-muted-foreground [overflow-wrap:anywhere] hover:bg-card/70 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-pressed:border-primary/35 aria-pressed:bg-card aria-pressed:font-semibold aria-pressed:text-primary max-[640px]:min-h-11">{option.label}</button>)}</div>
  </div>
}

export function DocumentLibraryFilters({ query, change, candidateVersion }: {
  query: DocumentLibraryQuery; change: (changes: Parameters<typeof changeLibrarySearch>[1]) => void; candidateVersion: number
}) {
  const t = useT()
  const nameInput = useRef<HTMLInputElement>(null)
  const candidates = useAsync(signal => documentLabelCandidates(signal), [candidateVersion])
  const all = { value: '', label: t('docs.filter.all') }
  return <div data-document-library-filters="">
    <section className="space-y-3 border-b border-border p-3">
      <div className="flex items-center justify-between"><h2 className="font-sans text-[13px] font-semibold">{t('docs.library.basic')}</h2>
        <Button size="sm" variant="ghost" disabled={!query.status && query.pin === undefined && !query.name && !query.kind}
          onClick={() => { change({ status: '', pin: '', q: '', kind: '' }); nameInput.current?.focus() }}>{t('docs.filter.clear')}</Button></div>
      <Pills label={t('docs.filter.stage.label')} value={query.status ?? ''} onChange={status => change({ status })}
        options={[all, ...(['formal', 'draft'] as const).map(value => ({ value, label: t(`docs.filter.stage.${value}`) }))]} />
      <Pills label={t('docs.library.pin')} value={String(query.pin ?? '')} onChange={pin => change({ pin })}
        options={[all, { value: 'true', label: t('docs.library.pinned') }, { value: 'false', label: t('docs.library.unpinned') }]} />
      <label className={filterRow}>
        <span>{t('docs.library.name')}</span>
        <span className="relative">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input ref={nameInput} type="search" aria-label={t('docs.filter.name')} placeholder={t('docs.filter.namePlaceholder')}
            className={`${fieldControl} pl-7`} value={query.name} onChange={e => change({ q: e.target.value })} />
        </span>
      </label>
      <label className={filterRow}>
        <span>{t('docs.library.type')}</span>
        <Select aria-label={t('docs.kind.label')} className={fieldControl} value={query.kind ?? ''} onValueChange={kind => change({ kind })}
          options={[{ value: '', label: t('docs.kind.all') }, ...DOCUMENT_KINDS.map(value => ({ value, label: t(`docs.kind.${value}`) }))]} />
      </label>
    </section>
    <div className="border-b border-border p-3">
      {candidates.status === 'success' ? <RequirementLabelFilter candidates={candidates.data.data} ids={query.labelIds} mode={query.labelMatch}
        onIds={ids => change({ label_ids: ids.join(','), label_match: ids.length > 1 ? query.labelMatch : '' })}
        onMode={mode => change({ label_match: mode })} /> : candidates.error ? <Alert variant="error" title={t('requirements.labels.title')}>
          {candidates.error.summary} <Button size="sm" onClick={() => void candidates.reload()}>{t('common.retry')}</Button></Alert> : <Spinner />}
    </div>
    <div className="p-3">
      <Field label={t('docs.library.sort')} hint={t('docs.library.sortHint')}><Select aria-label={t('docs.library.sort')}
        className={fieldControl} value={query.sort} onValueChange={sort => change({ sort })}
        options={librarySorts.map(value => ({ value, label: t(`docs.library.${value}`) }))} /></Field>
    </div>
  </div>
}
