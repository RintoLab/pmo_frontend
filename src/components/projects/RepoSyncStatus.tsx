import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatDateTime, formatTimeAgo } from '@/lib/format'
import { getRepoSyncState } from '@/lib/repoSync'
import { useI18n } from '@/i18n/context'
import type { ProjectRepo } from '@/types/api'

export function RepoSyncStatus({
  repo,
  syncing,
}: {
  repo: ProjectRepo
  syncing: boolean
}) {
  const { t, locale } = useI18n()
  const state = getRepoSyncState(repo)

  return (
    <div className="flex min-w-[140px] flex-col items-start gap-1.5">
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="flex flex-col items-start gap-0.5"
      >
        {syncing ? (
          <span className="text-[0.8rem] font-semibold text-accent-foreground">
            {t('project.repoSync.syncing')}
          </span>
        ) : null}

        {state === 'waiting' ? (
          <span className="text-muted-foreground">
            {t('project.repoSync.waiting')}
          </span>
        ) : null}

        {state === 'synced' ? (
          <span
            className="text-card-foreground"
            title={formatDateTime(repo.last_synced_at, locale)}
          >
            {t('project.repoSync.syncedAt', {
              time: formatTimeAgo(repo.last_synced_at, locale),
            })}
          </span>
        ) : null}

        {state === 'stale' ? (
          <div className="flex flex-col gap-0.5">
            <span className="font-semibold text-warning">
              {t('project.repoSync.failed')}
            </span>
            <span
              className="text-[0.8rem] text-muted-foreground"
              title={formatDateTime(repo.last_synced_at, locale)}
            >
              {t('project.repoSync.staleAt', {
                time: formatTimeAgo(repo.last_synced_at, locale),
              })}
            </span>
          </div>
        ) : null}

        {state === 'unavailable' ? (
          <span className="font-semibold text-destructive">
            {t('project.repoSync.unavailable')}
          </span>
        ) : null}
      </div>

      {repo.last_sync_error ? (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="cursor-pointer text-left text-[0.78rem] font-medium text-muted-foreground underline decoration-dotted underline-offset-2 outline-none hover:text-card-foreground focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              {t('project.repoSync.showError')}
            </button>
          </PopoverTrigger>
          <PopoverContent className="max-w-md" align="start">
            <p className="mb-1 text-[0.75rem] font-semibold text-muted-foreground">
              {t('project.repoSync.errorDetail')}
            </p>
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all font-mono text-[0.78rem] leading-relaxed">
              {repo.last_sync_error}
            </pre>
          </PopoverContent>
        </Popover>
      ) : null}

    </div>
  )
}
