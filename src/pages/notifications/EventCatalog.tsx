import { EmptyState } from '@/components/ui/empty-state'
import { translate, type MessageKey } from '@/i18n'
import { useT } from '@/i18n/context'
import { eventKey, eventNameKey, sourceName, type EventKey } from './model'
import { ReadState } from './shared'

// Catalog-only names: keep the other notification surfaces' display text as-is.
const catalogNameKeys: Record<string, MessageKey> = {
  'fact.revision_proposed': 'notifications.catalog.factRevisionProposed',
  'fact.revision_decided': 'notifications.catalog.factRevisionDecided',
  'fact.updated': 'notifications.catalog.factUpdated',
  'fact.exploration_requested': 'notifications.catalog.factExplorationRequested',
  'fact.resource_exploration_requested': 'notifications.catalog.factResourceExplorationRequested',
  'habit.revision_proposed': 'notifications.catalog.habitRevisionProposed',
  'habit.revision_decided': 'notifications.catalog.habitRevisionDecided',
  'habit.updated': 'notifications.catalog.habitUpdated',
  'habit.exploration_requested': 'notifications.catalog.habitExplorationRequested',
  'habit.resource_exploration_requested': 'notifications.catalog.habitResourceExplorationRequested',
  'skill.created': 'notifications.catalog.skillCreated',
  'skill.updated': 'notifications.catalog.skillUpdated',
  'skill.source_review_needed': 'notifications.catalog.skillSourceReviewNeeded',
}

function CatalogEventName({ type }: { type: string }) {
  const key = Object.hasOwn(catalogNameKeys, type) ? catalogNameKeys[type] : eventNameKey(type)
  if (!key) return type
  return <><span lang="zh-CN">{translate('zh-CN', key)}</span>（<span lang="en-US">{translate('en-US', key)}</span>）</>
}

type CatalogState = { data?: EventKey[]; loading: boolean; error: string; reload: () => void }

export function EventCatalog({ state }: { state: CatalogState }) {
  const t = useT()
  if (state.loading || state.error) return <ReadState state={state} />
  if (!state.data?.length) return <EmptyState title={t('notifications.catalogEmpty')} />

  const groups = new Map<string, EventKey[]>()
  for (const event of state.data) {
    const group = groups.get(event.source)
    if (group) group.push(event)
    else groups.set(event.source, [event])
  }
  return (
    <div className="space-y-4">
      {[...groups].map(([source, events]) => (
        <table key={source} className="w-full table-fixed text-left [overflow-wrap:anywhere]">
          <caption className="caption-top px-2 pb-2 text-left text-base font-semibold text-heading">
            {sourceName(source)}
          </caption>
          <thead className="bg-muted text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="w-[43%] border-b border-border px-2 py-2">{t('notifications.eventName')}</th>
              <th scope="col" className="border-b border-border px-2 py-2">{t('notifications.eventIdentifier')}</th>
            </tr>
          </thead>
          <tbody>
            {events.map((event) => (
              <tr key={eventKey(event)} className="border-b border-border align-top">
                <td className="px-2 py-2"><CatalogEventName type={event.type} /></td>
                <td className="px-2 py-2"><code className="text-xs text-muted-foreground">{event.type}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  )
}
