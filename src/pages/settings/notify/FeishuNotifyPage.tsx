import { RefreshCw } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { useT } from '@/i18n/context'
import { NotifyBotCard } from './NotifyBotCard'
import { NotifyError } from './NotifyError'
import { NotifyRegistrationPanel } from './NotifyRegistrationPanel'
import { useNotifyBots } from './useNotifyBots'

export function FeishuNotifyPage() {
  const t = useT()
  const { bots, error, refreshing, refresh } = useNotifyBots()

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader title={t('nav.feishuNotify')} description={t('feishuNotify.intro')} />
      <NotifyRegistrationPanel onRegistered={refresh} />

      <section className="space-y-3" aria-labelledby="notify-bots">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id="notify-bots" className="m-0 text-base">{t('feishuNotify.bots')}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t('feishuNotify.botsIntro')}</p>
          </div>
          <Button size="sm" variant="ghost" disabled={refreshing} onClick={() => refresh()}>
            <RefreshCw aria-hidden="true" />{t('feishuNotify.refresh')}
          </Button>
        </div>

        {!bots && !error && <p role="status" className="text-sm text-muted-foreground">{t('common.loading')}</p>}
        {error && <NotifyError code={error} />}
        {!error && bots?.length === 0 && (
          <EmptyState title={t('feishuNotify.empty')} description={t('feishuNotify.emptyHint')} className="py-8" />
        )}
        {bots && bots.length > 0 && (
          <div className="grid gap-3">
            {[...bots].sort((a, b) => Number(b.default) - Number(a.default)).map(bot => (
              <NotifyBotCard key={bot.id} bot={bot} stale={!!error} onRefresh={refresh} />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
