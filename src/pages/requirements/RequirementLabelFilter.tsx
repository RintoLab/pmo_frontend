import { useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import type { RequirementLabel } from '@/api/requirements'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'

const colors = ['bg-primary/10 text-primary', 'bg-warning/10 text-warning', 'bg-secondary text-secondary-foreground', 'bg-accent text-accent-foreground', 'bg-muted text-muted-foreground']
const keyColor = (key: string) => colors[Array.from(key).reduce((hash, c) => (hash * 31 + c.charCodeAt(0)) >>> 0, 0) % colors.length]

export function RequirementLabelFilter({ candidates, ids, mode, onIds, onMode }: {
  candidates: RequirementLabel[]; ids: string[]; mode: 'any' | 'all'; onIds: (ids: string[]) => void; onMode: (mode: 'any' | 'all') => void
}) {
  const { t, locale } = useI18n()
  const addButton = useRef<HTMLButtonElement>(null)
  const [adding, setAdding] = useState(false)
  const [key, setKey] = useState('')
  const [valueSearch, setValueSearch] = useState('')
  const [open, setOpen] = useState(false)
  const ordered = [...candidates].sort((a, b) => a.name.localeCompare(b.name, locale) || a.value.localeCompare(b.value, locale) || a.id.localeCompare(b.id))
  const selected = ordered.filter(row => ids.includes(row.id))
  const available = ordered.filter(row => !ids.includes(row.id))
  const keys = [...new Set(available.map(row => row.name))]
  const values = available.filter(row => row.name === key && row.value.toLocaleLowerCase(locale).includes(valueSearch.trim().toLocaleLowerCase(locale)))
  function closeDraft() { setOpen(false); setAdding(false); setKey(''); setValueSearch('') }
  return <section onKeyDown={e => {
    if (e.key === 'Escape' && adding && !open && !e.defaultPrevented) {
      e.preventDefault(); closeDraft(); addButton.current?.focus()
    }
  }} aria-label={t('requirements.labels.title')} className="space-y-2 rounded-md border border-border bg-muted/40 p-2">
    <div className="flex items-center gap-1"><strong className="mr-auto text-xs">{t('requirements.labels.title')}</strong>
      {ids.length > 1 && (['any', 'all'] as const).map(value => <button type="button" key={value} aria-pressed={mode === value} onClick={() => onMode(value)} className="rounded border border-border px-1 text-xs aria-pressed:bg-primary aria-pressed:text-primary-foreground">{value.toUpperCase()}</button>)}
      <Button ref={addButton} variant="ghost" size="sm" aria-label={t('requirements.labels.add')} aria-expanded={adding} disabled={ids.length >= 50 || !keys.length} onClick={() => adding ? closeDraft() : setAdding(true)}><Plus aria-hidden className="size-3.5" /></Button>
    </div>
    <ul className="space-y-1">{[...selected, ...ids.filter(id => !candidates.some(row => row.id === id)).map(id => ({ id, name: '', value: t('requirements.labels.unavailable') }))].map(row => {
      const caption = row.name ? `${row.name}: ${row.value}` : row.value
      return <li key={row.id} className={cn('flex max-w-full items-center justify-between gap-1 rounded-full px-2 text-xs', keyColor(row.name))}>
        <span className="min-w-0 break-words">{caption}</span><button type="button" aria-label={t('requirements.labels.remove', { label: caption })} className="p-1" onClick={() => onIds(ids.filter(id => id !== row.id))}><X aria-hidden className="size-3" /></button>
      </li>
    })}</ul>
    {!ids.length ? <p className="text-xs text-muted-foreground">{t('requirements.labels.unrestricted')}</p> : null}
    {adding ? <div className="space-y-1">
      <Select aria-label={t('requirements.labels.key')} value={key} placeholder={t('requirements.labels.key')} options={keys.map(v => ({ value: v, label: v }))} onValueChange={v => { setKey(v); setValueSearch('') }} />
      <Popover open={open && !!key} onOpenChange={next => { setOpen(next); setValueSearch('') }}><PopoverTrigger asChild>
        <Button disabled={!key} size="sm" className="w-full">{t('requirements.labels.value')}</Button>
      </PopoverTrigger><PopoverContent className="w-52 space-y-1 p-2">
        <Input type="search" aria-label={t('requirements.labels.search')} placeholder={t('requirements.labels.search')} value={valueSearch} onChange={e => setValueSearch(e.target.value)} />
        <ul className="max-h-52 overflow-auto">{values.map(row => <li key={row.id}><button type="button" className="w-full rounded px-2 py-1 text-left hover:bg-muted" onClick={() => { onIds([...ids, row.id]); closeDraft(); addButton.current?.focus() }}>{row.value}</button></li>)}</ul>
        {!values.length ? <p>{t('requirements.labels.noValues')}</p> : null}
      </PopoverContent></Popover>
      <Button size="sm" variant="ghost" onClick={() => { closeDraft(); addButton.current?.focus() }}>{t('common.cancel')}</Button>
    </div> : null}
  </section>
}
