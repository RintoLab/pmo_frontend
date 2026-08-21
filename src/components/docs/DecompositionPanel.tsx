import { Link } from 'react-router-dom'
import { ListTree, Loader2, RotateCcw } from 'lucide-react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { Decomposition } from '@/types/docs'

type DecompositionPanelProps = {
  decomposition: Decomposition | null
  /** 实时过程文本（chunk 拼接）；中途 join 可能为空 */
  output: string
  /** 是否在本会话内收到过 chunk（用来区分「还没输出」和「切页丢了回放」） */
  receivedOutput: boolean
  busy?: boolean
  onRetry?: () => void
  onStart?: () => void
  className?: string
}

/**
 * 拆解进度面板。
 * 状态机：pending → running → succeeded | failed
 * 过程流是给人看的，不回放；终态看 result_document_id / error。
 */
export function DecompositionPanel({
  decomposition,
  output,
  receivedOutput,
  busy = false,
  onRetry,
  onStart,
  className,
}: DecompositionPanelProps) {
  const { t } = useI18n()

  if (!decomposition) {
    if (!onStart) return null
    return (
      <section
        className={cn(
          'rounded-lg border border-border bg-card px-4 py-3 shadow-card',
          className,
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-[0.95rem] font-semibold text-heading">
              <ListTree className="size-4 text-primary" />
              {t('docs.decompose.title')}
            </h2>
            <p className="mt-1 text-[0.85rem] text-muted-foreground">
              {t('docs.decompose.hint')}
            </p>
          </div>
          <Button variant="primary" size="sm" loading={busy} onClick={onStart}>
            {t('docs.decompose.action')}
          </Button>
        </div>
      </section>
    )
  }

  const { status, error, result_document_id } = decomposition
  const inFlight = status === 'pending' || status === 'running'

  return (
    <section
      className={cn(
        'rounded-lg border border-border bg-card px-4 py-3 shadow-card',
        className,
      )}
      aria-live="polite"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[0.95rem] font-semibold text-heading">
            {inFlight ? (
              <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
            ) : (
              <ListTree className="size-4 text-primary" />
            )}
            {status === 'pending'
              ? t('docs.decompose.pending')
              : status === 'running'
                ? t('docs.decompose.running')
                : status === 'succeeded'
                  ? t('docs.decompose.succeeded')
                  : t('docs.decompose.failed')}
          </h2>
          {status === 'running' && !receivedOutput ? (
            <p className="mt-1 text-[0.85rem] text-muted-foreground">
              {t('docs.decompose.noReplay')}
            </p>
          ) : null}
          {status === 'pending' ? (
            <p className="mt-1 text-[0.85rem] text-muted-foreground">
              {t('docs.decompose.pendingHint')}
            </p>
          ) : null}
        </div>

        {status === 'failed' && onRetry ? (
          <Button variant="secondary" size="sm" loading={busy} onClick={onRetry}>
            <RotateCcw className="size-3.5" />
            {t('docs.decompose.retry')}
          </Button>
        ) : null}

        {status === 'succeeded' && result_document_id ? (
          <Button variant="primary" size="sm" asChild>
            <Link to={`/documents/${result_document_id}`}>
              {t('docs.decompose.openResult')}
            </Link>
          </Button>
        ) : null}
      </div>

      {status === 'failed' && error ? (
        <Alert variant="error" title={t('docs.decompose.errorTitle')} className="mt-3">
          <pre className="whitespace-pre-wrap break-words font-mono text-[0.82rem] leading-relaxed">
            {error}
          </pre>
        </Alert>
      ) : null}

      {status === 'running' || (status === 'pending' && output) || (inFlight && output) ? (
        <OutputStream output={output} emptyHint={t('docs.decompose.outputWaiting')} />
      ) : null}

      {/* 成功后收起过程输出，只留结果链接；失败也不再展示流 */}
      {status === 'succeeded' && output ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-[0.82rem] text-muted-foreground hover:text-heading">
            {t('docs.decompose.showOutput')}
          </summary>
          <OutputStream output={output} />
        </details>
      ) : null}
    </section>
  )
}

function OutputStream({
  output,
  emptyHint,
}: {
  output: string
  emptyHint?: string
}) {
  return (
    <pre
      className={cn(
        'mt-3 max-h-64 overflow-auto rounded-md border border-border bg-background px-3 py-2.5',
        'font-mono text-[0.8rem] leading-relaxed whitespace-pre-wrap break-words text-heading',
      )}
    >
      {output || (
        <span className="text-muted-foreground">{emptyHint ?? ''}</span>
      )}
    </pre>
  )
}
