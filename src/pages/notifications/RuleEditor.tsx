import { LegacyPublicationError } from './legacyPublicationGuard'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { useT } from '@/i18n/context'
import { useResource } from './useResource'
import { ReadState } from './shared'
import { notifications } from '@/api/notifications'
import { feishuNotify, notifyErrorCode } from '@/api/feishuNotify'
import { storedPmoInput } from '@/lib/notificationSelection'
import { writeUncertain } from '@/api/notificationRules'
import type { Rule } from '@/types/notifications'
import { RetiredInputs } from './Rules'
import { blankRule, draftFor, sourceName, eventKey, eventName, eventScope, eventScopeKey, draftGroups, scopeSnapshot, giteaSource, needsSplitRule, ruleOptions, targetDisplayName, targetKindLabel, type EventKey, type InboundSource, type RuleInput, type Target } from './model'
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
      className="min-w-0 overflow-hidden rounded-md border border-border focus:outline-2 focus:outline-ring"
      disabled={disabled}
      id={id}
      tabIndex={-1}
      aria-describedby={error ? `${id}-error` : undefined}
    >
      <legend className="sr-only">{title}</legend>
      <div className="border-b border-border bg-muted p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <strong>{title}</strong>
          <span className={`${small} whitespace-nowrap`}>{t('notifications.selected', { n: count })}</span>
        </div>
        <p className={small}>{hint}</p>
      </div>
      <div className="space-y-2 p-3">
        {error && (
          <p id={`${id}-error`} role="alert" className="rounded-sm bg-destructive-soft p-2 text-destructive [overflow-wrap:anywhere]">
            {error}
          </p>
        )}
        {children}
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
  restoreFocus,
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
  restoreFocus: () => void
  manage: () => void
}) {
  const t = useT()
  const editing = !!rule
  const [original] = useState(() => rule ? draftFor(rule) : blankRule())
  const saveButton = useRef<HTMLButtonElement>(null)
  const inFlight = useRef(false)
  const [confirm, setConfirm] = useState(false)
  const [draft, set] = useState(original)
  const [scopes, setScopes] = useState(() =>
    new Map(original.events.map(e => [eventScopeKey(e), scopeSnapshot(sources.find(source => source.id === e.sourceId))])),
  )
  const options = ruleOptions(events, sources)
  const { groups, invalid } = draftGroups(options, sources, scopes, draft.events)
  const missingScope = [...scopes.keys()].find(key => groups.get(key)?.missing)
  const missingEvents = [...scopes.keys()].find(key => !draft.events.some(e => eventScopeKey(e) === key))
  const invalidEvent = invalid.values().next().value
  const invalidInput = missingScope ?? invalidEvent
  const correction = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ready && invalidInput) {
      correction.current?.focus({ preventScroll: true })
      correction.current?.scrollIntoView({ block: 'center' })
    }
  }, [ready, invalidInput])
  const inputsReady = scopes.size > 0 && !missingEvents && !invalidInput
  const [checked, validate] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // A ready binding need not have a bus target yet. Resolve only the bindings the user saves.
  const bots = useResource(feishuNotify.listBots)
  const candidates = (bots.error ? [] : bots.data?.bots ?? [])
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
  const saveError = ready && invalidInput
    ? t(!missingScope && draft.events.some(e => eventKey(e) === invalidEvent && storedPmoInput(e))
        ? 'notifications.storedPmoInput' : 'notifications.reselectInput')
    : unavailable ? t('notifications.reselectTarget') : error
  const noBot = !bots.loading && !bots.error && !available.some((x) => x.kind === 'bot' && x.ready)
  const guard = (next: () => void) => {
    const dirty = draft !== original || scopes.size !== new Set(original.events.map(eventScopeKey)).size
    if (!inFlight.current && (!dirty || window.confirm(t('notifications.discard')))) next()
  }
  const complete = inputsReady && draft.targetIds.length > 0 && !split && !unavailable
  const pureOld = rule && !rule.active.length
  const busyReading = refreshing || bots.loading

  async function submit(confirmed = false) {
    if (inFlight.current || !ready || busyReading) return
    validate(true)
    if (!draft.name.trim() || !complete) {
      if (draft.name.trim() && invalidInput) {
        correction.current?.focus()
        correction.current?.scrollIntoView({ block: 'center' })
        return
      }
      const id = !draft.name.trim() ? 'rule-name' : !scopes.size ? 'sources'
        : !inputsReady ? 'inputs' : 'outputs'
      const first = document.getElementById(id)
      const field = missingEvents && id === 'inputs'
        ? Array.from(document.querySelectorAll<HTMLElement>('[data-scope]')).find(el => el.dataset.scope === missingEvents)
        : first
      const conflict = id === 'outputs' && split
      const control = conflict ? field : field?.querySelector<HTMLElement>('input:not(:disabled),button:not(:disabled)') ?? field
      control?.focus()
      // The validation message changes the group's height. Keep it and the focused choice together.
      requestAnimationFrame(() => control?.scrollIntoView({ block: conflict ? 'start' : 'center' }))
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
  const missingTargets = draft.targetIds.filter(id => !available.some(target => target.id === id))
  const preview = (value: RuleInput) => (
    <div className="space-y-1 text-sm leading-relaxed [overflow-wrap:anywhere]">
      {value.events.length > 0 && (
        <ul className="space-y-0.5">
          {value.events.map(e => (
            <li key={eventKey(e)}>{eventScope(e, sources, t)} · {eventName(e, t)}</li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="min-w-0 whitespace-pre-wrap">
          {value.events.length ? '→ ' : t('notifications.noActive')}
          {value.targetIds.map(id => {
            const target = available.find(x => x.id === id)
            return target ? `${t(targetKindLabel[target.kind])} · ${targetDisplayName(target)}` : id
          }).join(' / ') || '—'}
        </span>
        <Status value={value.enabled ? 'enabled' : 'disabled'} />
      </div>
    </div>
  )
  return (
    <Modal
      open
      title={t(editing ? 'notifications.edit' : 'notifications.new')}
      headerClassName="pr-12 [@media(max-height:460px)]:pt-3"
      headerExtra={<p className={`${small} [@media(max-height:460px)]:sr-only`}>{t('notifications.summary')}</p>}
      className={modalClass}
      bodyClassName="relative min-h-0 flex-1 space-y-4 border-y border-border py-4"
      onClose={() => confirm ? setConfirm(false) : guard(close)}
      onCloseAutoFocus={(e) => {
        e.preventDefault()
        restoreFocus()
      }}
      footerClassName="shrink-0 flex-wrap items-center max-h-[45dvh] overflow-y-auto [@media(max-height:460px)]:my-0 [@media(max-height:460px)]:py-2"
      footer={
        <>
          {!ready && !refreshing && <p role="alert">{t('notifications.scopeUnknown')} <Button type="button" onClick={refresh}>{t('notifications.retryRead')}</Button></p>}
          {saveError && (
            <p id="rule-save-error" role="alert" className="min-w-0 basis-full text-sm text-destructive [overflow-wrap:anywhere] sm:flex-1">
              {saveError}
            </p>
          )}
          <Button className="max-sm:min-h-11" disabled={busy} onClick={() => guard(close)}>
            {t('notifications.cancel')}
          </Button>
          <Button
            variant="primary"
            ref={saveButton}
            className="max-sm:min-h-11"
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
        <fieldset disabled={busy || confirm} className="min-w-0 space-y-4">
          {rule?.retired.length ? <>
            <RetiredInputs rule={rule} context="editor" />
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
            <Choices id="sources" title={t('notifications.chooseSources')} count={scopes.size}
              hint={t('notifications.sourcesHint')}
              error={checked && !scopes.size ? t('notifications.requiredSources') : undefined}
            >
              {[...groups].map(([key, group]) => (
                  <label key={key} className="flex items-start gap-2 py-1.5">
                    <input
                      type="checkbox"
                      className="mt-1 shrink-0"
                      ref={key === missingScope ? correction : undefined}
                      aria-invalid={group.missing}
                      aria-describedby={group.missing && saveError ? 'rule-save-error' : undefined}
                      checked={scopes.has(key)}
                      onChange={v => {
                        const next = new Map(scopes)
                        if (v.target.checked) next.set(key, scopeSnapshot(group.source))
                        else {
                          next.delete(key)
                          set({ ...draft, events: draft.events.filter(e => eventScopeKey(e) !== key) })
                        }
                        setScopes(next)
                      }}
                    />
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      {group.missing && <strong className="text-destructive">{t('notifications.sourceUnavailable')} · </strong>}
                      {group.label}
                      {group.source && <span aria-hidden className={`${small} ml-2`}>Webhook</span>}
                    </span>
                  </label>
              ))}
              {!sources.length && events.some((e) => e.source === giteaSource) && (
                <p className={small}>{t('notifications.noSourcesRuleHint')}</p>
              )}
            </Choices>
            <Choices
              id="inputs"
              disabled={!scopes.size}
              title={t('notifications.chooseInputs')}
              count={selected.length}
              hint={t('notifications.inputsHint')}
            >
              {[...groups].filter(([key]) => scopes.has(key)).map(([key, group]) => (
                <fieldset
                  key={key}
                  data-scope={key}
                  disabled={group.missing}
                  aria-describedby={checked && key === missingEvents ? 'missing-event' : undefined}
                  className="min-w-0 rounded-md border border-border px-2 pb-1 aria-[describedby]:border-destructive"
                >
                  <legend className="max-w-full px-1 text-xs font-medium [overflow-wrap:anywhere]">
                    {group.label}
                  </legend>
                  {checked && key === missingEvents && (
                    <p id="missing-event" role="alert" className="py-1 text-destructive [overflow-wrap:anywhere]">
                      {t('notifications.missingEvent', { name: group.label })}
                    </p>
                  )}
                  {group.events.map((e) => (
                    <label key={eventKey(e)} title={e.type} className="flex items-start gap-2 py-1.5">
                      <input
                        type="checkbox"
                        className="mt-0.5 shrink-0"
                        ref={!missingScope && eventKey(e) === invalidEvent ? correction : undefined}
                        aria-invalid={invalid.has(eventKey(e))}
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
                      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 [overflow-wrap:anywhere]">
                        {invalid.has(eventKey(e)) && <strong className="text-destructive">
                          {t(storedPmoInput(e) ? 'notifications.readOnlyInput' : 'notifications.unavailable')}
                        </strong>}
                        <span>{sourceName(e.source)} · {eventName(e, t)}</span>
                        <code className={small}>{e.type}</code>
                      </span>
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
              {(['bot', 'webhook', 'persistent'] as const).map((kind) => (
                <div key={kind} role="group" aria-label={t(targetKindLabel[kind])}
                  className={kind === 'bot' ? undefined : 'border-t border-border pt-2'}>
                  <strong className={small}>{t(targetKindLabel[kind])}</strong>
                  {kind === 'persistent' && ready && !available.some(x => x.kind === kind) && (
                    <p className={small}>{t('notifications.persistent.noChannel')}</p>
                  )}
                  {available
                    .filter((x) => x.kind === kind)
                    .map((x) => (
                      <label key={x.id} className="flex flex-wrap items-center gap-2 py-2 max-sm:min-h-11">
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
                        <span className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{targetDisplayName(x)}</span>
                        <Status value={x.ready ? 'ready' : 'unavailable'} />
                      </label>
                    ))}
                </div>
              ))}
              {missingTargets.map(id => (
                <label key={id} className="flex flex-wrap items-center gap-2 py-2">
                  <input type="checkbox" checked onChange={() => set({ ...draft, targetIds: draft.targetIds.filter(x => x !== id) })} />
                  <span className="break-all">{id}</span>
                  <Status value="unavailable" />
                </label>
              ))}
              {noBot && <p className={small}>{t('notifications.noReadyBot')}</p>}
              <Button variant="ghost" size="sm" className="max-w-full whitespace-normal" onClick={() => guard(manage)}>
                {t('notifications.manage')}
              </Button>
            </Choices>
          </div>
          <div className="rounded-md border border-primary/25 bg-primary/5 p-3" aria-live="polite">
            <strong className="mb-1 block">{t('notifications.rulePreview')}</strong>
            {ready && split ? t('notifications.splitPreview') : ready && complete ? preview(draft) : '—'}
          </div>
        </fieldset>
      </form>
      {confirm && rule && (
        <Modal
          open
          title={t('notifications.confirmReplace')}
          className={modalClass}
          headerClassName="pr-12"
          bodyClassName="space-y-4"
          footerClassName="shrink-0 flex-wrap"
          onClose={() => setConfirm(false)}
          onCloseAutoFocus={event => {
            event.preventDefault()
            saveButton.current?.focus({ preventScroll: true })
          }}
          footer={
            <>
              <Button autoFocus onClick={() => setConfirm(false)}>{t('notifications.backToEdit')}</Button>
              <Button variant="primary" disabled={!ready || busyReading || !complete}
                onClick={() => void submit(true)}>{t('notifications.confirmRemove')}</Button>
            </>
          }
        >
          <section className="space-y-1">
            <strong>{t('notifications.beforeReplace')}</strong>
            {preview({ ...original, targetIds: rule.targetIds })}
          </section>
          <section className="space-y-1">
            <strong>{t('notifications.removeInputs')}</strong>
            <RetiredInputs rule={rule} context="removal" />
          </section>
          <section className="space-y-1">
            <strong>{t('notifications.afterReplace')}</strong>
            {preview(draft)}
          </section>
          <p className={small}>{t('notifications.replaceEffect')}</p>
        </Modal>
      )}
    </Modal>
  )
}
