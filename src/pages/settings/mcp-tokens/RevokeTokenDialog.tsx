import { useEffect, useRef, useState } from 'react'
import { mcpTokens } from '@/api/mcpTokens'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { DialogDescription } from '@/components/ui/dialog'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'
import { tokenError } from './tokenError'
import { CapabilityPicker, History } from './CapabilityPicker'
import { project } from './permissions'
import { denied, sameToken, timeout, type Snapshot } from './snapshot'
import { TokenDetails, type TokenDetailsProps } from './TokenDetails'

export function RevokeTokenDialog({ credential, avatar, close, restoreFocus, refreshList, onRevoked, unauthorized, data }: TokenDetailsProps & {
  data: Snapshot | null
  unauthorized: () => void
  close: () => void
  restoreFocus: (event: Event) => void
  refreshList: () => void
  onRevoked: () => void
}) {
  const t = useT()
  const request = useRef<AbortController | null>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<ReturnType<typeof tokenError> | null>(null)

  useEffect(() => () => request.current?.abort(), [])

  const submit = async () => {
    if (request.current || error !== null) return
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    try {
      const list = await mcpTokens.list(timeout(controller.signal))
      const latest = list.tokens.find(t => t.id === credential.id)
      if (controller.signal.aborted) return
      if (!latest || !sameToken(credential, latest)) {
        setError('mcpTokens.revokeFailed')
        refreshList()
        return
      }
      await mcpTokens.revoke(credential.id, timeout(controller.signal))
      if (!controller.signal.aborted) onRevoked()
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (denied(cause)) return unauthorized()
        setError(tokenError(cause, 'revoke'))
        refreshList()
      }
    } finally {
      request.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  return (
    <Modal open wide hideClose bodyLabel={t('mcpTokens.grants')} className="mcp-token-dialog" title={t('mcpTokens.revokeTitle')}
      headerExtra={<DialogDescription>{t('mcpTokens.revokeHelp')}</DialogDescription>}
      onClose={() => { if (!request.current) close() }} onCloseAutoFocus={restoreFocus}
      onOpenAutoFocus={(event) => { event.preventDefault(); cancel.current?.focus() }}
      footer={(
        <>
          <Button ref={cancel} disabled={pending} onClick={close}>{t(error ? 'common.close' : 'common.cancel')}</Button>
          <Button variant="danger" loading={pending} disabled={error !== null} onClick={submit}>{t('mcpTokens.revoke')}</Button>
        </>
      )}
    >
      <div className="space-y-3">
        {error && <Alert variant="error">{t(error)}</Alert>}
        <div className="space-y-3 rounded-md border border-border px-3 py-2.5">
          <TokenDetails credential={credential} avatar={avatar} />
          <div className="space-y-1.5">
            <p className="font-semibold">{t('mcpTokens.grants')}</p>
            <History token={credential} />
            {data ? <CapabilityPicker value={project(credential.capability_keys, credential.capability_keys, data.cells)} /> :
              <p>{t('mcpTokens.matrix.noScope')}</p>}
          </div>
        </div>
      </div>
    </Modal>
  )
}
