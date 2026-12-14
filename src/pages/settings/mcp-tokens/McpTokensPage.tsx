import { Plus, RefreshCw } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { listActors } from '@/api/actors'
import { mcpTokens, type McpCredential } from '@/api/mcpTokens'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { useFlash } from '@/components/ui/flashContext'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { EditTokenDialog } from './EditTokenDialog'
import { IssueTokenDialog } from './IssueTokenDialog'
import { RevokeTokenDialog } from './RevokeTokenDialog'
import { CapabilityKeys, TokenDetails } from './TokenDetails'
import { tokenActors } from './tokenActors'
import { tokenError } from './tokenError'

export function McpTokensPage() {
  const t = useT()
  const flash = useFlash()
  const catalog = useAsync(mcpTokens.catalog)
  const list = useAsync(mcpTokens.list)
  const profiles = useAsync(async signal => {
    const { data } = await listActors(signal)
    // Keep malformed optional profile data out of the credential and dialog renders.
    return data.filter(profile => typeof profile?.id === 'string' &&
      (profile.kind === 'agent' || profile.kind === 'human') &&
      (profile.avatar_url == null || typeof profile.avatar_url === 'string') &&
      (profile.description == null || typeof profile.description === 'string'))
  })
  const [refreshKey, setRefreshKey] = useState(0)
  const actorInfo = tokenActors(profiles.error ? [] : profiles.data ?? [], catalog.data?.actors ?? [], refreshKey)
  const [issuing, setIssuing] = useState(false)
  const [editing, setEditing] = useState<McpCredential | null>(null)
  const [revoking, setRevoking] = useState<McpCredential | null>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const refresh = useRef<HTMLButtonElement>(null)
  const closeIssue = useCallback(() => setIssuing(false), [])
  const restoreFocus = (event: Event) => {
    event.preventDefault()
    const target = opener.current?.isConnected && !opener.current.disabled ? opener.current : refresh.current
    target?.focus()
  }
  const loading = catalog.status === 'loading' || list.status === 'loading'
  const error = catalog.error ?? list.error
  const unavailable = error && (error.status === 401 || error.status === 404)
  const canIssue = !loading && !error && !!catalog.data?.actors.length

  return (
    <div className="min-w-0 space-y-5 text-[13px]">
      <PageHeader title={t('mcpTokens.title')} description={t('mcpTokens.intro')} actions={(
        <>
          <Button ref={refresh} aria-disabled={loading} aria-busy={loading} onClick={() => {
            if (loading) return
            void catalog.reload()
            void list.reload()
            void profiles.reload()
            setRefreshKey(key => key + 1)
          }}><RefreshCw aria-hidden="true" />{t('mcpTokens.refresh')}</Button>
          <Button variant="primary" disabled={!canIssue} onClick={(event) => {
            opener.current = event.currentTarget
            setIssuing(true)
          }}><Plus aria-hidden="true" />{t('mcpTokens.issue')}</Button>
        </>
      )} />
      {loading && !list.data && <Spinner />}
      {error && <Alert variant="error">{t(tokenError(error, 'read'))}</Alert>}
      {!loading && !catalog.error && catalog.data?.actors.length === 0 && <Alert>{t('mcpTokens.noActors')}</Alert>}
      {list.data && !unavailable && (
        <section className="space-y-3" aria-labelledby="mcp-token-list-heading" aria-busy={list.status === 'loading'}>
          <h2 id="mcp-token-list-heading" className="font-sans text-sm font-semibold">{t('mcpTokens.list')}</h2>
          {list.data.length ? (
            <ul className="divide-y divide-border rounded-md border border-border bg-card">
              {list.data.map((credential) => (
                <li key={credential.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-4 py-3.5">
                  <div className="min-w-0 flex-1 basis-64">
                    <TokenDetails credential={credential} avatar={actorInfo(credential.actor.id).avatar} />
                    <details className="mt-2.5">
                      <summary className="w-fit cursor-pointer rounded-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                        {t('mcpTokens.grantCount', { count: credential.capability_keys.length })}
                      </summary>
                      <div className="mt-2"><CapabilityKeys keys={credential.capability_keys} /></div>
                    </details>
                  </div>
                  {credential.status === 'active' && (
                    <Button size="sm" disabled={list.status !== 'success' || catalog.status !== 'success'}
                      aria-label={t('mcpTokens.editLabel', { actor: credential.actor.name, id: credential.id })}
                      onClick={(event) => { opener.current = event.currentTarget; setEditing(credential) }}>
                      {t('mcpTokens.edit')}
                    </Button>
                  )}
                  {credential.status !== 'revoked' && (
                    <Button size="sm" variant="ghost" className="text-destructive" disabled={list.status !== 'success'}
                      aria-label={t('mcpTokens.revokeLabel', { actor: credential.actor.name, id: credential.id })}
                      onClick={(event) => { opener.current = event.currentTarget; setRevoking(credential) }}>
                      {t('mcpTokens.revoke')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : <EmptyState title={t('mcpTokens.emptyList')} description={t('mcpTokens.emptyListHelp')} />}
        </section>
      )}
      {issuing && catalog.data && <IssueTokenDialog catalog={catalog.data} actorInfo={actorInfo}
        loadingProfiles={profiles.status === 'loading'} close={closeIssue}
        restoreFocus={restoreFocus} refreshList={list.reload} />}
      {editing && catalog.data && <EditTokenDialog credential={editing} avatar={actorInfo(editing.actor.id).avatar} catalog={catalog.data}
        close={() => setEditing(null)} restoreFocus={restoreFocus} refreshList={list.reload}
        onSaved={() => {
          setEditing(null)
          void list.reload()
          flash.success(t('mcpTokens.editSuccess'))
        }} />}
      {revoking && <RevokeTokenDialog credential={revoking} avatar={actorInfo(revoking.actor.id).avatar} close={() => setRevoking(null)}
        restoreFocus={restoreFocus} refreshList={list.reload} onRevoked={() => {
          opener.current = null
          setRevoking(null)
          void list.reload()
          flash.success(t('mcpTokens.revokeSuccess'))
        }} />}
    </div>
  )
}
