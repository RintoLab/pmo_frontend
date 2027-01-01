import { useCallback, useEffect, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { defaultPageSize, libraryPageSizes, pageSize } from '@/api/libraryPage'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/field'
import { useT } from '@/i18n/context'

function pageNumbers(page: number, pages: number) {
  if (pages <= 7) return Array.from({ length: pages }, (_, index) => index + 1)
  if (page <= 4) return [1, 2, 3, 4, 5, null, pages]
  if (page >= pages - 3) return [1, null, pages - 4, pages - 3, pages - 2, pages - 1, pages]
  return [1, null, page - 1, page, page + 1, null, pages]
}

export function LibraryPagedList({ children, label, pagination }: {
  children: ReactNode
  label: string
  pagination: { page: number; pages: number; total: number } | null
}) {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const { page = 1, pages = 1, total = 0 } = pagination ?? {}
  const limit = pageSize(params)
  const goTo = useCallback((target: number, replace = false) => {
    const next = new URLSearchParams(params)
    if (target === 1) next.delete('page')
    else next.set('page', String(target))
    setParams(next, { replace })
  }, [params, setParams])

  function changeSize(value: string) {
    if (value === String(limit)) return
    const next = new URLSearchParams(params)
    next.delete('page')
    if (value === String(defaultPageSize)) next.delete('limit')
    else next.set('limit', value)
    setParams(next)
  }

  // A deletion can remove the last page while a detail view is open.
  useEffect(() => {
    if (page > pages && Number(params.get('page')) === page) goTo(pages, true)
  }, [page, pages, params, goTo])
  if (page > pages) return null

  return <>
    <div key={page} className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-4">
      {children}
    </div>
    {pagination && <nav aria-label={label}
      className="@container flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-background px-3 py-2.5 text-xs tabular-nums sm:px-4">
      <div className="flex items-center gap-3">
        <span className="hidden text-muted-foreground @min-[400px]:inline">{t('knowledge.pagination.total', { total })}</span>
        <Select aria-label={t('knowledge.pagination.size')} value={String(limit)} onValueChange={changeSize}
          className="h-8 w-auto gap-2 rounded-lg border-border bg-card px-2.5 text-xs font-medium"
          options={libraryPageSizes.map(count => ({ value: String(count), label: t('knowledge.pagination.perPage', { count }) }))} />
      </div>
      <div className="flex items-center gap-1">
        <span className="sr-only" aria-live="polite">{t('docs.pagination.page', { page, total: pages })}</span>
        <Button variant="ghost" size="icon" className="size-8 rounded-lg disabled:opacity-35"
          aria-label={t('docs.pagination.previous')} disabled={page === 1} onClick={() => goTo(page - 1)}>
          <ChevronLeft aria-hidden />
        </Button>
        <span aria-hidden className="px-1 text-muted-foreground @min-[570px]:hidden">
          <strong className="font-semibold text-heading">{page}</strong> / {pages}
        </span>
        <div className="hidden items-center gap-1 @min-[570px]:flex">
          {pageNumbers(page, pages).map((number, index) => number === null
            ? <span key={`gap-${index}`} aria-hidden className="w-6 text-center text-muted-foreground">…</span>
            : <Button key={number} variant="ghost" size="sm"
                aria-label={t('knowledge.pagination.goTo', { page: number })}
                aria-current={number === page ? 'page' : undefined}
                className="h-8 min-w-8 rounded-lg px-2 font-medium aria-[current=page]:bg-primary/10 aria-[current=page]:font-semibold aria-[current=page]:text-primary"
                onClick={() => { if (number !== page) goTo(number) }}>
                {number}
              </Button>)}
        </div>
        <Button variant="ghost" size="icon" className="size-8 rounded-lg disabled:opacity-35"
          aria-label={t('docs.pagination.next')} disabled={page >= pages} onClick={() => goTo(page + 1)}>
          <ChevronRight aria-hidden />
        </Button>
      </div>
    </nav>}
  </>
}
