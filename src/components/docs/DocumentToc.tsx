import { useEffect, useMemo, useState, type RefObject } from 'react'
import { useT } from '@/i18n/context'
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
  const [activeId, setActiveId] = useState<string | null>(null)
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
      if (atBottom && scrollContainer.scrollTop > 2) {
        const lastId = headings[headings.length - 1].id
        setActiveId((current) => (current === lastId ? current : lastId))
        return
      }
      const threshold = scrollContainer.getBoundingClientRect().top + 48
      let nextId: string | null = null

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
    const resized = new ResizeObserver(scheduleUpdate)
    resized.observe(scrollContainer)
    return () => {
      scrollContainer.removeEventListener('scroll', scheduleUpdate)
      resized.disconnect()
      if (animationFrame) window.cancelAnimationFrame(animationFrame)
    }
  }, [headings, scrollContainerRef])

  const jumpToHeading = (id: string) => {
    const element = document.getElementById(id)
    const container = scrollContainerRef.current
    if (!element || !container?.contains(element)) return
    const top = container.scrollTop + element.getBoundingClientRect().top - container.getBoundingClientRect().top
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    setActiveId(id)
    container.scrollTo({ top, behavior: reduceMotion ? 'instant' : 'smooth' })
  }

  return (
    <nav aria-label={t('docs.toc.title')} className="min-h-0 flex-1 overflow-y-auto p-2">
      <button
        type="button"
        aria-current={activeId === null ? 'location' : undefined}
        onClick={() => {
          setActiveId(null)
          scrollContainerRef.current?.scrollTo({ top: 0 })
        }}
        className="workbench-filter"
      >
        {t('docs.toc.overview')}
      </button>
      {headings.length > 0 && (
        <>
          <h2 className="mt-2 border-t border-border px-2.5 pt-3 pb-1 font-sans text-xs font-semibold text-heading">
            {t('docs.toc.title')}
          </h2>
          <ol>
            {headings.map((heading) => {
              const depth = Math.min(heading.level - minimumLevel, 3)
              return (
                <li key={heading.id}>
                  <button
                    type="button"
                    aria-current={heading.id === activeId ? 'location' : undefined}
                    title={heading.text}
                    onClick={() => jumpToHeading(heading.id)}
                    className="workbench-filter leading-snug"
                    style={{ paddingInlineStart: `${0.625 + depth * 0.75}rem` }}
                  >
                    <span aria-hidden>§</span>
                    <span className="line-clamp-2">{heading.text}</span>
                  </button>
                </li>
              )
            })}
          </ol>
        </>
      )}
    </nav>
  )
}
