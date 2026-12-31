import { useContext, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { LegacyPublication } from './LegacyPublication'
import { assertLegacyPublicationRetired } from './legacyPublicationGuard'
import { Bell, List, Plus, Webhook, ArrowUpRight } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { useFlash } from '@/components/ui/flashContext'
import { writeUncertain } from '@/api/notificationRules'
import { notifications } from '@/api/notifications'
import { useT } from '@/i18n/context'
import { ReceiptLookup } from './ReceiptLookup'
import { RuleEditor } from './RuleEditor'
import { DeleteResourceDialog, type DeleteRequest } from './DeleteResourceDialog'
import { History } from './History'
import { EventCatalog } from './EventCatalog'
import { Rules } from './Rules'
import { Targets } from './Targets'
import { SourceEditor, Sources } from './Sources'
import { capabilitiesKnown, editable, ruleOptions, ruleSnapshot, type Rule } from './model'
import { ReadState } from './shared'
import { useResource } from './useResource'
import { usePersistentTargetCreation } from './usePersistentTargetCreation'

const sections = [
  { id: 'rules', label: 'notifications.rules', icon: Bell },
  { id: 'sources', label: 'notifications.sources', icon: Webhook },
  { id: 'targets', label: 'notifications.targets', icon: ArrowUpRight },
  { id: 'events', label: 'notifications.supportedEvents', icon: List },
] as const

type Tab = (typeof sections)[number]['id']
const tabUrl = (tab: Tab) => tab === 'rules' ? '/notifications' : `/notifications?tab=${tab}`

export function NotificationsPage() {
  const t = useT()
  const flash = useFlash()
  const workbench = useContext(WorkbenchContext)
  const [params, setParams] = useSearchParams()
  const { hash, key: locationKey } = useLocation()
  const section = sections.find(({ id }) => id === params.get('tab')) ?? sections[0]
  const tab = section.id
  const [historyView, showHistory] = useState<{ rule: Rule; locationKey: string } | null>(null)
  const history = tab === 'rules' && historyView?.locationKey === locationKey ? historyView.rule : null
  const [editor, setEditor] = useState<Rule | 'new' | null>(null)
  const [creatingSource, setCreatingSource] = useState(false)
  const [deletion, setDeletion] = useState<DeleteRequest | null>(null)
  const pageHeader = useRef<HTMLDivElement>(null)
  const historyOpener = useRef<HTMLElement | null>(null)
  const returningFromHistory = useRef(false)
  useLayoutEffect(() => {
    if (history || !returningFromHistory.current) return
    returningFromHistory.current = false
    const opener = historyOpener.current
    historyOpener.current = null
    if (opener?.isConnected) opener.focus()
    else pageHeader.current?.focus()
  }, [history])
  useEffect(() => {
    const anchor = tab === 'targets' && (hash === '#feishu-notify' || hash === '#publish-webhooks')
      ? document.getElementById(hash.slice(1)) : null
    if (anchor) anchor.scrollIntoView({ block: 'start' })
    else pageHeader.current?.closest('main')?.scrollTo(0, 0)
  }, [hash, tab])
  const opener = useRef<HTMLElement | null>(null)
  const events = useResource(notifications.events)
  const sources = useResource(notifications.sources)
  const rules = useResource(notifications.rules)
  const targets = useResource(notifications.targets)
  const persistentCreation = usePersistentTargetCreation(targets.reload)
  const catalog = !events.loading && !events.error ? events.data : undefined
  const options = ruleOptions(catalog ?? [], sources.data ?? [])
  const known = !!catalog && !!sources.data && sources.data.every(s => capabilitiesKnown(catalog, s))
  const readable = [events, targets, sources, rules].every(r => r.data && !r.error && !r.loading)
  const catalogReady = readable && known
  // Radix closes before the post-save reads finish. A disabled trigger can't take focus.
  const pendingReturn = useRef<HTMLElement | null>(null)
  const restoreEditorFocus = () => {
    const trigger = opener.current
    if (!trigger || !pageHeader.current || document.activeElement !== document.body) return
    if (trigger.isConnected && !trigger.matches(':disabled')) {
      trigger.focus()
      return
    }
    pageHeader.current.focus()
    if (trigger.isConnected) pendingReturn.current = trigger
  }
  useLayoutEffect(() => {
    if (editor || history || tab !== 'rules') pendingReturn.current = null
    if (!catalogReady || !pendingReturn.current) return
    const trigger = pendingReturn.current
    pendingReturn.current = null
    // The retry button disappears on reread. Don't override a subsequent user focus.
    if (document.activeElement !== document.body && document.activeElement !== pageHeader.current) return
    if (trigger.isConnected && !trigger.matches(':disabled')) trigger.focus()
    else pageHeader.current?.focus()
  }, [catalogReady, editor, history, tab])
  const safe = (r: Rule) => editable(r, options, targets.data ?? [])
  const reloadAll = () => {
    rules.reload()
    targets.reload()
    sources.reload()
    events.reload()
  }
  const [saved, setSaved] = useState<'rule' | 'source' | null>(null)
  const refreshRule = () => {
    setSaved('rule')
    rules.reload()
    targets.reload()
    flash.success(t('notifications.saved'))
  }
  const unverified = (saved === 'rule' && (rules.error || targets.error)) ||
    (saved === 'source' && sources.error)
  const invalidRules = ['unsupported_rule_format', 'invalid_fields', 'invalid_event_identity'].includes(rules.error)
  const scopeWarning = (readable && (!catalogReady || rules.data?.some(r => !safe(r)))) || invalidRules
  const currentHistory = history && rules.data?.find(r => r.id === history.id)
  const original = editor && editor !== 'new' ? editor : undefined
  const current = original && rules.data?.find(r => r.id === original.id)
  const changed = !!original && (!current || ruleSnapshot(original) !== ruleSnapshot(current))
  const open = (rule: Rule | 'new', el: HTMLElement) => {
    opener.current = el
    setEditor(rule)
  }
  const back = () => {
    returningFromHistory.current = true
    showHistory(null)
    rules.reload()
  }
  const select = (event: MouseEvent<HTMLAnchorElement>, value: Tab) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    workbench?.dismissMobilePanel()
    if (value === 'rules' || value === 'targets') targets.reload()
  }
  const title = t(section.label)
  const description = tab === 'rules' ? t('notifications.intro')
    : tab === 'events' ? t('notifications.catalogIntro')
    : tab === 'targets' ? t('notifications.targetsIntro') : undefined
  const notificationLabel = t('nav.notifications')
  const ancestors = [{ label: notificationLabel, to: '/notifications' }]
  return (
    <div className="min-w-0 space-y-5 text-[13px]">
      <WorkbenchLocation
        ancestors={history ? [...ancestors, { label: title, onSelect: back }] : ancestors}
        current={history ? history.name : title}
      />
      {!history && (
        <WorkbenchPanel>
          <nav className="flex flex-col gap-0.5 p-2" aria-label={t('notifications.system')}>
            {sections.map(({ id, label, icon: Icon }) => {
              const resource = id === 'rules' ? rules : id === 'targets' ? targets : null
              return (
                <div key={id} className={id === 'events' ? 'mt-2 border-t border-border pt-2' : undefined}>
                  <Link
                    to={tabUrl(id)}
                    replace
                    aria-current={id === tab ? 'page' : undefined}
                    className="workbench-filter w-full"
                    onClick={(event) => select(event, id)}
                  >
                    <Icon aria-hidden />
                    <span>{t(label)}</span>
                    {resource?.data && !resource.error && !resource.loading && (
                      <span aria-hidden className="ml-auto font-mono text-[11px] text-muted-foreground">{resource.data.length}</span>
                    )}
                  </Link>
                </div>
              )
            })}
          </nav>
        </WorkbenchPanel>
      )}
      <div ref={pageHeader} tabIndex={-1} hidden={!!history}>
        <PageHeader
          title={title}
          description={description}
          actions={tab === 'rules' && (
            <>
              <ReceiptLookup key={locationKey} />
              <Button
                variant="primary"
                className="focus-visible:outline-solid"
                disabled={!catalogReady || rules.loading || !!rules.error || !rules.data}
                onClick={(e) => open('new', e.currentTarget)}
              >
                <Plus />
                {t('notifications.new')}
              </Button>
            </>
          )}
        />
      </div>
      {unverified && <p role="alert">{t('notifications.refreshSaved')}</p>}
      {history && (
        <History
          key={history.id}
          rule={currentHistory ?? history}
          scopeKnown={catalogReady && !!currentHistory && safe(currentHistory)}
          targets={targets.data ?? []}
          sources={sources.data ?? []}
          targetsKnown={!!targets.data && !targets.loading && !targets.error}
          back={back}
        />
      )}
      {tab === 'rules' && (
        // Keep toolbar state mounted while viewing a rule's history.
        <div hidden={!!history} className="space-y-3">
          {scopeWarning && <p role="alert">{t('notifications.scopeUnknown')} <Button onClick={reloadAll}>{t('notifications.retryRead')}</Button></p>}
          {!invalidRules && <ReadState state={rules} />}
          {targets.error && <ReadState state={targets} />}
          {events.error && <ReadState state={events} />}
          <ReadState state={sources} />
          {!invalidRules && rules.data && (
            <Rules
              rules={rules.data}
              targets={targets.data ?? []}
              sources={sources.data ?? []}
              stale={!catalogReady || rules.loading || !!rules.error}
              safe={r => catalogReady && safe(r)}
              edit={open}
              onDelete={setDeletion}
              history={(rule, trigger) => {
                historyOpener.current = trigger
                showHistory({ rule, locationKey })
              }}
              toggle={async (r) => {
                await assertLegacyPublicationRetired(!r.enabled, r.active, r.targetIds, targets.data ?? [])
                try {
                  await notifications.toggle(r)
                  refreshRule()
                } catch (error) {
                  setSaved(null)
                  reloadAll()
                  throw error
                }
              }}
            />
          )}
        </div>
      )}
      {tab === 'sources' && (
        <>
          <ReadState state={sources} />
          <Sources
            catalog={sources.loading || sources.error ? undefined : catalog}
            retry={reloadAll}
            sources={sources.data}
            ready={!!sources.data && !sources.error && !sources.loading}
            onDelete={setDeletion}
            add={(e) => {
              opener.current = e.currentTarget
              setCreatingSource(true)
            }}
          />
        </>
      )}
      {tab === 'events' && <EventCatalog state={events} />}
      {tab === 'targets' && (
        <>
          <div id="publish-webhooks"><LegacyPublication /></div>
          <ReadState state={targets} />
          <Targets
            targets={targets.data ?? []}
            rules={rules.error ? undefined : rules.data}
            refreshRules={rules.reload}
            reload={targets.reload}
            stale={targets.loading || !!targets.error}
            targetReadError={targets.error}
            persistentCreation={persistentCreation}
            onDelete={setDeletion}
          />
        </>
      )}
      {deletion && (
        <DeleteResourceDialog
          request={deletion}
          refreshTargets={targets.reload}
          close={() => setDeletion(null)}
          onDeleted={() => {
            if (deletion.kind === 'source') sources.reload()
            else {
              if (deletion.kind === 'rule') rules.reload()
              targets.reload()
            }
            flash.success(t('notifications.resourceDeleted', { name: deletion.name }))
            setDeletion(null)
          }}
          restoreFocus={(removed) => {
            if (!removed && deletion.opener.isConnected) deletion.opener.focus()
            else pageHeader.current?.focus()
          }}
        />
      )}
      {tab === 'sources' && creatingSource && (
        <SourceEditor
          opener={opener.current}
          close={() => setCreatingSource(false)}
          save={async (name) => {
            try {
              await notifications.createSource(name)
            } catch (error) {
              if (!writeUncertain(error)) throw error
              setSaved(null)
              sources.reload()
              flash.error(t('notifications.unknownWrite'))
              return
            }
            setSaved('source')
            sources.reload()
            flash.success(t('notifications.sourceCreated'))
          }}
        />
      )}
      {editor && (
        <RuleEditor
          rule={original}
          ready={catalogReady && !changed && (!original || safe(original))}
          refreshing={[events, sources, targets, rules].some(r => r.loading)}
          refresh={reloadAll}
          events={events.data ?? []}
          sources={sources.data ?? []}
          targets={targets.data ?? []}
          restoreFocus={restoreEditorFocus}
          close={() => setEditor(null)}
          manage={() => {
            opener.current = null
            setEditor(null)
            setParams({ tab: 'targets' }, { replace: true })
            targets.reload()
          }}
          save={async (draft) => {
            await assertLegacyPublicationRetired(
              draft.enabled,
              draft.events,
              draft.targetIds,
              targets.data ?? [],
            )
            try {
              await notifications.save(original?.id, draft)
            } catch (e) {
              setSaved(null)
              if (!writeUncertain(e)) throw e
              reloadAll()
              flash.error(t('notifications.unknownWrite'))
              return
            }
            refreshRule()
          }}
        />
      )}
    </div>
  )
}
