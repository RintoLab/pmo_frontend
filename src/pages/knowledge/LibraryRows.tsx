import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { FileText } from 'lucide-react'
import { todayIso } from '@/lib/date'
import { useI18n } from '@/i18n/context'
import { updateLabel } from './knowledgePage'

const Today = createContext('')

export function LibraryRows({ children }: { children: ReactNode }) {
  const [today, setToday] = useState(() => todayIso())
  useEffect(() => {
    const next = new Date()
    next.setHours(24, 0, 0, 0)
    const timer = window.setTimeout(() => setToday(todayIso()), next.getTime() - Date.now())
    return () => window.clearTimeout(timer)
  }, [today])
  return <Today.Provider value={today}><ul className="m-0 list-none divide-y divide-border border-b border-border p-0">{children}</ul></Today.Provider>
}

export function LibraryRow({ to, state, children, summary, leading, updated }: {
  updated: number
  to: string
  state?: unknown
  children: ReactNode
  summary?: string | null
  leading?: ReactNode
}) {
  const today = useContext(Today)
  const { t, locale } = useI18n()
  const date = new Date(updated)
  return <li className="group flex items-center rounded-md transition-colors hover:bg-muted">
    {leading}
    <Link to={to} state={state}
      className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-3 text-heading no-underline focus-visible:outline-2 focus-visible:outline-ring">
      {!leading && <FileText aria-hidden className="size-5 shrink-0 text-primary" strokeWidth={1.7} />}
      <span className="min-w-0 flex-1 text-sm leading-6 font-semibold wrap-anywhere">
        {children}
        {summary && <span className="line-clamp-2 leading-5 font-normal whitespace-pre-wrap text-muted-foreground">{summary}</span>}
      </span>
      {updated ? <time dateTime={date.toISOString()} title={date.toLocaleString(locale)}
        className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
        {updateLabel(updated, today, t)}
      </time> : <span className="text-muted-foreground">—</span>}
    </Link>
  </li>
}
