import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { Link } from 'react-router-dom'
import {
  Archive,
  ClipboardList,
  FileText,
  Folder,
  ListTodo,
  Layers,
  MessageSquare,
  MessagesSquare,
  Paperclip,
  Pilcrow,
  GitPullRequestArrow,
} from 'lucide-react'
import { AttachmentPreview } from '@/components/chat/AttachmentPreview'
import {
  MAX_REFERENCES_PER_REQUEST,
  resolveReferences,
} from '@/api/references'
import { useT } from '@/i18n/context'
import { RequirementCardsContext } from '@/hooks/RequirementCardsContext'
import {
  collectReferenceUris,
  referenceKey,
  referenceRoute,
  type ReferenceMarkdownSource,
} from '@/lib/contentReferences'
import { ReferenceResolutionCache } from '@/lib/referenceResolutionCache'
import { cn } from '@/lib/utils'
import type { ResolvedReference } from '@/types/references'

const ReferenceResolutionContext = createContext<ReadonlyMap<string, ResolvedReference> | null>(
  null,
)
const referenceResolutionCache = new ReferenceResolutionCache(resolveReferences)

function chunks<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = []
  for (let start = 0; start < items.length; start += size) {
    result.push(items.slice(start, start + size))
  }
  return result
}

export function ReferenceResolutionProvider({
  sources,
  children,
}: {
  sources: readonly ReferenceMarkdownSource[]
  children: ReactNode
}) {
  const occurrences = collectReferenceUris(sources)
  const occurrenceKey = JSON.stringify(occurrences)
  const uris = useMemo(() => {
    const parsed = JSON.parse(occurrenceKey) as string[]
    // We intentionally give up the resolver's occurrence-by-occurrence positional
    // alignment here. Rendering is keyed by URI, so one request per distinct URI is
    // enough; the response's echoed `uri` (never our request string) is the Map key.
    return [...new Set(parsed)]
  }, [occurrenceKey])
  const [resolved, setResolved] = useState<ReadonlyMap<string, ResolvedReference>>(
    () => new Map(),
  )

  useEffect(() => {
    const controller = new AbortController()
    setResolved(new Map())
    if (uris.length === 0) return () => controller.abort()

    void Promise.all(
      chunks(uris, MAX_REFERENCES_PER_REQUEST).map((batch) =>
        referenceResolutionCache.resolve(batch, controller.signal),
      ),
    )
      .then((responses) => {
        if (controller.signal.aborted) return
        const next = new Map<string, ResolvedReference>()
        for (const response of responses) {
          for (const reference of response.data) next.set(reference.uri, reference)
        }
        setResolved(next)
      })
      .catch(() => {
        if (!controller.signal.aborted) setResolved(new Map())
      })

    return () => controller.abort()
  }, [uris])

  return (
    <ReferenceResolutionContext.Provider value={resolved}>
      {children}
    </ReferenceResolutionContext.Provider>
  )
}

function ReferenceIcon({ type }: { type: string | null }) {
  const className = 'size-4 shrink-0 text-primary'
  switch (type) {
    case 'project':
      return <Folder className={className} aria-hidden="true" />
    case 'requirement':
      return <ClipboardList className={className} aria-hidden="true" />
    case 'workset':
      return <Layers className={className} aria-hidden="true" />
    case 'task':
      return <ListTodo className={className} aria-hidden="true" />
    case 'conversation':
      return <MessagesSquare className={className} aria-hidden="true" />
    case 'block':
      return <Pilcrow className={className} aria-hidden="true" />
    case 'annotation':
      return <MessageSquare className={className} aria-hidden="true" />
    case 'proposal':
      return <GitPullRequestArrow className={className} aria-hidden="true" />
    case 'attachment':
      return <Paperclip className={className} aria-hidden="true" />
    case 'document':
    default:
      return <FileText className={className} aria-hidden="true" />
  }
}

