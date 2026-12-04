import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { useT } from '@/i18n/context'
import type { McpTokenCatalog } from '@/api/mcpTokens'

export function CapabilityPicker({ catalog, selected, onSetChecked }: {
  catalog: McpTokenCatalog
  selected: ReadonlySet<string>
  onSetChecked: (keys: readonly string[], checked: boolean) => void
}) {
  const t = useT()
  const [query, setQuery] = useState('')
  const search = query.trim().toLowerCase()
  const groups = ([
    { title: 'mcpTokens.tools', entries: catalog.tools },
    { title: 'mcpTokens.resources', entries: catalog.resources },
    { title: 'mcpTokens.resourceTemplates', entries: catalog.resource_templates },
  ] as const).map(({ title, entries }) => ({
    title,
    total: entries.length,
    visible: entries.filter(({ name, key, description, aliases }) =>
      [name, key, description, ...aliases].some((text) => text.toLowerCase().includes(search)),
    ),
  }))
  const visibleKeys = groups.flatMap(({ visible }) => visible.map(({ key }) => key))
  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="font-semibold">{t('mcpTokens.grants')}</legend>
      <p className="text-muted-foreground">{t('mcpTokens.grantsHelp')}</p>
      <label className="block">
        <span className="sr-only">{t('mcpTokens.search')}</span>
        <Input type="search" placeholder={t('mcpTokens.search')} value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={visibleKeys.every((key) => selected.has(key))}
          onClick={() => onSetChecked(visibleKeys, true)}>
          {t(search ? 'mcpTokens.selectMatches' : 'mcpTokens.selectAll')}
        </Button>
        <Button size="sm" disabled={!visibleKeys.some((key) => selected.has(key))}
          onClick={() => onSetChecked(visibleKeys, false)}>
          {t(search ? 'mcpTokens.unselectMatches' : 'mcpTokens.unselectAll')}
        </Button>
      </div>
      {groups.map(({ title, total, visible }) => (
        <section key={title} className="overflow-hidden rounded-md border border-border">
          <h3 className="flex items-center gap-2 bg-muted px-3 py-2 font-sans text-[13px] font-medium">
            {t(title)} <Badge>{total}</Badge>
          </h3>
          {visible.length > 0 ? (
            <ul className="divide-y divide-border">
              {visible.map((item) => (
                <li key={item.key}>
                  <label className="flex cursor-pointer items-start gap-2.5 px-3 py-2.5 hover:bg-muted/50">
                    <input type="checkbox" checked={selected.has(item.key)} onChange={(event) => onSetChecked([item.key], event.target.checked)}
                      aria-label={item.name} aria-describedby={`capability-description-${encodeURIComponent(item.key)}`}
                      className="mt-0.5 size-4 shrink-0 accent-primary" />
                    <span id={`capability-description-${encodeURIComponent(item.key)}`} className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
                      <code className="block font-semibold">{item.name}</code>
                      {item.description && <span className="block text-muted-foreground">{item.description}</span>}
                      {item.aliases.length > 0 && (
                        <span className="block text-xs text-muted-foreground">
                          {t('mcpTokens.aliases')} <code>{item.aliases.join(', ')}</code>
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 py-2.5 text-muted-foreground">
              {t(total === 0 ? 'mcpTokens.emptyDirectory' : 'mcpTokens.noMatches')}
            </p>
          )}
        </section>
      ))}
    </fieldset>
  )
}
