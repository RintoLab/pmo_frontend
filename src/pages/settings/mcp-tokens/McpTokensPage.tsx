import { Plus, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { listActors } from '@/api/actors'
import type { McpCredential } from '@/api/mcpTokens'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { EditTokenDialog } from './EditTokenDialog'
import { IssueTokenDialog } from './IssueTokenDialog'
import { RevokeTokenDialog } from './RevokeTokenDialog'
import { TokenDetails } from './TokenDetails'
import { tokenActors } from './tokenActors'
import { tokenError } from './tokenError'
import { CapabilityPicker, History } from './CapabilityPicker'
import { useCopy } from './copy'
import { project } from './permissions'
import { actorFor, denied, editBlock, readData, readSnapshot, unchanged, type Snapshot } from './snapshot'

type Dialog =
  | { kind: 'batch' | 'issue'; data: Snapshot }
  | { kind: 'edit'; data: Snapshot; token: McpCredential; focus?: string }
  | { kind: 'revoke'; data: Snapshot | null; token: McpCredential }

// A collapsed list must not pre-render a full matrix for every historical credential.
function Scope({ data, token, locate }: {
  data: Snapshot | null
  token: McpCredential
  locate?: (id: string, button: HTMLButtonElement) => void
}) {
  const [open, setOpen] = useState(false)
  const t = useT()
  const { copy, label, operationLabel } = useCopy()
  const value = data && project(token.capability_keys, token.capability_keys, data.cells)
  if (!value) return <p className="text-muted-foreground">{t('mcpTokens.matrix.noScope')}</p>
  if (!token.capability_keys.length) return token.retired_capability_keys.length || token.unknown_capability_keys.length
    ? null : <p className="text-muted-foreground">{t('mcpTokens.matrix.empty')}</p>
  return <div>
    {locate && value.rows.filter(cell => cell.partial).map(cell => (
      <div key={cell.id} className="flex flex-wrap items-center gap-x-2">
        <span>{label(cell.resource)} · {operationLabel(cell.resource, cell.operation)} · {t('mcpTokens.matrix.gap', { count: cell.missing.length })}</span>
        <Button variant="ghost" className="text-primary" aria-label={`${t('mcpTokens.matrix.diff')} · ${label(cell.resource)} · ${operationLabel(cell.resource, cell.operation)} · ${token.id}`}
          onClick={e => locate(cell.id, e.currentTarget)}>{t('mcpTokens.matrix.diff')}</Button>
      </div>
    ))}
    <details onToggle={e => setOpen(e.currentTarget.open)}>
      <summary className="w-fit" aria-label={`${copy('查看权限','View permissions')} · ${token.id}`}>{copy('查看权限','View permissions')}</summary>
      {open && <CapabilityPicker value={value} />}
    </details>
  </div>
}

export function McpTokensPage() {
  const t = useT()
  const { copy, label } = useCopy()
  const profiles = useAsync(async signal => {
    const { data } = await listActors(signal)
    return data.filter(profile => typeof profile?.id === 'string' &&
      (profile.kind === 'agent' || profile.kind === 'human') &&
      (profile.avatar_url == null || typeof profile.avatar_url === 'string') &&
      (profile.description == null || typeof profile.description === 'string'))
  })
  const [dialog, show] = useState<Dialog | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [locked, lock] = useState(false)
  const [filter, setFilter] = useState('')
  const opener = useRef<HTMLButtonElement | null>(null)
  const activeId = useRef<string | undefined>(undefined)
  const refresh = useRef<HTMLButtonElement>(null)
  const request = useRef<AbortController | null>(null)
  const unauthorized = () => {
    show(null)
    lock(true)
    setFilter('')
    setNotice('')
  }
  // A reconciliation read can run while the revoke dialog still owns its
  // original snapshot. Clear that dialog too, unless this read was superseded.
  const records = useAsync(async signal => {
    try {
      return await readData(signal)
    } catch (error) {
      if (!signal.aborted && denied(error)) unauthorized()
      throw error
    }
  })
  const reload = records.reload
  const close = useCallback(() => { show(null) }, [])
  const closeAndReload = useCallback(() => { show(null); void reload() }, [reload])
  useEffect(() => {
    const hide = () => {
      request.current?.abort()
      flushSync(() => { show(null); lock(true); setFilter(''); setNotice(''); setBusy(false) })
    }
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) { lock(false); void reload() }
    }
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', restore)
    return () => {
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', restore)
      request.current?.abort()
    }
  }, [reload])
  const restoreFocus = (event: Event) => {
    event.preventDefault()
    const source = opener.current
    const edit = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-edit-token]'))
      .find(button => button.dataset.editToken === activeId.current && !button.disabled)
    const target = source?.isConnected && !source.disabled && source.getClientRects().length ? source : edit ?? refresh.current
    target?.focus()
    activeId.current = undefined
  }
  const snapshot = records.status === 'success' && !locked ? records.data : null
  const data = snapshot?.data ?? null
  const actorInfo = tokenActors(profiles.error ? [] : profiles.data ?? [], data?.catalog.actors ?? [], refreshKey)
  const loading = records.status === 'loading' || busy

  async function openFresh(button: HTMLButtonElement, token?: McpCredential, focus?: string) {
    if (!data || request.current || dialog) return
    opener.current = button
    activeId.current = token?.id
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setNotice('')
    try {
      const fresh = await readSnapshot(controller.signal)
      if (controller.signal.aborted) return
      if (!fresh.catalog.completion_enabled && !token) throw new Error('Disabled')
      if (token && !unchanged(data, fresh, token)) throw new Error('Changed')
      show(token ? { kind: 'edit', data: fresh, token, focus } : { kind: 'batch', data: fresh })
    } catch (error) {
      if (controller.signal.aborted) return
      if (denied(error)) unauthorized()
      else { setNotice(copy('无法确认原范围，请刷新后重看。','Unable to confirm scope. Refresh and check again.')); void reload() }
    } finally {
      request.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  const matches = snapshot?.list.tokens.filter(row =>
    [row.actor.name, row.id, row.actor.id].some(v => v.toLowerCase().includes(filter.trim().toLowerCase()))) ?? []

  return (
    <div className="mcp-token-page min-w-0 space-y-5 text-[13px]">
      <PageHeader title={t('mcpTokens.title')} fullWidthDescription description={t('mcpTokens.intro')} actions={(
        <>
          <Button ref={refresh} aria-disabled={loading} aria-busy={loading} onClick={() => {
            if (loading) return
            lock(false)
            setNotice('')
            void reload()
            void profiles.reload()
            setRefreshKey(key => key + 1)
          }}><RefreshCw aria-hidden="true" />{t('mcpTokens.refresh')}</Button>
          <Button disabled={loading || !data?.catalog.completion_enabled} onClick={e => openFresh(e.currentTarget)}>
            {copy('补全所有 Agent 权限','Complete all agent permissions')}
          </Button>
          <Button variant="primary" disabled={loading || !data?.catalog.actors.some(a => actorFor(data,a.id))}
            onClick={e => { if (data) { opener.current = e.currentTarget; show({ kind: 'issue', data }) } }}>
            <Plus aria-hidden="true" />{t('mcpTokens.issue')}
          </Button>
        </>
      )} />
      {loading && <Spinner />}
      {notice && <Alert>{notice}</Alert>}
      {locked ? <Alert variant="error">{t('mcpTokens.unauthorized')}</Alert> :
        records.error && <Alert variant="error">{t(tokenError(records.error, 'read'))}</Alert>}
      {snapshot && <>
        {!data ? <Alert variant="error">{copy('清单或目录不完整或版本不一致。仅可核对记录及独立撤销。','Incomplete or incompatible catalog or list. Inspect records or revoke only.')}</Alert> :
          !data.catalog.completion_enabled && <Alert>{label('disabled')}</Alert>}
        {data && !data.catalog.actors.length && <Alert>{t('mcpTokens.noActors')}</Alert>}
        <section className="space-y-3" aria-labelledby="mcp-token-list-heading">
          <p className="text-muted-foreground">{t('mcpTokens.matrix.note')}</p>
          <h2 id="mcp-token-list-heading" className="font-sans text-sm font-semibold">{t('mcpTokens.list')}</h2>
          <input className="min-h-11 w-full max-w-md rounded-md border border-input bg-background px-3" type="search"
            aria-label={copy('筛选凭据','Filter credentials')} placeholder={copy('姓名或公开 ID','Name or public ID')}
            value={filter} onChange={e => setFilter(e.target.value)} />
          {snapshot.list.tokens.length && !matches.length ? <p role="status">{t('mcpTokens.matrix.noneFound')}</p> :
            snapshot.list.tokens.length ? <ul className="divide-y divide-border rounded-md border border-border bg-card">
            {matches.map(token => {
              const reason = data && editBlock(data, token)
              const subject = data && actorFor(data, token.actor.id)
              const edit = data && !reason ? (button: HTMLButtonElement) => {
                opener.current = button
                activeId.current = token.id
                show({ kind: 'edit', data, token })
              } : null
              return <li key={token.id} className="flex flex-wrap items-start gap-3 p-4 [overflow-wrap:anywhere]">
                <div className="min-w-0 flex-1 basis-64 space-y-1">
                  {subject && <p className="text-xs text-muted-foreground">
                    {t(subject.kind === 'human' ? 'mcpTokens.humanGroup' : 'mcpTokens.agentGroup')}
                  </p>}
                  <TokenDetails credential={token} avatar={actorInfo(token.actor.id).avatar} />
                  {reason && reason !== token.write_block && reason !== token.status && <p>{label(reason)}</p>}
                  <History token={token} />
                </div>
                {edit && <Button data-edit-token={token.id} disabled={busy} aria-label={t('mcpTokens.editLabel', { actor: token.actor.name, id: token.id })}
                  onClick={e => edit(e.currentTarget)}>{t('mcpTokens.edit')}</Button>}
                {token.status !== 'revoked' && <Button disabled={busy} variant="ghost" className="text-destructive"
                  aria-label={t('mcpTokens.revokeLabel', { actor: token.actor.name, id: token.id })}
                  onClick={e => { opener.current = e.currentTarget; show({ kind: 'revoke', token, data }) }}>
                  {t('mcpTokens.revoke')}
                </Button>}
                <div className="min-w-0 basis-full">
                  <Scope data={data} token={token} locate={edit ? (id, button) => openFresh(button, token, id) : undefined} />
                </div>
              </li>
            })}
          </ul> : <EmptyState title={t('mcpTokens.emptyList')} description={t('mcpTokens.emptyListHelp')} />}
        </section>
      </>}
      {dialog?.kind === 'issue' && <IssueTokenDialog data={dialog.data} actorInfo={actorInfo} loadingProfiles={profiles.status === 'loading'}
        close={closeAndReload} unauthorized={unauthorized} restoreFocus={restoreFocus} />}
      {(dialog?.kind === 'edit' || dialog?.kind === 'batch') && <EditTokenDialog data={dialog.data}
        edit={dialog.kind === 'edit' ? { credential: dialog.token, avatar: actorInfo(dialog.token.actor.id).avatar, focus: dialog.focus } : undefined}
        close={close} refresh={reload} unauthorized={unauthorized} restoreFocus={restoreFocus} />}
      {dialog?.kind === 'revoke' && <RevokeTokenDialog credential={dialog.token} data={dialog.data}
        avatar={actorInfo(dialog.token.actor.id).avatar} close={close} restoreFocus={restoreFocus}
        unauthorized={unauthorized} refreshList={reload} onRevoked={closeAndReload} />}
    </div>
  )
}
