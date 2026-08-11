import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useState,
  type KeyboardEvent,
} from 'react'
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Folder,
  Layers3,
  Loader2,
  MessageSquare,
} from 'lucide-react'
import { listAnnotations } from '@/api/annotations'
import { listDocuments } from '@/api/documents'
import { getProject, listProjects } from '@/api/projects'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { ProjectSummary } from '@/types/api'
import type { MessageRefInput } from '@/types/conversations'
import type { Annotation, Document } from '@/types/docs'
import { documentTitle } from '@/types/docs'

export type ResourceMentionContext =
  | { kind: 'document'; documentId: string; annotations?: Annotation[] }
  | {
      kind: 'project'
      projectSlug: string
      projectId?: string
      documents?: Document[]
    }
  | { kind: 'home' }
  | { kind: 'global' }

export type ComposerResourceRef = {
  key: string
  type: string
  id: string
  title: string
  subtitle?: string
  ref: MessageRefInput
}

export type ResourceMentionMenuHandle = {
  handleKeyDown: (event: KeyboardEvent<HTMLElement>) => boolean
}

type Level =
  | { kind: 'local' }
  | { kind: 'root' }
  | { kind: 'projects' }
  | { kind: 'project'; project: ProjectSummary }
  | { kind: 'unassigned' }
  | { kind: 'document'; document: Document }

type MenuItem = {
  key: string
  label: string
  detail?: string
  type: 'project' | 'document' | 'annotation' | 'group'
  resource?: ComposerResourceRef
  next?: Level
}

function projectResource(project: ProjectSummary): ComposerResourceRef {
  return {
    key: `project:${project.slug}`,
    type: 'project',
    id: project.slug,
    title: project.name,
    subtitle: project.slug,
    ref: { type: 'project', slug: project.slug },
  }
}

function documentResource(document: Document): ComposerResourceRef {
  return {
    key: `document:${document.id}`,
    type: 'document',
    id: document.id,
    title: documentTitle(document),
    ref: { type: 'document', id: document.id },
  }
}

function annotationResource(annotation: Annotation): ComposerResourceRef {
  const raw = (annotation.body || annotation.content).trim().replace(/\s+/g, ' ')
  return {
    key: `annotation:${annotation.document_id}:${annotation.id}`,
    type: 'annotation',
    id: annotation.id,
    title: raw || annotation.id,
    subtitle: annotation.status,
    ref: {
      type: 'annotation',
      id: annotation.id,
      document_id: annotation.document_id,
    },
  }
}

function iconFor(type: MenuItem['type']) {
  if (type === 'project') return <Folder className="size-3.5" />
  if (type === 'document') return <FileText className="size-3.5" />
  if (type === 'annotation') return <MessageSquare className="size-3.5" />
  return <Layers3 className="size-3.5" />
}

function matches(item: MenuItem, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return true
  return `${item.label} ${item.detail ?? ''}`.toLocaleLowerCase().includes(needle)
}

function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } }
  const platform = nav.userAgentData?.platform ?? navigator.platform ?? ''
  return /mac|iphone|ipad|ipod/i.test(platform) ||
    /Mac OS X|iPhone|iPad|iPod/.test(navigator.userAgent)
}

export const ResourceMentionMenu = forwardRef<
  ResourceMentionMenuHandle,
  {
    open: boolean
    query: string
    context: ResourceMentionContext
    onSelect: (resource: ComposerResourceRef) => void
    onClose: () => void
  }
