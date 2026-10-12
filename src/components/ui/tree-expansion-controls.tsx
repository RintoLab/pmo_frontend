import { ChevronsDownUp, ChevronsUpDown } from 'lucide-react'
import { useI18n } from '@/i18n/context'

export function TreeExpansionControls({ allExpanded, expandAll, collapseAll }: { allExpanded: boolean; expandAll: () => void; collapseAll: () => void }) {
  const { t } = useI18n()
  const Icon = allExpanded ? ChevronsDownUp : ChevronsUpDown
  return <button type="button" onClick={allExpanded ? collapseAll : expandAll}
    className="inline-flex shrink-0 cursor-pointer items-center gap-1 py-1 text-xs text-muted-foreground/70 outline-none transition-colors hover:text-heading focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring">
    <Icon aria-hidden className="size-3.5" />
    <span>{t(allExpanded ? 'common.collapseAll' : 'common.expandAll')}</span>
  </button>
}
