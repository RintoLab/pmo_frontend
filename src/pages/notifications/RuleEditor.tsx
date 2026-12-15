import { LegacyPublicationError } from './legacyPublication'
import { useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'
import { useResource } from './useResource'
import { ReadState } from './shared'
import { notifications } from '@/api/notifications'
import { feishuNotify, notifyErrorCode } from '@/api/feishuNotify'
import { writeUncertain } from '@/api/notificationRules'
import type { Selection, Rule } from '@/types/notifications'
import { RetiredInputs } from './Rules'
import { blankRule, draftFor, sourceName, eventKey, eventName, eventScope, eventScopeKey, inboundSourceName, giteaSource, needsSplitRule, ruleOptions, type EventKey, type InboundSource, type RuleInput, type Target } from './model'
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
      id={id}
      tabIndex={-1}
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
  rule,
  ready,
  refreshing,
  events,
  sources,
  targets,
  refresh,
  save,
  close,
  opener,
  manage,
}: {
  rule?: Rule
  ready: boolean
  refreshing: boolean
  events: EventKey[]
  sources: InboundSource[]
  targets: Target[]
  refresh: () => void
  save: (input: RuleInput) => Promise<void>
  close: () => void
  opener: HTMLElement | null
  manage: () => void
}) {
  const t = useT()
  const editing = !!rule
  const [original] = useState(() => rule ? draftFor(rule) : blankRule())
  const inFlight = useRef(false)
  const [confirm, setConfirm] = useState(false)
  const [draft, set] = useState(original)
  const [scopes, setScopes] = useState(() => [...new Set(original.events.map(eventScopeKey))])
  const missingEvents = scopes.find((scope) => !draft.events.some((event) => eventScopeKey(event) === scope))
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
    const dirty = draft !== original || scopes.length !== new Set(original.events.map(eventScopeKey)).size
    if (!inFlight.current && (!dirty || window.confirm(t('notifications.discard')))) next()
  }
  const options = ruleOptions(events, sources)
  const validInputs = draft.events.every(e => options.some(o => eventKey(e) === eventKey(o)))
  const complete = inputsReady && validInputs && draft.targetIds.length > 0 && !split && !unavailable
  const pureOld = rule && !rule.active.length
  const groups = new Map<string, Selection[]>()
  const missingName = sources.find(s => options.some(e => e.sourceId === s.id && eventScopeKey(e) === missingEvents))
  const busyReading = refreshing || bots.loading

  async function submit(confirmed = false) {
    if (inFlight.current || !ready || busyReading) return
    validate(true)
    if (!draft.name.trim() || !complete) {
      const id = !draft.name.trim() ? 'rule-name' : !scopes.length ? 'sources'
        : !inputsReady || !validInputs ? 'inputs' : 'outputs'
      const first = document.getElementById(id)
      const field = missingEvents && id === 'inputs'
        ? Array.from(document.querySelectorAll<HTMLElement>('[data-scope]')).find(el => el.dataset.scope === missingEvents)
        : first
      const control = field?.querySelector<HTMLElement>('input:not(:disabled),button:not(:disabled)') ?? field
      control?.focus()
      control?.scrollIntoView({ block: 'nearest' })
      return
    }
    if (rule?.retired.length && !confirmed) {
      setConfirm(true)
      return
    }
    setConfirm(false)
    inFlight.current = true
    setBusy(true)
    setError('')
    const targetIds: string[] = []
    try {
      // Record each successful registration before trying the next one. The rule
      // write is separate; never resubmit a partially resolved selection.
      for (const id of draft.targetIds) {
        const binding = candidates.find(b => b.id === id)
        targetIds.push(binding ? await notifications.registerBot(binding.botId, binding.bindingVersion) : id)
      }
      await save({ ...draft, name: draft.name.trim(), targetIds })
      close()
    } catch (e) {
      set({ ...draft, targetIds: [...targetIds, ...draft.targetIds.slice(targetIds.length)] })
      const code = notifyErrorCode(e)
      if (e instanceof LegacyPublicationError) setError(t(e.messageKey))
      else {
        bots.reload()
        refresh()
        if (code === 'stale_binding' || code === 'bot_not_ready') setError(t('notifications.reselectTarget'))
        else if (writeUncertain(e)) setError(t('notifications.unknownWrite'))
        else setError(t('notifications.saveFailed', { code }))
      }
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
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
  const preview = (value: RuleInput) => (
    <p className={`${small} [overflow-wrap:anywhere]`}>
      {value.events.length ? value.events.map(e => [eventScope(e, sources, t), eventName(e, t)].join(' / ')).join(' · ') + ' → ' : t('notifications.noActive')}
      {value.targetIds.map(id => choices.find(x => x.id === id)?.name ?? id).join(' · ') || '—'}
      {' · '}{t(value.enabled ? 'notifications.enabled' : 'notifications.disabled')}
    </p>
  )
  return (
    <Modal
      open
      title={t(editing ? 'notifications.edit' : 'notifications.new')}
      headerExtra={<p className={small}>{t('notifications.summary')}</p>}
      className={modalClass}
      bodyClassName="space-y-4 border-y border-border py-4"
      onClose={() => confirm ? setConfirm(false) : guard(close)}
      onCloseAutoFocus={(e) => {
        e.preventDefault()
        opener?.focus()
      }}
      footerClassName="shrink-0 flex-wrap items-center"
      footer={
        <>
          {!ready && !refreshing && <p role="alert">{t('notifications.scopeUnknown')} <Button type="button" onClick={refresh}>{t('notifications.retryRead')}</Button></p>}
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
            disabled={!ready || busyReading || busy || confirm}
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
        <fieldset disabled={busy || confirm} className="space-y-4">
          {rule?.retired.length ? <>
            <RetiredInputs rule={rule} />
            {pureOld && preview({ ...original, targetIds: rule.targetIds })}
          </> : null}
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-40 flex-1">
              {t('notifications.name')}
              <Input
                id="rule-name"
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
                disabled={!!pureOld && !complete}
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
              {[...groups].map(([key, [event] /* scope identity only */]) => {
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
              error={checked && missingEvents ? (missingName ? inboundSourceName(missingName, sources) : 'PMO') + ' · ' + t('notifications.requiredInputs') : undefined}
            >
              {[...groups].filter(([key]) => scopes.includes(key)).map(([key, group]) => (
                <fieldset key={key} data-scope={key} className="min-w-0 rounded-md border border-border px-2 pb-1">
                  <legend className="max-w-full px-1 text-xs font-medium [overflow-wrap:anywhere]">
                    {sources.filter(s => group.some(e => e.sourceId === s.id)).map(s => inboundSourceName(s, sources)).join('') || 'PMO'}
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
                      <span className="min-w-0 [overflow-wrap:anywhere]">{sourceName(e.source)} · {eventName(e, t)} <code className={small}>{e.type}</code></span>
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
            {draft.events.length && validInputs ? preview(draft) : '—'}
          </div>
        </fieldset>
      </form>
      {confirm && rule && (
        <Modal open title={t('notifications.confirmReplace')} className={modalClass}
          onClose={() => setConfirm(false)}
          footer={<>
            <Button autoFocus onClick={() => setConfirm(false)}>{t('notifications.backToEdit')}</Button>
            <Button variant="primary" disabled={!ready || busyReading || !complete}
              onClick={() => void submit(true)}>{t('notifications.confirmRemove')}</Button>
          </>}>
          <strong>{t('notifications.beforeReplace')}</strong>
          {preview({ ...original, targetIds: rule.targetIds })}
          <strong>{t('notifications.removeInputs')}</strong>
          <RetiredInputs rule={rule} />
          <strong>{t('notifications.afterReplace')}</strong>
          {preview(draft)}
          <p>{t('notifications.replaceEffect')}</p>
        </Modal>
      )}
    </Modal>
  )
}
