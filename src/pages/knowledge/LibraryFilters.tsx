import { useContext, useRef, type ReactNode } from 'react'
import { Tag, X } from 'lucide-react'
import type { LibraryLabel } from '@/api/knowledge'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { Button } from '@/components/ui/button'
import { Field, Select } from '@/components/ui/field'
import { useT } from '@/i18n/context'
import { labelFilterPresentation } from '@/lib/labelFilterPresentation'
import { cn } from '@/lib/utils'
import { RequirementLabelFilter } from '@/pages/requirements/RequirementLabelFilter'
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
        <RequirementLabelFilter
          candidates={labels}
          ids={filters.labelIds}
          mode={filters.labelMatch}
          onIds={filters.setLabelIds}
          onMode={filters.setLabelMatch}
        />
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
      {filters.labelIds.length > 0 && (
        <div className={cn('flex flex-wrap gap-1.5', workbench?.mobilePanelOpen && 'hidden',
          workbench?.desktopPanelOpen ? 'min-[641px]:hidden' : 'min-[641px]:flex')}>
          {filters.labelIds.map(id => {
            const selected = labels.find(label => label.id === id)
            const { caption, colorClass } = labelFilterPresentation(
              selected?.name ?? '', selected?.value ?? t('requirements.labels.unavailable'),
            )
            return <Button key={id} size="sm" variant="ghost" className={cn('max-w-full rounded-full', colorClass)}
              aria-label={t('knowledge.labels.clearFilter', { label: caption })}
              onClick={() => {
                results.current?.focus()
                filters.setLabelIds(filters.labelIds.filter(other => other !== id))
              }}>
              <Tag aria-hidden className="size-3.5" />
              <span className="min-w-0 truncate">{caption}</span>
              <X aria-hidden className="size-3.5" />
            </Button>
          })}
        </div>
      )}
      <section aria-label={title} ref={results} tabIndex={-1}
        className="rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        {children}
      </section>
    </div>
  )
}
