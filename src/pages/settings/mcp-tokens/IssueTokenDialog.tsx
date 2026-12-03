import { Copy } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { mcpTokens, type McpTokenCatalog } from '@/api/mcpTokens'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { DialogDescription } from '@/components/ui/dialog'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'
import { CapabilityPicker } from './CapabilityPicker'
import { tokenError } from './tokenError'

export function IssueTokenDialog({ catalog, close, restoreFocus, refreshList }: {
  catalog: McpTokenCatalog
  close: () => void
  restoreFocus: (event: Event) => void
  refreshList: () => void
}) {
  const t = useT()
  const formId = useId()
  const [actor, setActor] = useState('')
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set())
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<ReturnType<typeof tokenError> | null>(null)
  // Only this mounted dialog owns the plaintext. Do not pass it to the list,
  // router, flash messages, or a query/cache abstraction.
  const [secret, setSecret] = useState<string | null>(null)
  const [copyResult, setCopyResult] = useState<'copied' | 'manual' | null>(null)
  const request = useRef<AbortController | null>(null)
  const firstField = useRef<HTMLSelectElement>(null)
  const secretInput = useRef<HTMLTextAreaElement>(null)
  const revealHeading = useRef<HTMLHeadingElement>(null)
  const nameCounts = new Map<string, number>()
  for (const entry of catalog.actors) nameCounts.set(entry.name, (nameCounts.get(entry.name) ?? 0) + 1)
  const actorGroups = (['human', 'agent'] as const).map((kind) => ({
    kind,
    entries: catalog.actors.filter((entry) => entry.kind === kind),
  }))

  useEffect(() => {
    // A document restored from the back/forward cache must not reopen the reveal.
    const onPageHide = () => {
      request.current?.abort()
      flushSync(close)
    }
    window.addEventListener('pagehide', onPageHide)
    return () => {
      window.removeEventListener('pagehide', onPageHide)
      request.current?.abort()
    }
  }, [close])

  useEffect(() => {
    if (secret !== null) revealHeading.current?.focus()
  }, [secret])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!actor || request.current || secret !== null || error === 'mcpTokens.issueUncertain') return
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    setError(null)
    try {
      const result = await mcpTokens.issue({ actor_id: actor, capability_keys: [...selected] }, controller.signal)
      if (controller.signal.aborted) return
      setSecret(result.token)
      refreshList()
    } catch (cause) {
      if (controller.signal.aborted) return
      const message = tokenError(cause, 'issue')
      setError(message)
      if (message === 'mcpTokens.issueUncertain') refreshList()
    } finally {
      request.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  const copy = async () => {
    if (secret === null) return
    try {
      await navigator.clipboard.writeText(secret)
      setCopyResult('copied')
    } catch {
      secretInput.current?.focus()
      secretInput.current?.select()
      setCopyResult('manual')
    }
  }

  return (
    <Modal open wide hideClose title={t(secret === null ? 'mcpTokens.issue' : 'mcpTokens.reveal')}
      headerExtra={<DialogDescription>{t(secret === null ? 'mcpTokens.issueHelp' : 'mcpTokens.revealHelp')}</DialogDescription>}
      onClose={() => { if (!request.current) close() }} onCloseAutoFocus={restoreFocus}
      onOpenAutoFocus={(event) => { event.preventDefault(); firstField.current?.focus() }}
      footer={secret === null ? (
        <>
          <span className="mr-auto self-center text-xs text-muted-foreground" aria-live="polite">
            {t('mcpTokens.selectedCount', { count: selected.size })}
          </span>
          <Button onClick={close} disabled={pending}>{t(error === 'mcpTokens.issueUncertain' ? 'common.close' : 'common.cancel')}</Button>
          <Button type="submit" form={formId} variant="primary" loading={pending}
            disabled={!actor || error === 'mcpTokens.issueUncertain'}>{t('mcpTokens.issue')}</Button>
        </>
      ) : (
        <>
          <Button onClick={close}>{t('common.close')}</Button>
          <Button variant="primary" onClick={copy}><Copy aria-hidden="true" />{t('mcpTokens.copy')}</Button>
        </>
      )}
    >
      {secret === null ? (
        <form id={formId} onSubmit={submit}>
          <fieldset disabled={pending} className="min-w-0 space-y-4">
            {error && <Alert variant="error">{t(error)}</Alert>}
            <label className="block space-y-1.5 font-semibold">
              <span>{t('mcpTokens.actor')}</span>
              <select ref={firstField} required value={actor} onChange={(event) => setActor(event.target.value)}
                className="block min-h-9 w-full rounded-md border border-input bg-card px-2 py-1 text-[13px] font-normal text-card-foreground focus-visible:ring-2 focus-visible:ring-ring">
                <option value="" disabled>{t('mcpTokens.chooseActor')}</option>
                {actorGroups.map(({ kind, entries }) => entries.length > 0 && (
                  <optgroup key={kind} label={t(kind === 'human' ? 'mcpTokens.humanGroup' : 'mcpTokens.agentGroup')}>
                    {entries.map((entry) => {
                      const name = (nameCounts.get(entry.name) ?? 0) > 1 ? `${entry.name} (${entry.id})` : entry.name
                      return (
                        <option key={entry.id} value={entry.id}>
                          {kind === 'human' ? t('mcpTokens.selfActor', { name }) : name}
                        </option>
                      )
                    })}
                  </optgroup>
                ))}
              </select>
            </label>
            <CapabilityPicker catalog={catalog} selected={selected} toggle={(key) => setSelected((current) => {
              const next = new Set(current)
              if (next.has(key)) next.delete(key)
              else next.add(key)
              return next
            })} />
          </fieldset>
        </form>
      ) : (
        <div className="space-y-2">
          <h3 ref={revealHeading} tabIndex={-1} className="font-sans text-sm font-semibold outline-none">
            <label htmlFor={`${formId}-secret`}>{t('mcpTokens.secret')}</label>
          </h3>
          <textarea ref={secretInput} id={`${formId}-secret`} readOnly autoComplete="off" spellCheck={false}
            rows={3} value={secret} className="w-full resize-none rounded-md border border-input bg-muted px-3 py-2 font-mono text-[13px] break-all text-foreground focus-visible:ring-2 focus-visible:ring-ring" />
          {copyResult && <p role="status" className="text-muted-foreground">{t(copyResult === 'copied' ? 'mcpTokens.copied' : 'mcpTokens.manualCopy')}</p>}
        </div>
      )}
    </Modal>
  )
}
