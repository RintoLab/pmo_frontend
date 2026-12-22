import { isOpenRequirement } from '@/types/requirementLifecycle'
import { useState } from 'react'
import { useRequirementCards } from '@/hooks/RequirementCardsContext'
import { ClipboardList, GitBranch, Plus } from 'lucide-react'
import { requirementAncestry } from '@/lib/requirementAncestry'
import { useAsync } from '@/hooks/useAsync'
import { useFlash } from '@/components/ui/flashContext'
import { createRequirement, listRequirements } from '@/api/requirements'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { useDirectRequirements } from './useDirectRequirements'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { Requirement } from '@/types/requirements'
import { RequirementForm } from './RequirementForm'
import { RequirementList } from './RequirementList'

type TabProps = { parent?: Requirement; onOpen?: (id: string) => void }

export function RequirementsTab(props: TabProps) {
  const query = useDirectRequirements(props.parent?.id)
  return <RequirementsTabContent {...props} query={query} />
}

export function RequirementsTabContent({ parent, onOpen, query }: TabProps & { query: ReturnType<typeof useDirectRequirements> }) {
  const { t } = useI18n()
  const cards = useRequirementCards()
  const flash = useFlash()
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const needsAncestors = !!parent?.parent_id && !parent.archived_at && isOpenRequirement(parent.status)
  const ancestry = useAsync(async signal => needsAncestors
    ? new Map((await listRequirements(signal, 'all')).data.map(row => [row.id, row])) : null,
    [parent?.id, needsAncestors, cards.revision])
  const canCreate = !parent || (needsAncestors
    ? ancestry.status === 'success' && !!ancestry.data && requirementAncestry(parent, ancestry.data) === 'open'
    : !parent.archived_at && !parent.parent_id && isOpenRequirement(parent.status))
  const newLabel = t(parent ? 'requirements.children.new' : 'requirements.new')
  const createButton = canCreate ? <Button size={parent ? 'sm' : 'md'} variant={parent ? 'ghost' : 'primary'} className={parent ? undefined : 'text-sm font-medium'} onClick={() => setCreating(true)}><Plus aria-hidden className={parent ? 'size-3.5' : 'size-4'} />{newLabel}</Button> : undefined

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className={parent ? 'font-[family-name:var(--ui)] text-[0.72rem] font-semibold tracking-wide text-muted-foreground uppercase' : 'font-[family-name:var(--ui)] text-lg font-semibold tracking-tight text-heading'}>{t(parent ? 'requirements.children.title' : 'requirements.title')}</h2>
          {query.data ? <span className={parent ? 'rounded bg-muted px-1.5 py-0.5 text-[0.7rem] tabular-nums text-muted-foreground' : 'text-xs tabular-nums text-muted-foreground'}>{query.data.length}</span> : null}
        </div>
        {createButton}
      </div>
      {parent && !canCreate && !parent.archived_at ? <p className="text-sm">{t('requirements.lifecycle.childrenNeedOpen')}</p> : null}
      {ancestry.error ? <Alert variant="error">{ancestry.error.summary}<Button onClick={() => void ancestry.reload()}>{t('common.retry')}</Button></Alert> : null}
      {query.error ? <Alert variant="error" title={t('common.loadFailed')}>
        {query.error.summary}
        <div className="mt-2"><Button size="sm" onClick={() => void query.reload()}>{t('common.retry')}</Button></div>
      </Alert> : null}
      {query.status === 'loading' && !query.data ? <Spinner /> : null}
      {query.data?.length === 0 ? <div className={cn('flex gap-3 py-5', !parent && 'rounded-[18px] border border-border/70 bg-muted/60 px-5')}>
        <ClipboardList aria-hidden className={cn('mt-0.5 size-5 shrink-0 text-muted-foreground', !parent && 'box-content rounded-xl bg-card p-2 shadow-xs')} />
        <div className="space-y-1">
          <p className="text-sm font-medium text-heading">{t(parent ? 'requirements.children.emptyTitle' : 'requirements.emptyTitle')}</p>
          <p className="max-w-prose text-[0.82rem] leading-relaxed text-muted-foreground">{t(parent ? 'requirements.children.emptyDescription' : 'requirements.emptyDescription')}</p>
        </div>
      </div> : null}
      {query.data && query.data.length > 0 ? <RequirementList items={query.data} compact={Boolean(parent)} soft={!parent} onOpen={onOpen} /> : null}
      <Modal open={creating && canCreate} title={newLabel} onClose={() => !busy && setCreating(false)}>
        {parent ? <p className="mb-4 flex items-center gap-2 text-[0.82rem] text-muted-foreground"><GitBranch aria-hidden className="size-3.5 shrink-0" /><span className="truncate">{parent.title}</span></p> : null}
        {creating ? <RequirementForm
          creating
          initial={{ title: '', description: '' }}
          onBusyChange={setBusy}
          onCancel={() => setCreating(false)}
          onSubmit={async (input) => {
            if (!canCreate) return
            const result = await createRequirement({ ...input, ...(parent ? { parent_id: parent.id } : {}) })
            setCreating(false)
            cards.changed()
            if (result.result === 'committed') { flash.success(t('draftBusiness.committed')); return }
            if (onOpen) onOpen(result.id)
            else cards.open({ id: result.id, title: result.title })
          }}
        /> : null}
      </Modal>
    </div>
  )
}
