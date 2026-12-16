import { useEffect, useId, useRef } from 'react'
import { Button } from '@/components/ui/button'
import type { McpCredential } from '@/api/mcpTokens'
import { useCopy } from './copy'
import { operations, resources, type Projection } from './permissions'

type Row = Projection['rows'][number]
type Editor = { toggle: (id: string) => void; focus?: string; search: string; filter: (text: string) => void }

function Toggle({ row, editor }: { row: Row; editor: Editor }) {
  const { copy, label, action } = useCopy()
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const on = !!row.current.length
  const add = row.added.length > 0
  const remove = row.removed.length > 0
  const highlight = editor.focus === row.id
  useEffect(() => {
    if (highlight) {
      button.current?.focus({ preventScroll: true })
      button.current?.scrollIntoView({ block: 'center' })
    }
  }, [highlight])
  return <div className="min-w-0 text-center">
    <button type="button" ref={button} role="switch" aria-checked={on}
      aria-label={label(row.resource) + ' · ' + label(row.operation)} aria-describedby={id}
      onClick={() => editor.toggle(row.id)}
      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:ring-ring">
      <span aria-hidden className={'relative inline-flex h-[22px] w-10 items-center rounded-full px-1 font-bold text-white outline-1 outline-transparent dark:outline-white ' +
        (add ? 'bg-[#007557]' : remove ? 'bg-[#AE450B] justify-end' : on ? 'bg-[#315FB5]' : 'bg-[#68717F]')}>
        {add ? '＋' : remove ? '−' : ''}
        <span className={'absolute size-4 rounded-full bg-white forced-colors:bg-[ButtonText] ' + (on ? 'right-[3px]' : 'left-[3px]')} />
      </span>
    </button>
    <div id={id} className="text-xs">
      <span className="sr-only">{add ? copy('本次允许','Adding') : remove ? copy('本次不允许','Removing') :
        on ? copy('原有','Original') : copy('原无','Not held')}</span>
      {row.partial && <strong>{copy('部分 · 差 ','Partial · missing ')}{row.missing.length}{copy(' 项','')}</strong>}
      <span className="sr-only">{row.capability_keys.map(action).join('; ')}</span>
    </div>
  </div>
}

export function History({ token }: { token: McpCredential }) {
  const { copy, label } = useCopy()
  return <>
    {token.write_block && <p>{label(token.write_block)}</p>}
    {!!token.retired_capability_keys.length && <p className="text-muted-foreground">
      {!token.capability_keys.length && !token.unknown_capability_keys.length &&
        copy('无可用业务权限，','No usable permissions. ')}
      {copy('原文档标签查询已移除：','Retired document label queries: ')}
      {token.retired_capability_keys.map(key => key === 'tool:document-list_labels' ? copy('单篇绑定','Direct labels') :
        key === 'tool:document-list_label_candidates' ? copy('文档库候选','Library candidates') : key).join(' · ')}
    </p>}
    {!!token.unknown_capability_keys.length && <p>{copy('未知历史：','Unknown history: ')}{token.unknown_capability_keys.join(', ')}</p>}
  </>
}

export function CapabilityPicker({ value, editor, locate, review = false }: {
  value: Projection; editor?: Editor; locate?: (cell: string, button: HTMLButtonElement) => void; review?: boolean
}) {
  const { copy, label, action } = useCopy()
  const query = editor?.search.trim().toLowerCase()
  const rows = resources.filter(resource => !query ||
    [resource, label(resource), ...value.rows.filter(c => c.resource === resource)
      .flatMap(c => [label(c.operation), ...c.capability_keys.map(action)])]
      .some(text => text.toLowerCase().includes(query)))
  return <div className="min-w-0 space-y-2 [overflow-wrap:anywhere]">
    {editor && <>
      <input className="w-full rounded-md border bg-background p-2" type="search" value={editor.search}
        placeholder={copy('搜索资源或操作','Search resources or actions')} aria-label={copy('搜索资源或操作','Search resources or actions')}
        onChange={e => editor.filter(e.target.value)} />
      <p className="text-xs">{copy('蓝：原有 · 灰：原无 · 绿＋：本次允许 · 橙−：本次不允许。部分格关闭后拨回只恢复原范围。','Blue: original · Gray: off · Green ＋: adding · Orange −: removing. Toggle back to restore a partial grant.')}</p>
    </>}
    {!!value.unclassified.length && <p>{copy('未归类，原样保留：','Unclassified, retained: ')}{value.unclassified.join(', ')}</p>}
    {!rows.length && <p>{copy('没有匹配资源','No matching resources')}</p>}
    <div className="sticky top-0 z-10 grid grid-cols-[1.2fr_repeat(4,minmax(0,1fr))] bg-card py-2 text-center text-xs font-semibold max-[620px]:hidden">
      <span />{operations.map(op => <span key={op}>{label(op)}</span>)}
    </div>
    {rows.map(resource => {
      const cells = value.rows.filter(c => c.resource === resource)
      return <section key={resource} className="border-t py-2">
        <div className="grid grid-cols-2 items-center gap-1 text-center min-[621px]:grid-cols-[1.2fr_repeat(4,minmax(0,1fr))]">
          <h4 className="col-span-2 text-left font-semibold min-[621px]:col-span-1">{label(resource)}</h4>
          {operations.map(op => {
            const row = cells.find(c => c.operation === op)
            return <div key={op}>
              <div className="text-xs min-[621px]:hidden">{label(op)}</div>
              {!row ? '—' : editor ? <Toggle row={row} editor={editor} /> :
                row.partial && !row.removed.length && !row.added.length ? copy('部分','Partial') :
                row.added.length ? copy('＋允许','＋Allow') : row.removed.length ? copy('−收回','−Remove') :
                row.current.length ? copy('允许','Allowed') : copy('未授予','Not granted')}
            </div>
          })}
        </div>
        {cells.map(row => {
          const groups: [string, readonly string[]][] = editor ? [
            [copy('原有','Original'), row.original], [copy('未授予','Missing'), row.missing],
          ] : [
            [copy('新增','Adding'), row.added], [copy('移除','Removing'), row.removed],
            [review ? copy('保持原样','Retained') : copy('已有','Held'), row.original.filter(k => row.current.includes(k))],
            [copy('缺少','Missing'), row.partial && !review ? row.missing : []],
          ]
          if (!groups.some(([, keys]) => keys.length)) return null
          return <div key={row.id} className="mt-1 text-xs leading-relaxed">
            <strong>{label(row.operation)}</strong>
            {locate && row.partial && <Button className="ml-2" onClick={e => locate(row.id, e.currentTarget)}>
              {copy('查看差异','View differences')} · {copy('差 ','Missing ')}{row.missing.length}{copy(' 项','')}
            </Button>}
            {groups.map(([title, keys]) => !!keys.length && <p key={title}>{title}: {keys.map(action).join(' · ')}</p>)}
          </div>
        })}
      </section>
    })}
  </div>
}
