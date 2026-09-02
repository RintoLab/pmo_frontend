import type { ReactNode } from 'react'

export function PageHeader({
  title,
  description,
  actions,
  crumbs,
  fullWidthDescription = false,
}: {
  title: string
  description?: ReactNode
  actions?: ReactNode
  crumbs?: ReactNode
  fullWidthDescription?: boolean
}) {
  return (
    <header>
      {crumbs ? (
        <div className="mb-2.5 flex items-center gap-2 text-[0.88rem] text-muted-foreground [&_a]:text-muted-foreground [&_a:hover]:text-primary">
          {crumbs}
        </div>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1>{title}</h1>
          {description && !fullWidthDescription ? (
            <div className="mt-2 max-w-[62ch] text-muted-foreground">{description}</div>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      {description && fullWidthDescription ? (
        <div className="mt-2 min-w-0 text-muted-foreground">{description}</div>
      ) : null}
    </header>
  )
}
