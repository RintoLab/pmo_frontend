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
import { sourceName, eventKey, eventName, type EventKey, type RuleInput, type Target } from './model'
import { modalClass, small, Status } from './shared'

function Choices({
  title,
  hint,
  count,
  error,
  children,
  id,
}: {
  title: string
  hint: string
  count: number
  id: string
  error?: string
  children: ReactNode
}) {
  const t = useT()
  return (
    <fieldset
      className="min-w-0 overflow-hidden rounded-md border border-border"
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
  targets,
  save,
  close,
  opener,
  manage,
}: {
  initial: RuleInput
  editing: boolean
  events: EventKey[]
  targets: Target[]
  save: (input: RuleInput) => Promise<void>
  close: () => void
  opener: HTMLElement | null
  manage: () => void
}) {
  const t = useT()
  const [original] = useState(initial)
  const [draft, set] = useState(original)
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
  const guard = (next: () => void) => {
    if (!busy && (draft === original || window.confirm(t('notifications.discard')))) next()
  }
  async function submit() {
    validate(true)
    if (busy || !draft.name.trim() || !selected.length || !draft.targetIds.length) return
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
      setError(e instanceof LegacyPublicationError ? t(e.messageKey) : notifyErrorCode(e))
      setBusy(false)
    }
  }
  // Keep old, no-longer-available selections visible and removable, never silently drop them.
  const options = [...events, ...draft.events.filter((v) => !events.some((e) => eventKey(v) === eventKey(e)))]
  const choices = [
    ...available,
    ...draft.targetIds
      .filter((id) => !available.some((x) => x.id === id))
      .map((id) => ({ id, name: id, kind: 'webhook' as const, ready: false })),
  ]
  return (
    <Modal
      open
      title={t(editing ? 'notifications.edit' : 'notifications.new')}
      headerExtra={<p className={small}>{t('notifications.editorIntro')}</p>}
      className={modalClass}
      bodyClassName="space-y-4 border-y border-border py-4"
      onClose={() => guard(close)}
      onCloseAutoFocus={(e) => {
        e.preventDefault()
        opener?.focus()
      }}
      footer={
        <>
          <Button disabled={busy} onClick={() => guard(close)}>
            {t('notifications.cancel')}
          </Button>
          <Button variant="primary" loading={busy} type="submit" form="notification-rule">
            {t('notifications.save')}
          </Button>
        </>
      }
    >
      <form
        id="notification-rule"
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
          <div className="grid gap-3 sm:grid-cols-2">
            <Choices
              id="inputs"
              title={t('notifications.chooseInputs')}
              count={selected.length}
              hint={t('notifications.inputsHint')}
              error={checked && !selected.length ? t('notifications.requiredInputs') : undefined}
            >
              {[...new Set(options.map((e) => e.source))].map((source) => (
                <div key={source}>
                  <strong className={small}>{sourceName(source)}</strong>
                  {options
                    .filter((e) => e.source === source)
                    .map((e) => (
                      <label key={eventKey(e)} className="flex items-start gap-2 py-2">
                        <input
                          type="checkbox"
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
                        <span className="break-all">
                          {eventName(e, t)}
                          <small className="block text-muted-foreground">{e.type}</small>
                        </span>
                      </label>
                    ))}
                </div>
              ))}
              {!options.length && t('notifications.noEvents')}
            </Choices>
            <Choices
              id="outputs"
              title={t('notifications.chooseTargets')}
              count={draft.targetIds.length}
              hint={t('notifications.targetsHint')}
              error={checked && !draft.targetIds.length ? t('notifications.requiredTargets') : undefined}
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
              <Button variant="ghost" size="sm" onClick={() => guard(manage)}>
                {t('notifications.manage')}
              </Button>
            </Choices>
          </div>
          <div className="rounded-md border border-primary/25 bg-primary/5 p-3" aria-live="polite">
            {t('notifications.summary')}
            <p className={`${small} break-words`}>
              {draft.events.map((e) => eventName(e, t)).join(' · ') || '—'} →{' '}
              {draft.targetIds.map((id) => choices.find((x) => x.id === id)?.name ?? id).join(' · ') || '—'}
            </p>
          </div>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </fieldset>
      </form>
    </Modal>
  )
}
