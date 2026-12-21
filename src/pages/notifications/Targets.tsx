import { useRef, useState } from 'react'
import { Plus, Trash2, Webhook } from 'lucide-react'
import { Modal } from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { useFlash } from '@/components/ui/flashContext'
import { Input } from '@/components/ui/input'
import { formatDateTime } from '@/lib/format'
import { useI18n, useT } from '@/i18n/context'
import { notifications } from '@/api/notifications'
import { notifyErrorCode, type NotifyBot } from '@/api/feishuNotify'
import { NotifyBotCard } from '../settings/notify/NotifyBotCard'
import { NotifyRegistrationDialog } from '../settings/notify/NotifyRegistrationDialog'
import { NotifyError } from '../settings/notify/NotifyError'
import { useNotifyBots } from '../settings/notify/useNotifyBots'
import { DeleteBotDialog } from './DeleteBotDialog'
import { DeleteResourceButton, type DeleteRequest } from './DeleteResourceDialog'
import { targetDisplayName, type Rule, type Target } from './model'
import { panel, Section, small, Status } from './shared'
import { PersistentTargets } from './PersistentTargets'
import type { PersistentTargetCreation } from './usePersistentTargetCreation'

function HookEditor({
  target,
  close,
  opener,
  reload,
}: {
  target?: Target
  close: () => void
  opener: HTMLElement | null
  reload: () => void
}) {
  const t = useT()
  const [name, setName] = useState(target?.name ?? ''),
    [url, setUrl] = useState(''),
    [busy, working] = useState(false),
    [error, fail] = useState('')
  function cancel() {
    if (!busy && ((name === (target?.name ?? '') && !url) || window.confirm(t('notifications.discard'))))
      close()
  }
  async function save() {
    if (busy) return
    if (!name.trim()) {
      fail(t('notifications.requiredName'))
      return
    }
    if (url.trim() || !target) {
      try {
        const u = new URL(url.trim())
        if (!['http:', 'https:'].includes(u.protocol)) throw Error()
      } catch {
        fail(t('notifications.badUrl'))
        return
      }
    }
    working(true)
    fail('')
    try {
      await notifications.saveHook(target?.id, name.trim(), url.trim() || undefined)
      reload()
      close()
    } catch (e) {
      fail(notifyErrorCode(e))
      working(false)
    }
  }
  return (
    <Modal
      open
      title={t(target ? 'notifications.editHook' : 'notifications.newHook')}
      onClose={cancel}
      onCloseAutoFocus={(e) => {
        e.preventDefault()
        opener?.focus()
      }}
      footer={
        <>
          <Button disabled={busy} onClick={cancel}>
            {t('notifications.cancel')}
          </Button>
          <Button type="submit" form="hook-editor" variant="primary" loading={busy}>
            {t('notifications.saveTarget')}
          </Button>
        </>
      }
    >
      <form
        id="hook-editor"
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <label className="block">
          {t('notifications.hookName')}
          <Input value={name} required disabled={busy} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block">
          {t('notifications.url')}
          <Input
            type="url"
            autoComplete="off"
            required={!target}
            value={url}
            placeholder={target ? t('notifications.keepUrl') : 'https://…'}
            disabled={busy}
            onChange={(e) => setUrl(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}

function HookTest({ target, stale, reload }: { target: Target; stale: boolean; reload: () => void }) {
  const { t, locale } = useI18n()
  const flash = useFlash()
  const [busy, working] = useState(false)
  async function test() {
    working(true)
    try {
      await notifications.testHook(target.id)
      reload()
    } catch (e) {
      flash.error(notifyErrorCode(e))
    } finally {
      working(false)
    }
  }
  const evidence = target.lastTest
  return (
    <div className="space-y-1">
      <p role="status" className={small}>
        {t('notifications.lastTest')}：
        {evidence ? (
          <>
            <Status value={evidence.succeeded ? 'success' : 'failed'} /> {formatDateTime(evidence.at, locale)}{' '}
            {evidence.http_status ? `HTTP ${evidence.http_status}` : evidence.reason}
          </>
        ) : (
          '—'
        )}
      </p>
      <Button size="sm" disabled={stale || !target.ready} loading={busy} onClick={() => void test()}>
        {t('notifications.testHook')}
      </Button>
    </div>
  )
}
export function Targets({
  targets,
  rules,
  reload,
  refreshRules,
  stale,
  targetReadError,
  persistentCreation,
  onDelete,
}: {
  targets: Target[]
  rules?: Rule[]
  reload: () => void
  refreshRules: () => void
  stale: boolean
  targetReadError: string
  persistentCreation: PersistentTargetCreation
  onDelete: (request: DeleteRequest) => void
}) {
  const t = useT(),
    bots = useNotifyBots()
  const [dialog, setDialog] = useState<'bot' | 'webhook' | null>(null),
    [editing, edit] = useState<Target>()
  const [candidate, setCandidate] = useState<NotifyBot | null>(null)
  const flash = useFlash()
  const addBot = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const selectedTargets = new Set(
    targets.filter((t) => candidate && t.botId === candidate.id).map((t) => t.id),
  )
  const references = (rules ?? []).filter((r) => r.targetIds.some((id) => selectedTargets.has(id)))
  function open(kind: 'bot' | 'webhook', el: HTMLElement, target?: Target) {
    opener.current = el
    edit(target)
    setDialog(kind)
  }
  const hooks = targets.filter((x) => x.kind === 'webhook')
  const bindings = targets.filter((x) => x.kind === 'bot')
  const refCount = (count?: number) =>
    !stale && count !== undefined && <p className={small}>{t('notifications.refCount', { n: count })}</p>
  return (
    <div className="space-y-6">
      <Section
        id="feishu-notify"
        title={t('notifications.bot')}
        action={
          <Button ref={addBot} onClick={(e) => open('bot', e.currentTarget)}>
            <Plus />
            {t('notifications.addBot')}
          </Button>
        }
      >
        <p className={small}>{t('notifications.independent')}</p>
        {bots.error && (
          <div>
            <NotifyError code={bots.error} />
            <Button size="sm" onClick={() => bots.refresh()}>
              {t('notifications.refresh')}
            </Button>
          </div>
        )}
        {bots.refreshing && <p role="status">{t('common.loading')}</p>}
        {!bots.error && bots.bots?.length === 0 && <p className={small}>{t('notifications.noTargets')}</p>}
        <div className="grid gap-3 min-[980px]:grid-cols-2">
          {bots.bots?.map((bot) => {
            const references = bindings.filter(target => target.botId === bot.id).map(target => target.ruleCount)
            const count = references.every(n => n !== undefined) ? references.reduce((sum, n) => sum + n, 0) : undefined
            return <div className="space-y-1" key={bot.id}>
              <NotifyBotCard
                bot={bot}
                stale={!!bots.error}
                onRefresh={bots.refresh}
                actions={
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={bots.refreshing || !!bots.error}
                    aria-label={t('notifications.deleteBotNamed', { name: bot.name })}
                    onClick={(e) => {
                      opener.current = e.currentTarget
                      setCandidate(bot)
                    }}
                  >
                    <Trash2 />
                    {t('notifications.deleteBot')}
                  </Button>
                }
              />
              {refCount(count)}
            </div>
          })}
        </div>
      </Section>
      {bindings.length > 0 && (
        <Section title={t('notifications.feishuTargets')}>
          <p className={small}>{t('notifications.feishuTargetsHint')}</p>
          <div className="grid gap-3 min-[980px]:grid-cols-2">
            {bindings.map((target) => {
              const displayName = targetDisplayName(target)
              const name = target.bindingVersion === undefined ? displayName : t('notifications.feishuTargetName', {
                name: displayName, version: target.bindingVersion,
              })
              return (
                <article key={target.id} aria-label={name} className={`${panel} space-y-3`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="m-0 break-all text-sm">{name}</h3>
                    <Status value={target.ready ? 'ready' : 'unavailable'} />
                  </div>
                  {refCount(target.ruleCount)}
                  <DeleteResourceButton kind="target" resource={{ id: target.id, name }} disabled={stale} onDelete={onDelete} />
                </article>
              )
            })}
          </div>
        </Section>
      )}
      <Section
        title={t('notifications.hook')}
        action={
          <Button onClick={(e) => open('webhook', e.currentTarget)}>
            <Plus />
            {t('notifications.newHook')}
          </Button>
        }
      >
        {!stale && !hooks.length && <p className={small}>{t('notifications.noTargets')}</p>}
        <div className="grid gap-3 min-[980px]:grid-cols-2">
          {hooks.map((x) => {
            const name = targetDisplayName(x)
            return (
              <article key={x.id} className={`${panel} space-y-3`}>
                <div className="flex flex-wrap items-center gap-2">
                  <Webhook className="size-4 text-primary" />
                  <h3 className="m-0 break-all text-sm">{name}</h3>
                  <Status value={x.ready ? 'ready' : 'unavailable'} />
                </div>
                {x.addressHint && <code className="break-all text-xs">{x.addressHint}</code>}
                {refCount(x.ruleCount)}
                <HookTest target={x} stale={stale} reload={reload} />
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" disabled={stale} onClick={(e) => open('webhook', e.currentTarget, x)}>
                    {t('notifications.editHook')}
                  </Button>
                  <DeleteResourceButton kind="target" resource={{ id: x.id, name }} disabled={stale} onDelete={onDelete} />
                </div>
              </article>
            )
          })}
        </div>
      </Section>
      <PersistentTargets channels={targets.filter(target => target.kind === 'persistent')} stale={stale}
        readError={targetReadError} creation={persistentCreation} reload={reload} onDelete={onDelete} />
      {candidate && (
        <DeleteBotDialog
          bot={candidate}
          knownRefs={references}
          close={() => {
            setCandidate(null)
            refreshRules()
            reload()
          }}
          onRemoved={(gone) => {
            setCandidate(null)
            flash.success(
              t(gone ? 'notifications.deleteBotGone' : 'notifications.deleteBotDone', {
                name: candidate.name,
              }),
            )
            bots.refresh()
            reload()
            refreshRules()
          }}
          restoreFocus={(removed) => {
            if (removed || !opener.current?.isConnected) addBot.current?.focus()
            else opener.current.focus()
          }}
        />
      )}
      {dialog === 'webhook' && (
        <HookEditor target={editing} opener={opener.current} close={() => setDialog(null)} reload={reload} />
      )}
      {dialog === 'bot' && (
        <NotifyRegistrationDialog
          close={() => {
            setDialog(null)
            reload()
          }}
          opener={opener.current}
          onRegistered={bots.refresh}
          registeredBot={(id) => {
            const b = bots.bots?.find((x) => x.id === id)
            return b ? (
              <div className="space-y-2">
                <NotifyBotCard
                  idPrefix="register-bot"
                  inDialog
                  bot={b}
                  stale={!!bots.error}
                  onRefresh={bots.refresh}
                />
                {b.state === 'ready' && <p role="status">{t('notifications.independent')}</p>}
              </div>
            ) : bots.error ? (
              <NotifyError code={bots.error} />
            ) : (
              <p role="status">{t('common.loading')}</p>
            )
          }}
        />
      )}
    </div>
  )
}
