import { useEffect, useRef, useState } from 'react'
import { mcpTokens, type McpTokenCatalog } from '@/api/mcpTokens'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { DialogDescription } from '@/components/ui/dialog'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'
import { CapabilityPicker } from './CapabilityPicker'
import { CapabilityKeys, TokenDetails, type TokenDetailsProps } from './TokenDetails'
import { tokenError } from './tokenError'
import { useCapabilitySelection } from './useCapabilitySelection'

export function EditTokenDialog({ credential, avatar, catalog, close, restoreFocus, refreshList, onSaved }: TokenDetailsProps & {
  catalog: McpTokenCatalog
  close: () => void
  restoreFocus: (event: Event) => void
  refreshList: () => void
  onSaved: () => void
}) {
  const t = useT()
  const catalogKeys = new Set([...catalog.tools, ...catalog.prompts, ...catalog.resources, ...catalog.resource_templates].map(item => item.key))
  const original = credential.capability_keys
  const retired = original.filter(key => !catalogKeys.has(key))
  const { selected, onSetChecked } = useCapabilitySelection(original.filter(key => catalogKeys.has(key)))
  const changed = selected.size !== original.length || original.some(key => !selected.has(key))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<ReturnType<typeof tokenError> | null>(null)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  const save = async () => {
    if (!changed || request.current || error || credential.status !== 'active') return
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    try {
      await mcpTokens.replaceCapabilities(credential.id, [...selected], controller.signal)
      if (!controller.signal.aborted) onSaved()
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(tokenError(cause, 'edit'))
        refreshList()
      }
    } finally {
      request.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  return (
    <Modal open wide hideClose title={t('mcpTokens.edit')}
      headerExtra={<DialogDescription>{t('mcpTokens.editHelp')}</DialogDescription>}
      onClose={() => { if (!request.current) close() }} onCloseAutoFocus={restoreFocus}
      footer={(
        <>
          <span className="mr-auto self-center text-xs text-muted-foreground" aria-live="polite">
            {t('mcpTokens.selectedCount', { count: selected.size })}
          </span>
          <Button disabled={pending} onClick={close}>{t(error ? 'common.close' : 'common.cancel')}</Button>
          <Button variant="primary" loading={pending} disabled={!changed || !!error} onClick={save}>{t('common.save')}</Button>
        </>
      )}
    >
      <div className="space-y-4">
        <div>
          <TokenDetails credential={credential} avatar={avatar} />
          <p className="mt-1 text-xs text-muted-foreground">
            {t('mcpTokens.actorId')} <code className="[overflow-wrap:anywhere]">{credential.actor.id}</code>
          </p>
        </div>
        {retired.length > 0 && <Alert><p>{t('mcpTokens.removedKeys')}</p><CapabilityKeys keys={retired} /></Alert>}
        {error && <Alert variant="error">{t(error)}</Alert>}
        <fieldset disabled={pending || !!error} className="min-w-0">
          <CapabilityPicker catalog={catalog} selected={selected} onSetChecked={onSetChecked} />
        </fieldset>
      </div>
    </Modal>
  )
}
