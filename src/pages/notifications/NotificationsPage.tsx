import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { WorkbenchLocation, WorkbenchPanel } from '@/components/layout/WorkbenchNavigation'
import { LegacyPublication } from './LegacyPublication'
import { assertLegacyPublicationRetired } from './legacyPublication'
import { Bell, List, Plus, Webhook, ArrowUpRight } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { useFlash } from '@/components/ui/flashContext'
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
import { blankRule, type Rule } from './model'
import { ReadState } from './shared'
import { useResource } from './useResource'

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
  const readRules = useCallback(
    (signal: AbortSignal) => notifications.rules(signal, events.data),
    [events.data],
  )
  const rules = useResource(readRules),
    targets = useResource(notifications.targets)
  const catalogReady = [events, targets, sources].every((r) => r.data && !r.error && !r.loading)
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
      {history && (
        <History
          key={history.id}
          rule={rules.data?.find((r) => r.id === history.id) ?? history}
          targets={targets.data ?? []}
          sources={sources.data ?? []}
          targetsKnown={!!targets.data && !targets.loading && !targets.error}
          back={back}
        />
      )}
      {tab === 'rules' && (
        // Keep toolbar state mounted while viewing a rule's history.
        <div hidden={!!history} className="space-y-3">
          <ReadState state={rules} />
          {targets.error && <ReadState state={targets} />}
          {events.error && <ReadState state={events} />}
          <ReadState state={sources} />
          {rules.data && (
            <Rules
              rules={rules.data}
              targets={targets.data ?? []}
              sources={sources.data ?? []}
              stale={!catalogReady || rules.loading || !!rules.error}
              edit={open}
              onDelete={setDeletion}
              history={(rule, trigger) => {
                historyOpener.current = trigger
                showHistory({ rule, locationKey })
              }}
              toggle={async (r) => {
                await assertLegacyPublicationRetired(!r.enabled, r.events, r.targetIds, targets.data ?? [])
                await notifications.toggle(r)
                rules.reload()
                flash.success(t('notifications.saved'))
              }}
            />
          )}
        </div>
      )}
      {tab === 'sources' && (
        <>
          <ReadState state={sources} />
          <Sources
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
            onDelete={setDeletion}
          />
        </>
      )}
      {deletion && (
        <DeleteResourceDialog
          request={deletion}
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
            await notifications.createSource(name)
            sources.reload()
            flash.success(t('notifications.sourceCreated'))
          }}
        />
      )}
      {editor && (
        <RuleEditor
          initial={editor === 'new' ? blankRule() : editor}
          editing={editor !== 'new'}
          refreshTargets={targets.reload}
          events={events.data ?? []}
          sources={sources.data ?? []}
          targets={targets.data ?? []}
          opener={opener.current}
          close={() => setEditor(null)}
          manage={() => {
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
            await notifications.save(editor === 'new' ? undefined : editor.id, draft)
            rules.reload()
            targets.reload()
            flash.success(t('notifications.saved'))
          }}
        />
      )}
    </div>
  )
}
