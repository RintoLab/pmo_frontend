import { EmptyState } from '@/components/ui/empty-state'
import { useT } from '@/i18n/context'
import { eventKey, eventName, sourceName, type EventKey } from './model'
import { ReadState } from './shared'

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
                <td className="px-2 py-2">{eventName(event, t)}</td>
                <td className="px-2 py-2"><code className="text-xs text-muted-foreground">{event.type}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  )
}
