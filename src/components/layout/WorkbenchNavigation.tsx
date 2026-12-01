import { Fragment, useContext, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, type To } from 'react-router-dom'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import { useT } from '@/i18n/context'

export type WorkbenchAncestor = { label: string } & ({ to: To } | { onSelect: () => void })

export function WorkbenchPanel({ children }: { children: ReactNode }) {
  const workbench = useContext(WorkbenchContext)
  return workbench ? workbench.panel && createPortal(children, workbench.panel) : children
}

export function WorkbenchShortPath({ label, depth = 0 }: { label: string; depth?: number }) {
  const prefix = '../'.repeat(depth)
  return <span className="workbench-short-path" title={label}>
    {prefix && <span aria-hidden className="text-muted-foreground">{prefix} </span>}{label}
  </span>
}

export function WorkbenchTrail({ ancestors = [], current }: { ancestors?: WorkbenchAncestor[]; current: string }) {
  const t = useT()
  const path = useRef<HTMLOListElement>(null)
  // On narrow screens keep the current item in view, without dropping earlier levels.
  useLayoutEffect(() => {
    const list = path.current
    if (list) list.scrollLeft = list.scrollWidth - list.clientWidth
  }, [current])

  return <nav aria-label={t('nav.location')} className="workbench-trail">
    <ol ref={path}>
      {[{ label: t('nav.workspace'), to: '/' }, ...ancestors].map((item, index) => <Fragment key={index}>
        <li>{'to' in item
          ? <Link to={item.to}>{item.label}</Link>
          : <button type="button" onClick={item.onSelect}>{item.label}</button>}</li>
        <li aria-hidden className="workbench-trail-separator">/</li>
      </Fragment>)}
      <li aria-current="page" className="workbench-trail-current">{current}</li>
    </ol>
  </nav>
}

/** Route-owned names, using the existing page data and navigation handlers. */
export function WorkbenchLocation({ title, depth = 0, ancestors, current }: {
  title: string
  depth?: number
  ancestors: WorkbenchAncestor[]
  current: string
}) {
  const workbench = useContext(WorkbenchContext)
  return <>
    {workbench?.title && createPortal(<WorkbenchShortPath label={title} depth={depth} />, workbench.title)}
    {workbench?.trail && createPortal(<WorkbenchTrail ancestors={ancestors} current={current} />, workbench.trail)}
  </>
}
