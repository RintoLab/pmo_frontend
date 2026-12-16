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
  const { copy } = useCopy()
  return <details className="mt-2" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="w-fit cursor-pointer">{copy('查看权限','View permissions')}</summary>
    {open && (data ? <CapabilityPicker value={project(token.capability_keys, token.capability_keys, data.cells)}
      locate={locate} /> : <p>{token.capability_keys.join(' · ')}</p>)}
  </details>
}

export function McpTokensPage() {
  const t = useT()
  const { copy, label } = useCopy()
  const records = useAsync(readData)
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
  const refresh = useRef<HTMLButtonElement>(null)
  const request = useRef<AbortController | null>(null)
  const reload = records.reload
  const close = useCallback(() => { show(null) }, [])
  const closeAndReload = useCallback(() => { show(null); void reload() }, [reload])
  const unauthorized = () => {
    show(null)
    lock(true)
    setFilter('')
    setNotice('')
  }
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
    const target = opener.current?.isConnected && !opener.current.disabled ? opener.current : refresh.current
    target?.focus()
  }
  const snapshot = records.status === 'success' && !locked ? records.data : null
  const data = snapshot?.data ?? null
  const actorInfo = tokenActors(profiles.error ? [] : profiles.data ?? [], data?.catalog.actors ?? [], refreshKey)
  const loading = records.status === 'loading' || busy

  async function openFresh(button: HTMLButtonElement, token?: McpCredential, focus?: string) {
    if (!data || request.current || dialog) return
    opener.current = button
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

  return (
    <div className="min-w-0 space-y-5 text-[13px]">
      <PageHeader title={t('mcpTokens.title')} description={t('mcpTokens.intro')} actions={(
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
          <h2 id="mcp-token-list-heading" className="font-sans text-sm font-semibold">{t('mcpTokens.list')}</h2>
          <input className="w-full max-w-md rounded-md border p-2" type="search"
            aria-label={copy('筛选凭据','Filter credentials')} placeholder={copy('姓名或公开 ID','Name or public ID')}
            value={filter} onChange={e => setFilter(e.target.value)} />
          {snapshot.list.tokens.length ? <ul className="divide-y divide-border rounded-md border border-border bg-card">
            {snapshot.list.tokens.filter(row => [row.actor.name,row.id,row.actor.id].some(v => v.toLowerCase().includes(filter.trim().toLowerCase()))).map(token => {
              const reason = data && editBlock(data, token)
              const edit = data && !reason ? (button: HTMLButtonElement) => {
                opener.current = button
                show({ kind: 'edit', data, token })
              } : null
              return <li key={token.id} className="flex flex-wrap items-start gap-3 p-4 [overflow-wrap:anywhere]">
                <div className="min-w-0 flex-1 basis-64">
                  <TokenDetails credential={token} avatar={actorInfo(token.actor.id).avatar} />
                  {reason && reason !== token.write_block && reason !== token.status && <p>{label(reason)}</p>}
                  <History token={token} />
                  <Scope data={data} token={token} locate={edit && !busy ? (id, button) => openFresh(button, token, id) : undefined} />
                </div>
                {edit && <Button disabled={busy} aria-label={t('mcpTokens.editLabel', { actor: token.actor.name, id: token.id })}
                  onClick={e => edit(e.currentTarget)}>{t('mcpTokens.edit')}</Button>}
                {token.status !== 'revoked' && <Button disabled={busy} variant="ghost" className="text-destructive"
                  aria-label={t('mcpTokens.revokeLabel', { actor: token.actor.name, id: token.id })}
                  onClick={e => { opener.current = e.currentTarget; show({ kind: 'revoke', token, data }) }}>
                  {t('mcpTokens.revoke')}
                </Button>}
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
