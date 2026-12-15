import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import type { ApiError } from '@/api/errors'
import type { Relation } from '@/api/caseContract'
import { unavailable, type Page } from '@/api/cases'
import { Button } from '@/components/ui/button'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { KnowledgeLoading } from '../KnowledgeUI'
import { useClearOnUnauthorized, usePosition, useRestoreFocus } from './navigation'

export function SessionBoundary({ children }: { children: ReactNode }) {
  const t = useT()
  const [expired, setExpired] = useState(false)
  useEffect(() => {
    function expire() {
      setExpired(true)
    }
    window.addEventListener('cases:unauthorized', expire)
    return () => window.removeEventListener('cases:unauthorized', expire)
  }, [])
  return expired ? <p role="alert">{t('knowledge.authenticate')}</p> : children
}

export function ReadFailure({ error, retry }: { error: ApiError; retry: () => void }) {
  useClearOnUnauthorized(error)
  const t = useT()
  return (
    <div role="alert" className="my-2 space-y-1">
      {unavailable(error) ? (
        t('cases.denied')
      ) : (
        <>
          <p>{t(error.status === 422 ? 'cases.invalidFilter' : 'cases.retry')}</p>
          <Button size="sm" onClick={retry}>
            {t('common.retry')}
          </Button>
        </>
      )}
    </div>
  )
}

export function CaseBack({ fallback = '/cases' }: { fallback?: string }) {
  const t = useT()
  const { state } = useLocation()
  return state?.caseNavigation === true ? (
    <Button size="sm" onClick={() => history.back()}>
      {t('cases.back')}
    </Button>
  ) : (
    <Link to={fallback}>{t('cases.title')}</Link>
  )
}

export function Impact({ row }: { row: Relation }) {
  const t = useT()
  return (
    <p className="my-1 whitespace-pre-wrap">
      {t('cases.change')} · {t(`cases.${row.change_kind}`)}
      {row.effect && ' · ' + t(`cases.${row.effect}`)} — {row.impact_note}
    </p>
  )
}

type PagesProps<T> = {
  load: (cursor: string | null, signal: AbortSignal) => Promise<Page<T>>
  prefix: string
  empty: string
  children: (item: T, cursors: (string | null)[]) => ReactNode
}

// Parent keys the component by exact query/target. Remount on page change to
// discard previous data before effects run, including errors and actions.
export function Pages<T>(props: PagesProps<T>) {
  const t = useT()
  const saved = usePosition()
  const [cursors, setCursors] = useState<(string | null)[]>(() =>
    saved?.focus.startsWith(props.prefix) && saved.cursors ? saved.cursors : [null]
  )
  return (
    <section id={props.prefix} tabIndex={-1} className="[overflow-wrap:anywhere]">
      {cursors.length > 1 && (
        <Button size="sm" onClick={() => setCursors(cursors.slice(0, -1))}>
          {t('cases.prev')}
        </Button>
      )}
      <PageBody {...props} key={cursors.length} cursors={cursors} advance={(next) => setCursors([...cursors, next])} />
    </section>
  )
}

function PageBody<T>({
  load,
  cursors,
  children,
  empty,
  prefix,
  advance,
}: PagesProps<T> & {
  cursors: (string | null)[]
  advance: (next: string) => void
}) {
  const t = useT()
  const query = useAsync((signal) => load(cursors[cursors.length - 1], signal), [])
  useRestoreFocus(query.status === 'success', prefix)
  if (query.status === 'error') return <ReadFailure error={query.error} retry={query.reload} />
  if (query.status !== 'success') return <KnowledgeLoading />
  const { items, next } = query.data
  if (next && cursors.includes(next)) return <p role="alert">{t('cases.retry')}</p>
  if (!items.length) return <p>{empty}</p>
  return (
    <>
      <ul className="m-0 list-none divide-y divide-border p-0">{items.map((item) => children(item, cursors))}</ul>
      {next && (
        <Button size="sm" onClick={() => advance(next)}>
          {t('cases.next')}
        </Button>
      )}
    </>
  )
}
