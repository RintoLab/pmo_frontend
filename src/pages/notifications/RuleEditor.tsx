import { LegacyPublicationError } from './legacyPublication'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'
import { useResource } from './useResource'
import { ReadState } from './shared'
import { notifications } from '@/api/notifications'
import { feishuNotify, notifyErrorCode } from '@/api/feishuNotify'
import { eventKey, eventName, eventScope, eventScopeKey, inboundSourceName, giteaSource, needsSplitRule, ruleOptions, type EventKey, type InboundSource, type RuleInput, type Target } from './model'
import { modalClass, small, Status } from './shared'

function Choices({
  title,
  hint,
  count,
  error,
  disabled,
  children,
  id,
}: {
  title: string
  hint: string
  count: number
  id: string
  error?: string
  disabled?: boolean
  children: ReactNode
}) {
  const t = useT()
  return (
    <fieldset
      className="min-w-0 overflow-hidden rounded-md border border-border"
      disabled={disabled}
      aria-describedby={error ? `${id}-error` : undefined}
    >
      <legend className="sr-only">{title}</legend>
      <div className="border-b border-border bg-muted p-3">
        <div className="flex justify-between gap-2">
          <strong>{title}</strong>
          <span className={small}>{t('notifications.selected', { n: count })}</span>
        </div>
        <p className={small}>{hint}</p>
      </div>
      <div className="space-y-2 p-3">
        {children}
        {error && (
          <p id={`${id}-error`} role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </div>
    </fieldset>
  )
}
export function RuleEditor({
  initial,
  editing,
  events,
  sources,
  targets,
  refreshTargets,
  save,
  close,
  opener,
  manage,
}: {
  initial: RuleInput
  editing: boolean
  events: EventKey[]
  sources: InboundSource[]
  targets: Target[]
  refreshTargets: () => void
  save: (input: RuleInput) => Promise<void>
  close: () => void
  opener: HTMLElement | null
  manage: () => void
}) {
  const t = useT()
  const [original] = useState(initial)
  const [draft, set] = useState(original)
  const [scopes, setScopes] = useState(() => [...new Set(initial.events.map(eventScopeKey))])
  const missingEvents = scopes.some((scope) => !draft.events.some((event) => eventScopeKey(event) === scope))
  const inputsReady = scopes.length > 0 && !missingEvents
  const [checked, validate] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // A ready binding need not have a bus target yet. Resolve only the bindings the user saves.
  const bots = useResource(feishuNotify.listBots)
  const candidates = (bots.data?.bots ?? [])
    .filter(
      (b) =>
        b.state === 'ready' &&
        !targets.some((x) => x.ready && x.botId === b.id && x.bindingVersion === b.binding_version),
    )
    .map((b) => ({
      id: `binding:${b.id}:${b.binding_version}`,
      botId: b.id,
      bindingVersion: b.binding_version,
      kind: 'bot' as const,
      name: b.name,
      ready: true,
    }))
  const available = [...targets, ...candidates]
  const selected = draft.events.map(eventKey)
  const outputs = available.filter((x) => draft.targetIds.includes(x.id))
  const unavailable = draft.targetIds.some((id) => !outputs.some((x) => x.id === id && x.ready))
  const split = needsSplitRule(draft.events, outputs)
  const saveError = unavailable ? t('notifications.reselectTarget') : error
  const noBot = !bots.loading && !bots.error && !available.some((x) => x.kind === 'bot' && x.ready)
  const guard = (next: () => void) => {
    if (!busy && (draft === original || window.confirm(t('notifications.discard')))) next()
  }
  async function submit() {
    validate(true)
    if (busy || !draft.name.trim() || !inputsReady || !draft.targetIds.length || split || unavailable) return
    setBusy(true)
    setError('')
    try {
      const targetIds = await Promise.all(
        draft.targetIds.map((id) => {
          const binding = candidates.find((b) => b.id === id)
          return binding ? notifications.registerBot(binding.botId, binding.bindingVersion) : id
        }),
      )
      await save({ ...draft, name: draft.name.trim(), targetIds })
      close()
    } catch (e) {
      const code = notifyErrorCode(e)
      const staleBinding = code === 'stale_binding' || code === 'bot_not_ready'
      if (staleBinding || code === 'invalid_fields') {
        bots.reload()
        refreshTargets()
      }
      if (e instanceof LegacyPublicationError) setError(t(e.messageKey))
      else if (staleBinding) setError(t('notifications.reselectTarget'))
      else setError(t('notifications.saveFailed', { code }))
      setBusy(false)
    }
  }
  const options = ruleOptions(events, sources, original.events)
  const groups = new Map<string, EventKey[]>()
  for (const option of options) {
    const key = eventScopeKey(option)
    const group = groups.get(key)
    if (group) group.push(option)
    else groups.set(key, [option])
  }
  const choices = [
    ...available,
    ...draft.targetIds
      .filter((id) => !available.some((x) => x.id === id))
      .map((id) => ({ id, name: id, kind: id.startsWith('binding:') ? 'bot' : 'webhook', ready: false })),
  ]
  return (
    <Modal
      open
      title={t(editing ? 'notifications.edit' : 'notifications.new')}
      headerExtra={<p className={small}>{t('notifications.summary')}</p>}
      className={modalClass}
      bodyClassName="space-y-4 border-y border-border py-4"
      onClose={() => guard(close)}
      onCloseAutoFocus={(e) => {
        e.preventDefault()
        opener?.focus()
      }}
      footerClassName="shrink-0 flex-wrap items-center"
      footer={
        <>
          {saveError && (
            <p id="rule-save-error" role="alert" className="min-w-0 basis-full text-sm text-destructive [overflow-wrap:anywhere] sm:flex-1">
              {saveError}
            </p>
          )}
          <Button disabled={busy} onClick={() => guard(close)}>
            {t('notifications.cancel')}
          </Button>
          <Button
            variant="primary"
            loading={busy}
            type="submit"
            form="notification-rule"
            aria-describedby={saveError ? 'rule-save-error' : undefined}
          >
            {t('notifications.save')}
          </Button>
        </>
      }
    >
      <form
        id="notification-rule"
        onChange={() => setError('')}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <fieldset disabled={busy} className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-40 flex-1">
              {t('notifications.name')}
              <Input
                autoFocus
                value={draft.name}
                aria-invalid={checked && !draft.name.trim()}
                aria-describedby={!draft.name.trim() && checked ? 'rule-name-error' : undefined}
                onChange={(e) => set({ ...draft, name: e.target.value })}
              />
            </label>
            <label className="flex items-center gap-2 py-2">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) => set({ ...draft, enabled: e.target.checked })}
              />
              {t(editing ? 'notifications.enable' : 'notifications.startEnabled')}
            </label>
          </div>
          {checked && !draft.name.trim() && (
            <p id="rule-name-error" role="alert" className="text-destructive">
              {t('notifications.requiredName')}
            </p>
          )}
          <div className="space-y-3">
            <Choices id="sources" title={t('notifications.chooseSources')} count={scopes.length}
              hint={t('notifications.sourcesHint')}
              error={checked && !scopes.length ? t('notifications.requiredSources') : undefined}
            >
              {[...groups].map(([key, [event]]) => {
                const source = sources.find((s) => s.id === event.sourceId)
                return (
                  <label key={key} className="flex items-center gap-2 py-1">
                    <input type="checkbox" checked={scopes.includes(key)} onChange={(v) => {
                      if (v.target.checked) setScopes([...scopes, key])
                      else {
                        setScopes(scopes.filter((s) => s !== key))
                        set({ ...draft, events: draft.events.filter((e) => eventScopeKey(e) !== key) })
                      }
                    }} />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{source ? inboundSourceName(source, sources) : eventScope(event, sources, t)}</span>
                  </label>
                )
              })}
              {!sources.length && events.some((e) => e.source === giteaSource) && (
                <p className={small}>{t('notifications.noSourcesRuleHint')}</p>
              )}
            </Choices>
            <Choices
              id="inputs"
              disabled={!scopes.length}
              title={t('notifications.chooseInputs')}
              count={selected.length}
              hint={t('notifications.inputsHint')}
              error={checked && missingEvents ? t('notifications.requiredInputs') : undefined}
            >
              {[...groups].filter(([key]) => scopes.includes(key)).map(([key, group]) => (
                <fieldset key={key} className="min-w-0 rounded-md border border-border px-2 pb-1">
                  <legend className="max-w-full px-1 text-xs font-medium [overflow-wrap:anywhere]">
                    {eventScope(group[0], sources, t) || t('notifications.sourceUnavailable')}
                  </legend>
                  {group.map((e) => (
                    <label key={eventKey(e)} title={e.type} className="flex items-start gap-2 py-1.5">
                      <input
                        type="checkbox"
                        className="mt-0.5 shrink-0"
                        checked={selected.includes(eventKey(e))}
                        onChange={(v) =>
                          set({
                            ...draft,
                            events: v.target.checked
                              ? [...draft.events, e]
                              : draft.events.filter((x) => eventKey(x) !== eventKey(e)),
                          })
                        }
                      />
                      <span className="min-w-0 [overflow-wrap:anywhere]">{eventName(e, t)}</span>
                    </label>
                  ))}
                </fieldset>
              ))}
              {!options.length && t('notifications.noEvents')}
            </Choices>
            <Choices
              id="outputs"
              disabled={!inputsReady}
              title={t('notifications.chooseTargets')}
              count={draft.targetIds.length}
              hint={t('notifications.targetsHint')}
              error={split ? t('notifications.splitRule')
                : checked && inputsReady && !draft.targetIds.length ? t('notifications.requiredTargets') : undefined}
            >
              <ReadState state={bots} />
              {(['bot', 'webhook'] as const).map((kind) => (
                <div key={kind}>
                  <strong className={small}>
                    {t(kind === 'bot' ? 'notifications.bot' : 'notifications.hook')}
                  </strong>
                  {choices
                    .filter((x) => x.kind === kind)
                    .map((x) => (
                      <label key={x.id} className="flex flex-wrap items-center gap-2 py-2">
                        <input
                          type="checkbox"
                          checked={draft.targetIds.includes(x.id)}
                          disabled={!x.ready && !draft.targetIds.includes(x.id)}
                          onChange={(e) =>
                            set({
                              ...draft,
                              targetIds: e.target.checked
                                ? [...draft.targetIds, x.id]
                                : draft.targetIds.filter((id) => id !== x.id),
                            })
                          }
                        />
                        <span className="break-all">{x.name}</span>
                        <Status value={x.ready ? 'ready' : 'unavailable'} />
                      </label>
                    ))}
                </div>
              ))}
              {noBot && <p className={small}>{t('notifications.noReadyBot')}</p>}
              <Button variant="ghost" size="sm" onClick={() => guard(manage)}>
                {t('notifications.manage')}
              </Button>
            </Choices>
          </div>
          <div className="rounded-md border border-primary/25 bg-primary/5 p-3" aria-live="polite">
            {t('notifications.rulePreview')}
            <p className={`${small} [overflow-wrap:anywhere]`}>
              {draft.events.map((e) => [eventScope(e, sources, t), eventName(e, t)].filter(Boolean).join(' / ')).join(' · ') || '—'} →{' '}
              {draft.targetIds.map((id) => choices.find((x) => x.id === id)?.name ?? id).join(' · ') || '—'}
            </p>
          </div>
        </fieldset>
      </form>
    </Modal>
  )
}
