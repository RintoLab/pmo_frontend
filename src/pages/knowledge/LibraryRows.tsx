import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, FileText } from 'lucide-react'

export function LibraryRows({ children }: { children: ReactNode }) {
  return <ul className="m-0 list-none divide-y divide-border border-b border-border p-0">{children}</ul>
}

export function LibraryRow({ to, state, children, summary, action }: {
  to: string
  state?: unknown
  children: ReactNode
  summary?: string | null
  action?: ReactNode
}) {
  return <li className="group flex items-center rounded-md transition-colors hover:bg-muted">
    <Link to={to} state={state}
      className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-3 text-heading no-underline focus-visible:outline-2 focus-visible:outline-ring">
      <FileText aria-hidden className="size-5 shrink-0 text-primary" strokeWidth={1.7} />
      <span className="min-w-0 flex-1 text-sm leading-6 font-semibold wrap-anywhere">
        {children}
        {summary && <span className="line-clamp-2 leading-5 font-normal whitespace-pre-wrap text-muted-foreground">{summary}</span>}
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" />
    </Link>
    {action}
  </li>
}
