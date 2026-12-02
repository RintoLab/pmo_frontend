import { useCallback, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { LegacyPublication } from './LegacyPublication'
import { assertLegacyPublicationRetired } from './legacyPublication'
import { FileText, Plus } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { notifications } from '@/api/notifications'
import { useT } from '@/i18n/context'
import { RuleEditor } from './RuleEditor'
import { History } from './History'
import { Rules } from './Rules'
import { Targets } from './Targets'
import { sourceName, blankRule, eventKey, eventName, type Rule } from './model'
import { ReadState, panel, small } from './shared'
import { useResource } from './useResource'

export function NotificationsPage() {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const view = params.get('tab')
  const tab = view === 'sources' || view === 'targets' ? view : 'rules'
  const [history, showHistory] = useState<Rule | null>(null),
    [editor, setEditor] = useState<Rule | 'new' | null>(null)
  const [notice, setNotice] = useState('')
  const opener = useRef<HTMLElement | null>(null)
  const events = useResource(notifications.events)
  const readRules = useCallback(
    (signal: AbortSignal) => notifications.rules(signal, events.data),
    [events.data],
  )
  const rules = useResource(readRules),
    targets = useResource(notifications.targets)
  const catalogReady =
    !!events.data && !!targets.data && !targets.error && !events.error && !events.loading && !targets.loading
  const open = (rule: Rule | 'new', el: HTMLElement) => {
    opener.current = el
    setNotice('')
    setEditor(rule)
  }
  const select = (value: typeof tab) => {
    setParams(value === 'rules' ? {} : { tab: value }, { replace: true })
    showHistory(null)
    setNotice('')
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
              disabled={!catalogReady || !!rules.error || !rules.data}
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
      {notice && (
        <p role="status" className="text-success">
          {notice}
        </p>
      )}
      {tab === 'rules' &&
        (history ? (
          <History
            key={history.id}
            rule={rules.data?.find((r) => r.id === history.id) ?? history}
            targets={targets.data ?? []}
            targetsKnown={!!targets.data && !targets.loading && !targets.error}
            back={() => {
              showHistory(null)
              rules.reload()
            }}
          />
        ) : (
          <>
            <ReadState state={rules} />
            {targets.error && <ReadState state={targets} />} {events.error && <ReadState state={events} />}{' '}
            {rules.data && (
              <Rules
                rules={rules.data}
                targets={targets.data ?? []}
                stale={!catalogReady || rules.loading || !!rules.error}
                edit={open}
                history={(r) => {
                  setNotice('')
                  showHistory(r)
                }}
                toggle={async (r) => {
                  await assertLegacyPublicationRetired(!r.enabled, r.events, r.targetIds, targets.data ?? [])
                  await notifications.toggle(r)
                  rules.reload()
                  setNotice(t('notifications.saved'))
                }}
              />
            )}
          </>
        ))}
      {tab === 'sources' && (
        <>
          <p className={small}>{t('notifications.sourceHint')}</p>
          <ReadState state={events} />
          {events.data && !events.data.length && <p>{t('notifications.noEvents')}</p>}
          {[...new Set(events.data?.map((x) => x.source))].map((source) => (
            <section key={source} className={panel}>
              <h2 className="mb-2 text-sm">
                {sourceName(source)}{' '}
                <span className={small}>
                  {t(source === 'pmo' ? 'notifications.internal' : 'notifications.external')}
                </span>
              </h2>
              <ul className="divide-y divide-border">
                {events.data
                  ?.filter((x) => x.source === source)
                  .map((e) => (
                    <li className="flex flex-wrap items-center gap-2 py-2" key={eventKey(e)}>
                      <FileText className="size-4 text-muted-foreground" />
                      {eventName(e, t)}
                      <code className={`${small} break-all`}>{e.type}</code>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </>
      )}
      {tab === 'targets' && (
        <>
          <LegacyPublication />
          <ReadState state={targets} />
          <Targets
            targets={targets.data ?? []}
            rules={rules.error ? undefined : rules.data}
            refreshRules={rules.reload}
            reload={targets.reload}
            stale={targets.loading || !!targets.error}
          />
        </>
      )}
      {editor && (
        <RuleEditor
          initial={editor === 'new' ? blankRule() : editor}
          editing={editor !== 'new'}
          events={events.data ?? []}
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
            setNotice(t('notifications.saved'))
          }}
        />
      )}
    </div>
  )
}
