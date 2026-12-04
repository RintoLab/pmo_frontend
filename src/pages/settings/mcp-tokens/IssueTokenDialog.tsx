import { Copy } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { mcpTokens, type McpTokenCatalog } from '@/api/mcpTokens'
import { listActors } from '@/api/actors'
import { InlineMarkdown } from '@/components/docs/InlineMarkdown'
import { ActorAvatar } from '@/components/ActorAvatar'
import { useAsync } from '@/hooks/useAsync'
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
  const firstField = useRef<HTMLInputElement>(null)
  // The profile directory supplies presentation only; the catalog owns eligibility.
  const profiles = useAsync(async (signal) => (await listActors(signal)).data, [])
  const byId = new Map(profiles.data?.map((profile) => [profile.id, profile]))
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
            <fieldset className="min-w-0">
              <legend className="mb-1.5 font-semibold">{t('mcpTokens.actor')}</legend>
              <div className="max-h-52 overflow-y-auto rounded-md border border-input">
                {actorGroups.map(({ kind, entries }) => entries.length > 0 && (
                  <div key={kind} role="group" aria-label={t(kind === 'human' ? 'mcpTokens.humanGroup' : 'mcpTokens.agentGroup')}>
                    {entries.map((entry) => {
                      const name = (nameCounts.get(entry.name) ?? 0) > 1 ? `${entry.name} (${entry.id})` : entry.name
                      const profile = byId.get(entry.id)
                      return (
                        <label key={entry.id} className="flex cursor-pointer items-center gap-2 px-3 py-2 hover:bg-muted has-checked:bg-primary-soft focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring">
                          <input type="radio" name="actor" required value={entry.id} checked={actor === entry.id}
                            className="size-4 shrink-0 accent-primary"
                            ref={entry === (actorGroups[0].entries[0] ?? actorGroups[1].entries[0]) ? firstField : undefined}
                            onChange={() => setActor(entry.id)} />
                          <ActorAvatar kind={kind} url={profile?.avatar_url} className="size-7" />
                          <span className="min-w-0 break-words">
                            <span className="block font-medium">{kind === 'human' ? t('mcpTokens.selfActor', { name }) : name}</span>
                            {profile?.description && <span className="block text-xs text-muted-foreground"><InlineMarkdown text={profile.description} renderLinks={false} /></span>}
                          </span>
                        </label>
                      )
                    })}
                  </div>
                ))}
              </div>
            </fieldset>
            <CapabilityPicker catalog={catalog} selected={selected} onSetChecked={(keys, checked) => setSelected((current) => {
              const next = new Set(current)
              for (const key of keys) {
                if (checked) next.add(key)
                else next.delete(key)
              }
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
