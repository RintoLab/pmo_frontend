import { useContext, useRef } from 'react'
import type { LabelMatch, LibraryLabel } from '@/api/knowledge'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { selectedLabels } from '@/lib/labelFilterPresentation'
import { useI18n, useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import { RequirementLabelFilter } from '@/pages/requirements/RequirementLabelFilter'
import { LibraryPanel } from './LibraryPanel'
import type { useSkillListFilters } from './skillListQuery'

export function SkillFilterPanel({ filters, labels }: {
  filters: ReturnType<typeof useSkillListFilters>
  labels: LibraryLabel[] | null
}) {
  const t = useT()
  const nameInput = useRef<HTMLInputElement>(null)
  return <LibraryPanel>
    <div className="mx-2 grid min-w-0 gap-3 border-t border-border px-2 py-4">
      <h2 className="m-0 font-sans text-sm font-semibold text-heading">{t('knowledge.skill.filterTitle')}</h2>
      <Field label={t('knowledge.skill.nameFilter')}>
        <Input ref={nameInput} type="search" className="min-h-9" value={filters.name}
          onChange={event => filters.setName(event.target.value)} />
      </Field>
      {labels && <RequirementLabelFilter candidates={labels} ids={filters.labelIds} mode={filters.labelMatch}
        onIds={ids => filters.setLabels(ids, filters.labelMatch)} onMode={mode => filters.setLabels(filters.labelIds, mode)} />}
      <Button variant="ghost" size="sm" className="w-fit px-0 text-primary" disabled={!filters.name && !filters.labelIds.length}
        onClick={() => {
          nameInput.current?.focus({ preventScroll: true })
          filters.clear()
        }}>{t('knowledge.skill.clearFilters')}</Button>
    </div>
  </LibraryPanel>
}

export function SkillFilterSummary({ name, labelIds, labelMatch, labels }: {
  name: string
  labelIds: string[]
  labelMatch: LabelMatch
  labels: LibraryLabel[] | null
}) {
  const { t, locale } = useI18n()
  const workbench = useContext(WorkbenchContext)
  if ((!name && !labelIds.length) || workbench?.mobilePanelOpen) return null
  return <div className={cn('flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-muted-foreground',
    workbench?.desktopPanelOpen && 'min-[641px]:hidden')}>
    <span>{t('knowledge.skill.activeFilters')}</span>
    {name && <span className="min-w-0 rounded border border-border bg-muted px-2 py-1 [overflow-wrap:anywhere]">
      {t('knowledge.skill.activeName', { name })}
    </span>}
    {labelIds.length > 1 && <span>{t(`knowledge.skill.activeLabelMatch.${labelMatch}`)}</span>}
    {labels && selectedLabels(labels, labelIds, locale).map(label => {
      const { id } = label
      return <span key={id} className="min-w-0 rounded-full border border-border bg-muted px-2 py-1 [overflow-wrap:anywhere]">
        {label.name ? <span className="uppercase">{label.name}: {label.value}</span> : t('requirements.labels.unavailable')}
      </span>
    })}
  </div>
}
