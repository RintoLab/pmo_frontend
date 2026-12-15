import { useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import type { RequirementLabel } from '@/api/requirements'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useI18n } from '@/i18n/context'
import { labelFilterPresentation, orderedLabels, selectedLabels } from '@/lib/labelFilterPresentation'
import { cn } from '@/lib/utils'

export function RequirementLabelFilter({ candidates, ids, mode, onIds, onMode, limit = 50, emptyText, hideMode }: {
  limit?: number; emptyText?: string; hideMode?: boolean
  candidates: RequirementLabel[]; ids: string[]; mode: 'any' | 'all'; onIds: (ids: string[]) => void; onMode: (mode: 'any' | 'all') => void
}) {
  const { t, locale } = useI18n()
  const addButton = useRef<HTMLButtonElement>(null)
  const [adding, setAdding] = useState(false)
  const [propertyId, setPropertyId] = useState('')
  const [valueSearch, setValueSearch] = useState('')
  const [open, setOpen] = useState(false)
  const ordered = orderedLabels(candidates, locale)
  const selected = selectedLabels(candidates, ids, locale)
  const available = ordered.filter(row => !ids.includes(row.id))
  // Names are user input and may even equal the Select's empty sentinel.
  const keys = new Map(available.map(row => [row.property_id, row.name]))
  const hasKey = keys.has(propertyId)
  const values = available.filter(row => row.property_id === propertyId && row.value.toLocaleLowerCase(locale).includes(valueSearch.trim().toLocaleLowerCase(locale)))
  function closeDraft() { setOpen(false); setAdding(false); setPropertyId(''); setValueSearch('') }
  return <section onKeyDown={e => {
    if (e.key === 'Escape' && adding && !open && !e.defaultPrevented) {
      e.preventDefault(); closeDraft(); addButton.current?.focus()
    }
  }} aria-label={t('requirements.labels.title')} className="space-y-2 rounded-md border border-border bg-muted/40 p-2">
    <div className="flex items-center gap-1"><strong className="mr-auto text-xs">{t('requirements.labels.title')}</strong>
      {!hideMode && ids.length > 1 && (['any', 'all'] as const).map(value => <button type="button" key={value} aria-pressed={mode === value} onClick={() => onMode(value)} className="rounded border border-border px-1 text-xs aria-pressed:bg-primary aria-pressed:text-primary-foreground">{value.toUpperCase()}</button>)}
      <Button ref={addButton} variant="ghost" size="sm" aria-label={t('requirements.labels.add')} aria-expanded={adding} disabled={ids.length >= limit || !keys.size} onClick={() => adding ? closeDraft() : setAdding(true)}><Plus aria-hidden className="size-3.5" /></Button>
    </div>
    <ul className="space-y-1">{selected.map(row => {
      const { caption, colorClass } = labelFilterPresentation(row.name, row.value || t('requirements.labels.unavailable'))
      return <li key={row.id} className={cn('flex max-w-full items-center justify-between gap-1 rounded-full px-2 text-xs', colorClass)}>
        <span className={cn('min-w-0 break-words', row.name && 'uppercase')}>{caption}</span><button type="button" aria-label={t('requirements.labels.remove', { label: caption })} className="p-1" onClick={() => onIds(ids.filter(id => id !== row.id))}><X aria-hidden className="size-3" /></button>
      </li>
    })}</ul>
    {!ids.length ? <p className="text-xs text-muted-foreground">{emptyText ?? t('requirements.labels.unrestricted')}</p> : null}
    {adding ? <div className="space-y-1">
      <Select aria-label={t('requirements.labels.key')} value={propertyId} placeholder={t('requirements.labels.key')}
        options={Array.from(keys, ([value, name]) => ({
          value, label: <span className="max-w-[var(--radix-dropdown-menu-trigger-width)] uppercase [overflow-wrap:anywhere]">{name}</span>,
        }))} onValueChange={id => { setPropertyId(id); setValueSearch('') }} />
      <Popover open={open && hasKey} onOpenChange={next => { setOpen(next); setValueSearch('') }}><PopoverTrigger asChild>
        <Button disabled={!hasKey} size="sm" className="w-full">{t('requirements.labels.value')}</Button>
      </PopoverTrigger><PopoverContent className="w-52 space-y-1 p-2">
        <Input type="search" aria-label={t('requirements.labels.search')} placeholder={t('requirements.labels.search')} value={valueSearch} onChange={e => setValueSearch(e.target.value)} />
        <ul className="max-h-52 overflow-auto">{values.map(row => <li key={row.id}><button type="button" className="w-full rounded px-2 py-1 text-left uppercase [overflow-wrap:anywhere] hover:bg-muted" onClick={() => { onIds([...ids, row.id]); closeDraft(); addButton.current?.focus() }}>{row.value}</button></li>)}</ul>
        {!values.length ? <p>{t('requirements.labels.noValues')}</p> : null}
      </PopoverContent></Popover>
      <Button size="sm" variant="ghost" onClick={() => { closeDraft(); addButton.current?.focus() }}>{t('common.cancel')}</Button>
    </div> : null}
  </section>
}