function ReferencePreview({ reference, unavailable = false }: { reference: ResolvedReference; unavailable?: boolean }) {
  const t = useT()
  const location =
    reference.document_title &&
    (reference.type === 'block' ||
      reference.type === 'annotation' ||
      reference.type === 'proposal')
      ? t('reference.preview.inDocument', { title: reference.document_title })
      : reference.type === 'workset' && (reference.subtitle === 'open' || reference.subtitle === 'completed')
        ? t(`worksets.status.${reference.subtitle}`)
        : reference.subtitle

  return (
    <span
      role="tooltip"
      className="pointer-events-none invisible absolute top-full left-0 z-40 mt-2 w-72 max-w-[min(18rem,calc(100vw-2rem))] opacity-0 transition-opacity delay-0 duration-150 group-hover:visible group-hover:opacity-100 group-hover:delay-500 group-focus-within:visible group-focus-within:opacity-100 group-focus-within:delay-0 rounded-lg border border-border bg-popover p-3 text-left font-sans text-[0.82rem] leading-relaxed font-normal text-popover-foreground no-underline shadow-card"
    >
      <span className="flex items-start gap-2">
        <ReferenceIcon type={reference.type} />
        <span className="min-w-0">
          <strong className="block break-words font-semibold text-heading">
            {reference.title}
          </strong>
          {location ? (
            <span className="mt-0.5 block break-words text-[0.75rem] text-muted-foreground">
              {location}
            </span>
          ) : null}
        </span>
      </span>
      {reference.excerpt ? (
        <span className="mt-2 block break-words text-muted-foreground">
          {reference.excerpt}
        </span>
      ) : null}
      {unavailable ? (
        <span className="mt-2 block text-muted-foreground">{t('reference.requirementUnavailable')}</span>
      ) : null}
    </span>
  )
}

export function RintoReference({
  label,
  uri,
  fallback = label,
  embed = false,
}: {
  label: string
  uri: string
  /** Preserves untouched BlockView surfaces that do not mount the phase-one provider. */
  fallback?: string
  /** Renders attachment references as image thumbnails for Markdown image syntax. */
  embed?: boolean
}) {
  const t = useT()
  const references = useContext(ReferenceResolutionContext)
  const requirementCards = useContext(RequirementCardsContext)
  if (!references) return <>{fallback}</>
  const reference = references.get(uri)

  if (!reference || reference.state === 'unknown_type' || reference.state === 'invalid') {
    return <>{label}</>
  }

  if (reference.state === 'broken') {
    return (
      <span className="inline-flex max-w-full items-baseline gap-1 break-all text-muted-foreground line-through decoration-destructive/55">
        <span>{label}</span>
        <span className="shrink-0 text-[0.72em] font-semibold text-destructive no-underline">
          {t('reference.deleted')}
        </span>
      </span>
    )
  }

  const display = (reference.type === 'requirement' || label === uri) && reference.title ? reference.title : label
  const route = referenceRoute(reference)
  const archived = reference.archived

  if (reference.type === 'attachment') {
    const attachmentId = referenceKey(reference.uri)
    if (!attachmentId) return <>{display}</>
    return (
      <span
        className={cn(
          'group relative max-w-full gap-1',
          embed
            ? 'my-4 flex w-full flex-col items-center justify-center'
            : 'inline-flex items-baseline',
        )}
      >
        <AttachmentPreview
          attachmentId={attachmentId}
          alt={embed ? display : reference.title || display}
          trigger={embed ? undefined : <span className="max-w-full break-all">{display}</span>}
          layout={embed ? 'document' : 'thumbnail'}
          className={archived ? 'opacity-65' : undefined}
        />
        {archived ? (
          <span className="inline-flex shrink-0 items-center gap-0.5 text-[0.72em] text-muted-foreground">
            <Archive className="size-3" aria-hidden="true" />
            {t('reference.archived')}
          </span>
        ) : null}
        {/* 内嵌大图 hover 时保持干净，不再弹参考预览卡片 */}
        {embed ? null : <ReferencePreview reference={reference} />}
      </span>
    )
  }

  if (!route) {
    return (
      <span
        className={cn(
          'group relative inline-flex max-w-full items-baseline gap-1 break-all',
          archived && 'opacity-65',
        )}
        tabIndex={reference.type === 'requirement' ? 0 : undefined}
      >
        <span>{display}</span>
        {archived ? (
          <span className="inline-flex shrink-0 items-center gap-0.5 text-[0.72em] text-muted-foreground">
            <Archive className="size-3" aria-hidden="true" />
            {t('reference.archived')}
          </span>
        ) : null}
        {reference.type === 'requirement' ? <ReferencePreview reference={reference} unavailable /> : null}
      </span>
    )
  }

  return (
    <span className="group relative inline-flex max-w-full items-baseline gap-1">
      <Link
        to={route}
        onClick={(event) => {
          if (reference.type !== 'requirement' || !requirementCards || !reference.project_slug) return
          if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          const id = referenceKey(reference.uri)
          if (!id) return
          event.preventDefault()
          requirementCards.open({ slug: reference.project_slug, id, title: reference.title ?? undefined })
        }}
        className={cn(
          'max-w-full break-all text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary',
          archived && 'opacity-65',
        )}
      >
        {display}
      </Link>
      {archived ? (
        <span className="inline-flex shrink-0 items-center gap-0.5 text-[0.72em] text-muted-foreground">
          <Archive className="size-3" aria-hidden="true" />
          {t('reference.archived')}
        </span>
      ) : null}
      <ReferencePreview reference={reference} />
    </span>
  )
}
