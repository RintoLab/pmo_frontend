import { useEffect, useRef } from 'react'
import { useT } from '@/i18n/context'
import type { McpCredential } from '@/api/mcpTokens'
import { useCopy } from './copy'
import { GrantLegend, GrantMatrix } from './GrantMatrix'
import { hasIndependentActions, operations, resources, type Projection } from './permissions'

type Row = Projection['rows'][number]
type Editor = { toggle: (id: string) => void; focus?: string; search: string; filter: (text: string) => void }

const retiredLabelKeys = new Set(['tool:document-list_labels', 'tool:document-list_label_candidates'])

export function History({ token }: { token: McpCredential }) {
  const { copy, label } = useCopy()
  const labelHistory = token.retired_capability_keys.filter(key => retiredLabelKeys.has(key))
  const referenceRetired = token.retired_capability_keys.includes('tool:reference-resolve')
  const otherRetired = token.retired_capability_keys.filter(key => !retiredLabelKeys.has(key) && key !== 'tool:reference-resolve')
  const noUsable = !token.capability_keys.length && !token.unknown_capability_keys.length
    ? copy('无可用业务权限，', 'No usable permissions. ') : ''
  const retiredLines: string[] = []
  if (labelHistory.length) {
    retiredLines.push(
      copy('原文档标签查询已移除：', 'Retired document label queries: ') +
      labelHistory.map(key => key === 'tool:document-list_labels' ? copy('单篇绑定', 'Direct labels') :
        copy('文档库候选', 'Library candidates')).join(' · '),
    )
  }
  if (referenceRetired) {
    retiredLines.push(copy(
      '原引用解析已退役（tool:reference-resolve），不能授予链接转换。',
      'Retired reference resolution (tool:reference-resolve); does not grant link conversion.',
    ))
  }
  if (otherRetired.length) {
    retiredLines.push(copy('已退役历史权限：', 'Retired historical grants: ') + otherRetired.join(' · '))
  }
  return <>
    {token.write_block && <p>{label(token.write_block)}</p>}
    {retiredLines.map((line, i) => (
      <p key={i} className="text-muted-foreground">{i === 0 ? noUsable : ''}{line}</p>
    ))}
    {!!token.unknown_capability_keys.length && <p>{copy('未知历史：','Unknown history: ')}{token.unknown_capability_keys.join(', ')}</p>}
  </>
}

function ScopeDetails({ cells, editing }: { cells: Row[]; editing: boolean }) {
  const { copy, label, action } = useCopy()
  const t = useT()
  const ordinary = cells.filter(row => !row.partial)
  return <div className="text-xs leading-relaxed">
    {cells.filter(row => row.partial).map(row => (
      <div key={row.id} className="mb-2 rounded bg-muted px-3 py-2">
        <strong>{label(row.operation)} · {row.removed.length ? t('mcpTokens.matrix.removing') :
          editing ? t('mcpTokens.matrix.gap', { count: row.missing.length }) : t('mcpTokens.matrix.partial')}</strong>
        <p>{copy('原有：','Held: ')}{row.original.map(action).join(' · ')}</p>
        <p>{copy('缺少：','Missing: ')}{row.missing.map(action).join(' · ')}</p>
      </div>
    ))}
    {editing && ordinary.length > 0 ? (
      <details>
        <summary>{t('mcpTokens.matrix.scope')}<span className="sr-only"> · {label(ordinary[0].resource)}</span></summary>
        {ordinary.map(row => <p key={row.id} className="mb-1"><strong>{label(row.operation)}</strong> · {row.capability_keys.map(action).join(' · ')}</p>)}
      </details>
    ) : ordinary.filter(row => row.current.length).map(row => (
      <p key={row.id} className="mb-1"><strong>{label(row.operation)}</strong> · {row.current.map(action).join(' · ')}</p>
    ))}
  </div>
}

// Confirmation is a complete diff, not another editable or search-limited grid.
function ReviewScope({ rows }: { rows: Row[] }) {
  const { copy, label, action } = useCopy()
  const t = useT()
  const diff = rows.filter(row => row.added.length || row.removed.length)
  const kept = rows.filter(row => row.current.length && !row.added.length && !row.removed.length)
  const name = (row: Row) => `${label(row.resource)} · ${label(row.operation)}`
  return <>
    {diff.map(row => (
      <div key={row.id} className="space-y-1 border-t border-border py-2">
        <h4 className="font-sans text-[13px] font-semibold">{name(row)}</h4>
        {!!row.added.length && <p><strong className="text-success">＋ {copy('新增：','Adding: ')}</strong>{row.added.map(action).join(' · ')}</p>}
        {!!row.removed.length && <p><strong className="text-destructive">− {copy('移除：','Removing: ')}</strong>{row.removed.map(action).join(' · ')}</p>}
        {hasIndependentActions(row) ? row.original.some(key => row.current.includes(key)) &&
          <p>{copy('保留：', 'Keeping: ')}{row.original.filter(key => row.current.includes(key)).map(action).join(' · ')}</p> :
          row.partial && !!row.added.length && <p>{copy('原有：','Held: ')}{row.original.map(action).join(' · ')}</p>}
      </div>
    ))}
    {kept.length > 0 && <details open={kept.some(row => row.partial)}>
      <summary>{t('mcpTokens.matrix.retained')}</summary>
      {kept.map(row => <p key={row.id} className="pb-1"><strong>{name(row)}{row.partial && ` · ${t('mcpTokens.matrix.partial')}`}</strong> · {row.current.map(action).join(' · ')}</p>)}
    </details>}
  </>
}

