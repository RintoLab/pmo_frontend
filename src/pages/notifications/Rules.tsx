import { LegacyPublicationError } from './legacyPublication'
import { useState } from 'react'
import { ArrowRight, Bell, Bot, FileText, Pencil, Search, Webhook } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { useFlash } from '@/components/ui/flashContext'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import { notifyErrorCode } from '@/api/feishuNotify'
import { eventKey, eventName, eventScope, type InboundSource, type Rule, type Target } from './model'
import { DeleteResourceButton, type DeleteRequest } from './DeleteResourceDialog'
import { small, Status } from './shared'

export function RuleFlow({ rule, targets, sources }: { rule: Rule; targets: Target[]; sources: InboundSource[] }) {
  const t = useI18n().t
  const box = 'min-w-0 space-y-2 rounded-md border border-border bg-muted p-3'
  const chip =
    'inline-flex max-w-full items-center gap-1 break-all rounded border border-border bg-card px-2 py-1 text-xs [&_svg]:size-3 [&_svg]:shrink-0'
  return (
    <div className="grid gap-1 sm:grid-cols-[1fr_26px_1fr] sm:items-stretch">
      <div className={box}>
        <p className={small}>{t('notifications.any')}</p>
        <div className="flex flex-wrap gap-1">
          {rule.events.map((e) => (
            <span key={eventKey(e)} className={chip}>
              <FileText />
              {[eventScope(e, sources, t), eventName(e, t)].filter(Boolean).join(' · ')}
            </span>
          ))}
        </div>
      </div>
      <ArrowRight
        aria-hidden
        className="size-4 self-center justify-self-center rotate-90 text-muted-foreground sm:rotate-0"
      />
      <div className={box}>
        <p className={small}>
          <Bell aria-hidden className="mr-1 inline size-3" />
          {t('notifications.all', { n: rule.targetIds.length })}
        </p>
        <div className="flex flex-wrap gap-1">
          {rule.targetIds.map((id) => {
            const x = targets.find((x) => x.id === id)
            return (
              <span key={id} className={chip}>
                {x?.kind === 'bot' ? <Bot /> : <Webhook />}
                {x?.name ?? id}
              </span>
            )
          })}
        </div>
      </div>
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
  stale,
  onDelete,
}: RuleActions & { rule: Rule; targets: Target[]; sources: InboundSource[] }) {
  const { t, locale } = useI18n()
  const flash = useFlash()
  const [busy, working] = useState(false)
  async function change() {
    working(true)
    try {
      await toggle(rule)
    } catch (e) {
      flash.error(e instanceof LegacyPublicationError ? t(e.messageKey) : notifyErrorCode(e))
    } finally {
      working(false)
    }
  }
  return (
    <article aria-label={rule.name} className="min-w-0 space-y-3 px-4 py-4">
      <div className="flex items-center gap-2">
        <h3 className="m-0 min-w-0 break-all text-sm">{rule.name}</h3>
        <Status value={!rule.enabled ? 'disabled' : rule.latest ? rule.latest.state : 'idle'} />
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <button
            type="button"
            role="switch"
            aria-checked={rule.enabled}
            aria-label={`${t(rule.enabled ? 'notifications.disable' : 'notifications.enable')} · ${rule.name}`}
            disabled={stale || busy}
            onClick={() => void change()}
            className={`relative h-5 w-9 rounded-full border border-border disabled:opacity-50 ${rule.enabled ? 'bg-primary' : 'bg-muted-foreground'}`}
          >
            <span
              className={`absolute top-0.5 size-3.5 rounded-full bg-white ${rule.enabled ? 'right-0.5' : 'left-0.5'}`}
            />
          </button>
          <Button
            size="sm"
            variant="ghost"
            disabled={stale}
            aria-label={`${t('notifications.edit')} · ${rule.name}`}
            onClick={(e) => edit(rule, e.currentTarget)}
          >
            <Pencil />
          </Button>
        </div>
      </div>
      <RuleFlow rule={rule} targets={targets} sources={sources} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={small}>
          {t('notifications.latest')}：
          {rule.latest
            ? `${formatDateTime(rule.latest.at, locale)} · ${t('notifications.successCount', { n: rule.latest.succeeded, total: rule.latest.total })}`
            : '—'}{' '}
          {!rule.enabled && t('notifications.keepHistory')}
        </p>
        <div className="flex flex-wrap items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => history(rule)}>
            {t('notifications.history')} ›
          </Button>
          <DeleteResourceButton kind="rule" resource={rule} disabled={stale || busy} onDelete={onDelete} />
        </div>
      </div>
    </article>
  )
}
interface RuleActions {
  edit: (rule: Rule, opener: HTMLElement) => void
  history: (rule: Rule) => void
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
          ...r.events.flatMap((e) => [e.source, e.type, eventScope(e, sources, t), eventName(e, t)]),
          ...r.targetIds.map((id) => targets.find((x) => x.id === id)?.name ?? id),
        ].some((s) => s.toLowerCase().includes(q)),
    )
    .sort((a, b) =>
      sort === 'name' ? a.name.localeCompare(b.name) : (b.latest?.at ?? '').localeCompare(a.latest?.at ?? ''),
    )
  const selectStyle = 'rounded-md border border-input bg-card px-2 py-1.5'
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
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
        <div className="divide-y divide-border rounded-lg border border-border">
          {rows.map((r) => (
            <RuleCard key={r.id} rule={r} targets={targets} sources={sources} {...actions} />
          ))}
        </div>
      ) : (
        <EmptyState
          title={t(rules.length ? 'notifications.noMatches' : 'notifications.empty')}
          description={!rules.length ? t('notifications.emptyHint') : undefined}
        />
      )}
    </>
  )
}
