import { LegacyPublicationError } from './legacyPublicationGuard'
import { Fragment, useState } from 'react'
import { ArrowRight, Pencil, Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { useFlash } from '@/components/ui/flashContext'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { notifyErrorCode } from '@/api/feishuNotify'
import { writeUncertain } from '@/api/notificationRules'
import { sourceName, needsSplitRule, eventKey, eventName, eventScope, targetKindLabel, type InboundSource, type Rule, type Target } from './model'
import { DeleteResourceButton, type DeleteRequest } from './DeleteResourceDialog'
import { small, Status } from './shared'

// The actions column grows to fit its controls, whose labels are wider in some locales (R190-1).
const ruleColumns = '@min-[40rem]:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_minmax(10.5rem,auto)]'

function FlowLabels({ items }: { items: { id: string; label: string; kindLabel?: string }[] }) {
  const { locale } = useI18n()
  const separator = locale === 'zh-CN' ? '、' : ', '
  return items.map(({ id, label, kindLabel }, index) => (
    <Fragment key={id}>{index > 0 && separator}{kindLabel && <span className={small}>{kindLabel} · </span>}<span className="whitespace-pre-wrap">{label}</span></Fragment>
  ))
}

export function RetiredInputs({ rule, context = 'summary' }: {
  rule: Rule
  context?: 'summary' | 'editor' | 'removal'
}) {
  const t = useI18n().t
  if (!rule.retired.length) return null
  return (
    <aside className="space-y-1 rounded-sm border-l-2 border-amber-500 bg-amber-500/5 px-2.5 py-2 text-xs leading-relaxed text-foreground [overflow-wrap:anywhere]">
      {rule.retired.map(e => <p key={eventKey(e)}>
        {t('notifications.retired')} · {e.sourceId ?? t('notifications.noAddress')} · {sourceName(e.source)} · {eventName(e, t)}
      </p>)}
      {context === 'summary' && (
        <p className="text-muted-foreground">{t(rule.active.length ? 'notifications.onlyActive' : 'notifications.cannotEnable')}</p>
      )}
      {context === 'editor' && <p className="text-muted-foreground">{t('notifications.retiredReadOnly')}</p>}
    </aside>
  )
}

export function RuleFlow({ rule, targets, sources }: { rule: Rule; targets: Target[]; sources: InboundSource[] }) {
  const t = useI18n().t
  return (
    <div className="min-w-0 space-y-2 leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
      <p>
        {rule.active.length ? (
          <>
            <span className="sr-only">{t('notifications.any')}{' '}</span>
            <FlowLabels items={rule.active.map((event) => ({
              id: eventKey(event),
              label: [eventScope(event, sources, t), eventName(event, t)].filter(Boolean).join(' · '),
            }))} />
            <ArrowRight aria-hidden className="mx-1.5 inline size-3.5 align-text-bottom" />
            <span className="sr-only">{t('notifications.all', { n: rule.targetIds.length })}{' '}</span>
          </>
        ) : t('notifications.noActive')}
        <span className="text-foreground">
          <FlowLabels items={rule.targetIds.map(id => {
            const target = targets.find(x => x.id === id)
            return { id, label: target?.name ?? id, kindLabel: target && t(targetKindLabel[target.kind]) }
          })} />
        </span>
      </p>
      <RetiredInputs rule={rule} />
    </div>
  )
}
function RuleCard({
  rule,
  targets,
  sources,
  edit,
  history,
  toggle,
  safe,
  stale,
  onDelete,
}: RuleActions & { rule: Rule; targets: Target[]; sources: InboundSource[] }) {
  const { t, locale } = useI18n()
  const flash = useFlash()
  const [busy, working] = useState(false)
  const selected = targets.filter(x => rule.targetIds.includes(x.id))
  const split = needsSplitRule(rule.active, selected)
  const splitReason = !rule.enabled && split && !stale ? `rule-conflict-${rule.id}` : undefined
  const canEnable = rule.active.length > 0 && selected.length === rule.targetIds.length &&
    selected.every(x => x.ready) && !split
  async function change() {
    working(true)
    try {
      await toggle(rule)
    } catch (e) {
      flash.error(e instanceof LegacyPublicationError ? t(e.messageKey) : writeUncertain(e) ? t('notifications.unknownWrite') : notifyErrorCode(e))
    } finally {
      working(false)
    }
  }
  return (
    <article aria-label={rule.name} className={`${ruleColumns} grid grid-cols-[minmax(0,1fr)_auto] @max-[24rem]:grid-cols-1 items-start gap-x-4 gap-y-3 px-2 py-3`}>
      <div className="col-span-full min-w-0 space-y-1 @min-[40rem]:col-span-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2 className="m-0 min-w-0 text-sm [overflow-wrap:anywhere]">{rule.name}</h2>
          <Status value={rule.enabled ? 'enabled' : 'disabled'} />
        </div>
        {safe(rule) ? <RuleFlow rule={rule} targets={targets} sources={sources} /> : <p>{t('notifications.scopeUnknown')}</p>}
        {splitReason && <p id={splitReason} className="text-xs text-destructive">{t('notifications.splitRule')}</p>}
        {!stale && !rule.enabled && selected.some(x => x.kind === 'persistent') && (
          <p className={small}>{t('notifications.persistent.pauseHint')}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 @min-[24rem]:flex-col @min-[24rem]:items-start">
        <span className="block text-xs text-muted-foreground @min-[40rem]:sr-only">{t('notifications.latestDelivery')}</span>
        <Status value={rule.latest?.state ?? 'idle'} />
        {rule.latest && (
          <p className={`${small} flex flex-wrap gap-x-2 @min-[24rem]:flex-col`}>
            {t('notifications.successCount', { n: rule.latest.succeeded, total: rule.latest.total })}
            <time className="block" dateTime={rule.latest.at}>{formatDateTime(rule.latest.at, locale)}</time>
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-y-1 @min-[24rem]:flex-col @min-[24rem]:items-start">
        <Button size="sm" variant="ghost" onClick={(event) => history(rule, event.currentTarget)}>
          {t('notifications.history')} ›
        </Button>
        <div className="flex flex-wrap items-center gap-1 pl-2">
          <button
            type="button"
            role="switch"
            aria-checked={rule.enabled}
            aria-describedby={splitReason}
            aria-label={`${t(rule.enabled ? 'notifications.disable' : 'notifications.enable')} · ${rule.name}`}
            disabled={stale || busy || (!rule.enabled && !canEnable)}
            onClick={() => void change()}
            className={`relative h-5 w-9 shrink-0 rounded-full border border-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50 ${rule.enabled ? 'bg-primary' : 'bg-muted-foreground'}`}
          >
            <span
              className={`absolute top-0.5 size-3.5 rounded-full bg-white ${rule.enabled ? 'right-0.5' : 'left-0.5'}`}
            />
          </button>
          <Button
            size="sm"
            variant="ghost"
            disabled={stale || busy}
            className="focus-visible:outline-solid"
            title={t('notifications.edit')}
            aria-label={`${t('notifications.edit')} · ${rule.name}`}
            onClick={(e) => edit(rule, e.currentTarget)}
          >
            <Pencil />
          </Button>
          <DeleteResourceButton kind="rule" resource={rule} disabled={stale || busy} onDelete={onDelete} />
        </div>
      </div>
    </article>
  )
}
interface RuleActions {
  safe: (rule: Rule) => boolean
  edit: (rule: Rule, opener: HTMLElement) => void
  history: (rule: Rule, opener: HTMLElement) => void
  toggle: (rule: Rule) => Promise<void>
  onDelete: (request: DeleteRequest) => void
  stale: boolean
}
export function Rules({ rules, targets, sources, ...actions }: RuleActions & { rules: Rule[]; targets: Target[]; sources: InboundSource[] }) {
  const t = useI18n().t
  const [query, setQuery] = useState(''),
    [state, filter] = useState('all'),
    [sort, order] = useState('recent')
  const q = query.trim().toLowerCase()
  const rows = rules
    .filter(
      (r) =>
        (state === 'all' || r.enabled === (state === 'enabled')) &&
        [
          r.name,
          ...[...r.active, ...r.retired].flatMap((e) => [e.sourceId ?? '', e.source, e.type, eventScope(e, sources, t), eventName(e, t)]),
          ...r.targetIds.map((id) => targets.find((x) => x.id === id)?.name ?? id),
        ].some((s) => s.toLowerCase().includes(q)),
    )
    .sort((a, b) =>
      sort === 'name' ? a.name.localeCompare(b.name) : (b.latest?.at ?? '').localeCompare(a.latest?.at ?? ''),
    )
  const selectStyle = 'rounded-md border border-input bg-card px-2 py-1.5 focus-visible:outline-2 focus-visible:outline-ring'
  return (
    <div className="@container">
      <div className="flex flex-wrap items-center gap-2 border-t border-border py-3">
        <label className="relative w-full sm:w-80">
          <Search aria-hidden className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input
            className="pl-8"
            type="search"
            aria-label={t('notifications.search')}
            placeholder={t('notifications.search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select
          className={selectStyle}
          value={state}
          onChange={(e) => filter(e.target.value)}
          aria-label={t('notifications.allStates')}
        >
          {(['allStates', 'enabled', 'disabled'] as const).map((k) => (
            <option key={k} value={k === 'allStates' ? 'all' : k}>
              {t(`notifications.${k}`)}
            </option>
          ))}
        </select>
        <select
          className={selectStyle}
          aria-label={t('notifications.order')}
          value={sort}
          onChange={(e) => order(e.target.value)}
        >
          <option value="recent">{t('notifications.recent')}</option>
          <option value="name">{t('notifications.byName')}</option>
        </select>
        <span className={`ml-auto ${small}`}>{t('notifications.count', { n: rows.length })}</span>
      </div>
      {rows.length ? (
        <div className="divide-y divide-border border-y border-border">
          <div aria-hidden className={`${ruleColumns} hidden gap-x-4 bg-muted px-2 py-2 text-xs font-medium text-muted-foreground @min-[40rem]:grid`}>
            <span>{t('notifications.ruleSummary')}</span>
            <span>{t('notifications.latestDelivery')}</span>
            <span>{t('notifications.ruleActions')}</span>
          </div>
          {rows.map((r) => (
            <RuleCard key={r.id} rule={r} targets={targets} sources={sources} {...actions} stale={actions.stale || !actions.safe(r)} />
          ))}
        </div>
      ) : (
        <EmptyState
          title={t(rules.length ? 'notifications.noMatches' : 'notifications.empty')}
          description={!rules.length ? t('notifications.emptyHint') : undefined}
        />
      )}
    </div>
  )
}
