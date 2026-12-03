import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { useT } from '@/i18n/context'
import type { McpTokenCatalog } from '@/api/mcpTokens'

export function CapabilityPicker({ catalog, selected, toggle }: {
  catalog: McpTokenCatalog
  selected: ReadonlySet<string>
  toggle: (key: string) => void
}) {
  const t = useT()
  const [query, setQuery] = useState('')
  const search = query.trim().toLowerCase()
  const groups = [
    { title: 'mcpTokens.tools', entries: catalog.tools },
    { title: 'mcpTokens.resources', entries: catalog.resources },
    { title: 'mcpTokens.resourceTemplates', entries: catalog.resource_templates },
  ] as const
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
      {groups.map(({ title, entries }) => {
        const visible = entries.filter(({ name, key, description, aliases }) =>
          [name, key, description, ...aliases].some((text) => text.toLowerCase().includes(search)),
        )
        return (
          <section key={title} className="overflow-hidden rounded-md border border-border">
            <h3 className="flex items-center gap-2 bg-muted px-3 py-2 font-sans text-[13px] font-medium">
              {t(title)} <Badge>{entries.length}</Badge>
            </h3>
            {visible.length > 0 ? (
              <ul className="divide-y divide-border">
                {visible.map((item) => (
                  <li key={item.key}>
                    <label className="flex cursor-pointer items-start gap-2.5 px-3 py-2.5 hover:bg-muted/50">
                      <input type="checkbox" checked={selected.has(item.key)} onChange={() => toggle(item.key)}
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
                {t(entries.length === 0 ? 'mcpTokens.emptyDirectory' : 'mcpTokens.noMatches')}
              </p>
            )}
          </section>
        )
      })}
    </fieldset>
  )
}
