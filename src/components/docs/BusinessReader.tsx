import { useId, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { ChevronDown, ChevronUp, MessageSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useI18n, useT } from '@/i18n/context'
import { sameRevision } from '@/lib/businessRevision'
import type { BusinessDiscussionRailProps, VisibleDiscussion } from '@/lib/businessRevisionView'
import './businessReader.css'

type RailProps = Omit<BusinessDiscussionRailProps, 'onReply'> & {
  // The adapter omits unavailable actions, independently of list permission.
  onReply?: BusinessDiscussionRailProps['onReply']
  onRetry?: () => void
  onToggleClosed?: (id: string) => void
  actions?: ReactNode
  composer?: ReactNode
  renderAttachments?: (rootId: string, text: string, replyId?: string) => ReactNode
}

type ReaderProps = {
  panesRef?: Ref<HTMLDivElement>
  title: ReactNode
  headingRef?: Ref<HTMLHeadingElement>
  bodyRef?: Ref<HTMLDivElement>
  metadata: ReactNode
  actions?: ReactNode
  toolbar?: ReactNode
  discussion?: RailProps
  children: ReactNode
}

/** A bounded workbench surface. Content, selection and authorization belong to the caller. */
export function BusinessReader({ panesRef, title, headingRef, bodyRef, metadata, actions, toolbar, discussion, children }: ReaderProps) {
  const titleText = useRef<HTMLSpanElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [truncated, setTruncated] = useState(false)
  const railId = useId()
  const headingId = useId()
  const reader = useRef<HTMLElement>(null)
  const t = useT()
  useLayoutEffect(() => {
    const span = titleText.current
    if (!span || expanded) return
    const measure = () => setTruncated(span.scrollHeight > span.clientHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(span)
    return () => observer.disconnect()
  }, [expanded, title])
  const count = discussion?.list.kind === 'ready' ? discussion.list.items.length : undefined
  useLayoutEffect(() => {
    // Some mobile browsers resize only the visual viewport when the keyboard appears.
    const viewport = window.visualViewport
    const root = reader.current
    if (!viewport || !root) return
    function resize() {
      if (!root || !viewport) return
      if (viewport.scale === 1 && viewport.height < window.innerHeight) {
        root.style.maxHeight = `${Math.max(0, viewport.height - Math.max(0, root.getBoundingClientRect().top))}px`
        if (root.contains(document.activeElement)) document.activeElement?.scrollIntoView({ block: 'nearest' })
      } else root.style.removeProperty('max-height')
    }
    resize()
    viewport.addEventListener('resize', resize)
    return () => viewport.removeEventListener('resize', resize)
  }, [])
  return <section ref={reader} aria-labelledby={headingId} className="business-reader flex h-full min-h-0 min-w-0 flex-col rounded-xl border border-border bg-card px-3 sm:px-6">
    <header className="flex max-h-[32%] shrink-0 flex-wrap items-start justify-between gap-2 overflow-auto border-b border-border py-3 sm:py-4">
      <div className="min-w-0 flex-1 basis-52 wrap-anywhere">
        <div className="flex items-start gap-1">
          <h1 ref={headingRef} id={headingId} tabIndex={-1} className="min-w-0 text-xl font-semibold text-heading">
            <span ref={titleText} className={expanded ? 'block' : 'line-clamp-2'}>{title}</span>
          </h1>
          {truncated && <Button variant="ghost" size="sm" className="shrink-0 text-primary" aria-expanded={expanded}
            aria-controls={headingId} onClick={() => setExpanded(!expanded)}>
            {t(expanded ? 'businessReader.less' : 'businessReader.more')}
          </Button>}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">{metadata}</div>
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
    <div ref={panesRef} className="business-panes flex min-h-0 flex-1 flex-col">
      <div ref={bodyRef} role="region" aria-labelledby={headingId} tabIndex={0} className="min-h-0 min-w-0 flex-1 overflow-auto py-3">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {toolbar}
          {discussion && <Button size="sm" variant={discussion.open ? 'secondary' : 'ghost'} className="ml-auto"
            aria-expanded={discussion.open} aria-controls={railId} onClick={() => discussion.onOpenChange(!discussion.open)}>
            <MessageSquare aria-hidden />{t('ann.sidebar.title')}{count !== undefined && <span>{count}</span>}
          </Button>}
        </div>
        <div className="min-w-0 text-base leading-relaxed wrap-anywhere">{children}</div>
      </div>
      {discussion && <BusinessDiscussionRail {...discussion} id={railId} />}
    </div>
  </section>
}

function Author({ entry }: { entry: Pick<VisibleDiscussion, 'author' | 'createdAt'> }) {
  const { t, locale } = useI18n()
  return <span className="inline-flex max-w-full flex-wrap items-baseline gap-x-2">
    <strong className="text-heading">{entry.author || t('businessReader.unknown')}</strong>
    <time dateTime={entry.createdAt} className="text-xs text-muted-foreground">{new Date(entry.createdAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })}</time>
  </span>
}

export function BusinessDiscussionRail({ id, revision, list, open, onOpenChange, replyTarget, replyForm,
  onReply, onCloseReply, onOpenDiscussion, onRetry, onToggleClosed, actions, composer, renderAttachments }: RailProps & { id: string }) {
  const t = useT()
  const button = useRef<HTMLButtonElement>(null)
  const replyButton = useRef<HTMLButtonElement | null>(null)
  const reply = useRef<HTMLElement>(null)
  const items = list.kind === 'ready' ? list.items : undefined
  const target = replyTarget && sameRevision(replyTarget.revision, revision)
    ? items?.find(item => item.id === replyTarget.rootId && !item.closed) : undefined
  const active = target && onReply && replyForm ? target : null
  const activeId = active?.id
  useLayoutEffect(() => {
    if (!open || !activeId || !reply.current) return
    const input = reply.current.querySelector('textarea:not(:disabled)')
    if (input instanceof HTMLElement) input.focus({ preventScroll: true })
    const target = input instanceof HTMLElement ? input : reply.current
    target.scrollIntoView({ block: 'nearest' })
  }, [open, activeId])
  const Icon = open ? ChevronDown : ChevronUp
  const panelId = `${id}-panel`
  const version = revision.source === 'draft_book_item' ? revision.version : revision.revisionId
  return <aside id={id} aria-label={t('ann.sidebar.label')} data-open={open}
    className="business-discussion flex min-h-0 min-w-0 flex-col border-border text-sm wrap-anywhere">
    <div className="flex shrink-0 items-center gap-1">
      <button ref={button} type="button" aria-controls={panelId} aria-expanded={open}
        className="flex min-h-11 min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-x-1.5 text-left font-semibold text-heading hover:text-primary"
        onClick={() => onOpenChange(!open)}>
        <span>{t('ann.sidebar.title')} · {revision.source === 'draft_book_item' && 'v'}{version}</span>
        {items && <span className="text-xs font-normal text-muted-foreground">{t('ann.sidebar.total', { n: items.length })}</span>}
        <Icon aria-hidden className="ml-auto size-4" />
      </button>
    </div>
    <div id={panelId} hidden={!open} className="min-h-0 flex-1 overflow-auto overscroll-contain pb-3">
      {actions && <div className="mb-2 flex flex-wrap gap-1">{actions}</div>}
      {composer}
      {list.kind !== 'ready' ? <div role="status" className="py-3 text-muted-foreground">
        {t(list.kind === 'loading' ? 'common.loading' : list.kind === 'not-authorized' ? 'businessReader.noAccess'
          : list.kind === 'failed' ? 'businessReader.failed' : 'businessReader.unavailable')}
        {list.kind === 'failed' && onRetry && <Button size="sm" onClick={onRetry}>{t('common.retry')}</Button>}
      </div> : !list.items.length ? <p role="status" className="py-3 text-muted-foreground">{t('ann.empty.title')}</p> : <>
        {active && <section ref={reply} key={active.id} className="business-reply mb-2 rounded-md border border-border bg-background p-2">
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <strong>{t('businessReader.replyTo', { author: active.author || t('businessReader.unknown'), n: version })}</strong>
            <Button variant="ghost" size="sm" onClick={() => {
              onCloseReply()
              const previous = replyButton.current
              if (previous?.isConnected) previous.focus()
              else button.current?.focus()
            }}>{t('common.cancel')}</Button>
          </div>
          <blockquote tabIndex={0} className="my-2 max-h-20 overflow-auto border-l-2 border-primary bg-primary-soft p-2 whitespace-pre-wrap">{active.text}</blockquote>
          {replyForm}
        </section>}
        <ul className="space-y-2">
          {list.items.map(item => <li key={item.id} className="rounded-md border border-border bg-background p-3">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <Author entry={item} />
              <span className="text-xs text-muted-foreground">{t(`businessReader.${item.anchor.kind}`)}</span>
            </div>
            <button type="button" onClick={() => onOpenDiscussion(item.id)}
              className="my-2 block w-full cursor-pointer border-l-2 border-primary bg-primary-soft px-2 py-1.5 text-left whitespace-pre-wrap hover:underline">
              {item.anchor.kind === 'selection' ? item.anchor.selection.quote : t('ann.locateInDoc')}
            </button>
            <p className="whitespace-pre-wrap">{item.text}</p>
            {renderAttachments?.(item.id, item.text)}
            {item.replies.map(entry => <div key={entry.id} className="mt-2 border-t border-border pt-2 pl-3">
              <Author entry={entry} />
              <p className="whitespace-pre-wrap">{entry.text}</p>
              {renderAttachments?.(item.id, entry.text, entry.id)}
            </div>)}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
              {item.closed ? <span className="text-xs text-muted-foreground">{t('businessReader.closed')}</span>
                : onReply && <Button size="sm" variant="ghost" className="text-primary" onClick={event => {
                  replyButton.current = event.currentTarget
                  onReply(item.id)
                }}>{t('ann.reply')}</Button>}
              {onToggleClosed && <Button size="sm" variant="ghost" onClick={() => onToggleClosed(item.id)}>
                {t(item.closed ? 'businessReader.reopen' : 'businessReader.close')}
              </Button>}
            </div>
          </li>)}
        </ul>
      </>}
    </div>
  </aside>
}
