import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { useT } from '@/i18n/context'
import type { McpCapability, McpTokenCatalog } from '@/api/mcpTokens'

type PickerSelection = {
  selected: ReadonlySet<string>
  onSetChecked: (keys: readonly string[], checked: boolean) => void
}

function groupTools(tools: readonly McpCapability[]) {
  const groups = new Map<string | null, McpCapability[]>()
  for (const tool of tools) {
    const separator = tool.name.indexOf('-')
    const scope = separator > 0 && separator < tool.name.length - 1 ? tool.name.slice(0, separator) : null
    const group = groups.get(scope)
    if (group) group.push(tool)
    else groups.set(scope, [tool])
  }
  return groups
}

function ScopeHeading({ scope, entries, visibleCount, selected, onSetChecked }: PickerSelection & {
  scope: string | null
  entries: readonly McpCapability[]
  visibleCount: number
}) {
  const t = useT()
  const countId = useId()
  if (scope === null) {
    return <h4 className="bg-muted/50 px-3 py-2 font-sans text-[13px] font-medium">{t('mcpTokens.ungroupedTools')}</h4>
  }

  const total = entries.length
  const count = entries.filter(({ key }) => selected.has(key)).length
  const checked = count === total
  return (
    <h4 className="font-sans text-[13px] font-medium">
      <label className="flex cursor-pointer flex-wrap items-center gap-x-2.5 gap-y-1 bg-muted/50 px-3 py-2 hover:bg-muted has-checked:bg-primary-soft focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring">
        <input type="checkbox" checked={checked}
          ref={(node) => { if (node) node.indeterminate = count > 0 && !checked }}
          onChange={(event) => onSetChecked(entries.map(({ key }) => key), event.target.checked)}
          aria-label={t('mcpTokens.selectToolScope', { scope, total })} aria-describedby={countId}
          className="size-4 shrink-0 accent-primary" />
        <code className="min-w-0 font-semibold [overflow-wrap:anywhere]">{scope}</code>
        <span id={countId} className="ms-auto text-xs font-normal text-muted-foreground">
          {visibleCount < total
            ? t('mcpTokens.filteredToolScopeCount', { visible: visibleCount, count, total })
            : t('mcpTokens.toolScopeCount', { count, total })}
        </span>
      </label>
    </h4>
  )
}

function CapabilityList({ entries, scope, selected, onSetChecked }: PickerSelection & {
  entries: readonly McpCapability[]
  scope?: string | null
}) {
  const t = useT()
  const listId = useId()
  return (
    <ul className="divide-y divide-border">
      {entries.map((item, index) => {
        const descriptionId = item.description || item.aliases.length > 0 ? `${listId}-${index}` : undefined
        return (
          <li key={item.key}>
            <label className={`flex cursor-pointer items-start gap-2.5 pe-3 py-2.5 hover:bg-muted/50 focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring ${scope === undefined ? 'ps-3' : 'ps-9'}`}>
              <input type="checkbox" checked={selected.has(item.key)} onChange={(event) => onSetChecked([item.key], event.target.checked)}
                aria-label={item.name} aria-describedby={descriptionId}
                className="mt-0.5 size-4 shrink-0 accent-primary" />
              <span className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
                <code className="block font-semibold">{scope == null ? item.name : item.name.slice(scope.length + 1)}</code>
                {descriptionId && (
                  <span id={descriptionId} className="block text-muted-foreground">
                    {item.description && <span className="block">{item.description}</span>}
                    {item.aliases.length > 0 && (
                      <span className="block text-xs">
                        {t('mcpTokens.aliases')} <code>{item.aliases.join(', ')}</code>
                      </span>
                    )}
                  </span>
                )}
              </span>
            </label>
          </li>
        )
      })}
    </ul>
  )
}

export function CapabilityPicker({ catalog, selected, onSetChecked }: PickerSelection & { catalog: McpTokenCatalog }) {
  const t = useT()
  const [query, setQuery] = useState('')
  const search = query.trim().toLowerCase()
  const groups = ([
    { title: 'mcpTokens.tools', entries: catalog.tools },
    { title: 'mcpTokens.prompts', entries: catalog.prompts },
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
  const visibleToolKeys = new Set(groups[0].visible.map(({ key }) => key))
  const toolScopes = Array.from(groupTools(catalog.tools), ([scope, entries]) => ({
    scope,
    entries,
    visible: entries.filter(({ key }) => visibleToolKeys.has(key)),
  })).filter(({ visible }) => visible.length > 0)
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
            title === 'mcpTokens.tools' ? (
              <div className="divide-y divide-border border-t border-border">
                {toolScopes.map(({ scope, entries, visible: matches }) => (
                  <div key={scope === null ? 'ungrouped' : `scope:${scope}`} className="divide-y divide-border">
                    <ScopeHeading scope={scope} entries={entries} visibleCount={matches.length} selected={selected} onSetChecked={onSetChecked} />
                    <CapabilityList entries={matches} scope={scope} selected={selected} onSetChecked={onSetChecked} />
                  </div>
                ))}
              </div>
            ) : <CapabilityList entries={visible} selected={selected} onSetChecked={onSetChecked} />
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
