import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { LegacyPublication } from './LegacyPublication'
import { assertLegacyPublicationRetired } from './legacyPublication'
import { Plus } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { useFlash } from '@/components/ui/flashContext'
import { notifications } from '@/api/notifications'
import { useT } from '@/i18n/context'
import { RuleEditor } from './RuleEditor'
import { DeleteResourceDialog, type DeleteRequest } from './DeleteResourceDialog'
import { History } from './History'
import { Rules } from './Rules'
import { Targets } from './Targets'
import { SourceEditor, Sources } from './Sources'
import { blankRule, type Rule } from './model'
import { ReadState } from './shared'
import { useResource } from './useResource'

export function NotificationsPage() {
  const t = useT()
  const flash = useFlash()
  const [params, setParams] = useSearchParams()
  const { hash } = useLocation()
  const view = params.get('tab')
  const tab = view === 'sources' || view === 'targets' ? view : 'rules'
  const [history, showHistory] = useState<Rule | null>(null),
    [editor, setEditor] = useState<Rule | 'new' | null>(null)
  const [creatingSource, setCreatingSource] = useState(false)
  const [deletion, setDeletion] = useState<DeleteRequest | null>(null)
  const tabControl = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (tab === 'targets' && (hash === '#feishu-notify' || hash === '#publish-webhooks'))
      document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' })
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
  const select = (value: typeof tab) => {
    setParams(value === 'rules' ? {} : { tab: value }, { replace: true })
    showHistory(null)
    if (value === 'rules' || value === 'targets') targets.reload()
  }
  return (
    <div className="min-w-0 space-y-4 text-[13px]">
      <PageHeader
        title={t('notifications.system')}
        description={t('notifications.intro')}
        actions={
          tab === 'rules' &&
          !history && (
            <Button
              variant="primary"
              disabled={!catalogReady || rules.loading || !!rules.error || !rules.data}
              onClick={(e) => open('new', e.currentTarget)}
            >
              <Plus />
              {t('notifications.new')}
            </Button>
          )
        }
      />
      <nav className="flex gap-5 border-b border-border" aria-label={t('notifications.system')}>
        {(['rules', 'sources', 'targets'] as const).map((k) => (
          <button
            type="button"
            key={k}
            ref={tab === k ? tabControl : undefined}
            aria-current={tab === k ? 'page' : undefined}
            onClick={() => select(k)}
            className={`flex items-center gap-1 border-b-2 py-2.5 ${tab === k ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'}`}
          >
            {t(`notifications.${k}`)}
            {k !== 'sources' && (k === 'rules' ? rules.data : targets.data) && (
              <span className="rounded-full bg-muted px-1.5 text-[11px]">
                {(k === 'rules' ? rules.data : targets.data)?.length}
              </span>
            )}
          </button>
        ))}
      </nav>
      {tab === 'rules' &&
        (history ? (
          <History
            key={history.id}
            rule={rules.data?.find((r) => r.id === history.id) ?? history}
            targets={targets.data ?? []}
            sources={sources.data ?? []}
            targetsKnown={!!targets.data && !targets.loading && !targets.error}
            back={() => {
              showHistory(null)
              rules.reload()
            }}
          />
        ) : (
          <>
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
                history={showHistory}
                toggle={async (r) => {
                  await assertLegacyPublicationRetired(!r.enabled, r.events, r.targetIds, targets.data ?? [])
                  await notifications.toggle(r)
                  rules.reload()
                  flash.success(t('notifications.saved'))
                }}
              />
            )}
          </>
        ))}
      {tab === 'sources' && (
        <>
          <ReadState state={events} />
          <ReadState state={sources} />
          <Sources
            sources={sources.data}
            catalog={events.data}
            ready={!!sources.data && !sources.error}
            onDelete={setDeletion}
            add={(e) => {
              opener.current = e.currentTarget
              setCreatingSource(true)
            }}
          />
        </>
      )}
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
            else tabControl.current?.focus()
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
          events={events.data ?? []}
          sources={sources.data ?? []}
          targets={targets.data ?? []}
          opener={opener.current}
          close={() => setEditor(null)}
          manage={() => {
            setEditor(null)
            select('targets')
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
