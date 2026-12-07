import { useContext, useRef } from 'react'
import type { LibraryLabel } from '@/api/knowledge'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { Button } from '@/components/ui/button'
import { Field, Select } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import { labelOption } from './labelOption'
import { LibraryPanel } from './LibraryPanel'
import type { useSkillListFilters } from './skillListQuery'

function selectedLabel(labels: LibraryLabel[], labelId: string) {
  const label = labels.find(label => label.id === labelId)
  return label ? labelOption(label).label : labelId
}

export function SkillFilterPanel({ filters, labels }: {
  filters: ReturnType<typeof useSkillListFilters>
  labels: LibraryLabel[]
}) {
  const t = useT()
  const nameInput = useRef<HTMLInputElement>(null)
  const labelText = selectedLabel(labels, filters.labelId) || t('knowledge.skill.allLabels')
  return <LibraryPanel>
    <div className="mx-2 grid gap-3 border-t border-border px-2 py-4">
      <h2 className="m-0 font-sans text-sm font-semibold text-heading">{t('knowledge.skill.filterTitle')}</h2>
      <Field label={t('knowledge.skill.nameFilter')}>
        <Input ref={nameInput} type="search" className="min-h-9" value={filters.name}
          onChange={event => filters.setFilter('q', event.target.value)} />
      </Field>
      <Field label={t('knowledge.labels')}>
        <Select className="min-h-9" aria-label={t('knowledge.skill.activeLabel', { label: labelText })}
          value={filters.labelId} placeholder={labelText} onValueChange={value => filters.setFilter('label_id', value)}
          options={[{ value: '', label: t('knowledge.skill.allLabels') }, ...labels.map(labelOption)]} />
      </Field>
      <Button variant="ghost" size="sm" className="w-fit px-0 text-primary" disabled={!filters.name && !filters.labelId}
        onClick={() => {
          nameInput.current?.focus({ preventScroll: true })
          filters.clear()
        }}>{t('knowledge.skill.clearFilters')}</Button>
    </div>
  </LibraryPanel>
}

export function SkillFilterSummary({ name, labelId, labels }: {
  name: string
  labelId: string
  labels: LibraryLabel[]
}) {
  const t = useT()
  const workbench = useContext(WorkbenchContext)
  if ((!name && !labelId) || workbench?.mobilePanelOpen) return null
  return <div className={cn('flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-muted-foreground',
    workbench?.desktopPanelOpen && 'min-[641px]:hidden')}>
    <span>{t('knowledge.skill.activeFilters')}</span>
    {name && <span className="min-w-0 rounded border border-border bg-muted px-2 py-1 [overflow-wrap:anywhere]">
      {t('knowledge.skill.activeName', { name })}
    </span>}
    {labelId && <span className="min-w-0 rounded border border-border bg-muted px-2 py-1 [overflow-wrap:anywhere]">
      {t('knowledge.skill.activeLabel', { label: selectedLabel(labels, labelId) })}
    </span>}
  </div>
}