>(function ResourceMentionMenu({ open, query, context, onSelect, onClose }, ref) {
  const t = useT()
  const applePlatform = useMemo(isApplePlatform, [])
  const [stack, setStack] = useState<Level[]>([{ kind: 'local' }])
  const [items, setItems] = useState<MenuItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)

  const level = stack[stack.length - 1]!
  const contextKey = JSON.stringify({
    kind: context.kind,
    documentId: context.kind === 'document' ? context.documentId : undefined,
    projectSlug: context.kind === 'project' ? context.projectSlug : undefined,
  })

  useEffect(() => {
    if (!open) return
    setStack([{ kind: context.kind === 'global' ? 'root' : 'local' }])
  }, [open, contextKey, context.kind])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    const controller = new AbortController()

    async function load() {
      setLoading(true)
      setError(false)
      setItems([])
      try {
        let nextItems: MenuItem[] = []

        if (level.kind === 'local' && context.kind === 'document') {
          const annotations =
            context.annotations ??
            (await listAnnotations(context.documentId, controller.signal)).data
          nextItems = annotations.map((annotation) => {
            const resource = annotationResource(annotation)
            return {
              key: resource.key,
              label: resource.title,
              detail: resource.subtitle,
              type: 'annotation',
              resource,
            }
          })
        } else if (level.kind === 'local' && context.kind === 'project') {
          let projectId = context.projectId
          if (!projectId) {
            projectId = (await getProject(context.projectSlug, controller.signal)).data.id
          }
          const documents =
            context.documents ??
            (await listDocuments(
              { scope: 'project', projectId },
              controller.signal,
            )).data
          nextItems = documents.map((document) => {
            const resource = documentResource(document)
            return {
              key: resource.key,
              label: resource.title,
              type: 'document',
              resource,
            }
          })
        } else if (level.kind === 'local' && context.kind === 'home') {
          const [projects, documents] = await Promise.all([
            listProjects(controller.signal).then((result) => result.data),
            listDocuments({ scope: 'all' }, controller.signal).then(
              (result) => result.data,
            ),
          ])
          nextItems = [
            ...projects.map((project): MenuItem => {
              const resource = projectResource(project)
              return {
                key: resource.key,
                label: resource.title,
                detail: resource.subtitle,
                type: 'project',
                resource,
              }
            }),
            ...documents.map((document): MenuItem => {
              const resource = documentResource(document)
              return {
                key: resource.key,
                label: resource.title,
                type: 'document',
                resource,
              }
            }),
          ]
        } else if (level.kind === 'root') {
          nextItems = [
            {
              key: 'group:projects',
              label: t('conv.mention.projects'),
              type: 'group',
              next: { kind: 'projects' },
            },
            {
              key: 'group:unassigned',
              label: t('conv.mention.unassigned'),
              type: 'group',
              next: { kind: 'unassigned' },
            },
          ]
        } else if (level.kind === 'projects') {
          const projects = (await listProjects(controller.signal)).data
          nextItems = projects.map((project) => {
            const resource = projectResource(project)
            return {
              key: resource.key,
              label: resource.title,
              detail: resource.subtitle,
              type: 'project',
              resource,
              next: { kind: 'project', project },
            }
          })
        } else if (level.kind === 'project') {
          const documents = (
            await listDocuments(
              { scope: 'project', projectId: level.project.id },
              controller.signal,
            )
          ).data
          nextItems = documents.map((document) => {
            const resource = documentResource(document)
            return {
              key: resource.key,
              label: resource.title,
              type: 'document',
              resource,
              next: { kind: 'document', document },
            }
          })
        } else if (level.kind === 'unassigned') {
          const documents = (
            await listDocuments({ scope: 'unassigned' }, controller.signal)
          ).data
          nextItems = documents.map((document) => {
            const resource = documentResource(document)
            return {
              key: resource.key,
              label: resource.title,
              type: 'document',
              resource,
              next: { kind: 'document', document },
            }
          })
        } else if (level.kind === 'document') {
          const annotations = (
            await listAnnotations(level.document.id, controller.signal)
          ).data
          nextItems = annotations.map((annotation) => {
            const resource = annotationResource(annotation)
            return {
              key: resource.key,
              label: resource.title,
              detail: resource.subtitle,
              type: 'annotation',
              resource,
            }
          })
        }

        if (!cancelled) setItems(nextItems)
      } catch (loadError) {
        if (!cancelled && !(loadError instanceof DOMException && loadError.name === 'AbortError')) {
          setItems([])
          setError(true)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void load()
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [open, level, context, t])

  const effectiveQuery = level.kind === 'local' ? query : ''
  const filteredItems = useMemo(
    () => items.filter((item) => matches(item, effectiveQuery)),
    [items, effectiveQuery],
  )
  const showBrowseAll = level.kind === 'local' && context.kind !== 'global'
  const rowCount = filteredItems.length + (showBrowseAll ? 1 : 0)

  useEffect(() => setActiveIndex(0), [query, level.kind, items])

  function enter(next: Level) {
    setStack((previous) => [...previous, next])
  }

  function back() {
    if (stack.length <= 1) return
    setStack((previous) => previous.slice(0, -1))
  }

  function choose(index: number) {
    if (showBrowseAll && index === filteredItems.length) {
      enter({ kind: 'root' })
      return
    }
    const item = filteredItems[index]
    if (!item) return
    if (item.resource) {
      onSelect(item.resource)
      return
    }
    if (item.next) enter(item.next)
  }

  /** 仅展开有下级的行；叶子节点上的 → 仍交给文本框移动光标。 */
  function expand(index: number): boolean {
    if (showBrowseAll && index === filteredItems.length) {
      enter({ kind: 'root' })
      return true
    }
    const next = filteredItems[index]?.next
    if (!next) return false
    enter(next)
    return true
  }

  useImperativeHandle(ref, () => ({
    handleKeyDown(event) {
      if (!open) return false
      const key = event.key.toLocaleLowerCase()
      const ctrlMove =
        applePlatform &&
        event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey

      if ((event.key === 'ArrowDown' || (ctrlMove && key === 'n')) && rowCount > 0) {
        setActiveIndex((index) => (index + 1) % rowCount)
        return true
      }
      if ((event.key === 'ArrowUp' || (ctrlMove && key === 'p')) && rowCount > 0) {
        setActiveIndex((index) => (index - 1 + rowCount) % rowCount)
        return true
      }
      if (event.key === 'ArrowRight') {
        return expand(activeIndex)
      }
      if (event.key === 'ArrowLeft' && stack.length > 1) {
        back()
        return true
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && rowCount > 0) {
        choose(activeIndex)
        return true
      }
      if (event.key === 'Escape') {
        onClose()
        return true
      }
      return false
    },
  }))

  if (!open) return null

  const title =
    level.kind === 'local'
      ? t('conv.mention.suggestions')
      : level.kind === 'project'
        ? level.project.name
        : level.kind === 'document'
          ? documentTitle(level.document)
          : t('conv.mention.all')

  return (
    <div
      role="listbox"
      aria-label={t('conv.mention.suggestions')}
      className="absolute inset-x-0 bottom-[calc(100%+0.45rem)] z-40 overflow-hidden rounded-xl border border-border bg-popover shadow-card"
    >
      <div className="flex items-center gap-1.5 border-b border-border px-2 py-1.5 text-[0.75rem] font-semibold text-muted-foreground">
        {stack.length > 1 ? (
          <button
            type="button"
            className="cursor-pointer rounded-md p-1 hover:bg-muted hover:text-heading"
            aria-label={t('conv.back')}
            onMouseDown={(event) => event.preventDefault()}
            onClick={back}
          >
            <ChevronLeft className="size-3.5" />
          </button>
        ) : null}
        <span className="truncate">{title}</span>
        {query ? (
          <span className="ml-auto truncate font-normal">@{query}</span>
        ) : applePlatform ? (
          <span className="ml-auto shrink-0 font-normal">⌃N/P · Tab</span>
        ) : null}
      </div>

      <div className="max-h-64 overflow-y-auto p-1.5">
        {loading ? (
          <div className="flex items-center justify-center gap-2 px-3 py-5 text-[0.8rem] text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            {t('common.loading')}
          </div>
        ) : error ? (
          <p className="px-3 py-4 text-center text-[0.8rem] text-destructive">
            {t('common.loadFailed')}
          </p>
        ) : filteredItems.length === 0 && !showBrowseAll ? (
          <p className="px-3 py-4 text-center text-[0.8rem] text-muted-foreground">
            {t('conv.mention.empty')}
          </p>
        ) : (
          <>
            {filteredItems.map((item, index) => (
              <div
                key={item.key}
                role="option"
                aria-selected={index === activeIndex}
                className={cn(
                  'flex items-center gap-1 rounded-lg',
                  index === activeIndex && 'bg-muted',
                )}
              >
                <button
                  type="button"
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-2.5 py-2 text-left"
                  onMouseEnter={() => setActiveIndex(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(index)}
                >
                  <span className="shrink-0 text-muted-foreground">
                    {iconFor(item.type)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[0.82rem] font-medium text-heading">
                      {item.label}
                    </span>
                    {item.detail ? (
                      <span className="block truncate text-[0.68rem] text-muted-foreground">
                        {item.detail}
                      </span>
                    ) : null}
                  </span>
                </button>
                {item.next ? (
                  <button
                    type="button"
                    className="mr-1 cursor-pointer rounded-md p-1.5 text-muted-foreground hover:bg-background hover:text-heading"
                    aria-label={t('conv.mention.openChildren')}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => enter(item.next!)}
                  >
                    <ChevronRight className="size-3.5" />
                  </button>
                ) : null}
              </div>
            ))}
            {showBrowseAll ? (
              <button
                type="button"
                role="option"
                aria-selected={activeIndex === filteredItems.length}
                className={cn(
                  'mt-1 flex w-full cursor-pointer items-center gap-2 rounded-lg border-t border-border px-2.5 py-2 text-left text-[0.8rem] font-medium text-primary',
                  activeIndex === filteredItems.length && 'bg-muted',
                )}
                onMouseEnter={() => setActiveIndex(filteredItems.length)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => enter({ kind: 'root' })}
              >
                <Layers3 className="size-3.5" />
                {t('conv.mention.browseAll')}
                <ChevronRight className="ml-auto size-3.5" />
              </button>
            ) : null}
          </>
        )}
      </div>
    </div>
  )
})
