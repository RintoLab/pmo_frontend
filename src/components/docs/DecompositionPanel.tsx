import { Link } from 'react-router-dom'
import {
  ArrowRight,
  ChevronDown,
  Ellipsis,
  ListTree,
  Loader2,
  PackageCheck,
  RotateCcw,
  Sparkles,
  Stamp,
} from 'lucide-react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { DOCUMENT_TOOLBAR_TRIGGER_CLASS_NAME } from '@/components/docs/documentToolbarStyles'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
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

type DocumentActionsMenuProps = {
  decomposition: Decomposition | null
  output: string
  receivedOutput: boolean
  decompositionEnabled?: boolean
  decomposeBusy?: boolean
  fileBusy?: boolean
  formalizeBusy?: boolean
  reviewBusy?: boolean
  reviewDisabled?: boolean
  onStartDecomposition?: () => void
  onRetryDecomposition?: () => void
  onFile?: () => void
  onFormalize?: () => void
  onReview?: () => void
  className?: string
}

/**
 * 页头只保留固定宽度的 Actions 入口；文档动作及拆解状态都放进下拉菜单。
 */
export function DocumentActionsMenu({
  decomposition,
  output,
  receivedOutput,
  decompositionEnabled = false,
  decomposeBusy = false,
  fileBusy = false,
  formalizeBusy = false,
  reviewBusy = false,
  reviewDisabled = false,
  onStartDecomposition,
  onRetryDecomposition,
  onFile,
  onFormalize,
  onReview,
  className,
}: DocumentActionsMenuProps) {
  const { t } = useI18n()
  const status = decomposition?.status
  const inFlight = status === 'pending' || status === 'running'
  const statusLabel =
    status === 'pending'
      ? t('docs.decompose.pending')
      : status === 'running'
        ? t('docs.decompose.running')
        : status === 'succeeded'
          ? t('docs.decompose.succeeded')
          : status === 'failed'
            ? t('docs.decompose.failed')
            : t('docs.decompose.title')

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={t('common.actions')}
          aria-busy={
            reviewBusy || decomposeBusy || fileBusy || formalizeBusy || undefined
          }
          className={cn(
            DOCUMENT_TOOLBAR_TRIGGER_CLASS_NAME,
            className,
          )}
        >
          <Ellipsis className="size-3.5" aria-hidden />
          {t('common.actions')}
          <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        className={cn(
          'rounded-[10px] p-2',
          decompositionEnabled &&
            'w-[min(28rem,calc(100vw-2rem))] max-w-none',
        )}
      >
        {onReview ? (
          <DropdownMenuItem
            disabled={reviewBusy || reviewDisabled}
            title={t('docs.review.actionHint')}
            aria-busy={reviewBusy || undefined}
            onSelect={() => onReview()}
          >
            {reviewBusy ? <Loader2 className="animate-spin" /> : <Sparkles />}
            {reviewBusy ? t('docs.review.pending') : t('docs.review.action')}
          </DropdownMenuItem>
        ) : null}

        {onFormalize ? (
          <>
            {onReview ? <DropdownMenuSeparator /> : null}
            <DropdownMenuItem
              disabled={formalizeBusy}
              title={t('docs.formalize.hint')}
              aria-busy={formalizeBusy || undefined}
              onSelect={() => onFormalize()}
            >
              <Stamp />
              {t('docs.formalize.action')}
            </DropdownMenuItem>
          </>
        ) : null}

        {decompositionEnabled ? (
          <>
            {onReview || onFormalize ? <DropdownMenuSeparator /> : null}

            {status === 'succeeded' && decomposition?.result_document_id ? (
              <DropdownMenuItem asChild>
                <Link
                  to={`/documents/${decomposition.result_document_id}`}
                  title={t('docs.decompose.openResult')}
                  className="font-semibold text-primary focus:text-primary [&_svg]:text-primary"
                >
                  <ListTree />
                  {statusLabel}
                  <ArrowRight className="ml-auto" aria-hidden />
                </Link>
              </DropdownMenuItem>
            ) : (
              <DropdownMenuLabel className="flex items-center gap-2 text-[0.88rem] normal-case tracking-normal text-heading">
                {inFlight ? (
                  <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
                ) : (
                  <ListTree className="size-4 text-primary" aria-hidden />
                )}
                {statusLabel}
              </DropdownMenuLabel>
            )}

            <div
              className="px-2.5 pt-1 pb-2 text-[0.82rem] leading-relaxed text-muted-foreground"
              aria-live="polite"
            >
              {!decomposition ? <p>{t('docs.decompose.hint')}</p> : null}
              {status === 'pending' ? <p>{t('docs.decompose.pendingHint')}</p> : null}
              {status === 'running' && !receivedOutput ? (
                <p>{t('docs.decompose.noReplay')}</p>
              ) : null}

              {decomposition?.status === 'failed' && decomposition.error ? (
                <Alert
                  variant="error"
                  title={t('docs.decompose.errorTitle')}
                  className="mt-1"
                >
                  <pre className="whitespace-pre-wrap break-words font-mono text-[0.82rem] leading-relaxed">
                    {decomposition.error}
                  </pre>
                </Alert>
              ) : null}

              {status === 'running' || (status === 'pending' && output) ? (
                <OutputStream
                  output={output}
                  emptyHint={t('docs.decompose.outputWaiting')}
                />
              ) : null}

              {status === 'succeeded' && output ? (
                <details className="mt-2">
                  <summary className="cursor-pointer hover:text-heading">
                    {t('docs.decompose.showOutput')}
                  </summary>
                  <OutputStream output={output} />
                </details>
              ) : null}
            </div>

            {!decomposition && onStartDecomposition ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={decomposeBusy}
                  onSelect={() => onStartDecomposition()}
                >
                  <ListTree />
                  {t('docs.decompose.action')}
                </DropdownMenuItem>
              </>
            ) : null}

            {status === 'failed' && onRetryDecomposition ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={decomposeBusy}
                  onSelect={() => onRetryDecomposition()}
                >
                  <RotateCcw />
                  {t('docs.decompose.retry')}
                </DropdownMenuItem>
              </>
            ) : null}

            {onFile ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={fileBusy}
                  title={t('docs.file.hint')}
                  onSelect={() => onFile()}
                >
                  <PackageCheck />
                  {t('docs.file.action')}
                </DropdownMenuItem>
              </>
            ) : null}
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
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
