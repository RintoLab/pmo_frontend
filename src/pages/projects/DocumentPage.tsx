import { useMemo, useState, type CSSProperties } from 'react'
import { Link, useParams } from 'react-router-dom'
import { History, BookOpenText } from 'lucide-react'
import { getDocument, getDiff, listVersions } from '@/api/documents'
import { getProject } from '@/api/projects'
import { BlockView } from '@/components/docs/BlockView'
import { DiffView } from '@/components/docs/DiffView'
import { ReaderSettings } from '@/components/docs/ReaderSettings'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Select } from '@/components/ui/field'
import { Spinner } from '@/components/ui/spinner'
import { EmptyState } from '@/components/ui/empty-state'
import { useAsync } from '@/hooks/useAsync'
import { useDocReaderSettings } from '@/hooks/useDocReaderSettings'
import { useI18n } from '@/i18n/context'
import { diffStats } from '@/lib/docDiff'
import { getFontOption } from '@/lib/docFonts'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { DocumentStatus } from '@/types/docs'

const STATUS_VARIANT: Record<DocumentStatus, 'muted' | 'accent' | 'success'> = {
  draft: 'muted',
  in_review: 'accent',
  baselined: 'success',
}

type Mode = 'read' | 'history'

export function DocumentPage() {
  const { slug = '', docId = '' } = useParams()
  const { t, locale } = useI18n()

  const projectQuery = useAsync(
    async (signal) => (await getProject(slug, signal)).data,
    [slug],
  )
  const docQuery = useAsync(
    async (signal) => (await getDocument(docId, signal)).data,
    [docId],
  )
  const versionsQuery = useAsync(
    async (signal) => (await listVersions(docId, signal)).data,
    [docId],
  )

  const { settings, updateSettings } = useDocReaderSettings()
  const [mode, setMode] = useState<Mode>('read')
  const [diffRange, setDiffRange] = useState<{ from: number; to: number } | null>(null)

  const doc = docQuery.data
  const versions = useMemo(() => versionsQuery.data ?? [], [versionsQuery.data])
  const currentVersion = doc?.current_version ?? null

  // 历史模式默认「上一版 → 当前版」
  const cv = currentVersion ?? 1
  const activeDiff =
    diffRange ??
    (currentVersion !== null && currentVersion > 1
      ? { from: currentVersion - 1, to: currentVersion }
      : null)

  const diffQuery = useAsync(
    async (signal) =>
      mode !== 'history' || !activeDiff || activeDiff.from === activeDiff.to
        ? null
        : (await getDiff(docId, activeDiff.from, activeDiff.to, signal)).data,
    [docId, mode, activeDiff?.from, activeDiff?.to],
  )

  if (docQuery.status === 'loading' && !doc) {
    return (
      <div className="flex flex-col gap-5">
        <Spinner />
      </div>
    )
  }

  if ((docQuery.error && !doc) || !doc) {
    return (
      <Alert variant="error" title={t('common.loadFailed')}>
        {docQuery.error?.summary}
        <div className="mt-2 flex gap-2">
          <Link to={`/projects/${slug}`} className="underline">
            {t('common.backToList')}
          </Link>
        </div>
      </Alert>
    )
  }

  // 阅读偏好 → 注入 .doc-reader 的 CSS 变量；'theme' 字体选项为 null，回落主题字体
  const readerStyle = {
    '--doc-font-body': getFontOption(settings.body).stack ?? undefined,
    '--doc-font-heading': getFontOption(settings.heading).stack ?? undefined,
    '--doc-font-size': `${settings.size}px`,
    '--doc-heading-size': `${settings.headingSize}px`,
  } as CSSProperties

  const stats = diffQuery.data ? diffStats(diffQuery.data.changes) : null
  const versionLabel = (number: number) => {
    const meta = versions.find((v) => v.number === number)
    return meta ? formatDateTime(meta.inserted_at, locale) : String(number)
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={
          <>
            <Link to="/projects">{t('projects.title')}</Link>
            <span>/</span>
            <Link to={`/projects/${slug}`}>{projectQuery.data?.name ?? slug}</Link>
            <span>/</span>
            <span>{doc.title}</span>
          </>
        }
        title={doc.title}
        description={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={STATUS_VARIANT[doc.status]}>
              {t(`doc.status.${doc.status}`)}
            </Badge>
            {doc.tags.map((tag) => (
              <Badge key={tag} variant="muted">
                {tag}
              </Badge>
            ))}
            {currentVersion !== null ? (
              <span className="text-[0.88rem] text-muted-foreground">
                {t('doc.version.count', { n: currentVersion })}
              </span>
            ) : null}
          </div>
        }
        actions={
          <div className="flex items-center gap-2">
            {currentVersion !== null ? (
              <div
                className="flex rounded-full border border-border bg-card p-0.5"
                role="tablist"
                aria-label={t('doc.mode.label')}
              >
                {(
                  [
                    { id: 'read', label: t('doc.mode.read'), icon: BookOpenText },
                    { id: 'history', label: t('doc.mode.history'), icon: History },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={mode === item.id}
                    onClick={() => setMode(item.id)}
                    className={cn(
                      'flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[0.88rem] transition-colors',
                      mode === item.id
                        ? 'bg-primary-soft font-semibold text-primary'
                        : 'text-muted-foreground hover:text-heading',
                    )}
                  >
                    <item.icon className="size-4" />
                    {item.label}
                  </button>
                ))}
              </div>
            ) : null}
            <ReaderSettings value={settings} onChange={updateSettings} />
          </div>
        }
      />

      {currentVersion === null ? (
        <section className="rounded-lg border border-border bg-card px-5 py-8">
          <EmptyState
            title={t('doc.empty.title')}
            description={t('doc.empty.desc')}
          />
        </section>
      ) : mode === 'read' ? (
        <article
          className="doc-reader rounded-lg border border-border bg-card px-7 py-5"
          style={readerStyle}
        >
          {doc.blocks.map((block) => (
            <div key={block.id} data-block-id={block.id}>
              <BlockView block={block} />
            </div>
          ))}
        </article>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-2 text-[0.9rem] text-muted-foreground">
              {t('doc.diff.from')}
              <Select
                value={activeDiff?.from ?? ''}
                onChange={(e) =>
                  setDiffRange((prev) => ({
                    from: Number(e.target.value),
                    to: prev?.to ?? cv,
                  }))
                }
                className="w-auto"
              >
                {versions.map((v) => (
                  <option key={v.number} value={v.number}>
                    {formatDateTime(v.inserted_at, locale)}
                  </option>
                ))}
              </Select>
            </span>
            <span className="flex items-center gap-2 text-[0.9rem] text-muted-foreground">
              {t('doc.diff.to')}
              <Select
                value={activeDiff?.to ?? ''}
                onChange={(e) =>
                  setDiffRange((prev) => ({
                    from: prev?.from ?? Math.max(1, cv - 1),
                    to: Number(e.target.value),
                  }))
                }
                className="w-auto"
              >
                {versions.map((v) => (
                  <option key={v.number} value={v.number}>
                    {formatDateTime(v.inserted_at, locale)}
                  </option>
                ))}
              </Select>
            </span>
            {stats ? (
              <span className="flex items-center gap-1.5 text-[0.85rem]">
                <Badge variant="success">+{stats.added}</Badge>
                <Badge variant="danger">−{stats.removed}</Badge>
                <Badge variant="warning">~{stats.modified}</Badge>
                <Badge variant="accent">→{stats.moved}</Badge>
              </span>
            ) : null}
          </div>

          {!activeDiff || activeDiff.from === activeDiff.to ? (
            <Alert variant="info">{t('doc.diff.pickTwo')}</Alert>
          ) : diffQuery.status === 'loading' && !diffQuery.data ? (
            <Spinner />
          ) : diffQuery.error ? (
            <Alert variant="error">{diffQuery.error.summary}</Alert>
          ) : diffQuery.data ? (
            <>
              <p className="text-[0.85rem] text-muted-foreground">
                {t('doc.diff.rangeNote', {
                  from: versionLabel(diffQuery.data.from),
                  to: versionLabel(diffQuery.data.to),
                })}
              </p>
              <article
                className="doc-reader rounded-lg border border-border bg-card px-7 py-5"
                style={readerStyle}
              >
                <DiffView diff={diffQuery.data} />
              </article>
            </>
          ) : null}
        </>
      )}
    </div>
  )
}
