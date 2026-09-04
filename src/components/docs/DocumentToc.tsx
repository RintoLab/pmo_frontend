import { useEffect, useMemo, useState, type RefObject } from 'react'
import { ChevronRight, PanelLeftClose, TableOfContents } from 'lucide-react'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { DocumentTocHeading } from '@/lib/documentToc'

type DocumentTocProps = {
  headings: readonly DocumentTocHeading[]
  scrollContainerRef: RefObject<HTMLElement | null>
}

export function DocumentToc({
  headings,
  scrollContainerRef,
}: DocumentTocProps) {
  const t = useT()
  const [expanded, setExpanded] = useState(true)
  const [activeId, setActiveId] = useState(headings[0]?.id ?? null)
  const minimumLevel = useMemo(
    () => Math.min(...headings.map((heading) => heading.level)),
    [headings],
  )

  useEffect(() => {
    const scrollContainer = scrollContainerRef.current
    if (!scrollContainer || headings.length === 0) return

    let animationFrame = 0
    const updateActiveHeading = () => {
      animationFrame = 0
      const atBottom =
        scrollContainer.scrollTop + scrollContainer.clientHeight >=
        scrollContainer.scrollHeight - 2
      if (atBottom) {
        const lastId = headings[headings.length - 1].id
        setActiveId((current) => (current === lastId ? current : lastId))
        return
      }
      const threshold = scrollContainer.getBoundingClientRect().top + 48
      let nextId = headings[0].id

      for (const heading of headings) {
        const element = document.getElementById(heading.id)
        if (!element || !scrollContainer.contains(element)) continue
        if (element.getBoundingClientRect().top > threshold) break
        nextId = heading.id
      }

      setActiveId((current) => (current === nextId ? current : nextId))
    }
    const scheduleUpdate = () => {
      if (animationFrame) return
      animationFrame = window.requestAnimationFrame(updateActiveHeading)
    }

    updateActiveHeading()
    scrollContainer.addEventListener('scroll', scheduleUpdate, { passive: true })
    window.addEventListener('resize', scheduleUpdate)
    return () => {
      scrollContainer.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('resize', scheduleUpdate)
      if (animationFrame) window.cancelAnimationFrame(animationFrame)
    }
  }, [headings, scrollContainerRef])

  if (headings.length === 0) return null

  const jumpToHeading = (id: string) => {
    const element = document.getElementById(id)
    if (!element || !scrollContainerRef.current?.contains(element)) return
    setActiveId(id)
    element.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <aside
      className={cn(
        'hidden min-h-0 shrink-0 overflow-hidden transition-[width,box-shadow,border-color] duration-200 xl:flex xl:flex-col',
        expanded
          ? 'w-64 self-stretch border-r border-border/60 bg-muted/20'
          : 'h-11 w-11 self-start rounded-xl border border-border bg-background shadow-sm hover:border-primary/35 hover:shadow-card',
      )}
    >
      {expanded ? (
        <>
          <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-border/60 px-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
              <TableOfContents className="size-3.5" aria-hidden />
            </span>
            <h2 className="truncate text-[0.82rem] font-semibold tracking-wide text-heading">
              {t('docs.toc.title')}
            </h2>
            <button
              type="button"
              aria-expanded="true"
              aria-controls="document-toc-list"
              aria-label={t('docs.toc.collapse')}
              title={t('docs.toc.collapse')}
              onClick={() => setExpanded(false)}
              className="ml-auto flex size-7 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-card hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
            >
              <PanelLeftClose className="size-4" aria-hidden />
            </button>
          </div>

          <nav
            id="document-toc-list"
            aria-label={t('docs.toc.title')}
            className="min-h-0 flex-1 overflow-y-auto px-2.5 py-3"
          >
            <ol className="space-y-1">
              {headings.map((heading) => {
                const active = heading.id === activeId
                const depth = Math.min(heading.level - minimumLevel, 3)
                return (
                  <li key={heading.id}>
                    <button
                      type="button"
                      aria-current={active ? 'location' : undefined}
                      title={heading.text}
                      onClick={() => jumpToHeading(heading.id)}
                      className={cn(
                        'relative block w-full cursor-pointer rounded-lg py-2 pr-2.5 text-left text-[0.78rem] leading-snug transition-[color,background-color,box-shadow] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary',
                        active
                          ? 'bg-primary-soft/70 font-semibold text-primary ring-1 ring-primary/10 ring-inset'
                          : 'text-muted-foreground hover:bg-card/80 hover:text-heading',
                      )}
                      style={{ paddingLeft: `${0.75 + depth * 0.75}rem` }}
                    >
                      {active ? (
                        <span
                          aria-hidden
                          className="absolute inset-y-2 left-0 w-0.5 rounded-r-full bg-primary"
                        />
                      ) : null}
                      <span className="line-clamp-2">{heading.text}</span>
                    </button>
                  </li>
                )
              })}
            </ol>
          </nav>
        </>
      ) : (
        <button
          type="button"
          aria-expanded="false"
          aria-controls="document-toc-list"
          aria-label={t('docs.toc.expand')}
          title={t('docs.toc.expand')}
          onClick={() => setExpanded(true)}
          className="group relative flex size-full cursor-pointer items-center justify-center text-muted-foreground transition-colors hover:bg-primary-soft/45 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-primary"
        >
          <TableOfContents
            className="size-[1.1rem] transition-transform duration-200 group-hover:-translate-x-0.5"
            aria-hidden
          />
          <ChevronRight
            className="absolute right-1.5 bottom-1.5 size-2.5 text-primary/75 transition-transform duration-200 group-hover:translate-x-0.5"
            aria-hidden
          />
        </button>
      )}
    </aside>
  )
}
