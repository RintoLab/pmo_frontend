import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  Archive,
  FileText,
  Link2,
  ListTodo,
  MessageSquare,
  MessagesSquare,
  Reply,
} from 'lucide-react'
import { listBacklinks } from '@/api/references'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { backlinkRoute } from '@/lib/contentReferences'
import { cn } from '@/lib/utils'
import type {
  Backlink,
  BacklinkSourceType,
  Backlinks,
} from '@/types/references'

function sourceIcon(type: BacklinkSourceType): ReactNode {
  const className = 'size-4 shrink-0'
  switch (type) {
    case 'document_block':
      return <FileText className={className} aria-hidden="true" />
    case 'annotation':
      return <MessageSquare className={className} aria-hidden="true" />
    case 'annotation_reply':
      return <Reply className={className} aria-hidden="true" />
    case 'task':
      return <ListTodo className={className} aria-hidden="true" />
    case 'message':
      return <MessagesSquare className={className} aria-hidden="true" />
  }
}

function BacklinkEntry({ entry }: { entry: Backlink }) {
  const t = useT()
  const route = backlinkRoute(entry)
  const title = entry.title || entry.document_title || entry.label
  const content = (
    <>
      <span className="flex min-w-0 items-start gap-2">
        <span className="mt-0.5 text-primary">{sourceIcon(entry.source_type)}</span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <strong className="min-w-0 break-words text-[0.88rem] font-semibold text-heading">
              {title}
            </strong>
            {entry.archived ? (
              <Badge variant="muted" className="gap-1 text-[0.62rem]">
                <Archive className="size-3" aria-hidden="true" />
                {t('reference.archived')}
              </Badge>
            ) : null}
          </span>
          <span className="mt-1 block break-words text-[0.74rem] text-muted-foreground">
            {t('backlinks.occurrence', { n: entry.position + 1 })}
            {' · '}
            {t('backlinks.label', { label: entry.label })}
          </span>
          {entry.excerpt ? (
            <span className="mt-1.5 line-clamp-3 block break-words text-[0.8rem] leading-relaxed text-muted-foreground">
              {entry.excerpt}
            </span>
          ) : null}
        </span>
      </span>
    </>
  )

  return route ? (
    <Link
      to={route}
      className="block rounded-lg border border-border bg-card px-3 py-2.5 text-inherit no-underline transition-colors hover:border-primary/35 hover:bg-primary-soft/20 hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      {content}
    </Link>
  ) : (
    <div className="rounded-lg border border-border bg-card px-3 py-2.5">
      {content}
    </div>
  )
}

function BacklinksContent({ backlinks }: { backlinks: Backlinks }) {
  const t = useT()
  if (backlinks.total === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-muted/45 px-5 py-10 text-center">
        <Link2 className="mx-auto size-6 text-muted-foreground" aria-hidden="true" />
        <h3 className="mt-2 font-semibold text-heading">{t('backlinks.empty')}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{t('backlinks.emptyDesc')}</p>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {backlinks.groups.map((group) => (
        <section key={group.source_type}>
          <div className="mb-2 flex items-center gap-2 text-primary">
            {sourceIcon(group.source_type)}
            <h3 className="text-[0.8rem] font-semibold tracking-wide text-heading">
              {t(`backlinks.group.${group.source_type}`)}
            </h3>
            <Badge variant="muted" className="ml-auto text-[0.65rem]">
              {group.count}
            </Badge>
          </div>
          <div className="space-y-2">
            {group.entries.map((entry) => (
              <BacklinkEntry
                key={`${entry.source_type}:${entry.source_id}:${entry.position}`}
                entry={entry}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

export function BacklinksDialog({ documentId }: { documentId: string }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const target = `rinto://document/${documentId}`
  const query = useAsync(
    async (signal) => (await listBacklinks(target, signal)).data,
    [target],
  )
  const total = query.data?.total

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          'inline-flex cursor-pointer items-center gap-1.5 border-l border-border pl-3 text-muted-foreground transition-colors hover:text-primary focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
          Boolean(total) && 'font-semibold text-heading',
        )}
        aria-label={
          total === undefined
            ? t('backlinks.open')
            : t('backlinks.openCount', { n: total })
        }
      >
        <Link2 className="size-3.5" aria-hidden="true" />
        {total === undefined
          ? t('backlinks.title')
          : t('backlinks.trigger', { n: total })}
      </button>

      <DialogContent className="max-w-[640px]">
        <DialogHeader>
          <DialogTitle>{t('backlinks.title')}</DialogTitle>
          <DialogDescription>
            {total === undefined
              ? t('backlinks.description')
              : t('backlinks.descriptionCount', { n: total })}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="pb-5">
          {query.status === 'loading' && !query.data ? (
            <Spinner />
          ) : query.error && !query.data ? (
            <Alert variant="error" title={t('backlinks.loadFailed')}>
              <p>{query.error.summary}</p>
              <Button size="sm" className="mt-2" onClick={() => void query.reload()}>
                {t('common.retry')}
              </Button>
            </Alert>
          ) : query.data ? (
            <BacklinksContent backlinks={query.data} />
          ) : null}
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