export function CapabilityPicker({ value, editor, review = false }: {
  value: Projection; editor?: Editor; review?: boolean
}) {
  const { copy, label, action, actionName } = useCopy()
  const t = useT()
  const query = editor?.search.trim().toLowerCase()
  const target = useRef<HTMLButtonElement>(null)
  const specialTarget = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const button = target.current ?? specialTarget.current
    if (!button) return
    button.focus({ preventScroll: true })
    // Scroll the row as well as the button on compact layouts where labels stack.
    const grid = button.closest('.grant-grid')
    const body = button.closest('[data-slot=dialog-body]')
    if (grid && body && grid.clientHeight <= body.clientHeight) grid.scrollIntoView({ block: 'nearest' })
    button.scrollIntoView({ block: 'nearest' })
  }, [])
  const retained = value.unclassified.length > 0 && <p>{copy('未归类，原样保留：','Unclassified, retained: ')}{value.unclassified.join(', ')}</p>
  if (review) return <div className="text-[13px] leading-relaxed">{retained}<ReviewScope rows={value.rows} /></div>

  const rows = resources.flatMap(resource => {
    const cells = value.rows.filter(row => row.resource === resource)
    if (query && ![resource, label(resource), ...cells.flatMap(c => [label(c.operation), ...c.capability_keys.map(actionName)])]
      .some(text => text.toLowerCase().includes(query))) return []
    const independent = cells.filter(hasIndependentActions)
    const controls = operations.map(op => {
      const row = cells.find(c => c.operation === op)
      if (!row) return null
      if (hasIndependentActions(row)) return row.current.length > 0 && row.current.length < row.capability_keys.length ? t('mcpTokens.matrix.partial') :
        row.current.length ? copy('全部授予', 'All granted') : copy('未授予', 'Not granted')
      if (!editor) return row.partial ? t('mcpTokens.matrix.partial') :
        row.current.length ? copy('允许','Allowed') : copy('未授予','Not granted')
      return {
        checked: !!row.current.length,
        changed: !!(row.added.length || row.removed.length),
        partial: row.partial,
        description: row.partial
          ? `${copy('原有：','Held: ')}${row.original.map(action).join('; ')}. ${copy('缺少：','Missing: ')}${row.missing.map(action).join('; ')}`
          : row.capability_keys.map(action).join('; '),
        onToggle: () => editor.toggle(row.id),
        ref: editor.focus === row.id ? target : undefined,
      }
    })
    return [{ id: resource, name: label(resource), controls, detail: <>
      <ScopeDetails cells={editor ? cells.filter(cell => !hasIndependentActions(cell)) : cells} editing={!!editor} />
      {editor && independent.map(row => <fieldset key={row.id} className="space-y-1 text-sm">
        <legend>{label(resource)} · {label(row.operation)}</legend>
        {row.operation === 'bind' && <p className="text-muted-foreground">{copy(
          '动作单独授权，使用时还需目标对象读权。',
          'Each action is granted separately and also requires read access to the target.',
        )}</p>}
        {row.capability_keys.map((key, index) => <label className="flex min-h-11 items-center gap-2" key={key}>
          <input className="grant-key" type="checkbox" checked={row.current.includes(key)} onChange={() => editor.toggle(key)}
            ref={index === 0 && editor.focus === row.id ? specialTarget : undefined} />
          {action(key)}
        </label>)}
      </fieldset>)}
    </> }]
  })
  return <div className="mt-3 min-w-0 space-y-3 [overflow-wrap:anywhere]">
    {editor && <>
      <input className="min-h-11 w-full rounded-md border border-input bg-background px-3" type="search" value={editor.search}
        placeholder={t('mcpTokens.search')} aria-label={t('mcpTokens.search')}
        onChange={e => editor.filter(e.target.value)} />
      <GrantLegend />
      <p className="text-xs text-muted-foreground">{t('mcpTokens.grantsHelp')}</p>
    </>}
    {retained}
    {!rows.length ? <p role="status">{t('mcpTokens.noMatches')}</p> : <GrantMatrix columns={operations.map(label)} rows={rows} />}
  </div>
}
