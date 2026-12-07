import { useContext, useRef, type ReactNode } from 'react'
import { Tag, X } from 'lucide-react'
import type { LibraryLabel } from '@/api/knowledge'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { Button } from '@/components/ui/button'
import { Field, Select } from '@/components/ui/field'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import { labelOption } from './labelOption'
import { LibraryPanel } from './LibraryPanel'

import type { useLibraryFilters } from './useLibraryFilters'

export function LibraryFilterPanel({ filters, labels }: {
  filters: ReturnType<typeof useLibraryFilters>
  labels: LibraryLabel[]
}) {
  const t = useT()
  const all = { value: 'all', label: t('knowledge.all') }
  return (
    <LibraryPanel>
      <div className="grid grid-cols-1 gap-3 border-t border-border px-3 py-4">
        <Field label={t('knowledge.labels.filter')}>
          <Select className="w-full" aria-label={t('knowledge.labels.filter')} value={filters.labelIds.join(',')}
            placeholder={filters.labelIds.join(', ')} onValueChange={value => filters.setLabelIds(value ? [value] : [])}
            options={[{ value: '', label: all.label }, ...labels.map(labelOption)]} />
        </Field>
        <Field label={t('knowledge.confirmationFilter')}>
          <Select className="w-full" aria-label={t('knowledge.confirmationFilter')}
            value={filters.confirmed === undefined ? 'all' : String(filters.confirmed)}
            onValueChange={value => filters.setFilter('confirmed', value)}
            options={[
              all, { value: 'false', label: t('knowledge.notConfirmed') }, { value: 'true', label: t('knowledge.confirmed') },
            ]} />
        </Field>
        <Field label={t('knowledge.archiveFilter')}>
          <Select className="w-full" aria-label={t('knowledge.archiveFilter')}
            value={filters.archived === undefined ? 'all' : String(filters.archived)}
            onValueChange={value => filters.setFilter('archived', value)}
            options={[
              all, { value: 'false', label: t('knowledge.active') }, { value: 'true', label: t('knowledge.archived') },
            ]} />
        </Field>
      </div>
    </LibraryPanel>
  )
}

export function LibraryResults({ filters, labels, title, children }: {
  filters: ReturnType<typeof useLibraryFilters>
  labels: LibraryLabel[]
  title: string
  children: ReactNode
}) {
  const t = useT()
  const results = useRef<HTMLElement>(null)
  const workbench = useContext(WorkbenchContext)
  return (
    <div className="space-y-3">
      {filters.labelIds.map(id => {
        const selected = labels.find(label => label.id === id)
        const label = selected ? labelOption(selected).label : id
        return <Button key={id} size="sm" className={cn('max-w-full rounded-full',
          workbench?.mobilePanelOpen && 'hidden', workbench?.desktopPanelOpen ? 'min-[641px]:hidden' : 'min-[641px]:inline-flex')}
          aria-label={t('knowledge.labels.clearFilter', { label })}
          onClick={() => {
            results.current?.focus()
            filters.setLabelIds(filters.labelIds.filter(other => other !== id))
          }}>
          <Tag aria-hidden className="size-3.5" />
          <span className="min-w-0 truncate">{label}</span>
          <X aria-hidden className="size-3.5" />
        </Button>
      })}
      <section aria-label={title} ref={results} tabIndex={-1}
        className="rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        {children}
      </section>
    </div>
  )
}
